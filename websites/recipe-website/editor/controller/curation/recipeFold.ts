/**
 * Fold one recipe into another: two copies of a dish become one, and
 * everything that named the copy names the one that stays.
 *
 * Always a person's press, one pair at a time, after `previewFold` has shown
 * what the kept recipe takes over, what goes, and what follows. No tool of
 * the curator's or the agents' calls it.
 *
 * **One commit.** The engine's `foldContent` does what a rename does to every
 * link (`recipeContentConfig.referencedBy`, and `followRecipeRename` for the
 * shopping lists and the cooked log) and keeps the copy's address as a former
 * slug, so old links, printed codes and saved bookmarks still land. Then, in
 * the same batch, the doubles a fold can make: a collection that held both, a
 * tag that pinned both, a homepage that featured both.
 *
 * **Undo** (`undoFold`) is not `git revert`, which refuses as a whole when
 * any one file has moved on. A shopping line ticked off since would then
 * keep two recipes folded for good. Instead each file the fold touched is
 * looked at by itself: put back when nothing has changed it since, and
 * otherwise only the fold taken out of it (`takeBack.ts`), with whatever
 * can't be told apart left as it is and named. The copy itself always comes
 * back, whole.
 */
import { openAsBlob } from "node:fs";
import {
  lstat,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import {
  getUploadFilePath,
  isContentSlug,
} from "@discontent/cms/content/filesystem";
import { foldContent } from "@discontent/cms/content/foldContent";
import {
  FORMER_SLUGS_FIELD,
  formerSlugsOf,
} from "@discontent/cms/content/formerSlugs";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import type {
  ContentTypeConfig,
  UploadSpec,
} from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import {
  assertNoMergeInProgress,
  commitContentChanges,
  directoryIsGitRepo,
} from "@discontent/cms/git/commit";
import { runGit, runGitBytes } from "@discontent/cms/git/run";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { featuredRecipeContentConfig } from "recipe-website-common/controller/featuredRecipeContentConfig";
import { recipeText } from "recipe-website-common/controller/data/readRecipeTexts";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";
import type {
  FeaturedRecipe,
  Group,
  GroupEntryKey,
  GroupEntryValue,
  GroupItem,
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
  TagTerm,
  TagTermEntryKey,
  TagTermIndexValue,
} from "recipe-website-common/controller/types";
import { stripMarkup } from "recipe-website-common/util/ingredientNames";
import { itemVariationView } from "recipe-website-common/util/itemVariation";
import { readVariations } from "recipe-website-common/util/readChoices";
import { rewriteRecipeLinksDeep } from "recipe-website-common/util/recipeLinkRewrite";
import {
  ingredientOverlap,
  ingredientParts,
  linesOnlyIn,
  SAME_FOODS,
  type IngredientOverlap,
} from "recipe-website-common/util/recipeTwins";
import { yieldReading } from "recipe-website-common/util/servings";
import { relinkedOf, type Relinked } from "../renameFollow";
import { withBatchCommit } from "./batch";
import { batchOptions, collectBatch, type CurationContext } from "./context";
import { readCookedLog } from "./cooked";
import { NotARepoError, NotFoundError, ValidationError } from "./errors";
import { unfeature } from "./featured";
import {
  applyTakes,
  offerTakes,
  type Take,
  type TakeKey,
} from "./recipeFoldTakes";
import { keptNow, placeNow, withNameNow } from "./recipeFoldPlaces";
import { followRecipeRename } from "./recipeRenamed";
import { readRecords } from "./recipeTwins";
import { reindex } from "./reindex";
import { readShoppingItems, readShoppingListRecords } from "./shopping";
import { takeBack } from "./takeBack";

/* --- the preview --------------------------------------------------------- */

export interface FoldSide {
  slug: string;
  name: string;
  image?: string;
  makes?: string;
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
  source?: { name?: string; url: string };
  /** The steps as plain words, in reading order. */
  steps: string[];
  notes: number;
  /** Ingredient lines the other doesn't have, as written. */
  only: string[];
}

export interface FoldPreview {
  keep: FoldSide;
  folded: FoldSide;
  overlap: IngredientOverlap;
  takes: Take[];
  /** What names the folded recipe now, and will name the kept one. */
  follows: {
    plans: { slug: string; name: string }[];
    recipes: { slug: string; name: string }[];
    tags: { slug: string; name: string }[];
    featured: number;
    shoppingItems: number;
    made: number;
  };
  /** Worth knowing before the press: a plan that will cook another amount. */
  notes: string[];
  /** Why these two can't be folded; the page then has no button. */
  blocked?: string;
  /** Both records as they were read: the press is refused over any other. */
  version: string;
}

async function requireRecipe(
  { contentDirectory }: Pick<CurationContext, "contentDirectory">,
  slug: string,
): Promise<Recipe> {
  const recipe = isContentSlug(slug)
    ? await readContentFileOrNull<Recipe, RecipeEntryValue, RecipeEntryKey>({
        config: recipeContentConfig,
        slug,
        contentDirectory,
      })
    : null;
  if (!recipe) throw new NotFoundError(`No recipe at slug "${slug}"`, slug);
  return recipe;
}

function versionOf(keep: Recipe, folded: Recipe): string {
  return `${contentVersion(keep)}.${contentVersion(folded)}`;
}

function isAlike(overlap: IngredientOverlap): boolean {
  return Math.max(overlap.foods, overlap.lines) >= SAME_FOODS;
}

/** Why the two can't become one, or nothing. */
function refusal(
  keep: { slug: string; recipe: Recipe },
  folded: { slug: string; recipe: Recipe },
): string | undefined {
  if (keep.slug === folded.slug) return "Those are one recipe already.";
  const [part, whole] = ingredientParts(keep.recipe).has(folded.slug)
    ? [folded.recipe, keep.recipe]
    : ingredientParts(folded.recipe).has(keep.slug)
      ? [keep.recipe, folded.recipe]
      : [];
  return part && whole
    ? `${part.name} is an ingredient of ${whole.name}, so they stay two recipes.`
    : undefined;
}

function sideOf(slug: string, recipe: Recipe, other: Recipe): FoldSide {
  return {
    slug,
    name: recipe.name || slug,
    ...(recipe.image ? { image: recipe.image } : {}),
    ...(recipe.recipeYield ? { makes: stripMarkup(recipe.recipeYield) } : {}),
    ...(recipe.prepTime ? { prepTime: recipe.prepTime } : {}),
    ...(recipe.cookTime ? { cookTime: recipe.cookTime } : {}),
    ...(recipe.totalTime ? { totalTime: recipe.totalTime } : {}),
    ...(recipe.source?.url
      ? {
          source: {
            url: recipe.source.url,
            ...(recipe.source.name ? { name: recipe.source.name } : {}),
          },
        }
      : {}),
    steps: recipeText(recipe).steps,
    notes: recipe.notes?.length ?? 0,
    only: linesOnlyIn(recipe.ingredients, other.ingredients).map(stripMarkup),
  };
}

/** Whether a record links to `/recipe/<slug>` anywhere. */
function linksTo(record: unknown, slug: string): boolean {
  /* A copy, since the rewriter writes in place; the target is never kept. */
  return rewriteRecipeLinksDeep(structuredClone(record), slug, `${slug}-x`) > 0;
}

const itemsOf = (group: Group): GroupItem[] =>
  Array.isArray(group.items) ? group.items.filter(Boolean) : [];

async function countShoppingItems(
  ctx: CurationContext,
  slug: string,
): Promise<number> {
  const lists = [
    "main",
    ...(await readShoppingListRecords(ctx))
      .filter(({ archived }) => !archived)
      .map(({ id }) => id),
  ];
  let count = 0;
  for (const shoppingList of lists) {
    const items = await readShoppingItems({ ...ctx, shoppingList });
    count += items.filter(
      (item) =>
        item.recipe === slug || item.for?.some((step) => step.slug === slug),
    ).length;
  }
  return count;
}

/** A row that only names the recipe: no label, note, scale or batch of its own. */
const isBareRow = (slug: string) => (item: GroupItem) =>
  item?.recipe === slug && Object.keys(item).every((key) => key === "recipe");

/** What a plan will read differently once the other recipe stands in it. */
function planNotes(
  plans: readonly Group[],
  folded: { slug: string; recipe: Recipe },
  { slug: keepSlug, recipe: keep }: { slug: string; recipe: Recipe },
): string[] {
  const notes: string[] = [];
  const was = yieldReading(folded.recipe.recipeYield)?.count;
  const will = yieldReading(keep.recipeYield)?.count;
  const cooking = plans.filter((plan) =>
    itemsOf(plan).some(({ recipe }) => recipe === folded.slug),
  );
  if (cooking.length > 0 && was && will && was !== will) {
    notes.push(
      `The one you keep makes ${stripMarkup(keep.recipeYield!)}, the other ${stripMarkup(folded.recipe.recipeYield!)}. Your plans keep their number of batches, so check the amounts in ${listNames(cooking.map(({ name }) => name))}.`,
    );
  }
  const twice = cooking.filter((plan) => {
    const rows = Array.isArray(plan.items) ? plan.items : [];
    return (
      rows.some((item) => item?.recipe === keepSlug) &&
      !(plan.kind === "collection" && rows.some(isBareRow(folded.slug)))
    );
  });
  if (twice.length > 0) {
    notes.push(
      `${listNames(twice.map(({ name }) => name))} ${twice.length === 1 ? "has" : "have"} both, and will list the one you keep twice.`,
    );
  }
  const choices = readVariations(keep);
  for (const plan of cooking) {
    const lost = itemsOf(plan).flatMap((item) =>
      item.recipe === folded.slug
        ? (itemVariationView(choices, item)?.stale ?? [])
        : [],
    );
    if (lost.length > 0) {
      notes.push(
        `${plan.name} makes it with ${listNames(lost)}, a choice the one you keep doesn’t have.`,
      );
    }
  }
  return notes;
}

function listNames(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** What folding `foldSlug` into `keepSlug` would do. Nothing is written. */
export async function previewFold(
  ctx: CurationContext,
  keepSlug: string,
  foldSlug: string,
): Promise<FoldPreview> {
  const keep = await requireRecipe(ctx, keepSlug);
  const folded = await requireRecipe(ctx, foldSlug);
  const [recipes, groups, terms, features, cooked, shoppingItems] =
    await Promise.all([
      readRecords<Recipe>(ctx, recipeContentConfig),
      readRecords<Group>(ctx, groupContentConfig),
      readRecords<TagTerm>(ctx, tagTermContentConfig),
      readRecords<FeaturedRecipe>(ctx, featuredRecipeContentConfig),
      readCookedLog(ctx),
      countShoppingItems(ctx, foldSlug),
    ]);

  const plans = [...groups].filter(
    ([, group]) =>
      itemsOf(group).some(({ recipe }) => recipe === foldSlug) ||
      linksTo(group, foldSlug),
  );
  const overlap = ingredientOverlap(keep.ingredients, folded.ingredients);
  const blocked =
    refusal(
      { slug: keepSlug, recipe: keep },
      { slug: foldSlug, recipe: folded },
    ) ??
    ((await directoryIsGitRepo(ctx.contentDirectory))
      ? undefined
      : "These recipes aren’t kept in Git, so a fold couldn’t be undone.");

  return {
    keep: sideOf(keepSlug, keep, folded),
    folded: sideOf(foldSlug, folded, keep),
    overlap,
    takes: offerTakes(keep, folded, isAlike(overlap)),
    follows: {
      plans: plans.map(([slug, { name }]) => ({ slug, name: name || slug })),
      recipes: [...recipes]
        .filter(
          ([slug, recipe]) =>
            slug !== foldSlug && slug !== keepSlug && linksTo(recipe, foldSlug),
        )
        .map(([slug, { name }]) => ({ slug, name: name || slug })),
      tags: [...terms]
        .filter(
          ([, term]) =>
            term.pinned?.includes(foldSlug) || linksTo(term, foldSlug),
        )
        .map(([slug, { label }]) => ({ slug, name: label || slug })),
      featured: [...features.values()].filter(
        ({ recipe }) => recipe === foldSlug,
      ).length,
      shoppingItems,
      made: cooked.filter(({ recipe }) => recipe === foldSlug).length,
    },
    notes: planNotes(
      plans.map(([, group]) => group),
      { slug: foldSlug, recipe: folded },
      { slug: keepSlug, recipe: keep },
    ),
    ...(blocked ? { blocked } : {}),
    version: versionOf(keep, folded),
  };
}

/* --- the fold ------------------------------------------------------------ */

export interface FoldResult {
  /** The fold's commit, which is what Undo is given. */
  commit: string;
  keep: { slug: string; name: string };
  folded: { slug: string; name: string };
  relinked: Relinked;
  warnings: string[];
}

/** The folded recipe's own file, to write under the kept one. */
async function carriedFile(
  { contentDirectory }: CurationContext,
  foldSlug: string,
  name: string,
): Promise<File> {
  const file = getUploadFilePath(
    recipeContentConfig as unknown as ContentTypeConfig,
    foldSlug,
    name,
    contentDirectory,
  );
  let blob: Blob;
  try {
    blob = await openAsBlob(/*turbopackIgnore: true*/ file);
  } catch {
    blob = new Blob([]);
  }
  if (blob.size === 0) {
    throw new ValidationError(
      `The file ${name} isn’t on this machine, so it can’t be carried over. Untick it, or fold these where the photo is.`,
    );
  }
  return new File([blob], name);
}

const isFileName = (video: string | undefined): video is string =>
  video !== undefined && !/^https?:/i.test(video);

export async function foldRecipe(
  ctx: CurationContext,
  {
    keep: keepSlug,
    fold: foldSlug,
    take,
    version,
  }: {
    keep: string;
    fold: string;
    /** The ticked takes; anything not on offer is ignored. */
    take: readonly TakeKey[];
    /** `FoldPreview.version`, the pair as the person saw it. */
    version: string;
  },
): Promise<FoldResult> {
  if (!(await directoryIsGitRepo(ctx.contentDirectory))) {
    throw new NotARepoError(ctx.contentDirectory);
  }
  let message = `Fold recipe: ${foldSlug} into ${keepSlug}`;
  /* The lock around the batch as well, so the commit read afterwards is
   * this one and not another write's. */
  return withWriteLock(
    ctx.contentDirectory,
    `fold ${foldSlug} into ${keepSlug}`,
    async () => {
      const done = await withBatchCommit(
        ctx,
        () => message,
        async (batchCtx) => {
          const keep = await requireRecipe(ctx, keepSlug);
          const folded = await requireRecipe(ctx, foldSlug);
          const refused = refusal(
            { slug: keepSlug, recipe: keep },
            { slug: foldSlug, recipe: folded },
          );
          if (refused) throw new ValidationError(refused);
          if (versionOf(keep, folded) !== version) {
            throw new ValidationError(
              "One of the two was changed since you opened this. Nothing was folded: look at them again.",
            );
          }
          /* Names, since the folded one's record is about to go. */
          message += `\n\nKept: ${oneLine(keep.name || keepSlug)}\nFolded: ${oneLine(folded.name || foldSlug)}`;
          return foldBatched(batchCtx, {
            keep: { slug: keepSlug, recipe: keep },
            folded: { slug: foldSlug, recipe: folded },
            data: applyTakes(keep, folded, new Set(take)),
            photo: take.includes("photo") && Boolean(folded.image),
          });
        },
      );
      const commit = (
        await runGit(ctx.contentDirectory, ["rev-parse", "HEAD"])
      ).trim();
      return { commit, ...done };
    },
  );
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

async function foldBatched(
  ctx: CurationContext,
  {
    keep,
    folded,
    data,
    photo,
  }: {
    keep: { slug: string; recipe: Recipe };
    folded: { slug: string; recipe: Recipe };
    data: Recipe;
    /** The folded one's photo was ticked, so its file comes along. */
    photo: boolean;
  },
): Promise<Omit<FoldResult, "commit">> {
  const uploads: Record<string, UploadSpec> = {};
  /* By the tick, not by the name: both may be called `photo.jpg`. Then the
   * carried one takes another name, since a resized copy goes by its name. */
  if (photo && data.image) {
    const file = await carriedFile(ctx, folded.slug, data.image);
    if (data.image === keep.recipe.image) {
      const { name, ext } = path.parse(data.image);
      data = { ...data, image: `${name}-${folded.slug}${ext}` };
    }
    uploads.image = {
      file: new File([file], data.image!),
      existingFile: keep.recipe.image,
    };
  }
  if (isFileName(data.video) && data.video !== keep.recipe.video) {
    uploads.video = {
      file: await carriedFile(ctx, folded.slug, data.video),
      ...(isFileName(keep.recipe.video)
        ? { existingFile: keep.recipe.video }
        : {}),
    };
  }

  /* What held both, read before the fold makes the two look the same. */
  const groups = await readRecords<Group>(ctx, groupContentConfig);
  const features = await readRecords<FeaturedRecipe>(
    ctx,
    featuredRecipeContentConfig,
  );
  const featuresOf = (slug: string) =>
    [...features].filter(([, { recipe }]) => recipe === slug);

  const result = await foldContent<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug: keep.slug,
    foldSlug: folded.slug,
    data,
    uploads,
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    onRename: followRecipeRename,
    ...batchOptions(ctx),
  });
  collectBatch(ctx, result);
  ctx.onWrite?.({
    contentType: recipeContentConfig.contentType,
    kind: "update",
    result,
    slug: keep.slug,
    /* The folded recipe's page is gone; its address redirects now. */
    previousSlug: folded.slug,
  });

  for (const [slug, before] of groups) {
    await dropDoubleRows(ctx, slug, before, keep.slug, folded.slug);
  }
  for (const [slug, term] of await readRecords<TagTerm>(
    ctx,
    tagTermContentConfig,
  )) {
    await dropDoublePins(ctx, slug, term);
  }
  /* One recipe, one place on the homepage; a note of its own is worth keeping. */
  if (featuresOf(keep.slug).length > 0) {
    for (const [slug, { note }] of featuresOf(folded.slug)) {
      if (!note) await unfeature(ctx, slug);
    }
  }

  return {
    keep: { slug: keep.slug, name: data.name || keep.slug },
    folded: { slug: folded.slug, name: folded.recipe.name || folded.slug },
    relinked: relinkedOf(result, keep.slug),
    warnings: result.warnings ?? [],
  };
}

/**
 * A collection that listed both lists the dish once. Only a collection — a
 * meal plan may well cook one dish on two nights — and only a row that says
 * nothing of its own: a label, a note, a scale or a batch is somebody's.
 */
async function dropDoubleRows(
  ctx: CurationContext,
  slug: string,
  before: Group,
  keepSlug: string,
  foldSlug: string,
): Promise<void> {
  if (before.kind !== "collection") return;
  const rows = Array.isArray(before.items) ? before.items : [];
  if (!rows.some((item) => item?.recipe === keepSlug)) return;
  const double = isBareRow(foldSlug);
  if (!rows.some(double)) return;
  const current = await readContentFileOrNull<
    Group,
    GroupEntryValue,
    GroupEntryKey
  >({
    config: groupContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
  /* The fold rewrote the rows in place, so they are still in step. */
  if (!current || current.items.length !== rows.length) return;
  const result = await updateContent<Group, GroupEntryValue, GroupEntryKey>({
    config: groupContentConfig,
    slug,
    currentSlug: slug,
    currentIndexKey: [current.date, slug],
    data: {
      ...current,
      items: current.items.filter((_, at) => !double(rows[at])),
    },
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    ...batchOptions(ctx),
  });
  collectBatch(ctx, result);
  ctx.onWrite?.({
    contentType: groupContentConfig.contentType,
    kind: "update",
    result,
    slug,
  });
}

/** A tag that pinned both pins it once, at the first of the two places. */
async function dropDoublePins(
  ctx: CurationContext,
  slug: string,
  term: TagTerm,
): Promise<void> {
  if (!Array.isArray(term.pinned)) return;
  const pinned = [...new Set(term.pinned)];
  if (pinned.length === term.pinned.length) return;
  const result = await updateContent<
    TagTerm,
    TagTermIndexValue,
    TagTermEntryKey
  >({
    config: tagTermContentConfig,
    slug,
    currentSlug: slug,
    currentIndexKey: tagTermContentConfig.buildIndexKey(slug, term),
    data: { ...term, pinned },
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    ...batchOptions(ctx),
  });
  collectBatch(ctx, result);
  ctx.onWrite?.({
    contentType: tagTermContentConfig.contentType,
    kind: "update",
    result,
    slug,
  });
}

/* --- what was folded lately ---------------------------------------------- */

const FOLD_SUBJECT = /^Fold recipe: (\S+) into (\S+)$/;
const COMMIT = /^[0-9a-f]{40,64}$/;

export interface PastFold {
  commit: string;
  /** ISO. */
  at: string;
  keep: { slug: string; name: string };
  folded: { slug: string; name: string };
}

/**
 * The folds that still stand, newest first: from the content repository's
 * own history, so one made on another machine is here too. A fold whose
 * recipe is back (undone, or made again) is not listed.
 */
export async function recentFolds(
  ctx: Pick<CurationContext, "contentDirectory">,
  limit = 10,
): Promise<PastFold[]> {
  if (!(await directoryIsGitRepo(ctx.contentDirectory))) return [];
  let out: string;
  try {
    out = await runGit(ctx.contentDirectory, [
      "log",
      "--extended-regexp",
      "--grep=^Fold recipe: [^ ]+ into [^ ]+$",
      "--max-count=200",
      "--no-merges",
      "--format=%H%x00%cI%x00%s%x00%b%x1e",
    ]);
  } catch {
    /* No commits yet. */
    return [];
  }
  const folds: PastFold[] = [];
  const seen = new Set<string>();
  for (const entry of out.split("\x1e")) {
    const [commit, at, subject, body = ""] = entry.trim().split("\0");
    const match = FOLD_SUBJECT.exec(subject ?? "");
    if (!match) continue;
    const [, foldSlug, keepSlug] = match;
    if (seen.has(foldSlug)) continue;
    seen.add(foldSlug);
    if (await recipeAt(ctx, foldSlug)) continue;
    const said = (label: string) =>
      new RegExp(`^${label}: (.+)$`, "m").exec(body)?.[1];
    folds.push({
      commit,
      at,
      keep: { slug: keepSlug, name: said("Kept") ?? keepSlug },
      folded: { slug: foldSlug, name: said("Folded") ?? foldSlug },
    });
    if (folds.length === limit) break;
  }
  return folds;
}

async function recipeAt(
  { contentDirectory }: Pick<CurationContext, "contentDirectory">,
  slug: string,
): Promise<Recipe | null> {
  if (!isContentSlug(slug)) return null;
  return readContentFileOrNull<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug,
    contentDirectory,
  }).catch(() => null);
}

/* --- undo ---------------------------------------------------------------- */

export interface UndoFoldResult {
  folded: { slug: string; name: string };
  /**
   * What was changed since the fold in a way that can't be told apart, in
   * words: part of it is still as the fold left it.
   */
  left: string[];
}

interface Change {
  status: "A" | "M" | "D";
  path: string;
}

async function changesOf(
  contentDirectory: string,
  commit: string,
): Promise<Change[]> {
  const parts = (
    await runGit(contentDirectory, [
      "diff-tree",
      "-r",
      "-z",
      "--no-renames",
      "--name-status",
      "--no-commit-id",
      `${commit}^`,
      commit,
    ])
  ).split("\0");
  const changes: Change[] = [];
  for (let at = 0; at + 1 < parts.length; at += 2) {
    const status = parts[at][0];
    changes.push({
      status: status === "A" || status === "D" ? status : "M",
      path: parts[at + 1],
    });
  }
  return changes;
}

const literal = (file: string) => `:(literal)${file}`;

async function isThere(contentDirectory: string, file: string) {
  try {
    await lstat(path.join(/*turbopackIgnore: true*/ contentDirectory, file));
    return true;
  } catch {
    return false;
  }
}

/** The files of `paths` that aren't as `commit` left them. */
async function changedSince(
  contentDirectory: string,
  commit: string,
  paths: readonly string[],
): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  const out = await runGit(contentDirectory, [
    "diff",
    "--name-only",
    "--no-renames",
    "--no-ext-diff",
    "-z",
    commit,
    "--",
    ...paths.map(literal),
  ]);
  return new Set(out.split("\0").filter(Boolean));
}

/** A JSON file as `revision` had it; nothing for a photo, or no such file. */
async function recordIn(
  contentDirectory: string,
  revision: string,
  file: string,
): Promise<Record<string, unknown> | undefined> {
  if (!file.endsWith(".json")) return undefined;
  try {
    return JSON.parse(
      await runGit(contentDirectory, ["show", `${revision}:${file}`]),
    ) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

const jsonText = (record: unknown) => `${JSON.stringify(record, null, 2)}\n`;

/** Whether `file` is, unchanged, what `commit` left at `was`. */
async function sameFile(
  contentDirectory: string,
  commit: string,
  was: string,
  file: string,
): Promise<boolean> {
  const blob = (revision: string, one: string) =>
    runGit(contentDirectory, ["rev-parse", "--verify", `${revision}:${one}`]);
  try {
    return (
      (await blob(commit, was)) === (await blob("HEAD", file)) &&
      !(await changedSince(contentDirectory, "HEAD", [file])).has(file)
    );
  } catch {
    return false;
  }
}

/** `was` as `revision` had it, at `file`. */
async function putBackAt(
  contentDirectory: string,
  revision: string,
  was: string,
  file: string,
): Promise<void> {
  const target = path.join(/*turbopackIgnore: true*/ contentDirectory, file);
  const bytes = await runGitBytes(contentDirectory, [
    "show",
    `${revision}:${was}`,
  ]);
  const [mode] = (
    await runGit(contentDirectory, ["ls-tree", revision, "--", literal(was)])
  ).split(" ");
  await mkdir(path.dirname(target), { recursive: true });
  /* A big photo may be kept as a link (git-annex). */
  if (mode === "120000") await symlink(bytes.toString("utf8"), target);
  else await writeFile(target, bytes);
}

const dataFile = (slug: string) =>
  path.posix.join(
    recipeContentConfig.dataDirectory,
    slug,
    recipeContentConfig.dataFilename,
  );

/** Put the folded recipe back, and everything the fold moved that hasn't moved since. */
export async function undoFold(
  ctx: CurationContext,
  commit: string,
): Promise<UndoFoldResult> {
  const { contentDirectory } = ctx;
  if (!COMMIT.test(commit)) {
    throw new ValidationError("That is not a fold that can be undone.");
  }
  if (!(await directoryIsGitRepo(contentDirectory))) {
    throw new NotARepoError(contentDirectory);
  }
  return withWriteLock(contentDirectory, `undo fold ${commit}`, async () => {
    await assertNoMergeInProgress(contentDirectory);
    const said = await runGit(contentDirectory, [
      "log",
      "-1",
      "--format=%s",
      commit,
    ]).catch(() => "");
    const match = FOLD_SUBJECT.exec(said.trim());
    if (!match) {
      throw new ValidationError("That is not a fold that can be undone.");
    }
    const [, foldSlug, keptSlug] = match;
    if (await isThere(contentDirectory, dataFile(foldSlug))) {
      throw new ValidationError(
        `There is a recipe at ${foldSlug} again, so there is nothing to undo.`,
      );
    }
    return undoLocked(ctx, commit, foldSlug, keptSlug);
  });
}

async function undoLocked(
  ctx: CurationContext,
  commit: string,
  foldSlug: string,
  keptSlug: string,
): Promise<UndoFoldResult> {
  const { contentDirectory } = ctx;
  const changes = await changesOf(contentDirectory, commit);
  const moved = await changedSince(
    contentDirectory,
    commit,
    changes.map((change) => change.path),
  );
  const before = `${commit}^`;
  const inFold = (file: string) => recordIn(contentDirectory, commit, file);
  const keptThen = await inFold(dataFile(keptSlug));

  /* The kept recipe, and everything else, under the names they have now. */
  const kept = await keptNow(ctx, {
    fold: foldSlug,
    kept: keptSlug,
    date: Number(keptThen?.date),
  });
  const keptFile = kept.slug ? dataFile(kept.slug) : undefined;
  const nowNamed = <T>(record: T) =>
    withNameNow(record, keptSlug, kept.slug ?? keptSlug);
  const placeOf = (file: string) =>
    placeNow(ctx, file, { kept: keptSlug, now: kept }, () => inFold(file));

  /** Put back as they were, where they were. */
  const restore: string[] = [];
  const write = new Map<string, string>();
  /** Files of the kept recipe's, put back under the name it has now. */
  const elsewhere = new Map<string, string>();
  const left = new Set<string>();

  const isFolded = (file: string) =>
    [
      recipeContentConfig.dataDirectory,
      recipeContentConfig.uploadsDirectory,
    ].some((directory) => file.startsWith(`${directory}/${foldSlug}/`));

  for (const { status, path: was } of changes) {
    if (status !== "M") continue;
    const file = await placeOf(was);
    /* Deleted since: nothing here names either recipe now. */
    if (!file || !(await isThere(contentDirectory, file))) continue;
    if (file === was && !moved.has(file)) {
      restore.push(file);
      continue;
    }
    const then = nowNamed(await inFold(was));
    const earlier = nowNamed(await recordIn(contentDirectory, before, was));
    const today = await recordOn(contentDirectory, file);
    if (!then || !earlier || !today) {
      left.add(file);
      continue;
    }
    if (file === keptFile) {
      /* Its addresses are given back below, whatever became of them. */
      then[FORMER_SLUGS_FIELD] = today[FORMER_SLUGS_FIELD];
      earlier[FORMER_SLUGS_FIELD] = today[FORMER_SLUGS_FIELD];
    }
    const { value, whole } = takeBack(today, then, earlier);
    write.set(file, jsonText(value));
    if (!whole) left.add(file);
  }

  /*
   * Whatever became of the kept recipe since, it must give the address
   * back: a page and a redirect at one address would be the page's, but the
   * record would go on claiming it.
   */
  if (keptFile && !restore.includes(keptFile)) {
    const text =
      write.get(keptFile) ??
      (await readFile(
        path.join(/*turbopackIgnore: true*/ contentDirectory, keptFile),
        "utf8",
      ));
    const released = await withoutAddresses(
      contentDirectory,
      commit,
      foldSlug,
      text,
    );
    if (released !== text || write.has(keptFile)) {
      write.set(keptFile, released);
    }
    /* Folded into a third since: what the kept one took over went along. */
    if (!kept.same) left.add(keptFile);
  }

  /* The kept recipe as it is about to be, for the files it names. */
  const keptText = keptFile && write.get(keptFile);
  const keeps = keptText
    ? (JSON.parse(keptText) as Recipe)
    : keptFile && restore.includes(keptFile)
      ? await recordIn(contentDirectory, before, keptFile)
      : undefined;
  const isNamed = (file: string) => {
    const name = path.posix.basename(file);
    return keeps?.image === name || keeps?.video === name;
  };

  for (const { status, path: was } of changes) {
    if (status !== "D") continue;
    if (isFolded(was)) {
      if (await isThere(contentDirectory, was)) continue;
      /* Its own links to the kept one, by the name that one has now. */
      const record = await recordIn(contentDirectory, before, was);
      const named = nowNamed(record);
      if (JSON.stringify(named) !== JSON.stringify(record)) {
        write.set(was, jsonText(named));
      } else restore.push(was);
      continue;
    }
    const file = await placeOf(was);
    const ofKept = was.startsWith(
      `${recipeContentConfig.uploadsDirectory}/${keptSlug}/`,
    );
    /* A homepage feature the fold took off has no item to look up. */
    const target = ofKept ? file : was;
    if (!target || (await isThere(contentDirectory, target))) continue;
    if (ofKept && !isNamed(target)) continue;
    if (target === was) restore.push(was);
    else elsewhere.set(target, was);
  }

  /* Checked out into the working tree only: the commit below stages. */
  if (restore.length > 0) {
    await runGit(contentDirectory, [
      "restore",
      `--source=${before}`,
      "--worktree",
      "--",
      ...restore.map(literal),
    ]);
  }
  for (const [file, text] of write) {
    await writeFileAtomic(path.join(contentDirectory, file), text);
  }
  for (const [file, was] of elsewhere) {
    await putBackAt(contentDirectory, before, was, file);
  }
  /* The files the kept recipe took over, unless it has kept them since. */
  const removed: string[] = [];
  for (const { status, path: was } of changes) {
    if (status !== "A") continue;
    const file = await placeOf(was);
    if (!file || isNamed(file) || !(await isThere(contentDirectory, file))) {
      continue;
    }
    if (!(await sameFile(contentDirectory, commit, was, file))) continue;
    await rm(path.join(contentDirectory, file), { force: true });
    removed.push(file);
  }

  /* Files moved that no engine write described, as after a revert. The
   * commit goes last, so it never says of lists still to be made that they
   * are up to date; and it goes also when they can't be made. */
  try {
    await reindex(ctx);
  } finally {
    await commitContentChanges(
      `Undo fold of recipe: ${foldSlug}\n\nUndoes ${commit}.`,
      ctx.author,
      [...restore, ...write.keys(), ...elsewhere.keys(), ...removed],
      contentDirectory,
    );
  }
  ctx.onBulkChange?.();

  const back = await recipeAt(ctx, foldSlug);
  return {
    folded: { slug: foldSlug, name: back?.name || foldSlug },
    left: await leftInWords(ctx, [...left]),
  };
}

/** The record in `file` today; nothing when it isn't one. */
async function recordOn(
  contentDirectory: string,
  file: string,
): Promise<Record<string, unknown> | undefined> {
  try {
    return JSON.parse(
      await readFile(
        path.join(/*turbopackIgnore: true*/ contentDirectory, file),
        "utf8",
      ),
    ) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** `text`, a recipe file, without the folded recipe's address and its former ones. */
async function withoutAddresses(
  contentDirectory: string,
  commit: string,
  foldSlug: string,
  text: string,
): Promise<string> {
  const record = JSON.parse(text) as Recipe;
  const folded = JSON.parse(
    await runGit(contentDirectory, [
      "show",
      `${commit}^:${dataFile(foldSlug)}`,
    ]),
  ) as Recipe;
  const gone = new Set([foldSlug, ...formerSlugsOf(folded)]);
  const former = formerSlugsOf(record);
  const rest = former.filter((slug) => !gone.has(slug));
  if (rest.length === former.length) return text;
  if (rest.length > 0) record[FORMER_SLUGS_FIELD] = rest;
  else delete record[FORMER_SLUGS_FIELD];
  return `${JSON.stringify(record, null, 2)}${text.endsWith("\n") ? "\n" : ""}`;
}

/** Files as what a person calls them: "the plan Thanksgiving". */
async function leftInWords(
  { contentDirectory }: CurationContext,
  files: readonly string[],
): Promise<string[]> {
  const words = new Set<string>();
  for (const file of files) {
    let record: { name?: unknown; label?: unknown } = {};
    try {
      record = JSON.parse(
        await readFile(
          path.join(/*turbopackIgnore: true*/ contentDirectory, file),
          "utf8",
        ),
      ) as typeof record;
    } catch {
      /* Named by its kind alone. */
    }
    const name = record.name ?? record.label;
    const called = typeof name === "string" && name ? ` ${name}` : "";
    if (file.startsWith("groups/")) words.add(`the plan${called}`);
    else if (file.startsWith("recipes/")) words.add(`the recipe${called}`);
    else if (file.startsWith("taxonomies/")) words.add(`the tag${called}`);
    else if (file.startsWith("featured-recipes/")) {
      words.add("a homepage feature");
    } else if (file.startsWith("shopping/")) words.add("the shopping list");
    else if (file.startsWith("cooked/")) words.add("an entry in Made it");
    else words.add(file);
  }
  return [...words];
}
