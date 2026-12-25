/**
 * The curator's Build it panel's ask (66b, Roger 2026-12-18: "all
 * suggestions features should just be on their own page maybe along with
 * the week plan sharing a UI to construct a suggestion request prompt";
 * 66e moved it from `/suggest` into `/curator`'s Ask step: "seamlessly
 * linking the two"). One set of choices composes one plain-text ask the
 * curator already reads, and the intent it runs as — written into the ask
 * box, never started until Start. The choices go with the run (`built`,
 * `checkBuilt`) so "Change and run again" sets them back exactly.
 *
 * **Every phrase is one the curator's code reads**, and nothing else: no
 * new intent, no change to `controller/agent/intents/*`. Each line below
 * names the reader; `test/curatorAskComposer.test.ts` runs the composed asks
 * through those readers.
 *
 * - **Tonight** — with what's on hand: "What can I make for dinner
 *   tonight?" (the pantry intent's "what can I make", 54c: it judges
 *   what's on hand); else "Which of my recipes would work for dinner
 *   tonight?" (mine's "which of my", 51c: a search and the judge).
 * - **A few new dishes** — "Find 3 new weeknight recipes I don't already
 *   have" (online: "don't already have", 51b; the count before
 *   "recipes", `askedCount`; "weeknight" is 45 minutes, 63b), then the
 *   wishes: "made with A, made with B" are musts, each its own, and
 *   "maybe with C" nice (60b's bound and hedged wishes; a must the reader
 *   won't hold is shown as read nice, `wishReads`).
 * - **A week of dinners** — "Plan 5 dinners this week for 2" (plan, and a
 *   one-meal days plan: 58e1's span, 60a; "for 2" the people, 53a; one
 *   dinner is "Plan 1 day of dinners for 2"), then the kinds ("fish
 *   twice", "a bean or lentil dinner", 63f) that fit the dinners.
 * - **Whole days** — "Plan 5 days for 2" (58e1: every meal of My days),
 *   then the kinds. Both take "use up what's on hand" last (R15).
 *
 * Dropped, because nothing reads them where they'd go (Db2): people for
 * Tonight and a few dishes (neither scales), time for plans (63b's
 * weeknight is the online search's), and a Must for a plan's kinds (a count
 * is a must and a weight nice, by the words: 63f).
 *
 * Browser-safe and pure.
 */

import { readPlanKind } from "recipe-website-common/util/planKinds";
import { USE_UP_ON_HAND } from "recipe-website-common/util/planUseUp";
import {
  BUILD_WISH_TEXT_MAX,
  BUILD_WISHES_MAX,
  COUNT_BOUNDS,
  PEOPLE_BOUNDS,
  SUGGEST_KINDS,
  wishWords,
  type SuggestWish,
} from "recipe-website-common/util/suggestCore";
import { boundInAsk, type Wish } from "./wishes";

/** What the person wants suggested. */
export const SUGGEST_WHATS = ["tonight", "dishes", "week", "days"] as const;
export type SuggestWhat = (typeof SUGGEST_WHATS)[number];

/** The curator intent each choice runs as (a subset of `AgentIntent`). */
export type SuggestIntent = "pantry" | "mine" | "online" | "plan";

export type { SuggestWish };

export interface AskSpec {
  what: SuggestWhat;
  /** Dishes: how many recipes; a week: how many dinners; days: how many days. */
  count: number;
  /** A week or whole days: how many people (My days' by default). */
  people: number;
  /** Tonight: from what's on hand ("What can I make"). */
  onHand: boolean;
  /** A few dishes: 45 minutes or less (63b's "weeknight"). */
  weeknight: boolean;
  /** A few dishes: ingredients or styles, must or nice. */
  wishes: readonly SuggestWish[];
  /** A week or whole days: kinds of dinner (`SUGGEST_KINDS`' words). */
  kinds: readonly string[];
  /** R15: a week or whole days that use up what's on hand. */
  useUp?: true;
}

/*
 * 68s (f05): the kinds, the bounds, the wish caps and `wishWords` are the
 * builder's shared core (`common/util/suggestCore.ts`), which the export's
 * Suggestions reads too; re-exported here for the curator's callers.
 */
export {
  BUILD_WISH_TEXT_MAX,
  BUILD_WISHES_MAX,
  COUNT_BOUNDS,
  PEOPLE_BOUNDS,
  SUGGEST_KINDS,
  wishWords,
};

/** "A", "A and B", "A, B and C". */
function andList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * How each wish of a few new dishes reads (66b review): a must the
 * curator's own reader (`boundInAsk`, 60b) won't hold — "a sauce that's
 * creamy" (a clause, not a thing the dish is made with) — is said to be
 * read as nice to have, so the chip never claims more than the run does.
 */
export function wishReads(
  spec: Pick<AskSpec, "wishes"> & Partial<AskSpec>,
  prompt: string,
): Array<SuggestWish & { held: boolean }> {
  return spec.wishes.map((wish) => {
    const text = wishWords(wish.text);
    return {
      ...wish,
      held: !wish.must || (text !== "" && boundInAsk(text, prompt)),
    };
  });
}

/** What a kind asks of a plan of `dinners` dinners (66b review). */
export interface KindFit {
  kind: string;
  /** How many dinners it needs (a count); none for a weight. */
  needs?: number;
  /** It can't hold: it needs more dinners than the plan has. */
  over: boolean;
  /** It is every dinner of a vegetarian kind: the plan's diet (63f's `kindIsDiet`). */
  diet: boolean;
}

/**
 * Each kind against the plan's dinners: one that needs more dinners than
 * there are is left out of the ask (and its chip says so); a vegetarian
 * count over every dinner makes the whole plan vegetarian (the planner's
 * `kindIsDiet`), said beside the chip. `total` is what the kinds picked
 * need together, which may be more than the dinners.
 */
export function kindFits(
  kinds: readonly string[],
  dinners: number,
): { fits: KindFit[]; total: number } {
  const fits = SUGGEST_KINDS.map((kind): KindFit => {
    const read = readPlanKind(kind);
    const needs = read?.count;
    return {
      kind,
      ...(needs !== undefined ? { needs } : {}),
      over: needs !== undefined && needs > dinners,
      diet:
        needs !== undefined &&
        needs === dinners &&
        (read?.kinds.includes("vegetarian") ?? false),
    };
  });
  const total = fits
    .filter((fit) => kinds.includes(fit.kind) && !fit.over)
    .reduce((sum, fit) => sum + (fit.needs ?? 0), 0);
  return { fits, total };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** The intent each choice runs as. */
export function intentFor(
  spec: Pick<AskSpec, "what" | "onHand">,
): SuggestIntent {
  switch (spec.what) {
    case "tonight":
      return spec.onHand ? "pantry" : "mine";
    case "dishes":
      return "online";
    default:
      return "plan";
  }
}

/** The ask the choices compose, and the intent it runs as. */
export function composeAsk(spec: AskSpec): {
  prompt: string;
  intent: SuggestIntent;
} {
  const intent = intentFor(spec);
  if (spec.what === "tonight") {
    return {
      intent,
      prompt: spec.onHand
        ? "What can I make for dinner tonight?"
        : "Which of my recipes would work for dinner tonight?",
    };
  }
  const { min, max } = COUNT_BOUNDS[spec.what];
  const count = clamp(spec.count, min, max);
  if (spec.what === "dishes") {
    const wishes = spec.wishes
      .map((wish) => ({ ...wish, text: wishWords(wish.text) }))
      .filter((wish) => wish.text !== "");
    const musts = wishes.filter((wish) => wish.must).map((wish) => wish.text);
    const nices = wishes.filter((wish) => !wish.must).map((wish) => wish.text);
    /* 66b review: each must its own "made with" — one list is cut where
     * an item isn't a thing ("one pot", "make-ahead"), and the rest of it
     * with it. The nice ones share one hedged list: nice either way. */
    const parts = [
      `Find ${count} new ${spec.weeknight ? "weeknight " : ""}${count === 1 ? "recipe" : "recipes"} I don't already have`,
      ...musts.map((must) => `made with ${must}`),
      ...(nices.length > 0 ? [`maybe with ${andList(nices)}`] : []),
    ];
    return { intent, prompt: parts.join(", ") };
  }
  const people = clamp(spec.people, PEOPLE_BOUNDS.min, PEOPLE_BOUNDS.max);
  /* A kind that needs more dinners than the plan has is left out. */
  const { fits } = kindFits(spec.kinds, count);
  const kinds = fits
    .filter((fit) => spec.kinds.includes(fit.kind) && !fit.over)
    .map((fit) => fit.kind);
  /*
   * A week of dinners: "N dinners" is the planner's count of days with
   * dinner as the only meal (`MEALS_COUNT`, 60a), and "this week" is the
   * span that makes it a days plan (`isDaysAsk`) from today on. The count
   * reads plurals only, so one dinner is "1 day of dinners" (else "this
   * week" alone reads as 7 days).
   */
  const head =
    spec.what === "week"
      ? count === 1
        ? `Plan 1 day of dinners for ${people}`
        : `Plan ${count} dinners this week for ${people}`
      : `Plan ${count} ${count === 1 ? "day" : "days"} for ${people}`;
  return {
    intent,
    prompt: [head, ...kinds, ...(spec.useUp ? [USE_UP_ON_HAND] : [])].join(
      ", ",
    ),
  };
}

/** The choices a page opens with: `people` from My days. */
export function startingSpec(people: number): AskSpec {
  return {
    what: "week",
    count: COUNT_BOUNDS.week.start,
    people: clamp(people, PEOPLE_BOUNDS.min, PEOPLE_BOUNDS.max),
    onHand: true,
    weeknight: false,
    wishes: [],
    kinds: [],
  };
}

/**
 * 68s (Roger's f02): with no model set up, `/curator` offers the panel's
 * A week of dinners alone, and Start runs the no-AI picker on it
 * (`pickerRun.ts`) — the choices a picker takes. The rest need a model.
 */
export function pickerTakes(
  built: AskSpec | undefined,
): built is AskSpec & { what: "week" } {
  return built?.what === "week";
}

/** The no-model panel's one muted line, and a picker run's answer's first. */
/**
 * 68s review (L2): a picker run is no conversation — nothing to follow up
 * or pick up, and no model to inherit.
 */
export const PICKER_FOLLOW_UP =
  "This plan was picked without a model; ask again.";

export const PICKER_LEAD =
  "No model is set up, so these are picked from your recipes' tags, times and ingredients.";

/**
 * The intent chips that open the Build it panel (66e), and the choice each
 * opens on: Plan meals a week of dinners (Whole days beside it), Find new
 * recipes online a few new dishes, What's on hand tonight from what's on
 * hand. Search my recipes opens none: its search reads no count, and
 * Tonight without what's on hand presses it from inside the panel.
 */
export const BUILD_OPENS: Readonly<Partial<Record<string, SuggestWhat>>> = {
  plan: "week",
  online: "dishes",
  pantry: "tonight",
};

/**
 * `/curator?build=` (66e; `/suggest` redirects to `?build=plan`): an
 * opening chip's intent (`plan`, `online`, `pantry`) or a choice by name
 * (`week`, `days`, `dishes`, `tonight`). Anything else opens nothing.
 */
export function buildParam(value: string | undefined): SuggestWhat | undefined {
  if (!value) return undefined;
  if ((SUGGEST_WHATS as readonly string[]).includes(value)) {
    return value as SuggestWhat;
  }
  return Object.hasOwn(BUILD_OPENS, value) ? BUILD_OPENS[value] : undefined;
}

const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max;

/**
 * A run's stored choices (66e, `AgentJobSpec.built`), read back: the
 * builder's own `AskSpec`, exactly, or nothing when anything in it is off
 * (a choice, a count past its bounds, a wish too long, a kind not
 * offered). The server checks what a run is sent with this, and the page
 * what it reads back, so "Change and run again" never parses the ask.
 */
export function checkBuilt(value: unknown): AskSpec | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const what = raw.what;
  if (
    typeof what !== "string" ||
    !(SUGGEST_WHATS as readonly string[]).includes(what)
  ) {
    return undefined;
  }
  const bounds =
    what === "tonight"
      ? { min: 1, max: 1 }
      : COUNT_BOUNDS[what as Exclude<SuggestWhat, "tonight">];
  if (
    !isInt(raw.count, bounds.min, bounds.max) ||
    !isInt(raw.people, PEOPLE_BOUNDS.min, PEOPLE_BOUNDS.max) ||
    typeof raw.onHand !== "boolean" ||
    typeof raw.weeknight !== "boolean" ||
    !Array.isArray(raw.wishes) ||
    raw.wishes.length > BUILD_WISHES_MAX ||
    !Array.isArray(raw.kinds) ||
    raw.kinds.length > SUGGEST_KINDS.length ||
    (raw.useUp !== undefined && raw.useUp !== true)
  ) {
    return undefined;
  }
  const wishes: SuggestWish[] = [];
  for (const wish of raw.wishes as unknown[]) {
    if (typeof wish !== "object" || wish === null) return undefined;
    const { text, must } = wish as Record<string, unknown>;
    if (
      typeof text !== "string" ||
      text.trim() === "" ||
      text.length > BUILD_WISH_TEXT_MAX ||
      typeof must !== "boolean"
    ) {
      return undefined;
    }
    wishes.push({ text, must });
  }
  const kinds: string[] = [];
  for (const kind of raw.kinds as unknown[]) {
    if (
      typeof kind !== "string" ||
      !(SUGGEST_KINDS as readonly string[]).includes(kind) ||
      kinds.includes(kind)
    ) {
      return undefined;
    }
    kinds.push(kind);
  }
  return {
    what: what as SuggestWhat,
    count: raw.count,
    people: raw.people,
    onHand: raw.onHand,
    weeknight: raw.weeknight,
    wishes,
    kinds,
    ...(raw.useUp === true ? { useUp: true as const } : {}),
  };
}

/**
 * The Build it panel's choices (66e), kept beside the composer so a run's
 * `built` and the panel round-trip in one place: the composer's `AskSpec`, with each
 * choice's own count kept while another is shown (as 66b's page did), and
 * the wishes as the chips hold them. `gen` changes when the choices are set
 * from outside (opened, or "Change and run again"), so the chips start
 * over from them.
 */
export interface BuildChoices {
  what: SuggestWhat;
  /** Plan meals' last choice, for the chip to open on again. */
  plan: "week" | "days";
  counts: Record<Exclude<SuggestWhat, "tonight">, number>;
  people: number;
  onHand: boolean;
  weeknight: boolean;
  wishes: Wish[];
  kinds: string[];
  useUp?: boolean;
  gen: number;
}

/** The composer's spec of the panel's choices. */
export function specOf(choices: BuildChoices): AskSpec {
  return {
    what: choices.what,
    count: choices.what === "tonight" ? 1 : choices.counts[choices.what],
    people: choices.people,
    onHand: choices.onHand,
    weeknight: choices.weeknight,
    wishes: choices.wishes.map((wish) => ({
      text: wish.text,
      must: wish.kind === "must",
    })),
    kinds: choices.kinds,
    ...(choices.useUp ? { useUp: true as const } : {}),
  };
}

/** The panel's choices from a spec: a fresh one, or a run's (`built`). */
export function choicesFrom(spec: AskSpec, gen: number): BuildChoices {
  return {
    what: spec.what,
    plan: spec.what === "days" ? "days" : "week",
    counts: {
      dishes: COUNT_BOUNDS.dishes.start,
      week: COUNT_BOUNDS.week.start,
      days: COUNT_BOUNDS.days.start,
      ...(spec.what !== "tonight" ? { [spec.what]: spec.count } : {}),
    },
    people: spec.people,
    onHand: spec.onHand,
    weeknight: spec.weeknight,
    wishes: spec.wishes.map((wish, index) => ({
      id: `you-${index + 1}`,
      text: wish.text,
      kind: wish.must ? "must" : "nice",
      about: "other",
      by: "you",
    })),
    kinds: [...spec.kinds],
    ...(spec.useUp ? { useUp: true } : {}),
    gen,
  };
}

/** The panel opened on `what` for the first time: My days' people. */
export function freshChoices(
  what: SuggestWhat,
  people: number,
  gen: number,
): BuildChoices {
  return choicesFrom({ ...startingSpec(people), what }, gen);
}

/** Which chip a choice sits under: Plan meals holds two. */
export function buildGroup(what: SuggestWhat): "plan" | "online" | "tonight" {
  return what === "week" || what === "days"
    ? "plan"
    : what === "dishes"
      ? "online"
      : "tonight";
}
