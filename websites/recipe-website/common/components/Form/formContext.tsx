"use client";

import { createContext, useContext } from "react";
import { useForm } from "@tanstack/react-form";
import { ImportedRecipe } from "recipe-website-common/util/importRecipeData";
import { recipeToFormValues } from "./formValues";

export { recipeToFormValues };
export type { RecipeFormValues } from "./formValues";

/** Creates the recipe form instance. Used by RecipeFormShell. */
export function useRecipeFormInstance(
  recipe?: Partial<ImportedRecipe>,
  slug?: string,
) {
  return useForm({
    defaultValues: recipeToFormValues(recipe, slug),
  });
}

export type RecipeForm = ReturnType<typeof useRecipeFormInstance>;

const RecipeFormContext = createContext<RecipeForm | undefined>(undefined);

export const RecipeFormProvider = RecipeFormContext.Provider;

export function useRecipeForm(): RecipeForm {
  const form = useContext(RecipeFormContext);
  if (!form) {
    throw new Error("useRecipeForm must be used within a RecipeFormShell");
  }
  return form;
}
