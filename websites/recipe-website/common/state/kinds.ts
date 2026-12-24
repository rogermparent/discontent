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

/** The drinks menu being made for guests (`/drinks/menu`): slugs, not names,
 * so a renamed or deleted drink is found out when it is next shown. */
export interface DrinkMenuDraft {
  title: string;
  also: string;
  drinks: string[];
}

export const drinkMenu = defineState<DrinkMenuDraft>({
  name: "drink-menu",
  personal: true,
  read(value) {
    const { title, also, drinks } = (value ?? {}) as Partial<DrinkMenuDraft>;
    return typeof title === "string" &&
      typeof also === "string" &&
      Array.isArray(drinks) &&
      drinks.every((slug) => typeof slug === "string")
      ? { title, also, drinks }
      : undefined;
  },
});

/** The round being made (`/drinks/round`). */
export interface DrinkRoundState {
  items: { slug: string; count: number }[];
  /** Pouring it, not still choosing. */
  pouring: boolean;
  /** Ticks, by what was ticked. */
  done: string[];
}

/** 12 hours, as the cook view's ticks: last party's round is over. */
export const drinkRound = defineState<DrinkRoundState>({
  name: "drink-round",
  forMs: HALF_DAY_MS,
  personal: true,
  read(value) {
    const { items, pouring, done } = (value ?? {}) as Partial<DrinkRoundState>;
    return Array.isArray(items) &&
      items.every(
        (item) =>
          typeof item?.slug === "string" && Number.isInteger(item.count),
      ) &&
      typeof pouring === "boolean" &&
      Array.isArray(done)
      ? { items, pouring, done }
      : undefined;
  },
});

/** Where guests open the public site, when this device was told otherwise
 * than Settings › Export › Site address (a mirror has no such setting). */
export const publicAddress = defineState<string>({
  name: "public-address",
  read: (value) => (typeof value === "string" ? value : undefined),
});

/** A form's unsaved work (70d), as `draftKeeper.ts` writes it. */
export interface Draft {
  /** When it was last typed in. */
  at: number;
  /** The open form that writes it; empty when it was put aside. */
  by: string;
  /** What to call it: the name typed so far. */
  title: string;
  /** The version of the item it was made over; null for a new one. */
  over: string | null;
  /** Files picked in the form, by name: they are not kept. */
  files: string[];
  /** What the form holds, in the form's own shape. */
  held: unknown;
}

/** D6: seven days from the last change. */
export const DRAFT_MS = 7 * 24 * 60 * 60_000;

export const draft = defineState<Draft>({
  name: "draft",
  forMs: DRAFT_MS,
  personal: true,
  read(value) {
    const { at, by, title, over, files, held } = (value ??
      {}) as Partial<Draft>;
    return typeof at === "number" &&
      typeof by === "string" &&
      typeof title === "string" &&
      (over === null || typeof over === "string") &&
      Array.isArray(files) &&
      files.every((name) => typeof name === "string") &&
      typeof held === "object" &&
      held !== null
      ? { at, by, title, over, files, held }
      : undefined;
  },
});
