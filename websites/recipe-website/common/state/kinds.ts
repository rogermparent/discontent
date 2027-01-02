/**
 * Everything the app's stored state holds (`appState.ts`), in one place.
 * What is still kept elsewhere, and should come here: `docs/app-state.md`.
 */
import { HALF_DAY_MS } from "../context/PageKeeper";
import type { ReadyPlan } from "../util/readyBy";
import type { PartyPlan } from "../util/partyAmounts";
import { TIMER_LONGEST_MS } from "../util/kitchenTimers";
import type { DishAnswer } from "../util/planLookBack";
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

/**
 * The scale a recipe opens at, as typed: what was set on it, unless the
 * link's own (`?scale=`) stands. Undefined is as written.
 */
export function openingScale(
  kept: RecipeScale | undefined,
  link: string | null,
): string | undefined {
  return kept && (link === null || kept.over === link)
    ? kept.input
    : (link ?? undefined);
}

export type CookLayout = "step" | "list";

/** How far a cook has got, by recipe and path (`View/Ticks/cookProgress.ts`). */
export interface CookProgress {
  /** The steps done and the lines gathered, by their words (`tickKeys`). */
  done: string[];
  gathered: string[];
  /** The cook view's step, once it has been moved, and its layout. */
  step?: number;
  layout?: CookLayout;
}

const words = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((each): each is string => typeof each === "string")
    : [];

/** The ticks on a recipe's page and in its cook view, one set: 12 hours, as
 * its scale (D5). */
export const cookProgress = defineState<CookProgress>({
  name: "cook-progress",
  forMs: HALF_DAY_MS,
  personal: true,
  read(value) {
    if (typeof value !== "object" || value === null) return undefined;
    const { done, gathered, step, layout } = value as Partial<CookProgress>;
    return {
      done: words(done),
      gathered: words(gathered),
      ...(Number.isInteger(step) && step! >= 0 ? { step } : {}),
      ...(layout === "step" || layout === "list" ? { layout } : {}),
    };
  },
});

/** When a recipe was being cooked, by recipe and path
 * (`View/Ticks/cookClock.ts`), in milliseconds. */
export interface CookClock {
  /** The cook view opened with nothing ticked yet. */
  opened?: number;
  /** Each tick, the first one first. */
  ticks: number[];
  /** Begun on another screen: this one can't say how long it took. */
  partial?: true;
}

/** As long as the ticks it is read from. */
export const cookClock = defineState<CookClock>({
  name: "cook-clock",
  forMs: HALF_DAY_MS,
  personal: true,
  read(value) {
    if (typeof value !== "object" || value === null) return undefined;
    const { opened, ticks, partial } = value as Partial<CookClock>;
    return {
      ...(typeof opened === "number" ? { opened } : {}),
      ticks: Array.isArray(ticks)
        ? ticks.filter((each) => typeof each === "number")
        : [],
      ...(partial ? { partial: true } : {}),
    };
  },
});

/**
 * What is used instead today, by recipe ("Out of it?", `View/Swaps`): the
 * line's name among the recipe's lines (`tickKeys`) → the swap's id. 12
 * hours, as its scale and ticks.
 */
export const swapsToday = defineState<Record<string, string>>({
  name: "swaps-today",
  forMs: HALF_DAY_MS,
  personal: true,
  read: (value) =>
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((id) => typeof id === "string")
      ? (value as Record<string, string>)
      : undefined,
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

/** Ingredients laid out by prep group, on every recipe that has any: this
 * device's. */
export const byPrepGroup = defineState<boolean>({
  name: "prep-groups",
  read: (value) => (typeof value === "boolean" ? value : undefined),
});

/** Shop holds the screen awake; false on a device where it was turned off. */
export const shopScreenOn = defineState<boolean>({
  name: "shop-screen-on",
  read: (value) => (typeof value === "boolean" ? value : undefined),
});

/**
 * What of a plan's make-ahead work has been started, by plan slug
 * (`PrepTask.key`, which carries the day it is eaten): the plan page's and the
 * homepage's ticks are the same ones. A month outlasts any plan's run-up.
 */
export const planStarted = defineState<string[]>({
  name: "plan-started",
  forMs: 31 * 24 * 60 * 60_000,
  personal: true,
  read: (value) =>
    Array.isArray(value) && value.every((key) => typeof key === "string")
      ? value
      : undefined,
});

/** What of a plan's shared chopping is done, by plan slug (`CutJob.key`). */
export const planChopped = defineState<string[]>({
  name: "plan-chopped",
  forMs: 31 * 24 * 60 * 60_000,
  personal: true,
  read: (value) =>
    Array.isArray(value) && value.every((key) => typeof key === "string")
      ? value
      : undefined,
});

/** "How did it go?" on a finished plan (`planLookBack.ts`), not saved yet. */
export interface LookBackDraft {
  /** "Not now": this device stops asking about it. */
  later?: true;
  /** By row (`tickKeys`). */
  answers?: Record<string, DishAnswer>;
  /** And what each was before it was touched: another device may save since. */
  was?: Record<string, DishAnswer>;
}

/** By plan slug, for as long as a plan's page asks. */
export const lookBackDraft = defineState<LookBackDraft>({
  name: "look-back",
  forMs: 31 * 24 * 60 * 60_000,
  personal: true,
  read(value) {
    if (typeof value !== "object" || value === null) return undefined;
    const { later, answers, was } = value as Partial<LookBackDraft>;
    return {
      ...(later === true ? { later } : {}),
      ...(typeof answers === "object" && answers !== null ? { answers } : {}),
      ...(typeof was === "object" && was !== null ? { was } : {}),
    };
  },
});

/** A meal on the clock ("Eat at", `dinnerClock.ts`). */
export interface DinnerPlan {
  /** Minutes past midnight of the day it is eaten; past 1440 when it slid. */
  at: number;
  /** By row: minutes after the meal starts (negative: before), or left out. */
  shifts?: Record<string, number | "out">;
  /** Rows whose make-ahead waits are done on the day after all. */
  today?: string[];
  /** By `stepKey`: when it was started, and when it was due (ms). */
  started?: Record<string, { at: number; due: number }>;
  /**
   * This device says when to start each step of the meal eaten then (ms), as it
   * was set here; another day's with the same time says nothing by itself.
   */
  alerts?: number | "off";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** By plan slug, `~` and the meal where the plan has several. */
export const dinnerPlan = defineState<DinnerPlan>({
  name: "dinner-clock",
  forMs: 31 * 24 * 60 * 60_000,
  personal: true,
  read(value) {
    const { at, shifts, today, started, alerts } = (value ??
      {}) as Partial<DinnerPlan>;
    return typeof at === "number" &&
      Number.isFinite(at) &&
      (shifts === undefined ||
        (isRecord(shifts) &&
          Object.values(shifts).every(
            (each) => typeof each === "number" || each === "out",
          ))) &&
      (today === undefined || Array.isArray(today)) &&
      (started === undefined ||
        (isRecord(started) &&
          Object.values(started).every(
            (each) =>
              isRecord(each) &&
              typeof each.at === "number" &&
              typeof each.due === "number",
          )))
      ? {
          at,
          ...(shifts ? { shifts } : {}),
          ...(today ? { today } : {}),
          ...(started ? { started } : {}),
          ...(alerts === "off" || typeof alerts === "number" ? { alerts } : {}),
        }
      : undefined;
  },
});

/** When one recipe should be ready ("Ready by", `readyBy.ts`), by recipe and
 * path (`cookAbout`), since a step's number is its path's. */
export const readyBy = defineState<ReadyPlan>({
  name: "ready-by",
  forMs: 31 * 24 * 60 * 60_000,
  personal: true,
  read(value) {
    const { ready, longer, started } = (value ?? {}) as Partial<ReadyPlan>;
    return typeof ready === "number" &&
      Number.isFinite(ready) &&
      (started === undefined ||
        (isRecord(started) &&
          Object.values(started).every(
            (each) =>
              isRecord(each) &&
              typeof each.at === "number" &&
              typeof each.due === "number",
          )))
      ? {
          ready,
          ...(longer === true ? { longer } : {}),
          ...(started ? { started } : {}),
        }
      : undefined;
  },
});

/** A dish on the go in the cook view (`components/CookingNow`). */
export interface CookingDish {
  slug: string;
  name: string;
  /** What its ticks are kept under (`cookAbout`). */
  about: string;
  /** What its address carries: a plan's scale, pick and fill-ins, or "". */
  query: string;
  /** The cook view's step, from 0, and how many there are. */
  step: number;
  of: number;
  /** Something in it is ticked, or a step was moved to. */
  started: boolean;
  /** When it was last opened or moved on (ms). */
  at: number;
}

/** One list, in the order they were opened: the dish row and the strip on
 * other pages. Each dish counts for 12 hours, as its ticks do. */
export const cookingNow = defineState<CookingDish[]>({
  name: "cooking-now",
  forMs: HALF_DAY_MS,
  personal: true,
  read: (value) =>
    Array.isArray(value)
      ? (value as Partial<CookingDish>[]).filter(
          (dish): dish is CookingDish =>
            typeof dish?.slug === "string" &&
            typeof dish.name === "string" &&
            typeof dish.about === "string" &&
            typeof dish.query === "string" &&
            typeof dish.step === "number" &&
            typeof dish.of === "number" &&
            typeof dish.started === "boolean" &&
            typeof dish.at === "number" &&
            Date.now() - dish.at < HALF_DAY_MS,
        )
      : undefined,
});

/** A kitchen timer, and the window that has it (`View/Timers/timerKeeper.ts`). */
export interface KeptTimer {
  by: string;
  /** Read by `keptTimers`: another version may have written it. */
  timer: unknown;
}

/** By `timerKey`: one entry a timer, so two windows, or two timers, never
 * write over each other. The longest a timer runs, and as long after it as a
 * finished one is still wanted. */
export const keptTimer = defineState<KeptTimer>({
  name: "kitchen-timer",
  forMs: TIMER_LONGEST_MS + HALF_DAY_MS,
  personal: true,
  read(value) {
    const { by, timer } = (value ?? {}) as Partial<KeptTimer>;
    return typeof by === "string" && isRecord(timer)
      ? { by, timer }
      : undefined;
  },
});

/** The editor last said that this device gets no timer alerts. */
export const timerAlertsOff = defineState<boolean>({
  name: "timer-alerts-off",
  read: (value) => (value === true ? true : undefined),
});

/** The cook view reads each step aloud: this screen's, for as long as it is
 * today's cooking. */
export const readAloud = defineState<boolean>({
  name: "read-aloud",
  forMs: HALF_DAY_MS,
  read: (value) => (value === true ? true : undefined),
});

/** What this screen shares of its cooking with the others
 * (`util/kitchenLink.ts`). */
export interface CookingScreen {
  /** Names this screen to the editor. */
  id: string;
  /** The kitchen it cooks in, and whether another screen has too. */
  kitchen?: string;
  shared?: boolean;
  /** What that kitchen was last known to have. */
  keys?: string[];
  /** Changed here and not yet sent. */
  unsent?: string[];
  /** Kitchens answered "Not now". */
  notNow?: string[];
}

export const cookingScreen = defineState<CookingScreen>({
  name: "cooking-screen",
  personal: true,
  read(value) {
    const { id, kitchen, shared, keys, unsent, notNow } = (value ??
      {}) as Partial<CookingScreen>;
    return typeof id === "string" && id.length >= 8
      ? {
          id,
          ...(typeof kitchen === "string" ? { kitchen } : {}),
          ...(shared === true ? { shared } : {}),
          keys: words(keys),
          unsent: words(unsent),
          notNow: words(notNow),
        }
      : undefined;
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

const isCount = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 0;

/** The party being shopped for (`/drinks/party`): a month outlasts any. */
export const drinkParty = defineState<PartyPlan>({
  name: "drink-party",
  forMs: 31 * 24 * 60 * 60_000,
  personal: true,
  read(value) {
    const { people, sober, hours, toast, items, rules, off } = (value ??
      {}) as Partial<PartyPlan>;
    return isCount(people) &&
      isCount(sober) &&
      isCount(hours) &&
      typeof toast === "boolean" &&
      Array.isArray(items) &&
      items.every(
        (item) =>
          typeof item?.id === "string" &&
          (item.count === undefined || isCount(item.count)),
      ) &&
      isRecord(rules) &&
      Object.values(rules).every(
        (each) => typeof each === "number" && each >= 0,
      ) &&
      Array.isArray(off)
      ? ({
          people,
          sober,
          hours,
          toast,
          items,
          rules,
          off: words(off),
        } as PartyPlan)
      : undefined;
  },
});

/** Where guests open the public site, when this device was told otherwise
 * than Settings › Export › Site address, which a mirror gets from the
 * workstation. The drinks menu's code and "Send this recipe" go by it. */
export const publicAddress = defineState<string>({
  name: "public-address",
  read: (value) => (typeof value === "string" ? value : undefined),
});

/** Where this device's todo app is, for "To my todo app" on a list's Export. */
export const todoAddress = defineState<string>({
  name: "todo-address",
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

/**
 * The pages picked for the phone's bottom bar, by address
 * (`phoneBarItems`); none kept is the bar as it comes. This device's.
 */
export const phoneBar = defineState<string[]>({
  name: "phone-bar",
  read: (value) => {
    const picked = words(value);
    return picked.length > 0 ? picked : undefined;
  },
});

/** "Not now" to installing the public site: not offered for three months. */
export const installHidden = defineState<boolean>({
  name: "install-hidden",
  forMs: 90 * 24 * 60 * 60_000,
  read: (value) => (value === true ? true : undefined),
});

/** How many lines were left to buy, and on which list. */
export interface ShoppingLeft {
  list: string;
  left: number;
  /** When it was read or shown (ms). */
  at: number;
}

/** The count on the bottom bar's Shopping, as last known (editor only: the
 * public site reads its own lists). */
export const shoppingLeft = defineState<ShoppingLeft>({
  name: "shopping-left",
  forMs: 7 * 24 * 60 * 60_000,
  personal: true,
  read(value) {
    const { list, left, at } = (value ?? {}) as Partial<ShoppingLeft>;
    return typeof list === "string" &&
      Number.isInteger(left) &&
      left! >= 0 &&
      typeof at === "number"
      ? { list, left: left!, at }
      : undefined;
  },
});

/** Which of the app's changes this device was told (`whatsNew/whatsNew.ts`). */
export interface NewsSeen {
  /** The changes' ids, newest first. */
  seen: string[];
  /** When the list was last read (ms); null: before this device kept count. */
  at: number | null;
}

export const newsSeen = defineState<NewsSeen>({
  name: "news-seen",
  read(value) {
    const { seen, at } = (value ?? {}) as Partial<NewsSeen>;
    return Array.isArray(seen) && (at === null || typeof at === "number")
      ? { seen: words(seen), at }
      : undefined;
  },
});

/** How much of the window the page beside another has, in per cent: this
 * device's (`docs/side-by-side.md`). */
export const besideShare = defineState<number>({
  name: "beside-share",
  read: (value) =>
    typeof value === "number" && value >= 25 && value <= 75 ? value : undefined,
});

/** The editor's settings that its pages drawn without it go by (72a). */
export interface AwaySettings {
  /** When the editor said so (ms): a page it drew earlier doesn't undo it. */
  at: number;
  region?: string;
  timeZone?: string;
}

export const awaySettings = defineState<AwaySettings>({
  name: "away-settings",
  personal: true,
  read(value) {
    const { at, region, timeZone } = (value ?? {}) as Record<string, unknown>;
    if (typeof at !== "number") return undefined;
    return {
      at,
      ...(typeof region === "string" ? { region } : {}),
      ...(typeof timeZone === "string" ? { timeZone } : {}),
    };
  },
});
