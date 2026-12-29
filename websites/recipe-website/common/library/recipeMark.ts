import { RECIPE_VERSION_META } from "./library";

/**
 * What a recipe's page says of the recipe it shows, so one site's page can be
 * compared with the other's: whichever way the public site was deployed, its
 * own page tells what it was built from (`docs/send-recipe.md`).
 */
export interface RecipeMark {
  /** `recipeVersion`: everything of it the public site shows. */
  version: string;
  /**
   * Its photo's size in bytes. A new photo often has the old one's name
   * (`image.jpg`), and the name is all that `version` has of it.
   */
  photo?: string;
}

const RECIPE_PHOTO_META = "recipe-photo";

/** A recipe page's `other` metadata. */
export const markMetadata = ({
  version,
  photo,
}: RecipeMark): Record<string, string> => ({
  [RECIPE_VERSION_META]: version,
  ...(photo ? { [RECIPE_PHOTO_META]: photo } : {}),
});

const content = (html: string, name: string) =>
  new RegExp(`<meta name="${name}" content="([0-9a-z]+)"`).exec(html)?.[1];

/** What a page says; undefined for one built before pages said it. */
export function readMark(html: string): RecipeMark | undefined {
  const version = content(html, RECIPE_VERSION_META);
  if (!version) return undefined;
  const photo = content(html, RECIPE_PHOTO_META);
  return { version, ...(photo ? { photo } : {}) };
}

/** The same recipe, photo and all; a photo only one of them tells is no word. */
export const sameMark = (a: RecipeMark, b: RecipeMark): boolean =>
  a.version === b.version &&
  (a.photo === b.photo || a.photo === undefined || b.photo === undefined);
