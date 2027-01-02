/**
 * A recipe edit saved away from home, written now (`docs/away-changes.md`).
 *
 * The device sends what its form posted and the recipe the form was opened on.
 * What the recipe says by now may be another thing: changes to different lines
 * are joined, as the edit page's own merge joins them (`planMerge`), and a line
 * both changed is refused, for the person to choose on the edit page. Read,
 * joined and written under one write lock.
 *
 * Its commit names the change's id, so the edit sent again, its first answer
 * lost, is found there and not made over what has been changed since.
 */
import { contentVersion } from "@discontent/cms/content/contentVersion";
import { FormerSlugConflictError } from "@discontent/cms/content/errors";
import type { UploadSpec } from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { keepOrProposeSlug } from "@discontent/cms/util/proposeSlug";
import {
  recipeToFormValues,
  type RecipeFormValues,
} from "recipe-website-common/components/Form/formValues";
import { RECIPE_MERGE_FIELDS } from "recipe-website-common/components/Form/recipeMerge";
import { isPageLabel } from "recipe-website-common/util/keptDetails";
import { withVideoTimes } from "recipe-website-common/util/videoTimes";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import { tagsForWrite } from "recipe-website-common/controller/tagRefs";
import type {
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import { sameEditValue } from "recipe-website-common/util/editRequest";
import { normalizeRecipeText } from "recipe-website-common/util/recipeText";
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";
import {
  mergedValues,
  planMerge,
} from "recipe-website-common/util/threeWayMerge";
import { changeNote, namedBefore } from "./curation/committedBefore";
import type { CurationContext } from "./curation/context";
import { getRecipe, slugHolder } from "./curation/recipes";
import { followRecipeRename } from "./curation/recipeRenamed";
import parseRecipeFormData, {
  type ParsedRecipeFormData,
} from "./parseFormData";
import { recipeFormFailure } from "./recipeFormErrors";
import { readTagNameIndex, seatTags } from "./tagWrite";

export interface SentEdit {
  recipe: string;
  name?: string;
  base: Record<string, unknown>;
  form: readonly (readonly [string, string])[];
}

export type EditAnswer =
  | { state: "done"; said: string; href?: string }
  /** `open`: the edit page can settle it. */
  | { state: "refused"; why: string; open?: string };

type File = "image" | "video";

/** What the form leaves of the photo and the video: a new file can't wait. */
function formFiles(
  parsed: ParsedRecipeFormData,
  base: Recipe,
): Record<File, string | undefined> {
  return {
    image: parsed.clearImage ? undefined : base.image,
    video:
      parsed.videoUrl ||
      parsed.videoImportUrl ||
      (parsed.clearVideo ? undefined : base.video),
  };
}

/** The form's fields as the merge reads them. */
function formValues(
  parsed: ParsedRecipeFormData,
  openedAt: string,
): RecipeFormValues {
  return recipeToFormValues(
    normalizeRecipeText({
      name: parsed.name,
      description: parsed.description,
      ingredients: parsed.ingredients,
      instructions: parsed.instructions,
      notes: parsed.notes,
      timelines: parsed.timelines,
      prepTime: parsed.prepTime,
      cookTime: parsed.cookTime,
      totalTime: parsed.totalTime,
      recipeYield: parsed.recipeYield,
      tags: parsed.tags,
      source: parsed.source,
      drink: parsed.drink,
      date: parsed.date || undefined,
    }) as Partial<Recipe>,
    keepOrProposeSlug(parsed.slug, openedAt),
  );
}

/** A form value as a recipe stores it: blank is nothing. */
function stored(value: unknown): unknown {
  if (value === "" || value === 0 || value === undefined) return undefined;
  if (Array.isArray(value)) return value.length > 0 ? value : undefined;
  if (typeof value === "object" && value !== null) {
    const said = Object.entries(value).filter(([, part]) => part);
    return said.length > 0 ? Object.fromEntries(said) : undefined;
  }
  return value;
}

const list = (words: readonly string[]) =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

const isLink = (file: string | undefined) => /^https?:/i.test(file ?? "");

/**
 * Make the edit. `find` is the recipe where it lives now, or throws when it
 * has been deleted.
 */
export function saveAwayEdit(
  ctx: CurationContext,
  id: string,
  change: SentEdit,
  find: () => Promise<string>,
): Promise<EditAnswer> {
  return withWriteLock(
    ctx.contentDirectory,
    `edit made away ${change.recipe}`,
    () => saveLocked(ctx, id, change, find),
  );
}

async function saveLocked(
  ctx: CurationContext,
  id: string,
  change: SentEdit,
  find: () => Promise<string>,
): Promise<EditAnswer> {
  const saved = (name: string | undefined, joined = false) =>
    `Your edit to ${name || "a recipe"} is saved${
      joined ? ", with what was changed at home since" : ""
    }.`;
  if (await namedBefore(ctx, id)) {
    const at = await find().catch(() => undefined);
    return {
      state: "done",
      said: saved(change.name),
      ...(at ? { href: `/recipe/${at}` } : {}),
    };
  }

  const currentSlug = await find();
  const open = `/recipe/${currentSlug}/edit?away=${id}`;
  const refused = (why: string): EditAnswer => ({
    state: "refused",
    why,
    open,
  });
  const { recipe: current } = await getRecipe(ctx, currentSlug);
  const base = change.base as unknown as Recipe;

  const form = new FormData();
  for (const [name, value] of change.form) form.append(name, value);
  const read = parseRecipeFormData(form);
  if (!read.success) {
    const { errors } = recipeFormFailure(read.error);
    const said = Object.values(errors).flatMap((problems) => problems ?? []);
    return refused(`It can’t be saved as it is: ${said.join(". ")}.`);
  }
  const parsed = read.data;

  /* Tags by today's terms on every side: one may have been renamed since. */
  const index = await readTagNameIndex(ctx.contentDirectory);
  const slugOf = (name: string) => tagsForWrite(index, [name]).tags[0];
  const typed = new Map(
    (parsed.tags ?? []).map((name) => [slugOf(name), name] as const),
  );
  const tagged = (values: RecipeFormValues): RecipeFormValues => ({
    ...values,
    tags: tagsForWrite(index, values.tags).tags,
  });
  const was = tagged(recipeToFormValues(base, change.recipe));
  const mine = tagged(formValues(parsed, change.recipe));
  const theirs = tagged(recipeToFormValues(current, currentSlug));

  const { rows } = planMerge(RECIPE_MERGE_FIELDS, was, mine, theirs);
  const values = mergedValues(mine, rows, {});
  const files = formFiles(parsed, base);
  const changedFiles = (["image", "video"] as const).filter(
    (file) => files[file] !== base[file] && files[file] !== current[file],
  );
  const clashes = [
    ...rows
      .filter(({ kind }) => kind === "clash")
      .map(({ field }) => field.label.toLowerCase()),
    ...changedFiles
      .filter((file) => base[file] !== current[file])
      .map((file) => (file === "image" ? "photo" : "video")),
  ];
  if (clashes.length > 0) {
    return refused(
      `The ${list(clashes)} changed at home too. Choose which to keep.`,
    );
  }

  const changed = RECIPE_MERGE_FIELDS.map(({ key }) => key).filter(
    (key) => key !== "slug" && !sameEditValue(values[key], theirs[key]),
  );
  const slug = keepOrProposeSlug(values.slug, currentSlug);
  const href = `/recipe/${slug}`;
  if (
    changed.length === 0 &&
    changedFiles.length === 0 &&
    slug === currentSlug
  ) {
    return { state: "done", said: saved(current.name), href };
  }
  if (slug !== currentSlug && (await slugHolder(ctx, slug, currentSlug))) {
    return refused(`Another recipe has the address “${slug}” by now.`);
  }

  const data: Recipe = { ...current };
  const put = (key: string, value: unknown) => {
    if (value === undefined) delete data[key];
    else data[key] = value;
  };
  for (const key of changed) {
    /* A recipe always has a date, and a name. */
    if (key === "date") data.date = values.date ?? current.date;
    else put(key, stored(values[key]));
  }
  for (const file of changedFiles) put(file, files[file]);
  /* The page's label and its video are the source page's (59b, 71b). */
  if (
    sourceUrlKey(data.source?.url ?? "") !==
    sourceUrlKey(current.source?.url ?? "")
  ) {
    if (isPageLabel(data.nutrition)) delete data.nutrition;
    delete data.pageVideo;
  }
  if (data.video) delete data.pageVideo;

  const tags = changed.includes("tags")
    ? await seatTags(
        ctx,
        values.tags.map((tag) => typed.get(tag) ?? tag),
      )
    : undefined;
  if (tags) put("tags", tags.tags?.length ? tags.tags : undefined);

  const uploads = Object.fromEntries(
    (["image", "video"] as const).map((file): [string, UploadSpec] => [
      file,
      {
        clearFile: changedFiles.includes(file) && !files[file],
        existingFile: isLink(current[file]) ? undefined : current[file],
      },
    ]),
  );
  try {
    const result = await updateContent<
      Recipe,
      RecipeEntryValue,
      RecipeEntryKey
    >({
      config: recipeContentConfig,
      slug,
      currentSlug,
      currentIndexKey: [current.date, currentSlug],
      expectVersion: contentVersion(current),
      data: withVideoTimes(normalizeRecipeText(data)),
      uploads,
      contentDirectory: ctx.contentDirectory,
      author: ctx.author,
      commitMessage: `Update recipe: ${slug}\n\n${changeNote(id)}`,
      onRename: followRecipeRename,
      ...(tags?.alongside ? { alongside: tags.alongside } : {}),
    });
    ctx.onWrite?.({
      contentType: recipeContentConfig.contentType,
      kind: "update",
      result,
      slug,
      ...(slug !== currentSlug ? { previousSlug: currentSlug } : {}),
    });
  } catch (error) {
    if (!(error instanceof FormerSlugConflictError)) throw error;
    return refused(`Another recipe has the address “${slug}” by now.`);
  }
  return { state: "done", said: saved(data.name, rows.length > 0), href };
}
