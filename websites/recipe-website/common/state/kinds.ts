/**
 * Everything the app's stored state holds (`appState.ts`), in one place.
 * What is still kept elsewhere, and should come here: `docs/app-state.md`.
 */
import { HALF_DAY_MS } from "../context/PageKeeper";
import { defineState } from "./appState";

/** The scale a reader set on a recipe, by slug. */
export interface RecipeScale {
  /** As typed: "2", "1/2"; empty is 1×. */
  input: string;
  /** The `?scale=` link it was set over, or null on the plain page. */
  over: string | null;
}

/** 12 hours, as the cook view's ticks (D5): last week's double batch should
 * not meet today's cook. */
export const recipeScale = defineState<RecipeScale>({
  name: "recipe-scale",
  forMs: HALF_DAY_MS,
  personal: true,
  read(value) {
    const { input, over } = (value ?? {}) as Partial<RecipeScale>;
    return typeof input === "string" &&
      (over === null || typeof over === "string")
      ? { input, over }
      : undefined;
  },
});

/** The cook view's step, ticks and layout in the installed app (D5), as
 * `cookProgress.ts` writes them. */
export const cookView = defineState<string>({
  name: "cook-view",
  forMs: HALF_DAY_MS,
  personal: true,
  read: (value) => (typeof value === "string" ? value : undefined),
});

/** "Show grams" on every recipe (51f): this device's. */
export const showGrams = defineState<boolean>({
  name: "show-grams",
  read: (value) => (typeof value === "boolean" ? value : undefined),
  before(storage) {
    const value = storage.getItem("recipe-show-grams");
    return value === null ? undefined : value === "1";
  },
});
