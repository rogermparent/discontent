/**
 * What the command line and the MCP server can do with resumes.
 *
 * Every function takes the content directory as an argument, so nothing here
 * can fall back to the one in the environment and write somewhere else. The
 * writes go through the engine's own create and update, as the app's forms
 * do: same lock, same index, same commit.
 *
 * Two things are left out on purpose:
 *
 * - **Deleting.** It stays a button in the app.
 * - **Contact details.** A phone number, an email or a street address can be
 *   written but is never read back: `readable` answers which are filled in.
 *   Whoever asks for a resume here is usually a model somewhere else, and it
 *   can tailor one without them.
 */
import { contentVersion } from "@discontent/cms/content/contentVersion";
import { createContent } from "@discontent/cms/content/createContent";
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
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { contentGit } from "@discontent/cms/git/client";
import { directoryIsGitRepo } from "@discontent/cms/git/commit";
import { proposeSlug } from "@discontent/cms/util/proposeSlug";
import { exists, readdir } from "fs-extra";
import { resumeContentConfig } from "../resumeContentConfig";
import type { Resume, ResumeEntryKey, ResumeEntryValue } from "../types";
import { ResumeError } from "./errors";
import {
  CONTACT_FIELDS,
  RESUME_FIELDS,
  ResumeCopySchema,
  ResumeInputSchema,
  ResumePatchSchema,
  SlugSchema,
} from "./schema";

export interface CurationContext {
  /** Absolute. Every engine call below is given it. */
  contentDirectory: string;
  /** Who the commit says wrote the change; git's own identity without it. */
  author?: { name: string; email: string };
}

export interface ResumeRow {
  slug: string;
  company: string;
  job: string;
  date: number;
}

export interface ReadableResume {
  slug: string;
  /** Send it back as `expectVersion` to refuse a write over someone's edit. */
  version: string;
  date: number;
  resume: Partial<Resume>;
  /** Filled in, and not shown. */
  withheld: string[];
}

export interface ResumeWritten extends ResumeRow {
  version: string;
  /** The page's path in the app. */
  path: string;
}

const isFilled = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  value !== "" &&
  !(Array.isArray(value) && value.length === 0);

/** Whether a read may show this field: known, and not a contact detail. */
const isShown = (field: string) =>
  (RESUME_FIELDS as string[]).includes(field) &&
  !(CONTACT_FIELDS as readonly string[]).includes(field);

/**
 * The version a caller sees, of the fields a caller sees. One made from the
 * whole record would give the rest away: with everything else in the hash
 * known, a phone number is only as many guesses as it has digits. A change to
 * a withheld field alone is no conflict anyway, since an update keeps it.
 */
const shownVersion = (stored: Resume) =>
  contentVersion(
    Object.fromEntries(
      Object.entries(stored).filter(
        ([field]) => field === "date" || isShown(field),
      ),
    ),
  );

/**
 * The resume without its contact details, and without any field this version
 * of the tools doesn't know: a field added later is withheld until
 * `schema.ts` says what it is.
 */
export function readable(slug: string, stored: Resume): ReadableResume {
  const resume: Record<string, unknown> = {};
  const withheld: string[] = [];
  for (const [field, value] of Object.entries(stored)) {
    if (field === "date" || !isFilled(value)) continue;
    if (isShown(field)) {
      resume[field] = value;
    } else {
      withheld.push(field);
    }
  }
  return {
    slug,
    version: shownVersion(stored),
    date: stored.date,
    resume: resume as Partial<Resume>,
    withheld,
  };
}

function written(slug: string, data: Resume): ResumeWritten {
  return {
    slug,
    company: data.company,
    job: data.job,
    date: data.date,
    version: shownVersion(data),
    path: `/resume/${slug}`,
  };
}

async function readStored(ctx: CurationContext, slug: string): Promise<Resume> {
  const stored = await readContentFileOrNull<
    Resume,
    ResumeEntryValue,
    ResumeEntryKey
  >({
    config: resumeContentConfig,
    slug: SlugSchema.parse(slug),
    contentDirectory: ctx.contentDirectory,
  });
  if (!stored) {
    throw new ResumeError("not_found", `There is no resume at "${slug}".`, {
      slug,
    });
  }
  return stored;
}

/**
 * The engine writes the files and then commits. A repository with no name and
 * email refuses the commit, which would leave the change on disk and out of
 * the history, so it is asked first.
 */
async function assertCanCommit({ contentDirectory }: CurationContext) {
  if (!(await directoryIsGitRepo(contentDirectory))) return;
  if (process.env.GIT_COMMITTER_EMAIL) return;
  const email = await contentGit({ baseDir: contentDirectory })
    .getConfig("user.email")
    .then(({ value }) => value)
    .catch(() => null);
  if (!email) {
    throw new ResumeError(
      "no_git_identity",
      "Nothing was saved: the content folder is a git repository with no user.name and user.email set, so the change couldn't be committed.",
    );
  }
}

/** A slug made from what was asked for, or a refusal that says so. */
function slugFrom(text: string): string {
  const slug = proposeSlug(text);
  if (!slug) {
    throw new ResumeError(
      "validation",
      `Nothing was saved: "${text}" doesn't make a usable address. Give a slug with letters or digits.`,
    );
  }
  return slug;
}

export async function listResumes(
  ctx: CurationContext,
  { limit = 100, offset = 0 }: { limit?: number; offset?: number } = {},
): Promise<{
  resumes: ResumeRow[];
  total: number;
  more: boolean;
  note?: string;
}> {
  const { entries, total, more } = await readContentIndex<
    ResumeEntryValue,
    ResumeEntryKey,
    ResumeRow
  >({
    config: resumeContentConfig,
    contentDirectory: ctx.contentDirectory,
    limit,
    offset,
    reverse: true,
    map: ({ key: [date, slug], value: { company, job } }) => ({
      slug,
      company,
      job,
      date,
    }),
  });
  const found = { resumes: entries, total, more };
  if (total > 0) return found;
  /* A folder brought here by git has files and no list: "none" would be
   * wrong, and a read doesn't build one. */
  const files = await readdir(
    getDataDirectory(
      resumeContentConfig as unknown as ContentTypeConfig,
      ctx.contentDirectory,
    ),
  ).catch(() => []);
  if (files.length === 0) return found;
  return {
    ...found,
    note: "There are resumes in the folder and no list of them yet. Reindex, then list again.",
  };
}

export async function getResume(
  ctx: CurationContext,
  slug: string,
): Promise<ReadableResume> {
  return readable(slug, await readStored(ctx, slug));
}

async function create(
  ctx: CurationContext,
  data: Resume,
  givenSlug: string | undefined,
): Promise<ResumeWritten> {
  const slug = slugFrom(
    givenSlug?.trim() || resumeContentConfig.createDefaultSlug!(data),
  );
  await assertCanCommit(ctx);
  await createContent({
    config: resumeContentConfig,
    slug,
    data,
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage: `Add new resume: ${slug}`,
  });
  return written(slug, data);
}

export async function createResume(
  ctx: CurationContext,
  input: unknown,
  { slug }: { slug?: string } = {},
): Promise<ResumeWritten> {
  const fields = ResumeInputSchema.parse(input);
  return create(ctx, { ...fields, date: Date.now() }, slug);
}

/** `patch` over `base`: a field given replaces it, null takes it away. */
function merge(base: Resume, patch: Record<string, unknown>): Resume {
  const merged: Record<string, unknown> = { ...base };
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) delete merged[field];
    else merged[field] = value;
  }
  return merged as unknown as Resume;
}

/**
 * A new resume from an old one, with its own company and job. Only the fields
 * a resume is made of come along, contact details among them; anything else
 * kept on the old one is about that one.
 */
export async function copyResume(
  ctx: CurationContext,
  from: string,
  changes: unknown,
  { slug }: { slug?: string } = {},
): Promise<ResumeWritten> {
  const patch = ResumeCopySchema.parse(changes);
  const stored = await readStored(ctx, from);
  const base = Object.fromEntries(
    RESUME_FIELDS.filter((field) => stored[field] !== undefined).map(
      (field) => [field, stored[field]],
    ),
  ) as unknown as Resume;
  return create(ctx, { ...merge(base, patch), date: Date.now() }, slug);
}

/**
 * Change the fields given and leave the rest, a field this file doesn't know
 * included. The slug stays unless `newSlug` is another one.
 */
export async function updateResume(
  ctx: CurationContext,
  slug: string,
  changes: unknown,
  { newSlug, expectVersion }: { newSlug?: string; expectVersion?: string } = {},
): Promise<ResumeWritten> {
  const patch = ResumePatchSchema.parse(changes);
  const stored = await readStored(ctx, slug);
  if (expectVersion !== undefined && expectVersion !== shownVersion(stored)) {
    throw new ContentChangedError(slug, shownVersion(stored), stored);
  }
  /* The stored slug as it is, even one the generator wouldn't make: the app's
   * form takes a typed address verbatim. */
  const asked = newSlug?.trim();
  const target = asked && asked !== slug ? slugFrom(asked) : slug;
  if (Object.keys(patch).length === 0 && target === slug) {
    throw new ResumeError("validation", "There is nothing to change.");
  }
  if (
    target !== slug &&
    (await exists(
      getContentItemDirectory(
        resumeContentConfig as unknown as ContentTypeConfig,
        target,
        ctx.contentDirectory,
      ),
    ))
  ) {
    throw new SlugConflictError(target);
  }
  const data = merge(stored, patch);
  await assertCanCommit(ctx);
  await updateContent({
    config: resumeContentConfig,
    slug: target,
    currentSlug: slug,
    currentIndexKey: [stored.date, slug],
    data,
    /* Always, not only when asked: what was merged into is what was read. */
    expectVersion: contentVersion(stored),
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage: `Update resume: ${target}`,
  });
  return written(target, data);
}

/** Read the list again from the files, after they were changed by hand. */
export async function reindexResumes(
  ctx: CurationContext,
): Promise<{ total: number }> {
  await rebuildIndex({
    config: resumeContentConfig,
    contentDirectory: ctx.contentDirectory,
  });
  const { total } = await listResumes(ctx, { limit: 1 });
  return { total };
}
