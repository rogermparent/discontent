/**
 * A recipe's earlier versions, read from the content repository, and putting
 * one back: `/recipe/<slug>/history`.
 *
 * Every save is a commit, so the versions are the recipe's data file at each
 * commit that touched it, followed through its renames. Putting one back is a
 * save like any other: a new commit through the engine, over the version the
 * page was opened on and no other, so nothing after the old version is lost
 * and a change made meanwhile is never written over. An edit made by hand and
 * in no save yet is saved first.
 */
import { contentVersion } from "@discontent/cms/content/contentVersion";
import {
  getContentFilePath,
  getContentItemDirectory,
  getUploadFilePath,
  getUploadsBaseDirectory,
} from "@discontent/cms/content/filesystem";
import type {
  ContentTypeConfig,
  UploadSpec,
} from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { readAggregate } from "@discontent/cms/aggregates/readAggregate";
import {
  directoryIsGitRepo,
  runGit,
  runGitBytes,
} from "@discontent/cms/git/run";
import { commitContentChanges } from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { termTreeAggregate } from "@discontent/cms/taxonomies/tree";
import path from "node:path";
import { RECIPE_MERGE_FIELDS } from "recipe-website-common/components/Form/recipeMerge";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import {
  tagLabelMap,
  tagNameIndex,
  tagsForWrite,
} from "recipe-website-common/controller/tagRefs";
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";
import type {
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import {
  editValuesOfRecipe,
  fieldLines,
  sameEditValue,
  type EditField,
} from "recipe-website-common/util/editRequest";
import { normalizeRecipeText } from "recipe-website-common/util/recipeText";
import type { CurationContext } from "./curation/context";
import { NotFoundError, ValidationError } from "./curation/errors";
import { getRecipe } from "./curation/recipes";
import { seatTags } from "./tagWrite";

/** How many versions the page shows before "Show older versions". */
export const HISTORY_PAGE = 30;
/** And the most it ever reads. */
export const HISTORY_MAX = 300;

/** Files an old version may name: read only at a stored commit. */
const FILES = ["image", "video"] as const;
type FileField = (typeof FILES)[number];

/** The recipe as one commit left it. */
interface Version {
  commit: string;
  /** Epoch ms. */
  at: number;
  author: string;
  subject: string;
  /** Where the recipe lived then. */
  slug: string;
  recipe: Recipe;
  /** The stored picture's and video's blob, when the repository has it. */
  files: Partial<Record<FileField, string>>;
}

/** One part of the recipe that differs between two versions of it. */
export interface PartChange {
  key: string;
  label: string;
  before: string[];
  after: string[];
}

export interface HistoryRow {
  commit: string;
  at: number;
  /** Who saved it, when that isn't the reader. */
  by?: string;
  /** What made it, when it wasn't a plain save: "Added", "Tags read again". */
  how?: string;
  /** What this save changed; nothing for the oldest one. */
  changes: PartChange[];
  /** The recipe is this version now. */
  current: boolean;
}

export interface RecipeHistory {
  rows: HistoryRow[];
  more: boolean;
}

/* --- reading the repository ----------------------------------------------- */

const config = recipeContentConfig as unknown as ContentTypeConfig;

/** `target` as git names it: from the repository's top, with `/`. */
function inRepo(contentDirectory: string, target: string): string {
  return path.relative(contentDirectory, target).split(path.sep).join("/");
}

const dataFile = (contentDirectory: string, slug: string) =>
  inRepo(contentDirectory, getContentFilePath(config, slug, contentDirectory));

const uploadFile = (contentDirectory: string, slug: string, name: string) =>
  inRepo(
    contentDirectory,
    getUploadFilePath(config, slug, name, contentDirectory),
  );

/** All of a recipe's own files: its record's folder and its uploads'. */
const recipePaths = (contentDirectory: string, slug: string) => [
  getContentItemDirectory(config, slug, contentDirectory),
  getUploadsBaseDirectory(config, slug, contentDirectory),
];

/** The save of what someone changed without the editor. */
const OUTSIDE_CHANGES = "Changes made outside the editor";

/** Each `<commit>:<path>`'s text in turn, in one git; undefined when absent. */
async function readObjects(
  contentDirectory: string,
  names: readonly string[],
): Promise<(string | undefined)[]> {
  if (names.length === 0) return [];
  const out = await runGitBytes(contentDirectory, ["cat-file", "--batch"], {
    input: `${names.join("\n")}\n`,
  });
  const texts: (string | undefined)[] = [];
  let at = 0;
  while (texts.length < names.length) {
    const end = out.indexOf(10, at);
    if (end < 0) break;
    const size = / blob (\d+)$/.exec(out.toString("utf8", at, end))?.[1];
    at = end + 1;
    if (size === undefined) {
      texts.push(undefined);
      continue;
    }
    texts.push(out.toString("utf8", at, at + Number(size)));
    at += Number(size) + 1;
  }
  return texts;
}

/** Each name's blob id, or undefined when that commit has no such file. */
async function blobIds(
  contentDirectory: string,
  names: readonly string[],
): Promise<(string | undefined)[]> {
  if (names.length === 0) return [];
  const out = await runGit(contentDirectory, ["cat-file", "--batch-check"], {
    input: `${names.join("\n")}\n`,
  });
  return out
    .split("\n")
    .slice(0, names.length)
    .map((line) => /^([0-9a-f]{40,64}) blob \d+$/.exec(line)?.[1]);
}

function parsed(text: string | undefined): Recipe | undefined {
  if (text === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Recipe)
      : undefined;
  } catch {
    /* A half-merged file, committed as it was: no version to put back. */
    return undefined;
  }
}

/** The commits from `from` back that touched the recipe at `slug`. */
async function commitsAt(
  contentDirectory: string,
  slug: string,
  from: string,
  limit: number,
): Promise<Omit<Version, "slug" | "recipe" | "files">[]> {
  const out = await runGit(contentDirectory, [
    "log",
    "--topo-order",
    `--max-count=${limit}`,
    "--format=%H%x00%at%x00%an%x00%s",
    from,
    "--",
    dataFile(contentDirectory, slug),
    inRepo(
      contentDirectory,
      getUploadsBaseDirectory(config, slug, contentDirectory),
    ),
  ]);
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [commit, at, author, subject] = line.split("\0");
      return { commit, at: Number(at) * 1000, author, subject };
    });
}

/** The slug `commit` renamed the recipe from, when that is how it began. */
async function renamedFrom(
  contentDirectory: string,
  { commit, slug, recipe }: Version,
): Promise<string | undefined> {
  /* A rename writes down the slug it left. */
  for (const former of [...(recipe.formerSlugs ?? [])].reverse()) {
    if (former === slug) continue;
    let file: string;
    try {
      file = dataFile(contentDirectory, former);
    } catch {
      continue;
    }
    const [before, after] = await blobIds(contentDirectory, [
      `${commit}^:${file}`,
      `${commit}:${file}`,
    ]);
    if (before && !after) return former;
  }
  /* One from before it did: git sees the file move. */
  const moved = await runGit(contentDirectory, [
    "diff-tree",
    "-r",
    "-M",
    "-z",
    "--diff-filter=R",
    "--name-status",
    "--no-commit-id",
    commit,
    "--",
    config.dataDirectory,
  ]);
  const parts = moved.split("\0");
  for (let i = 0; i + 2 < parts.length; i += 3) {
    if (parts[i + 2] !== dataFile(contentDirectory, slug)) continue;
    const from = path.posix.basename(path.posix.dirname(parts[i + 1]));
    return from === slug ? undefined : from;
  }
  return undefined;
}

/** An import or a form saved over the recipe: the older one still counts. */
const OVERWRITTEN = /^Delete recipe before overwrite: /;

/**
 * The recipe's versions, newest first, back to when it was made: through its
 * renames and its overwrites, and never into another recipe that had the
 * address before it.
 */
async function readVersions(
  contentDirectory: string,
  slug: string,
  limit: number,
): Promise<Version[]> {
  if (!(await directoryIsGitRepo(contentDirectory))) return [];
  try {
    await runGit(contentDirectory, ["rev-parse", "--verify", "-q", "HEAD"]);
  } catch {
    /* A repository with no commits yet. */
    return [];
  }
  const versions: Version[] = [];
  let at: string | undefined = slug;
  let from = "HEAD";
  while (at !== undefined && versions.length < limit) {
    const here: string = at;
    at = undefined;
    const commits = await commitsAt(
      contentDirectory,
      here,
      from,
      limit - versions.length,
    );
    const texts = await readObjects(
      contentDirectory,
      commits.map(
        ({ commit }) => `${commit}:${dataFile(contentDirectory, here)}`,
      ),
    );
    for (let i = 0; i < commits.length; i += 1) {
      if (texts[i] === undefined) {
        /* Gone at this commit: made again after it, or moved in. */
        if (OVERWRITTEN.test(commits[i].subject)) continue;
        break;
      }
      const recipe = parsed(texts[i]);
      if (!recipe) continue;
      const version = { ...commits[i], slug: here, recipe, files: {} };
      versions.push(version);
      const first = i + 1 === commits.length || texts[i + 1] === undefined;
      const former = first
        ? await renamedFrom(contentDirectory, version)
        : undefined;
      if (former) {
        at = former;
        from = `${version.commit}^`;
        break;
      }
    }
  }
  await findFiles(contentDirectory, versions);
  return versions;
}

const isStoredFile = (name: unknown): name is string =>
  typeof name === "string" && name !== "" && !/^https?:\/\//i.test(name);

/** Which blob each version's picture and video is. */
async function findFiles(
  contentDirectory: string,
  versions: readonly Version[],
): Promise<void> {
  const asked: { version: Version; field: FileField; name: string }[] = [];
  for (const version of versions) {
    for (const field of FILES) {
      const file = version.recipe[field];
      if (!isStoredFile(file) || /[\n\0]/.test(file)) continue;
      asked.push({
        version,
        field,
        name: `${version.commit}:${uploadFile(contentDirectory, version.slug, file)}`,
      });
    }
  }
  const ids = await blobIds(
    contentDirectory,
    asked.map(({ name }) => name),
  );
  asked.forEach(({ version, field }, index) => {
    if (ids[index]) version.files[field] = ids[index];
  });
}

/** git-annex keeps a big file elsewhere and this in its place. */
const ANNEX_POINTER = "/annex/objects/";

/** A stored file's bytes, or undefined when the repository only points at it. */
async function readBlob(
  contentDirectory: string,
  id: string | undefined,
): Promise<Buffer | undefined> {
  if (!id) return undefined;
  const bytes = await runGitBytes(contentDirectory, ["cat-file", "blob", id]);
  return bytes.toString("latin1", 0, ANNEX_POINTER.length) === ANNEX_POINTER
    ? undefined
    : bytes;
}

/* --- what differs --------------------------------------------------------- */

/** What a comparison reads beside the two recipes. */
type State = Pick<Version, "recipe" | "files">;

interface Part {
  key: string;
  label: string;
  /** Say the same: nothing to show or to put back. */
  same(a: State, b: State): boolean;
  lines(state: State): string[];
  /** The recipe's keys it puts back; the tags and the files have more to do. */
  keys: readonly string[];
}

interface Tags {
  slugs(recipe: Recipe): string[];
  label(slug: string): string;
}

/** Tags as today's terms: a version from before slugs names them its own way. */
async function readTags(contentDirectory: string): Promise<Tags> {
  const tree = await readAggregate({
    config: tagTermContentConfig,
    aggregateConfig: termTreeAggregate(),
    contentDirectory,
  });
  const index = tagNameIndex(tree);
  const labels = tagLabelMap(tree);
  return {
    slugs: (recipe) =>
      Array.isArray(recipe.tags) ? tagsForWrite(index, recipe.tags).tags : [],
    label: (slug) => labels[slug] ?? slug,
  };
}

const wholePart = (
  key: string,
  label: string,
  keys: readonly string[],
  lines: (recipe: Recipe) => string[],
): Part => ({
  key,
  label,
  keys,
  same: (a, b) =>
    keys.every((name) => sameEditValue(a.recipe[name], b.recipe[name])),
  lines: ({ recipe }) => lines(recipe),
});

const filePart = (key: FileField, label: string): Part => ({
  key,
  label,
  keys: [key],
  same: (a, b) =>
    sameEditValue(a.recipe[key], b.recipe[key]) &&
    a.files[key] === b.files[key],
  lines: ({ recipe }) => (recipe[key] ? [recipe[key]] : []),
});

/** What the page's label and its video came from: they go with the source. */
function sourceLines(recipe: Recipe): string[] {
  return [
    ...fieldLines("source", editValuesOfRecipe(recipe).source),
    ...(recipe.nutrition ? ["with its page's nutrition label"] : []),
    ...(recipe.pageVideo ? ["its page has a video"] : []),
  ];
}

/** Never put back: where it lives, and what the engine keeps itself. */
const KEPT = ["slug", "formerSlugs"];

function partsOf(tags: Tags): Part[] {
  const fields = RECIPE_MERGE_FIELDS.filter(({ key }) => key !== "slug").map(
    (field): Part => {
      const key: string = field.key;
      if (key === "tags") {
        return {
          key,
          label: field.label,
          keys: [key],
          same: (a, b) =>
            sameEditValue(
              tags.slugs(a.recipe).sort(),
              tags.slugs(b.recipe).sort(),
            ),
          lines: ({ recipe }) => tags.slugs(recipe).map(tags.label),
        };
      }
      if (key === "source") {
        return wholePart(
          key,
          field.label,
          ["source", "nutrition", "pageVideo"],
          sourceLines,
        );
      }
      return wholePart(key, field.label, [key], (recipe) =>
        field.lines(
          key in editValuesOfRecipe({})
            ? editValuesOfRecipe(recipe)[key as EditField]
            : recipe[key],
        ),
      );
    },
  );
  const parts = [
    ...fields,
    filePart("image", "Photo"),
    filePart("video", "Video"),
  ];
  const known = new Set([...KEPT, ...parts.flatMap((part) => part.keys)]);
  const others = (recipe: Recipe) =>
    Object.fromEntries(
      Object.entries(recipe).filter(([key]) => !known.has(key)),
    );
  return [
    ...parts,
    {
      key: "other",
      label: "Other details",
      keys: [],
      same: (a, b) => sameEditValue(others(a.recipe), others(b.recipe)),
      lines: ({ recipe }) =>
        Object.entries(others(recipe)).map(
          ([key, value]) => `${key}: ${JSON.stringify(value)}`,
        ),
    },
  ];
}

function changesBetween(
  parts: readonly Part[],
  before: State,
  after: State,
): PartChange[] {
  return parts
    .filter((part) => !part.same(before, after))
    .map((part) => ({
      key: part.key,
      label: part.label,
      before: part.lines(before),
      after: part.lines(after),
    }));
}

/* --- the page's list ------------------------------------------------------- */

/** A commit's subject for a person; nothing for a plain save. */
export function howSaved(subject: string): string | undefined {
  const match = /^([^:]+): [a-z0-9][a-z0-9-]*(?: \((.+)\))?$/.exec(subject);
  if (!match) return subject;
  const [, act, note] = match;
  switch (act) {
    case "Update recipe":
      return note;
    case "Add new recipe":
    case "Create recipe":
      return note ? `Added (${note})` : "Added";
    case "Put back recipe":
      return "Put back an earlier version";
    case "Update recipe image":
      return "Photo changed";
    case "Re-read tags":
      return "Tags read again";
    case "Add page nutrition label":
      return "Nutrition label added";
    default:
      return subject;
  }
}

/** The recipe as it is on disk now, with its files' blobs as last committed. */
async function readNow(
  ctx: CurationContext,
  slug: string,
): Promise<State & { recipe: Recipe }> {
  const { recipe } = await getRecipe(ctx, slug);
  const now: Version = {
    commit: "HEAD",
    at: 0,
    author: "",
    subject: "",
    slug,
    recipe,
    files: {},
  };
  if (await directoryIsGitRepo(ctx.contentDirectory)) {
    await findFiles(ctx.contentDirectory, [now]);
  }
  return now;
}

/** Whether the recipe has a history to show: the edit page's link. */
export async function hasRecipeHistory(
  ctx: CurationContext,
  slug: string,
): Promise<boolean> {
  const { contentDirectory } = ctx;
  if (!(await directoryIsGitRepo(contentDirectory))) return false;
  return commitsAt(contentDirectory, slug, "HEAD", 1).then(
    (commits) => commits.length > 0,
    () => false,
  );
}

/**
 * What each save changed, newest first. A commit that changed nothing a
 * person would see (a file written again the same) is left out.
 */
export async function readRecipeHistory(
  ctx: CurationContext,
  slug: string,
  { all = false }: { all?: boolean } = {},
): Promise<RecipeHistory> {
  const now = await readNow(ctx, slug);
  const [versions, tags] = await Promise.all([
    readVersions(ctx.contentDirectory, slug, HISTORY_MAX),
    readTags(ctx.contentDirectory),
  ]);
  const parts = partsOf(tags);
  const rows: HistoryRow[] = [];
  let currentFound = false;
  for (let i = 0; i < versions.length; i += 1) {
    const version = versions[i];
    const older = versions.at(i + 1);
    const changes = older ? changesBetween(parts, older, version) : [];
    if (older && older.slug !== version.slug) {
      changes.push({
        key: "slug",
        label: "Address",
        before: [`/recipe/${older.slug}`],
        after: [`/recipe/${version.slug}`],
      });
    }
    if (older && changes.length === 0) continue;
    if (!all && rows.length === HISTORY_PAGE) return { rows, more: true };
    const current: boolean =
      !currentFound && changesBetween(parts, version, now).length === 0;
    currentFound ||= current;
    const how = howSaved(version.subject);
    rows.push({
      commit: version.commit,
      at: version.at,
      ...(version.author !== ctx.author?.name ? { by: version.author } : {}),
      ...(how ? { how } : {}),
      changes,
      current,
    });
  }
  return { rows, more: false };
}

/* --- one version, and putting it back -------------------------------------- */

const COMMIT = /^[0-9a-f]{40,64}$/;

/** The version `commit` left, which must be one of this recipe's own. */
async function requireVersion(
  ctx: CurationContext,
  slug: string,
  commit: string,
): Promise<Version> {
  const version = COMMIT.test(commit)
    ? (await readVersions(ctx.contentDirectory, slug, HISTORY_MAX)).find(
        (one) => one.commit === commit,
      )
    : undefined;
  if (!version) {
    throw new NotFoundError(`"${slug}" has no such earlier version`, slug);
  }
  return version;
}

export interface VersionPart extends PartChange {
  /** Why this part can't be put back, when it can't. */
  unavailable?: string;
}

export interface RecipeVersion {
  commit: string;
  at: number;
  /** What it was called then. */
  name: string;
  /** What differs: as the recipe is now, and as it was. */
  parts: VersionPart[];
  /** The photo now and then, by file name, when they differ. */
  photos?: { now?: string; then: boolean };
  /** The version of the recipe the parts were compared with (`expectVersion`). */
  base: string;
}

const NOT_KEPT =
  "This file isn't kept in the history here, so it can't be put back.";

export async function readRecipeVersion(
  ctx: CurationContext,
  slug: string,
  commit: string,
): Promise<RecipeVersion> {
  const { contentDirectory } = ctx;
  const now = await readNow(ctx, slug);
  const [then, tags] = await Promise.all([
    requireVersion(ctx, slug, commit),
    readTags(contentDirectory),
  ]);
  const parts: VersionPart[] = changesBetween(partsOf(tags), now, then);
  const held: Partial<Record<FileField, boolean>> = {};
  for (const field of FILES) {
    const part = parts.find(({ key }) => key === field);
    if (!part || !isStoredFile(then.recipe[field])) continue;
    held[field] = Boolean(await readBlob(contentDirectory, then.files[field]));
    if (!held[field]) part.unavailable = NOT_KEPT;
  }
  return {
    commit: then.commit,
    at: then.at,
    name: then.recipe.name,
    parts,
    ...(parts.some(({ key }) => key === "image")
      ? {
          photos: {
            ...(now.recipe.image ? { now: now.recipe.image } : {}),
            then: Boolean(held.image),
          },
        }
      : {}),
    base: contentVersion(now.recipe),
  };
}

/** A version's photo, for the page to show beside today's. */
export async function readVersionPhoto(
  ctx: CurationContext,
  slug: string,
  commit: string,
): Promise<{ name: string; bytes: Buffer }> {
  const version = await requireVersion(ctx, slug, commit);
  const bytes = await readBlob(ctx.contentDirectory, version.files.image);
  if (!bytes || !version.recipe.image) {
    throw new NotFoundError(`No photo kept for that version`, slug);
  }
  return { name: version.recipe.image, bytes };
}

/** `field`'s file as `then` had it, for a write over `current`. */
function fileUpload(
  field: FileField,
  then: Recipe,
  current: Recipe,
  bytes: Buffer | undefined,
): UploadSpec {
  const name = then[field];
  const existing = current[field];
  const existingFile = isStoredFile(existing) ? existing : undefined;
  return isStoredFile(name) && bytes
    ? { file: new File([new Uint8Array(bytes)], name), existingFile }
    : { clearFile: true, existingFile };
}

/**
 * Put `parts` of the version `commit` left back, as a new save over `base`,
 * the version the page compared it with. Any other change since then refuses
 * the write (the engine's `ContentChangedError`, or `ContentGoneError`).
 */
export async function putBackRecipe(
  ctx: CurationContext,
  slug: string,
  {
    commit,
    parts: picked,
    base,
  }: { commit: string; parts: readonly string[]; base: string },
): Promise<{ labels: string[] }> {
  const { contentDirectory } = ctx;
  const then = await requireVersion(ctx, slug, commit);
  const every = partsOf(await readTags(contentDirectory));
  const parts = every.filter(({ key }) => picked.includes(key));
  if (parts.length === 0) throw new ValidationError("Pick what to put back.");

  /* The files before the lock: the write waits for nothing but itself. */
  const files = new Map<FileField, Buffer | undefined>();
  for (const field of FILES) {
    if (!parts.some(({ key }) => key === field)) continue;
    const bytes = await readBlob(contentDirectory, then.files[field]);
    if (isStoredFile(then.recipe[field]) && !bytes) {
      throw new ValidationError(NOT_KEPT);
    }
    files.set(field, bytes);
  }

  return withWriteLock(
    contentDirectory,
    `put back recipe ${slug}`,
    async () => {
      const { recipe: current } = await getRecipe(ctx, slug);
      /* What was changed by hand since the last save is in no version yet.
       * Over any other version than `base` the write below is refused. */
      if (contentVersion(current) === base) {
        await commitContentChanges(
          OUTSIDE_CHANGES,
          ctx.author,
          recipePaths(contentDirectory, slug),
          contentDirectory,
        );
      }
      const data: Recipe = { ...current };
      const known = new Set([...KEPT, ...every.flatMap(({ keys }) => keys)]);
      const take = (key: string) => {
        if (then.recipe[key] === undefined) delete data[key];
        else data[key] = then.recipe[key];
      };
      for (const part of parts) {
        if (part.key === "other") {
          for (const key of new Set([
            ...Object.keys(current),
            ...Object.keys(then.recipe),
          ])) {
            if (!known.has(key)) take(key);
          }
        } else part.keys.forEach(take);
      }
      if (data.video) delete data.pageVideo;
      /* A recipe always has one; the oldest files may not say. */
      data.date ??= current.date;

      const tags = parts.some(({ key }) => key === "tags")
        ? await seatTags(ctx, then.recipe.tags ?? [])
        : undefined;
      if (tags) {
        if (tags.tags?.length) data.tags = tags.tags;
        else delete data.tags;
      }
      const uploads = Object.fromEntries(
        [...files].map(([field, bytes]) => [
          field,
          fileUpload(field, then.recipe, current, bytes),
        ]),
      );

      const labels = parts.map(({ label }) => label.toLowerCase());
      const result = await updateContent<
        Recipe,
        RecipeEntryValue,
        RecipeEntryKey
      >({
        config: recipeContentConfig,
        slug,
        currentSlug: slug,
        currentIndexKey: [current.date, slug],
        data: normalizeRecipeText(data),
        uploads,
        contentDirectory,
        author: ctx.author,
        expectVersion: base,
        commitMessage: `Put back recipe: ${slug} (${labels.join(", ")} from ${commit.slice(0, 7)})`,
        ...(tags?.alongside ? { alongside: tags.alongside } : {}),
      });
      ctx.onWrite?.({
        contentType: recipeContentConfig.contentType,
        kind: "update",
        result,
        slug,
      });
      return { labels };
    },
  );
}
