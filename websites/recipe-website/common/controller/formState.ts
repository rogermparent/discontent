import type {
  DrinkSpec,
  Ingredient,
  InstructionEntry,
  RecipeSource,
  Timeline,
} from "recipe-website-common/controller/types";
import type { PageNutrition } from "recipe-website-common/util/pageNutrition";

// Promoted to @discontent/cms (portfolio rebuild PR 01d). That one import was
// the only thing tying createGenericActions to this site; re-exported here so
// recipe's existing import paths keep working. Imported as well as re-exported
// because `export … from` does not bind the name locally, and RecipeFormState
// below is defined in terms of it.
import type { ContentFormState } from "@discontent/cms/forms/formState";
export type { ContentFormState };

export interface RecipeFormErrors extends Record<string, string[] | undefined> {
  description?: string[];
  name?: string[];
  date?: string[];
  slug?: string[];
}

export type RecipeFormData = {
  name?: string;
  description?: string;
  slug?: string;
  date?: number;
  ingredients?: Ingredient[];
  instructions?: InstructionEntry[];
  timelines?: Timeline[];
  tags?: string[];
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
  recipeYield?: string;
  videoUrl?: string;
  source?: RecipeSource;
  drink?: DrinkSpec;
  notes?: string[];
  /** The source page's nutrition label (58c), from the form's hidden field. */
  nutrition?: PageNutrition;
};

export type RecipeFormState = ContentFormState<
  RecipeFormErrors,
  RecipeFormData
>;

/** What a refusal's own button asks of the edit form's save: "overwrite", "new". */
export const SAVE_AS_FIELD = "saveAs";

/**
 * The id the edit form gives a save. The commit names it, so the same edit
 * sent again from the device, its answer lost, is made once
 * (`docs/away-changes.md`).
 */
export const CHANGE_ID_FIELD = "changeId";
