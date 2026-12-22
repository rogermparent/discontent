/**
 * The Node half of "tags are stored as slugs" (slug refs): every write path
 * that stores tags — the recipe and group forms, the curation seats (MCP,
 * CLI, HTTP, the curator), term assign / rename / merge — sends what it was
 * given through `resolveTagsForWrite` and stores the slugs it answers. A
 * name that is no term yet gets a record, labelled as written, created by
 * `tagsAlongside` inside the write's own lock and commit (the engine's
 * `alongside` hook, which re-resolves the names there first), so every tag in use has a record and every reader can
 * take its label from there (`tagLabel`).
 *
 * Plain Node — no Next, no `unstable_cache` — so the CLI and the server
 * actions share it.
 */
import { readAggregate } from "@discontent/cms/aggregates/readAggregate";
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { getContentItemDirectory } from "@discontent/cms/content/filesystem";
import type {
  AlongsideWrite,
  ContentTypeConfig,
} from "@discontent/cms/content/types";
import { termTreeAggregate } from "@discontent/cms/taxonomies/tree";
import { exists } from "fs-extra";
import {
  tagNameIndex,
  tagsForWrite,
  type NewTagTerm,
  type TagNameIndex,
  type TagsForWrite,
} from "recipe-website-common/controller/tagRefs";
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";
import type {
  TagTerm,
  TagTermEntryKey,
  TagTermIndexValue,
} from "recipe-website-common/controller/types";

export type { NewTagTerm, TagsForWrite };

/** The records' slugs, labels and aliases, from the term tree aggregate. */
export async function readTagNameIndex(
  contentDirectory: string,
): Promise<TagNameIndex> {
  const tree = await readAggregate({
    config: tagTermContentConfig,
    aggregateConfig: termTreeAggregate(),
    contentDirectory,
  });
  return tagNameIndex(tree);
}

/** `names` as the slugs a write stores, and the records it must create. */
export async function resolveTagsForWrite(
  contentDirectory: string,
  names: readonly string[],
): Promise<TagsForWrite> {
  return tagsForWrite(await readTagNameIndex(contentDirectory), names);
}

/** What a created record is announced as (the editor's cache hint). */
export type TermCreated = (
  slug: string,
  result: Awaited<ReturnType<typeof createContent>>,
) => void;

/** Records written by `createTermRecords`, and how to take them back. */
export interface CreatedTermRecords {
  /** Their paths, relative to the content directory, for the commit. */
  paths: string[];
  /** Delete them again (`commit: false`): a write that failed after them. */
  undo: () => Promise<void>;
}

/**
 * Each record in `newTerms` that has no directory yet, created with
 * `commit: false` inside the caller's lock. All or nothing: should one
 * create throw, the ones already made are deleted again before the error
 * goes on, so nothing is left in the working tree.
 */
export async function createTermRecords(
  contentDirectory: string,
  newTerms: readonly NewTagTerm[],
  {
    author,
    onCreated,
  }: {
    author?: { name: string; email: string };
    onCreated?: TermCreated;
  } = {},
): Promise<CreatedTermRecords> {
  const paths: string[] = [];
  const created: { slug: string; data: TagTerm }[] = [];
  const undo = async () => {
    for (const { slug, data } of created.splice(0).reverse()) {
      await deleteContent<TagTerm, TagTermIndexValue, TagTermEntryKey>({
        config: tagTermContentConfig,
        slug,
        indexKey: tagTermContentConfig.buildIndexKey(slug, data),
        contentDirectory,
        ...(author ? { author } : {}),
        commit: false,
      });
    }
  };
  try {
    for (const term of newTerms) {
      const directory = getContentItemDirectory(
        tagTermContentConfig as unknown as ContentTypeConfig,
        term.slug,
        contentDirectory,
      );
      if (await exists(directory)) continue;
      const data: TagTerm = {
        label: term.label,
        date: Date.now(),
        ...(term.parent ? { parent: term.parent } : {}),
        /* Made by a tag write: `term create` may still fill it in. */
        auto: true,
      };
      const result = await createContent<
        TagTerm,
        TagTermIndexValue,
        TagTermEntryKey
      >({
        config: tagTermContentConfig,
        slug: term.slug,
        data,
        contentDirectory,
        author,
        commit: false,
      });
      created.push({ slug: term.slug, data });
      paths.push(...(result.touchedPaths ?? []));
      onCreated?.(term.slug, result);
    }
  } catch (error) {
    await undo();
    throw error;
  }
  return { paths, undo };
}

/**
 * The engine's `alongside` hook for a write that stores tags: inside the
 * write's lock, before the item, `names` are resolved again — so a term made
 * or renamed since the caller resolved them is found, never duplicated or
 * left without a record — the item's `tags` set to those slugs, and the
 * records still missing created. Fatal and all or nothing
 * (`createTermRecords`); the engine calls `undo` if the item's write fails.
 */
export type TagsAlongside = <TData extends { tags?: string[] | null }>(
  contentDirectory: string,
  data: TData,
) => Promise<AlongsideWrite<TData>>;

export function tagsAlongside(
  names: readonly string[],
  options: {
    author?: { name: string; email: string };
    onCreated?: TermCreated;
  } = {},
): TagsAlongside {
  return async (contentDirectory, data) => {
    const fresh = await resolveTagsForWrite(contentDirectory, names);
    const records = await createTermRecords(
      contentDirectory,
      fresh.newTerms,
      options,
    );
    return {
      data: fresh.tags.length > 0 ? { ...data, tags: fresh.tags } : data,
      paths: records.paths,
      undo: records.undo,
    };
  };
}

/** A curation seat's tags, resolved, and the hook that creates their records. */
export interface SeatTags {
  /** `undefined` (not sent) and `null` (clear) pass through as they came. */
  tags: string[] | null | undefined;
  newTerms: NewTagTerm[];
  /** Re-resolves the names inside the write's lock; creates the records. */
  alongside?: TagsAlongside;
}

/**
 * For the curation seats (`curation/recipes.ts`, `curation/groups.ts`): the
 * slugs to store, and an `alongside` that creates the new records in the
 * write's commit — each announced through `ctx.onWrite`, so a running
 * editor's term pages and tree refresh as a `term_create` would.
 */
export async function seatTags(
  ctx: {
    contentDirectory: string;
    author?: { name: string; email: string };
    onWrite?: (event: {
      contentType: string;
      kind: "create";
      result: Awaited<ReturnType<typeof createContent>>;
      slug: string;
    }) => void;
  },
  tags: readonly string[] | null | undefined,
): Promise<SeatTags> {
  if (tags === null || tags === undefined) {
    return { tags: tags as null | undefined, newTerms: [] };
  }
  const resolved = await resolveTagsForWrite(ctx.contentDirectory, tags);
  if (resolved.tags.length === 0) {
    return { tags: resolved.tags, newTerms: [] };
  }
  const alongside = tagsAlongside(tags, {
    ...(ctx.author ? { author: ctx.author } : {}),
    onCreated: (slug, result) =>
      ctx.onWrite?.({
        contentType: tagTermContentConfig.contentType,
        kind: "create",
        result,
        slug,
      }),
  });
  return { tags: resolved.tags, newTerms: resolved.newTerms, alongside };
}
