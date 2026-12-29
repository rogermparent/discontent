/**
 * Read, create, copy and update for one content type, as a site's tools call
 * them.
 *
 * The writes go through the engine's own create and update, as the editor's
 * forms do: same lock, same index, same commit. The content folder is an
 * argument of every call, so nothing here can fall back to the one in the
 * environment and write somewhere else.
 *
 * There is no delete, on purpose: that stays a button in each app.
 */
import type { Key } from "lmdb";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import { createContent } from "@discontent/cms/content/createContent";
import { isDraft } from "@discontent/cms/content/drafts";
import {
  ContentChangedError,
  SlugConflictError,
} from "@discontent/cms/content/errors";
import {
  getContentItemDirectory,
  getDataDirectory,
} from "@discontent/cms/content/filesystem";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import type {
  ContentTypeConfig,
  UploadSpec,
} from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { contentGit } from "@discontent/cms/git/client";
import { directoryIsGitRepo } from "@discontent/cms/git/commit";
import { proposeSlug } from "@discontent/cms/util/proposeSlug";
import { exists, readdir } from "fs-extra";
import { ToolError } from "./errors";
import { SlugSchema } from "./fields";
import type { ContentTarget } from "./target";

export interface CollectionOptions<
  TData extends { date: number },
  TIndexValue extends object,
> {
  config: ContentTypeConfig<TData, TIndexValue, [number, string]>;
  /** The word for one of them: "resume". */
  noun: string;
  /** Every field the tools know. One they don't is withheld, not shown. */
  fields: readonly string[];
  /** Known fields that are written and never read back. */
  withhold?: readonly string[];
  /** The item's page in the app. */
  pathOf: (slug: string) => string;
}

export interface Row {
  slug: string;
  date: number;
}

export interface Readable<TData> {
  slug: string;
  /** Send it back as `expectVersion` to refuse a write over someone's edit. */
  version: string;
  date: number;
  item: Partial<TData>;
  /** Filled in, and not shown. */
  withheld: string[];
}

export type Written<TIndexValue> = TIndexValue &
  Row & { version: string; path: string; draft?: boolean };

const isFilled = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  value !== "" &&
  !(Array.isArray(value) && value.length === 0);

/**
 * The engine writes the files and then commits. A repository with no name and
 * email refuses the commit, which would leave the change on disk and out of
 * the history, so it is asked first.
 */
export async function assertCanCommit(contentDirectory: string): Promise<void> {
  if (!(await directoryIsGitRepo(contentDirectory))) return;
  if (process.env.GIT_COMMITTER_EMAIL) return;
  const email = await contentGit({ baseDir: contentDirectory })
    .getConfig("user.email")
    .then(({ value }) => value)
    .catch(() => null);
  if (!email) {
    throw new ToolError(
      "no_git_identity",
      "Nothing was saved: the content folder is a git repository with no user.name and user.email set, so the change couldn't be committed.",
    );
  }
}

/** `patch` over `base`: a field given replaces it, null takes it away. */
export function merge<TData extends object>(base: TData, patch: object): TData {
  const merged = { ...base } as Record<string, unknown>;
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) delete merged[field];
    else merged[field] = value;
  }
  return merged as TData;
}

/** A slug made from what was asked for, or a refusal that says so. */
function slugFrom(asked: string): string {
  const slug = proposeSlug(asked);
  if (!slug) {
    throw new ToolError(
      "validation",
      `Nothing was saved: "${asked}" doesn't make a usable address. Give a slug with letters or digits.`,
    );
  }
  return slug;
}

export function collection<
  TData extends { date: number },
  TIndexValue extends object,
>(options: CollectionOptions<TData, TIndexValue>) {
  const { config, noun, fields, withhold = [], pathOf } = options;
  const anyConfig = config as unknown as ContentTypeConfig;

  /** Whether a read may show this field: known, and not withheld. */
  const isShown = (field: string) =>
    fields.includes(field) && !withhold.includes(field);

  /**
   * The version a caller sees, of the fields a caller sees. One made from the
   * whole record would give the rest away: with everything else in the hash
   * known, a phone number is only as many guesses as it has digits. A change
   * to a withheld field alone is no conflict anyway, since an update keeps it.
   */
  const shownVersion = (stored: TData) =>
    contentVersion(
      Object.fromEntries(
        Object.entries(stored).filter(
          ([field]) => field === "date" || isShown(field),
        ),
      ),
    );

  const written = (slug: string, data: TData): Written<TIndexValue> => ({
    ...config.buildIndexValue(data, {}),
    slug,
    date: data.date,
    version: shownVersion(data),
    path: pathOf(slug),
    ...(isDraft(config, data) && { draft: true }),
  });

  /** Only the fields the tools show, and the names of the rest. */
  function readable(slug: string, stored: TData): Readable<TData> {
    const item: Record<string, unknown> = {};
    const withheld: string[] = [];
    for (const [field, value] of Object.entries(stored)) {
      if (field === "date" || !isFilled(value)) continue;
      if (isShown(field)) {
        item[field] = value;
      } else {
        withheld.push(field);
      }
    }
    return {
      slug,
      version: shownVersion(stored),
      date: stored.date,
      item: item as Partial<TData>,
      withheld,
    };
  }

  async function readStored(
    { contentDirectory }: ContentTarget,
    slug: string,
  ): Promise<TData> {
    const stored = await readContentFileOrNull<
      TData,
      TIndexValue,
      [number, string]
    >({ config, slug: SlugSchema.parse(slug), contentDirectory });
    if (!stored) {
      throw new ToolError("not_found", `There is no ${noun} at "${slug}".`, {
        slug,
      });
    }
    return stored;
  }

  async function list(
    { contentDirectory }: ContentTarget,
    { limit = 100, offset = 0 }: { limit?: number; offset?: number } = {},
  ): Promise<{
    items: (TIndexValue & Row)[];
    total: number;
    more: boolean;
    /** Saved and shown to nobody else, for a type that has drafts. */
    drafts?: (TIndexValue & Row)[];
    note?: string;
  }> {
    const read = {
      config,
      contentDirectory,
      reverse: true,
      map: ({
        key: [date, slug],
        value,
      }: {
        key: [number, string];
        value: TIndexValue;
      }) => ({ ...value, slug, date }),
    };
    const { entries, total, more } = await readContentIndex<
      TIndexValue,
      [number, string] & Key,
      TIndexValue & Row
    >({ ...read, limit, offset });
    const { entries: drafts } = config.drafts
      ? await readContentIndex({ ...read, drafts: true })
      : { entries: [] };
    const found = {
      items: entries,
      total,
      more,
      ...(drafts.length > 0 && { drafts }),
    };
    if (total + drafts.length > 0) return found;
    /* A folder brought here by git has files and no list: "none" would be
     * wrong, and a read doesn't build one. */
    const files = await readdir(
      getDataDirectory(anyConfig, contentDirectory),
    ).catch(() => []);
    if (files.length === 0) return found;
    return {
      ...found,
      note: `There are ${noun} files in the folder and no list of them yet. Reindex, then list again.`,
    };
  }

  async function create(
    { contentDirectory, author }: ContentTarget,
    data: TData,
    { slug: asked }: { slug?: string } = {},
  ): Promise<Written<TIndexValue>> {
    const slug = slugFrom(asked?.trim() || config.createDefaultSlug!(data));
    await assertCanCommit(contentDirectory);
    await createContent({
      config,
      slug,
      data,
      contentDirectory,
      author,
      commitMessage: `Add new ${noun}: ${slug}`,
    });
    return written(slug, data);
  }

  /**
   * A new item from an old one. Only the fields the tools know come along,
   * withheld ones among them; anything else kept on the old one is about
   * that one.
   */
  async function copy(
    target: ContentTarget,
    from: string,
    changes: object,
    { slug }: { slug?: string } = {},
  ): Promise<Written<TIndexValue>> {
    const stored = (await readStored(target, from)) as Record<string, unknown>;
    const base = Object.fromEntries(
      fields
        .filter((field) => stored[field] !== undefined)
        .map((field) => [field, stored[field]]),
    );
    const data = { ...merge(base, changes), date: Date.now() };
    return create(target, data as unknown as TData, { slug });
  }

  /**
   * Change the fields given and leave the rest, one this file doesn't know
   * included. The slug stays unless `newSlug` is another one.
   */
  async function update(
    target: ContentTarget,
    slug: string,
    patch: object,
    {
      newSlug,
      expectVersion,
      uploads,
    }: {
      newSlug?: string;
      expectVersion?: string;
      uploads?: (stored: TData) => Record<string, UploadSpec>;
    } = {},
  ): Promise<Written<TIndexValue>> {
    const { contentDirectory, author } = target;
    const stored = await readStored(target, slug);
    if (expectVersion !== undefined && expectVersion !== shownVersion(stored)) {
      throw new ContentChangedError(slug, shownVersion(stored), stored);
    }
    /* The stored slug as it is, even one the generator wouldn't make: a form
     * may have taken a typed address verbatim. */
    const asked = newSlug?.trim();
    const to = asked && asked !== slug ? slugFrom(asked) : slug;
    if (Object.keys(patch).length === 0 && to === slug) {
      throw new ToolError("validation", "There is nothing to change.");
    }
    if (
      to !== slug &&
      (await exists(getContentItemDirectory(anyConfig, to, contentDirectory)))
    ) {
      throw new SlugConflictError(to);
    }
    const data = merge(stored, patch);
    await assertCanCommit(contentDirectory);
    await updateContent({
      config,
      slug: to,
      currentSlug: slug,
      currentIndexKey: [stored.date, slug],
      data,
      uploads: uploads?.(stored),
      /* Always, not only when asked: what was merged into is what was read. */
      expectVersion: contentVersion(stored),
      contentDirectory,
      author,
      commitMessage: `Update ${noun}: ${to}`,
    });
    return written(to, data);
  }

  /** Read the list again from the files, after they were changed by hand. */
  async function reindex(target: ContentTarget): Promise<{ total: number }> {
    await rebuildIndex({ config, contentDirectory: target.contentDirectory });
    const { total, drafts = [] } = await list(target, { limit: 1 });
    return { total: total + drafts.length };
  }

  return {
    list,
    get: async (target: ContentTarget, slug: string) =>
      readable(slug, await readStored(target, slug)),
    create,
    copy,
    update,
    reindex,
  };
}
