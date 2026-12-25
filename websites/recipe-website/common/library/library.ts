import type { TermTree } from "@discontent/cms/taxonomies/tree";
import type {
  FeaturedRecipe,
  Group,
  Recipe,
  TagTerm,
} from "../controller/types";
import type { GramsBankEntry } from "../util/gramsBank";
import type { NutritionBank } from "../util/nutritionBank";

/*
 * The library (epic 72a): every recipe, plan and term as one document, which
 * the installed editor reads when the editor itself is out of reach. Both apps
 * publish the same one: the editor at `/library/all` for the app to keep on the
 * device, the public site for the app to read from anywhere. Safe in the
 * browser: types, the version of a record, and the check of what was read.
 */

/** Raised when a reader of the shape before could not draw this one. */
export const LIBRARY_FORMAT = 1;

export type LibraryRecipe = Recipe;
export type LibraryGroup = Group;
export type LibraryTerm = Pick<TagTerm, "description" | "image" | "pinned">;
export type LibraryFeature = Pick<
  FeaturedRecipe,
  "date" | "recipe" | "group" | "term" | "note"
> & { slug: string };

export interface Library {
  format: typeof LIBRARY_FORMAT;
  /**
   * When what is in it was read, in milliseconds: the request at the editor,
   * the build on the public site. The newest of two is the one to show.
   */
  asOf: number;
  recipes: Record<string, LibraryRecipe>;
  /** Each recipe's `recordVersion`, to tell a kept page is of the same one. */
  versions: Record<string, string>;
  groups: Record<string, LibraryGroup>;
  tree: TermTree;
  terms: Record<string, LibraryTerm>;
  features: LibraryFeature[];
  grams: GramsBankEntry[];
  nutrition: NutritionBank;
}

/**
 * `/library/about`: a few bytes to ask for before the library's megabyte, so
 * a phone on mobile data downloads it only when it is newer than its own.
 */
export interface LibraryAbout {
  format: typeof LIBRARY_FORMAT;
  asOf: number;
  recipes: number;
  /** The widths this site has each photo at; none: ask for any. */
  photoWidths?: number[];
  /** What `/library/all` weighs on the way, compressed (the public site's). */
  bytes?: number;
}

/** Where the library a page shows came from. */
export type LibrarySource = "editor" | "site";

/**
 * The fields of a record the library carries: what the pages draw, and
 * nothing a later field adds unasked. The public site's copy is public.
 */
const RECIPE_FIELDS = [
  "name",
  "date",
  "description",
  "image",
  "video",
  "pageVideo",
  "prepTime",
  "cookTime",
  "totalTime",
  "recipeYield",
  "ingredients",
  "instructions",
  "timelines",
  "tags",
  "source",
  "drink",
  "notes",
  "nutrition",
  "formerSlugs",
] as const;

const GROUP_FIELDS = [
  "name",
  "date",
  "kind",
  "description",
  "image",
  "tags",
  "items",
  "formerSlugs",
] as const;

function pick<T extends object>(record: T, fields: readonly string[]): T {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const value = (record as Record<string, unknown>)[field];
    if (value !== undefined) out[field] = value;
  }
  return out as T;
}

export const libraryRecipe = (recipe: Recipe): LibraryRecipe =>
  pick(recipe, RECIPE_FIELDS);

export const libraryGroup = (group: Group): LibraryGroup =>
  pick(group, GROUP_FIELDS);

/**
 * A short stamp of a recipe as the library carries it. The editor's recipe
 * page prints it too (`RECIPE_VERSION_META`), so the worker can tell a kept
 * page of the same recipe from one that has changed since.
 */
export function recipeVersion(recipe: Recipe): string {
  const text = JSON.stringify(libraryRecipe(recipe));
  /* cyrb53: 53 bits, plenty to tell two versions of one recipe apart. */
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The recipe page's `<meta>` that says `recipeVersion` (read by `sw-away.js`). */
export const RECIPE_VERSION_META = "recipe-version";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What was read, if it is a library this build can draw. */
export function parseLibrary(value: unknown): Library | undefined {
  if (!isRecord(value) || value.format !== LIBRARY_FORMAT) return undefined;
  if (typeof value.asOf !== "number") return undefined;
  if (!isRecord(value.recipes) || !isRecord(value.groups)) return undefined;
  if (!isRecord(value.tree) || !isRecord(value.terms)) return undefined;
  return {
    features: [],
    grams: [],
    versions: {},
    ...value,
    nutrition: isRecord(value.nutrition)
      ? (value.nutrition as unknown as NutritionBank)
      : { entries: [] },
  } as unknown as Library;
}
