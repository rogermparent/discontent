import type {
  Ingredient,
  InstructionEntry,
  Timeline,
} from "../../controller/types";
import type { ImportedRecipe } from "../../util/importRecipeData";

/* Apart from `formContext.tsx`, a client module: the editor's own side reads a
 * recipe as its form's values too, to join two edits of it. */

/**
 * The controlled subset of the recipe form managed by TanStack Form. Fields
 * are migrated to this incrementally; inputs not yet listed here still submit
 * via their uncontrolled `name` attributes (the form posts FormData either way).
 */
export interface RecipeFormValues {
  name: string;
  slug: string;
  description: string;
  recipeYield: string;
  tags: string[];
  ingredients: Ingredient[];
  instructions: InstructionEntry[];
  timelines: Timeline[];
  prepTime: number;
  cookTime: number;
  totalTime: number;
  date?: number;
  /**
   * Provenance (D6/22a). Flat empty strings rather than an optional object:
   * the three inputs are always mounted, and `parseRecipeFormData` is what
   * collapses an untouched block back to no `source` at all.
   */
  source: { url: string; name: string; author: string };
  /**
   * The drink spec (25a), flat empty strings for the same reason `source` is:
   * the inputs are always mounted, and `parseRecipeFormData` collapses an
   * all-blank block back to no `drink`. `method` is `""` for "not set".
   */
  drink: { method: string; glass: string; ice: string; garnish: string };
  /** The recipe's own notes (47j), one markdown string a row. */
  notes: string[];
}

export function recipeToFormValues(
  recipe?: Partial<ImportedRecipe>,
  slug?: string,
): RecipeFormValues {
  return {
    name: recipe?.name ?? "",
    slug: slug ?? "",
    description: recipe?.description ?? "",
    recipeYield: recipe?.recipeYield ?? "",
    tags: recipe?.tags ?? [],
    ingredients: recipe?.ingredients ?? [],
    instructions: recipe?.instructions ?? [],
    timelines: recipe?.timelines ?? [],
    prepTime: recipe?.prepTime ?? 0,
    cookTime: recipe?.cookTime ?? 0,
    totalTime: recipe?.totalTime ?? 0,
    date: recipe?.date,
    source: {
      url: recipe?.source?.url ?? "",
      name: recipe?.source?.name ?? "",
      author: recipe?.source?.author ?? "",
    },
    drink: {
      method: recipe?.drink?.method ?? "",
      glass: recipe?.drink?.glass ?? "",
      ice: recipe?.drink?.ice ?? "",
      garnish: recipe?.drink?.garnish ?? "",
    },
    notes: recipe?.notes ?? [],
  };
}
