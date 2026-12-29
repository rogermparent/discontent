/**
 * A recipe form's draft (70d): what is kept of it, and how it goes back in.
 * The form's values, the picture and video inputs outside them (never a
 * file: `files` names those), and every mark on a change a model made, which
 * has to be there still when the draft comes back (D6).
 */
import type { Recipe } from "../../controller/types";
import { sameEditValue, type EditField } from "../../util/editRequest";
import type { ImportedRecipe } from "../../util/importRecipeData";
import type { RecipeFormValues } from "./formValues";
import type { FillMarks } from "./fillMarks";
import type { PictureInputs } from "./pictureCarry";
import { changedFields } from "./sections";

export interface RecipeDraft {
  /** The form as a recipe, with what the values miss (a picture's address). */
  recipe: Partial<ImportedRecipe>;
  slug: string;
  /** What it was made over, for a merge when that changed; none for a new one. */
  base?: { recipe: Recipe; slug: string };
  marks?: FillMarks;
  pictures?: PictureInputs;
  /** The marks held outside the form, by who holds them (`draftParts.tsx`). */
  parts?: Record<string, unknown>;
  /** The edit kept away from home that it goes on from (`outbox/`). */
  away?: string;
  /** The new-recipe page's Start from. */
  start?: Record<string, string>;
}

/** The form's values as a recipe, over the stored one (its picture, video…). */
export function valuesAsRecipe(
  stored: Partial<ImportedRecipe>,
  values: RecipeFormValues | undefined,
): Partial<ImportedRecipe> {
  if (!values) return stored;
  const { drink, source, ...rest } = values;
  const hasDrink = Object.values(drink).some((part) => part.trim());
  const hasSource = Object.values(source).some((part) => part.trim());
  return {
    ...stored,
    ...Object.fromEntries(
      Object.entries(rest).filter(([, value]) => value !== undefined),
    ),
    drink: hasDrink
      ? (Object.fromEntries(
          Object.entries(drink).filter(([, part]) => part.trim()),
        ) as Recipe["drink"])
      : undefined,
    source: hasSource ? source : undefined,
  };
}

/** The inputs without their files, and the files' names. */
export function keptPictures(inputs: PictureInputs | undefined): {
  pictures?: PictureInputs;
  files: string[];
} {
  const { imageFile, videoFile, ...words } = inputs ?? {};
  return {
    ...(Object.keys(words).length > 0 ? { pictures: words } : {}),
    files: [imageFile, videoFile].flatMap((file) => (file ? [file.name] : [])),
  };
}

/** No field differs from `base`, and no picture or video was set. */
export function sameRecipeForm(
  base: RecipeFormValues,
  values: RecipeFormValues,
  pictures: PictureInputs | undefined,
): boolean {
  return changedFields(base, values).length === 0 && !pictures;
}

/**
 * The marks still true of the form: a field that no longer holds what was
 * `left` in it has been changed by hand since, and is the person's. The form
 * the draft goes back into can't tell, since it starts from the draft.
 */
export function marksStillHeld(
  marks: FillMarks | undefined,
  left: RecipeFormValues | undefined,
  values: RecipeFormValues,
): FillMarks | undefined {
  if (!marks || !left) return marks;
  const holds = (field: string) =>
    !(field in values) ||
    sameEditValue(
      values[field as keyof RecipeFormValues],
      left[field as keyof RecipeFormValues],
    );
  const { edited } = marks;
  const still = edited?.fields.filter((field) =>
    sameEditValue(values[field], edited.after[field]),
  );
  const only = <T extends object>(of: T, fields: readonly EditField[]): T =>
    Object.fromEntries(
      Object.entries(of).filter(([field]) =>
        (fields as readonly string[]).includes(field),
      ),
    ) as T;
  const { edited: _edited, ...rest } = marks;
  return {
    ...rest,
    filled: marks.filled.filter(holds),
    estimated: marks.estimated.filter(holds),
    ...(edited && still?.length
      ? {
          edited: {
            ...edited,
            fields: still,
            accepted: edited.accepted.filter((field) => still.includes(field)),
            before: only(edited.before, still),
            after: only(edited.after, still),
          },
        }
      : {}),
  };
}
