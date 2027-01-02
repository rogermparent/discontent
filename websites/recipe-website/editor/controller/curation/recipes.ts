/**
 * Recipe reads and writes, without Next.
 *
 * This is `controller/actions/index.ts`'s `buildRecipeData` seen from the other
 * side of the form: same fields, same precedence rules for `image`/`video`,
 * same `normalizeTags`, same `createContent`/`updateContent`/`deleteContent`
 * calls — but taking JSON rather than `FormData`, and taking its content
 * directory as an argument rather than from the ambient environment.
 *
 * It is a mirror rather than a reuse because `actions/index.ts` is a
 * `"use server"` module: importing it drags `next/cache`, `@/auth` and the
 * whole Next runtime into a plain `tsx` process (D8). What that costs is a
 * second copy of the precedence rules, and what keeps the copies honest is that
 * both are pinned by tests over the same content config.
 */
import {
  keepOrProposeSlug,
  proposeSlug,
} from "@discontent/cms/util/proposeSlug";
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { getContentItemDirectory } from "@discontent/cms/content/filesystem";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import type {
  ContentTypeConfig,
  UploadSpec,
} from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { formerSlugOwner } from "@discontent/cms/content/formerSlugOwner";
import { claimSlug } from "@discontent/cms/content/formerSlugWrite";
import { exists } from "fs-extra";
import {
  matchesFilter,
  parseQuery,
  quoteQueryValue,
} from "recipe-website-common/components/SearchForm/queryLanguage";
import createDefaultSlug from "recipe-website-common/controller/createSlug";
import type { MassagedRecipeEntry } from "recipe-website-common/controller/data/read";
import { tagSlugs } from "recipe-website-common/controller/tagRefs";
import { keptDetails } from "recipe-website-common/util/keptDetails";
import { withVideoTimes } from "recipe-website-common/util/videoTimes";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import { normalizeRecipeText } from "recipe-website-common/util/recipeText";
import {
  checkPageNutrition,
  type PageNutrition,
} from "recipe-website-common/util/pageNutrition";
import type {
  Ingredient,
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import {
  fetchImageFilePaced,
  largeImageWarning,
  probeImageFilePaced,
  type ImageProbe,
} from "../imageImport";
import {
  batchOptions,
  collectBatch,
  recipePath,
  recipeUrl,
  type CurationContext,
} from "./context";
import { readTagResolver } from "./tagResolver";
import { seatTags } from "../tagWrite";
import { sameJson } from "../sync/conflictMerge";
import { relinkedOf, type Relinked } from "../renameFollow";
import { labelForWrite, othersCiting, verifyPageLabel } from "./pageLabel";
import { copiedSlug, copySlugs } from "recipe-website-common/util/copySlugs";
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";
import { isDrinkRecipe } from "recipe-website-common/util/drinkCount";
import { NotFoundError, SlugConflictError, ValidationError } from "./errors";
import { carryFills, cleanLineFills } from "recipe-website-common/util/fills";
import {
  RecipeInputSchema,
  noneForNull,
  RecipePatchSchema,
  parseInput,
  toIngredients,
  toInstructions,
  type RecipeInput,
  type RecipePatch,
} from "./schema";

/**
 * Download an image for a write: `fetchImageFilePaced` (the site's queue,
 * 38b), or an import seat's stand-in (34f) — one paced on its own call's
 * pacer, or the file it already holds.
 */
export type ImageFetcher = (url: string) => Promise<File>;

/**
 * The row every list surface returns.
 *
 * Structurally identical to what `/recipes` and the search corpus render, and
 * declared as that type rather than as a new one so the two cannot drift. The
 * import is **type-only**: `data/read.ts` also exports `getAllTags`, which
 * reads through `unstable_cache` and throws outside Next (D8).
 */
export type RecipeRow = MassagedRecipeEntry;

export interface RecipeDetail {
  slug: string;
  path: string;
  url: string;
  recipe: Recipe;
}

/**
 * What a read of a former slug answers on the CLI's two backends: not_found,
 * as a write to it does, naming the recipe it now redirects to. A read that
 * found the moved recipe would hand its caller a slug every write refuses.
 */
export function movedNotFound(slug: string, current: string): NotFoundError {
  return new NotFoundError(
    `No recipe at slug "${slug}": it was renamed to "${current}" (its old links redirect there)`,
    slug,
  );
}

export interface RecipeWriteResult {
  slug: string;
  date: number;
  path: string;
  url: string;
  /** An update that renamed: the slug it moved from. */
  previousSlug?: string;
  /**
   * 52b, a rename only: what followed it in the same commit — the other
   * recipes whose `/recipe/<old>` links now name the new slug, the groups,
   * terms and features that named it, and the shopping-list items repointed.
   */
  relinked?: Relinked;
  /** Written, but worth a look: an image over 2 MB (epic 31). */
  warnings?: string[];
}

export interface RecipeListResult {
  total: number;
  more: boolean;
  recipes: RecipeRow[];
}

export function toRecipeRow(
  key: RecipeEntryKey,
  value: RecipeEntryValue,
): RecipeRow {
  const [date, slug] = key;
  return {
    date,
    slug,
    name: value.name,
    description: value.description,
    ingredients: value.ingredients,
    image: value.image,
    tags: value.tags,
    prepTime: value.prepTime,
    cookTime: value.cookTime,
    totalTime: value.totalTime,
    /*
     * For `source:` (27d). Spread, so a row with no source has no keys for
     * them at all and `--json` output reads exactly as it did.
     */
    ...(value.sourceName ? { sourceName: value.sourceName } : {}),
    ...(value.sourceHost ? { sourceHost: value.sourceHost } : {}),
  };
}

/**
 * The whole index, newest first.
 *
 * Unbounded on purpose: `tag:` filtering and free-text search are evaluated in
 * JS over the corpus (fact 3 — there is no server-side search database, only a
 * browser FlexSearch index), so paging the read would page the *wrong* set.
 * The corpus is a few hundred rows of index values, which is what the browser
 * downloads whole on every search anyway.
 */
export async function readAllRecipeRows(
  ctx: CurationContext,
): Promise<RecipeRow[]> {
  const { entries } = await readContentIndex<
    RecipeEntryValue,
    RecipeEntryKey,
    RecipeRow
  >({
    config: recipeContentConfig,
    reverse: true,
    contentDirectory: ctx.contentDirectory,
    map: ({ key, value }) => toRecipeRow(key, value),
  });
  return entries;
}

export async function getRecipe(
  ctx: CurationContext,
  slug: string,
): Promise<RecipeDetail> {
  const recipe = await readContentFileOrNull<
    Recipe,
    RecipeEntryValue,
    RecipeEntryKey
  >({
    config: recipeContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
  if (!recipe) throw new NotFoundError(`No recipe at slug "${slug}"`, slug);
  return { slug, path: recipePath(ctx, slug), url: recipeUrl(slug), recipe };
}

export async function listRecipes(
  ctx: CurationContext,
  {
    limit = 20,
    offset = 0,
    tag,
  }: { limit?: number; offset?: number; tag?: string } = {},
): Promise<RecipeListResult> {
  if (tag) {
    /*
     * Routed through the query language rather than a bare `tags.includes`, so
     * `list --tag x` and `search "tag:x"` cannot answer differently: the filter
     * folds diacritics and matches at word starts, and a hand-rolled equality
     * check here would quietly be stricter than what the browser does.
     * Hierarchy-aware since 31b, with the same resolver `search` reads: a
     * parent term lists the recipes under it.
     */
    const { filter } = parseQuery(`tag:${quoteQueryValue(tag)}`);
    const [rows, resolver] = await Promise.all([
      readAllRecipeRows(ctx),
      readTagResolver(ctx),
    ]);
    const matched = filter
      ? rows.filter((row) => matchesFilter(row, filter, resolver))
      : rows;
    const page = matched.slice(offset, offset + limit);
    return {
      total: matched.length,
      more: offset + page.length < matched.length,
      recipes: page,
    };
  }

  const { entries, total, more } = await readContentIndex<
    RecipeEntryValue,
    RecipeEntryKey,
    RecipeRow
  >({
    config: recipeContentConfig,
    limit,
    offset,
    reverse: true,
    contentDirectory: ctx.contentDirectory,
    map: ({ key, value }) => toRecipeRow(key, value),
  });
  return { total, more, recipes: entries };
}

/**
 * Shape a recipe data file and its upload specs, mirroring `buildRecipeData`
 * (`controller/actions/index.ts:61`).
 *
 * Three things this has to get right, all of them mirrored from there:
 *
 * - **`image` is the downloaded file's name.** Since 26a the image is fetched
 *   here (`fetchImageFile`) and handed to the engine as a `File`, so the name
 *   stored is the name written — a checked, extension-bearing one, not the
 *   URL's raw last segment. That is why this is `async`.
 * - **`video` is a URL string or a filename**, and `videoUrl` beats
 *   `videoImportUrl` beats what the recipe already had. The CLI never downloads
 *   a video, exactly as the editor never does.
 * - **The import URLs must not survive into `data`.** `Recipe` has an index
 *   signature, so `imageImportUrl` would be written to `recipe.json` verbatim
 *   and re-imported on every subsequent edit (fact 9).
 *
 * `null` clears, `undefined` leaves alone — the patch contract, which since 26a
 * includes `imageImportUrl: null` (and `clearImage: true`). On a create there is
 * no `current`, so the two are indistinguishable and both mean "not set".
 *
 * `probe: true` is the dry run's mode: the image is `HEAD`-probed for the name
 * it would get rather than downloaded, and `image` reports what was found.
 * `warnings` names an image over `LARGE_IMAGE_BYTES`, probed or downloaded.
 *
 * `fetchImage` and `probeImage` replace `fetchImageFilePaced` and
 * `probeImageFilePaced` (34f): the import seats run them on their own call's
 * pacer (`sitePacing.ts`), since an image is a request too. The default
 * download is on the site's queue as well (38b), and so — since 47h — is the
 * default probe: `create` / `update --dry-run` waited for no site.
 */
/**
 * 65k2: the lines as written, with their fill-ins. A line sent with
 * `fills` keeps those whose words stand in it (the rest dropped, said); a
 * line sent without (prose, or an object with no `fills` key) keeps the
 * fill-ins of the stored line it was — the one with the same text, else
 * the one at its place — while their words are still in it. `fills: []`
 * clears them.
 */
export function withLineFills(
  input: NonNullable<RecipePatch["ingredients"]>,
  current?: readonly Ingredient[],
): { ingredients: Ingredient[]; warnings: string[] } {
  const ingredients: Ingredient[] = [];
  const warnings: string[] = [];
  input.forEach((entry, at) => {
    const [line] = toIngredients([entry]);
    if (!line) return;
    const number = ingredients.length + 1;
    const dropped = (fill: { name: string; words: string }) =>
      warnings.push(
        `Ingredient ${number}: the fill-in “${fill.name}” (${fill.words}) isn't in the line any more, so it was dropped.`,
      );
    if (typeof entry !== "string" && entry.fills !== undefined) {
      const clean = cleanLineFills(
        entry.fills,
        line.ingredient,
        line.type === "heading",
      );
      const { fills: _sent, ...rest } = line;
      void _sent;
      ingredients.push(
        clean.kept.length ? { ...rest, fills: clean.kept } : rest,
      );
      clean.dropped.forEach(dropped);
      return;
    }
    const same = current?.find((was) => was.ingredient === line.ingredient);
    const from = same ?? current?.[at];
    const next = carryFills(line, from);
    if (!same) {
      for (const fill of from?.fills ?? []) {
        if (!next.fills?.includes(fill) && line.type !== "heading") {
          dropped(fill);
        }
      }
    }
    ingredients.push(next);
  });
  return { ingredients, warnings };
}

export async function buildRecipeWrite(
  input: RecipeInput | RecipePatch,
  {
    date,
    current,
    probe = false,
    fetchImage = fetchImageFilePaced,
    probeImage = probeImageFilePaced,
    pageNutrition,
  }: {
    date: number;
    current?: Recipe | null;
    probe?: boolean;
    fetchImage?: ImageFetcher;
    probeImage?: (url: string) => Promise<ImageProbe>;
    /**
     * The source page's own nutrition label (58c), read off its JSON-LD by
     * the importer or by the label check (59b, `labelForWrite`) — never the
     * input's `nutrition` as sent, which this never reads. `null` drops the
     * stored one (the write moved the recipe off its page); an update
     * without it keeps the stored label.
     */
    pageNutrition?: PageNutrition | null;
  },
): Promise<{
  data: Recipe;
  uploads: Record<string, UploadSpec>;
  image?: ImageProbe;
  warnings: string[];
}> {
  const data: Recipe = current
    ? ({ ...current } as Recipe)
    : ({ name: "", date } as Recipe);

  const put = (key: string, value: unknown) => {
    if (value === null) delete data[key];
    else if (value !== undefined) data[key] = value;
  };

  put("name", input.name);
  put("description", input.description);
  put("recipeYield", input.recipeYield);
  put("prepTime", input.prepTime);
  put("cookTime", input.cookTime);
  put("totalTime", input.totalTime);
  put("source", input.source);
  put("drink", input.drink);
  put("timelines", input.timelines);
  /* 47j: no notes is no `notes` key, never `[]`. */
  put("notes", input.notes?.length === 0 ? null : input.notes);
  /* 58c: checked again here, whoever read it; 59b: `null` drops it. */
  put(
    "nutrition",
    pageNutrition === null ? null : checkPageNutrition(pageNutrition),
  );

  if (input.tags === null) {
    delete data.tags;
  } else if (input.tags !== undefined) {
    /* Slug refs: slugs only. The seats resolve names first (`seatTags`);
     * this keeps a direct caller to slugs as well. */
    const tags = tagSlugs(input.tags);
    if (tags.length > 0) data.tags = tags;
    else delete data.tags;
  }

  const warnings: string[] = [];
  if (input.ingredients === null) delete data.ingredients;
  else if (input.ingredients !== undefined) {
    const lines = withLineFills(input.ingredients, current?.ingredients);
    data.ingredients = lines.ingredients;
    warnings.push(...lines.warnings);
  }

  if (input.instructions === null) delete data.instructions;
  else if (input.instructions !== undefined) {
    data.instructions = toInstructions(input.instructions);
  }

  const imageImportUrl = input.imageImportUrl ?? undefined;
  const clearImage =
    !imageImportUrl &&
    (input.imageImportUrl === null ||
      ("clearImage" in input && input.clearImage === true));

  let imageUpload: UploadSpec = { existingFile: current?.image };
  let image: ImageProbe | undefined;
  if (imageImportUrl) {
    if (probe) {
      image = await probeImage(imageImportUrl);
      data.image = image.filename;
      const warning = largeImageWarning(image.bytes, imageImportUrl);
      if (warning) warnings.push(warning);
    } else {
      const file = await fetchImage(imageImportUrl);
      data.image = file.name;
      const warning = largeImageWarning(file.size, imageImportUrl);
      if (warning) warnings.push(warning);
      imageUpload = { file, existingFile: current?.image };
    }
  } else if (clearImage) {
    delete data.image;
    imageUpload = { clearFile: true, existingFile: current?.image };
  } else if (current?.image) {
    data.image = current.image;
  } else {
    delete data.image;
  }

  const video =
    input.videoUrl === null || input.videoImportUrl === null
      ? undefined
      : (input.videoUrl ?? input.videoImportUrl ?? current?.video);
  if (video) data.video = video;
  else delete data.video;

  /* 71b: "the page has a video" is the source page's: gone with a video of
   * the recipe's own, or with the page (as its label is). */
  const samePage =
    input.source === undefined ||
    sourceUrlKey(input.source?.url ?? "") ===
      sourceUrlKey(current?.source?.url ?? "");
  const pageVideo =
    input.pageVideo ??
    (input.pageVideo === undefined && samePage
      ? current?.pageVideo
      : undefined);
  if (pageVideo && !video) data.pageVideo = true;
  else delete data.pageVideo;

  data.date = date;

  /* Never on disk: input-only keys, and the slug, which is the directory name. */
  delete data.slug;
  delete data.imageImportUrl;
  delete data.videoImportUrl;
  delete data.videoUrl;
  delete data.clearImage;

  return {
    /* `\n` line endings in the markdown fields (28d), whatever the source. */
    data: withVideoTimes(normalizeRecipeText(data)),
    /*
     * Only `image`. The editor also declares a `video` upload because its form
     * has a file input; nothing here can hand over a video `File`, and
     * declaring the field with no file would ask `processUploadChanges` to
     * carry an existing one forward for no reason.
     */
    uploads: { image: imageUpload },
    ...(image ? { image } : {}),
    warnings,
  };
}

/**
 * A create's sent label, checked against its source page (59b): stored only
 * when the page's recipe is this one (`pickPageLabel`) — named as it, or the
 * page's only one with no other recipe in the repo citing the page (the
 * slug created aside: an overwrite replaces it).
 */
function createLabel(
  ctx: CurationContext,
  input: RecipeInput,
  slug: string,
): Promise<PageNutrition | undefined> {
  if (!input.nutrition) return Promise.resolve(undefined);
  return verifyPageLabel(input.nutrition, {
    source: input.source,
    name: input.name,
    others: othersCiting(ctx.contentDirectory, { except: [slug] }),
  });
}

/**
 * An update's label (59b, `labelForWrite`): a sent one checked against the
 * source page the recipe will have; none sent keeps the stored one, unless
 * the patch moves the recipe to another source page (then it is dropped).
 */
function updateLabel(
  ctx: CurationContext,
  currentSlug: string,
  current: Recipe,
  patch: RecipePatch,
): Promise<PageNutrition | null | undefined> {
  return labelForWrite({
    posted: patch.nutrition,
    stored: checkPageNutrition(current.nutrition),
    storedSource: current.source,
    source:
      patch.source === null ? undefined : (patch.source ?? current.source),
    name: patch.name ?? current.name,
    others: othersCiting(ctx.contentDirectory, { except: [currentSlug] }),
  });
}

export function resolveCreateSlug(input: RecipeInput): string {
  const slug = proposeSlug(
    input.slug || createDefaultSlug({ name: input.name }),
  );
  if (!slug) {
    throw new ValidationError(
      `Could not derive a slug from name "${input.name}" — pass an explicit slug.`,
    );
  }
  return slug;
}

/**
 * The slug a copy is saved at (43e1, "Keep importing — save as a copy"):
 * the first of its `copySlugs` that `isTaken` says is free.
 */
export async function nextCopySlug(
  slug: string,
  isTaken: (candidate: string) => boolean | Promise<boolean>,
  limit = 100,
): Promise<string> {
  const copied = copiedSlug(slug);
  const counted = copied !== undefined && (await isTaken(copied.base));
  for (const candidate of copySlugs(slug, counted, limit)) {
    if (!(await isTaken(candidate))) return candidate;
  }
  throw new ValidationError(
    `No free slug for a copy of "${slug}" in ${limit} tries — pass an explicit slug.`,
  );
}

/** `resolveCreateSlug`'s slug, made a copy's: see `nextCopySlug`. */
export async function resolveCopySlug(
  ctx: CurationContext,
  input: Pick<RecipeInput, "name" | "slug">,
): Promise<string> {
  return nextCopySlug(resolveCreateSlug(input as RecipeInput), (candidate) =>
    slugIsTaken(ctx, candidate),
  );
}

/** A create's notes in its commit subject: the write's own, then the context's (53b). */
function createNote(
  commitNote: string | undefined,
  ctx: CurationContext,
): string {
  const notes = [commitNote, ctx.commitNote].filter(Boolean);
  return notes.length > 0 ? ` (${notes.join("; ")})` : "";
}

export async function createRecipe(
  ctx: CurationContext,
  raw: unknown,
  {
    overwrite = false,
    fetchImage,
    commitNote,
    pageNutrition,
    reuseFormerSlug,
  }: {
    overwrite?: boolean;
    /**
     * Take a slug another recipe was renamed away from (its old links then
     * open this one); refused with `slug_conflict` without it.
     */
    reuseFormerSlug?: boolean;
    fetchImage?: ImageFetcher;
    /** Said after the commit message, in parentheses: "local model" (36-D5). */
    commitNote?: string;
    /** The importer's page label (58c, `buildRecipeWrite`'s). */
    pageNutrition?: PageNutrition;
  } = {},
): Promise<RecipeWriteResult> {
  const parsed = parseInput(RecipeInputSchema, noneForNull(raw));
  const slug = resolveCreateSlug(parsed);
  const date = parsed.date ?? Date.now();
  /* 59b: a sent label is the source page's, read again — or refused. */
  const label = pageNutrition ?? (await createLabel(ctx, parsed, slug));
  /* Slug refs: names become term slugs; a new one gets its record in this
   * write's commit. */
  const tags = await seatTags(ctx, parsed.tags);
  const input = { ...parsed, tags: tags.tags ?? undefined };
  const { data, uploads, warnings } = await buildRecipeWrite(input, {
    date,
    ...(fetchImage ? { fetchImage } : {}),
    ...(label ? { pageNutrition: label } : {}),
  });

  let kept: Partial<Recipe> = {};
  if (overwrite) {
    /*
     * The former-slug guard first: overwrite replaces the recipe *at* this
     * slug, and is no confirm to take another recipe's old links. Checked
     * before the delete, which commits on its own — a refusal after it
     * would leave the slug's recipe deleted and nothing in its place.
     */
    await claimSlug(recipeContentConfig, slug, {
      reuse: reuseFormerSlug,
      contentDirectory: ctx.contentDirectory,
    });
    /*
     * Delete-then-create, not `action: "overwrite"` (fact 7). The engine's
     * overwrite skips the conflict check and nothing else, so the old item's
     * *uploads* directory survives — the editor's `deleteConflictingContent`
     * (`actions/index.ts:290`) exists for the same reason and does the same
     * thing.
     */
    const replaced = await deleteRecipeIfPresent(
      ctx,
      slug,
      `Delete recipe before overwrite: ${slug}`,
    );
    /* What the editor has no field for outlasts the recipe it was on. */
    kept = keptDetails(replaced);
  }

  const result = await createContent<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug,
    data: { ...kept, ...data },
    uploads,
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage: `Create recipe: ${slug}${createNote(commitNote, ctx)}`,
    ...(tags.alongside ? { alongside: tags.alongside } : {}),
    ...(reuseFormerSlug ? { reuseFormerSlug: true } : {}),
  });
  ctx.onWrite?.({
    contentType: recipeContentConfig.contentType,
    kind: "create",
    result,
    slug,
  });

  return {
    slug,
    date,
    path: recipePath(ctx, slug),
    url: recipeUrl(slug),
    /* The engine's own warnings too, as `updateRecipe` passes them on. */
    ...(warnings.length + (result.warnings?.length ?? 0) > 0
      ? { warnings: [...warnings, ...(result.warnings ?? [])] }
      : {}),
  };
}

async function requireRecipe(
  ctx: CurationContext,
  slug: string,
): Promise<Recipe> {
  const recipe = await readContentFileOrNull<
    Recipe,
    RecipeEntryValue,
    RecipeEntryKey
  >({
    config: recipeContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
  if (!recipe) throw new NotFoundError(`No recipe at slug "${slug}"`, slug);
  return recipe;
}

/** What `updateLabel`'s answer rests on, of the stored record. */
function labelFacts({ name, source, nutrition }: Recipe) {
  return { name, source, nutrition };
}

export async function updateRecipe(
  ctx: CurationContext,
  currentSlug: string,
  rawPatch: unknown,
  {
    reuseFormerSlug,
  }: {
    /** A rename onto another recipe's former slug: see `createRecipe`. */
    reuseFormerSlug?: boolean;
  } = {},
): Promise<RecipeWriteResult> {
  const patch = parseInput(RecipePatchSchema, rawPatch);
  /*
   * The network first, never under the write lock: a sent label's page and
   * the picture. Then the lock, and the record read again inside it: the wait
   * for the lock can be long (a big rename or a pull holds it), and a patch
   * laid over the record as it was before would undo whatever landed
   * meanwhile — a link or a tag a rename had just rewritten.
   */
  const before = await requireRecipe(ctx, currentSlug);
  const label = await updateLabel(ctx, currentSlug, before, patch);
  const image = patch.imageImportUrl
    ? await fetchImageFilePaced(patch.imageImportUrl)
    : undefined;
  return withWriteLock(
    ctx.contentDirectory,
    `update recipe ${currentSlug}`,
    () =>
      updateRecipeLocked(ctx, currentSlug, patch, {
        before,
        label,
        image,
        reuseFormerSlug,
      }),
  );
}

/** `updateRecipe`'s read, build and write, in one lock scope. */
async function updateRecipeLocked(
  ctx: CurationContext,
  currentSlug: string,
  patch: RecipePatch,
  {
    before,
    label: labelBefore,
    image,
    reuseFormerSlug,
  }: {
    /** The record the label was worked out for, before the lock. */
    before: Recipe;
    label: PageNutrition | null | undefined;
    image: File | undefined;
    reuseFormerSlug?: boolean;
  },
): Promise<RecipeWriteResult> {
  const current = await requireRecipe(ctx, currentSlug);

  /*
   * A rename is explicit: a patch that only retitles a recipe must not move
   * its URL out from under every link to it, and the stored slug sent back
   * as it is stays verbatim (wave 2e: slugs are stored identities; the
   * generator only proposes). The browser form follows the same rule.
   */
  const slug = keepOrProposeSlug(patch.slug, currentSlug);
  if (!slug) {
    throw new ValidationError(`"${patch.slug}" does not slugify to anything.`);
  }
  if (slug !== currentSlug) {
    /*
     * `updateContent` has no conflict guard of its own (fact 5): the rename is
     * an `fs.rename` onto the occupied directory, which fails with a raw
     * `ENOTEMPTY` *after* the uploads have already been processed. Checking
     * here is what turns that into the same `SlugConflictError` a create throws.
     */
    const target = getContentItemDirectory(
      /* The engine's own call sites widen the same way; the helper reads two
       * string fields off the config and is generic in nothing. */
      recipeContentConfig as unknown as ContentTypeConfig,
      slug,
      ctx.contentDirectory,
    );
    if (await exists(target)) throw new SlugConflictError(slug);
  }

  const date = patch.date ?? current.date ?? Date.now();
  /* 59b: a sent label is the source page's, read again — or refused; a
   * patch that moves the recipe off its page drops the old page's. Worked
   * out before the lock (the page is read there), and again only when the
   * record's name, source or label is another by now. */
  const label = sameJson(labelFacts(before), labelFacts(current))
    ? labelBefore
    : await updateLabel(ctx, currentSlug, current, patch);
  /* Slug refs: names become term slugs; a new one gets its record in this
   * write's commit. */
  const tags = await seatTags(ctx, patch.tags);
  const { data, uploads, warnings } = await buildRecipeWrite(
    { ...patch, tags: tags.tags },
    {
      date,
      current,
      ...(image ? { fetchImage: async () => image } : {}),
      ...(label !== undefined ? { pageNutrition: label } : {}),
    },
  );

  const result = await updateContent<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug,
    currentSlug,
    currentIndexKey: [current.date, currentSlug],
    data,
    uploads,
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage: `Update recipe: ${slug}`,
    /*
     * 52b: the shopping lists follow a rename, in its commit, and since 71f
     * the cooked log. Imported on demand: the shopping seat is large and most
     * writes never rename.
     */
    onRename: async (rename) =>
      (await import("./recipeRenamed")).followRecipeRename(rename),
    ...(tags.alongside ? { alongside: tags.alongside } : {}),
    ...(reuseFormerSlug ? { reuseFormerSlug: true } : {}),
    ...batchOptions(ctx),
  });
  collectBatch(ctx, result);
  ctx.onWrite?.({
    contentType: recipeContentConfig.contentType,
    kind: "update",
    result,
    slug,
    /* Only on a real rename: the old URL is a page that now 404s. */
    ...(slug !== currentSlug ? { previousSlug: currentSlug } : {}),
  });

  return {
    slug,
    date,
    path: recipePath(ctx, slug),
    url: recipeUrl(slug),
    ...(slug !== currentSlug
      ? { previousSlug: currentSlug, relinked: relinkedOf(result, slug) }
      : {}),
    /* 52b (Db6): and what a rename's shopping follow-through skipped. */
    ...(warnings.length + (result.warnings?.length ?? 0) > 0
      ? { warnings: [...warnings, ...(result.warnings ?? [])] }
      : {}),
  };
}

/** What `setPageLabel` did: wrote it, or found the recipe changed under it. */
export type SetPageLabelOutcome =
  | "written"
  /** The recipe is gone. */
  | "gone"
  /** It has a label already (written since its page was read). */
  | "has-label"
  /** Its source is another page now. */
  | "moved"
  /** Its name changed: the page's recipe was picked by the old one. */
  | "renamed"
  /** It is a drink now, which takes no page label (the backfill's food). */
  | "drink";

/**
 * Store a label code read off a recipe's source page (59b, the backfill's
 * apply): `nutrition` and nothing else — the stored record as it is, with
 * the label laid on, no uploads, no text normalised — so the commit's diff
 * is the label alone. The page was read before this is called (never under
 * the write lock); a recipe that changed meanwhile — gone, labelled, moved
 * to another source page, renamed (its page's node was picked by its name),
 * or made a drink — is left as it is and said.
 */
export async function setPageLabel(
  ctx: CurationContext,
  slug: string,
  label: PageNutrition,
  { sourceUrl, name }: { sourceUrl: string; name: string | undefined },
): Promise<SetPageLabelOutcome> {
  const checked = checkPageNutrition(label);
  if (!checked) {
    throw new ValidationError(`No label to store on "${slug}".`);
  }
  /* Read, checked and written in one lock scope: the label is laid on the
   * record as it is, never on one another write has since replaced. */
  return withWriteLock(ctx.contentDirectory, `page label ${slug}`, () =>
    setPageLabelLocked(ctx, slug, checked, { sourceUrl, name }),
  );
}

async function setPageLabelLocked(
  ctx: CurationContext,
  slug: string,
  checked: PageNutrition,
  { sourceUrl, name }: { sourceUrl: string; name: string | undefined },
): Promise<SetPageLabelOutcome> {
  const current = await readContentFileOrNull<
    Recipe,
    RecipeEntryValue,
    RecipeEntryKey
  >({
    config: recipeContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
  if (!current) return "gone";
  if (current.nutrition) return "has-label";
  const now = sourceUrlKey(current.source?.url ?? "");
  if (!now || now !== sourceUrlKey(sourceUrl)) return "moved";
  if ((current.name ?? "") !== (name ?? "")) return "renamed";
  if (isDrinkRecipe(current)) return "drink";
  const result = await updateContent<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug,
    currentSlug: slug,
    currentIndexKey: [current.date, slug],
    data: { ...current, nutrition: checked },
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage: `Add page nutrition label: ${slug}`,
    ...batchOptions(ctx),
  });
  collectBatch(ctx, result);
  ctx.onWrite?.({
    contentType: recipeContentConfig.contentType,
    kind: "update",
    result,
    slug,
  });
  return "written";
}

/**
 * What a create or update would write, and nothing written (26b).
 *
 * `conflict` is reported rather than thrown — the dry run's job is to say what
 * the real call would do, and "this slug is taken" is part of that answer, not
 * a reason to withhold the rest. The image is `HEAD`-probed for the filename a
 * real write would store (`probeImageFilePaced`, on the site's queue).
 */
export interface RecipeDryRunResult {
  dryRun: true;
  slug: string;
  /** Something already lives at `slug`: a create needs `overwrite`, a rename fails. */
  conflict: boolean;
  /**
   * Another recipe was renamed away from `slug` (the former-slug
   * redirects), and it is that recipe's current slug: a real write is
   * refused with `slug_conflict` unless it passes `reuseFormerSlug`.
   */
  formerSlugOf?: string;
  /** The record that would be written to `recipe.json`. */
  recipe: Recipe;
  image?: ImageProbe;
  /** An update that renames: the slug it moves from. */
  previousSlug?: string;
  /** What a real write would store, but worth a look: an image over 2 MB. */
  warnings?: string[];
  /** Slug refs: the term records the write would create for new tags. */
  newTerms?: { slug: string; label: string }[];
}

/** A dry run's `formerSlugOf`: whose former slug `slug` is, unless `self`'s. */
async function formerOf(
  ctx: CurationContext,
  slug: string,
  self?: string,
): Promise<{ formerSlugOf?: string }> {
  const owner = await formerSlugOwner(
    recipeContentConfig,
    slug,
    ctx.contentDirectory,
  );
  return owner && owner !== self ? { formerSlugOf: owner } : {};
}

/**
 * The recipe that holds a slug: the one stored at it, else the one renamed
 * away from it (a former slug — its old links open that recipe). Undefined
 * when the slug is free. `self` is the recipe asking, whose own former slugs
 * are free to it (a rename back).
 */
export async function slugHolder(
  ctx: CurationContext,
  slug: string,
  self?: string,
): Promise<string | undefined> {
  const stored = await exists(
    getContentItemDirectory(
      recipeContentConfig as unknown as ContentTypeConfig,
      slug,
      ctx.contentDirectory,
    ),
  );
  if (stored) return slug;
  const owner = await formerSlugOwner(
    recipeContentConfig,
    slug,
    ctx.contentDirectory,
  );
  return owner && owner !== self ? owner : undefined;
}

/**
 * Whether a slug is taken: a recipe is stored at it, or one was renamed away
 * from it. Every import's free-slug check asks this, so an import never
 * lands on a former slug — it takes the site-suffix path (e06, 54a) as for
 * a live slug; only an explicit `reuseFormerSlug` takes one.
 */
export async function slugIsTaken(
  ctx: CurationContext,
  slug: string,
  self?: string,
): Promise<boolean> {
  return (await slugHolder(ctx, slug, self)) !== undefined;
}

export async function previewCreateRecipe(
  ctx: CurationContext,
  raw: unknown,
): Promise<RecipeDryRunResult> {
  const input = parseInput(RecipeInputSchema, noneForNull(raw));
  const slug = resolveCreateSlug(input);
  const date = input.date ?? Date.now();
  /* 59b: a dry run checks a sent label as the write would. */
  const label = await createLabel(ctx, input, slug);
  const tags = await seatTags(
    { contentDirectory: ctx.contentDirectory },
    input.tags,
  );
  const { data, image, warnings } = await buildRecipeWrite(
    { ...input, tags: tags.tags ?? undefined },
    {
      date,
      probe: true,
      ...(label ? { pageNutrition: label } : {}),
    },
  );
  return {
    dryRun: true,
    slug,
    conflict: await slugIsTaken(ctx, slug),
    ...(await formerOf(ctx, slug)),
    ...(tags.newTerms.length > 0 ? { newTerms: tags.newTerms } : {}),
    recipe: data,
    ...(image ? { image } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

export async function previewUpdateRecipe(
  ctx: CurationContext,
  currentSlug: string,
  rawPatch: unknown,
): Promise<RecipeDryRunResult> {
  const patch = parseInput(RecipePatchSchema, rawPatch);
  const current = await readContentFileOrNull<
    Recipe,
    RecipeEntryValue,
    RecipeEntryKey
  >({
    config: recipeContentConfig,
    slug: currentSlug,
    contentDirectory: ctx.contentDirectory,
  });
  if (!current) {
    throw new NotFoundError(`No recipe at slug "${currentSlug}"`, currentSlug);
  }
  const slug = keepOrProposeSlug(patch.slug, currentSlug);
  if (!slug) {
    throw new ValidationError(`"${patch.slug}" does not slugify to anything.`);
  }
  const date = patch.date ?? current.date ?? Date.now();
  const label = await updateLabel(ctx, currentSlug, current, patch);
  const tags = await seatTags(
    { contentDirectory: ctx.contentDirectory },
    patch.tags,
  );
  const { data, image, warnings } = await buildRecipeWrite(
    { ...patch, tags: tags.tags },
    {
      date,
      current,
      probe: true,
      ...(label !== undefined ? { pageNutrition: label } : {}),
    },
  );
  return {
    dryRun: true,
    slug,
    ...(tags.newTerms.length > 0 ? { newTerms: tags.newTerms } : {}),
    conflict:
      slug !== currentSlug && (await slugIsTaken(ctx, slug, currentSlug)),
    ...(slug !== currentSlug ? await formerOf(ctx, slug, currentSlug) : {}),
    recipe: data,
    ...(image ? { image } : {}),
    ...(slug !== currentSlug ? { previousSlug: currentSlug } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

/** The recipe it deleted; none was there otherwise. */
async function deleteRecipeIfPresent(
  ctx: CurationContext,
  slug: string,
  commitMessage: string,
): Promise<Recipe | undefined> {
  const current = await readContentFileOrNull<
    Recipe,
    RecipeEntryValue,
    RecipeEntryKey
  >({
    config: recipeContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
  if (!current) return undefined;
  const result = await deleteContent<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug,
    indexKey: [current.date, slug],
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage,
  });
  /*
   * Fires on the overwrite path too, so `create --overwrite` reports a delete
   * and then a create. That is what actually happened on disk (fact 7), and the
   * delete's config is the one that clears the old item's dependents.
   */
  ctx.onWrite?.({
    contentType: recipeContentConfig.contentType,
    kind: "delete",
    result,
    slug,
  });
  return current;
}

export async function deleteRecipe(
  ctx: CurationContext,
  slug: string,
): Promise<{ slug: string; deleted: true }> {
  /* `deleteContent` needs the index key, which only the record carries (fact 6). */
  const deleted = await deleteRecipeIfPresent(
    ctx,
    slug,
    `Delete recipe: ${slug}`,
  );
  if (!deleted) throw new NotFoundError(`No recipe at slug "${slug}"`, slug);
  return { slug, deleted: true };
}
