/**
 * Your usual week: a line for each weekday ("tacos", "fish", "30 minutes or
 * less", "leftovers", "eating out"), kept in Settings › My days, which every
 * plan's dinners follow unless its ask says otherwise.
 *
 * - **A line** (`readUsualNight`) is one of three things: a night **out**
 *   (nothing is cooked, and the day still counts), a night of **leftovers**
 *   (an earlier dinner eaten again), or a **dish**: a kind of dish
 *   (`planKinds.ts`: "fish", "vegetarian"), plain words ("tacos", "Thai"), a
 *   time ("30 minutes or less", "quick"), or several with commas ("fish, 30
 *   minutes"). "Or" gives a choice; "no pasta" leaves something out.
 * - **Which recipes fit** (`usualDishes`): your dinners whose tags or name
 *   say it, read as the no-AI picker reads a wish (`suggestPicker.ts`). Only
 *   when none does, a dish of another course ("pancakes"), then a dinner
 *   whose ingredient lines say it.
 * - **What the plan made of it** (`usualReportLine`): each night met, set
 *   aside for something the ask said, or not met and why.
 *
 * Pure, and safe in the browser.
 */
import { fold } from "./fold";
import { readPlanKind } from "./planKinds";
import type { PlanUsualReport } from "./planDays";
import {
  wishMatcher,
  wishMeets,
  type SuggestBook,
  type SuggestEntry,
} from "./suggestPicker";

/** The weekdays, Monday first, as the settings key them. */
export const USUAL_DAYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
export type UsualDay = (typeof USUAL_DAYS)[number];

export const USUAL_DAY_NAMES: Readonly<Record<UsualDay, string>> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

/** A line a weekday; a day with none is planned as any other. */
export type UsualWeek = Partial<Record<UsualDay, string>>;

export const USUAL_LINE_MAX = 60;

/** Offered as you type a line. */
export const USUAL_SUGGESTIONS = [
  "Tacos",
  "Pizza",
  "Pasta",
  "Soup",
  "Fish",
  "Vegetarian",
  "30 minutes or less",
  "Leftovers",
  "Eating out",
] as const;

/** One thing a dish may be: a kind, or words its tags, name or lines say. */
interface UsualThing {
  words: string;
  kind?: string;
  without: boolean;
}

/** A line, read. */
export type UsualNight =
  | { is: "out" }
  | { is: "leftovers" }
  | {
      is: "dish";
      /** Every group holds; one of its things is enough. */
      all: UsualThing[][];
      /** Minutes, at most. */
      minutes?: number;
    };

export class UsualWeekError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsualWeekError";
  }
}

const OUT =
  /^(?:(?:we(?:'re)?|i(?:'m)?) )?(?:(?:eat|eats|eating|dine|dining|dinner|go|going) out|out(?: (?:to|for) (?:eat|dinner))?|take ?-?(?:out|away)|order(?:ing)? in|delivery|restaurant|date(?: night)?|no cook(?:ing)?|(?:not|don't|dont) cook(?:ing)?|nothing)$/;
const LEFTOVERS = /^(?:eat(?:ing)? )?left ?-?overs?$/;
const WEEKDAY =
  /\b(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?(?:'?s)?\b(?![- ]dried)/g;
const TIME =
  /\b(?:(?:in|under|within|up to|at most|less than|max)\s+)*(?:(\d{1,3})\s*-?\s*(?:minutes?|mins?|m)|(half an hour)|(an hour|(?:1|one) hour))(?:\s+(?:or (?:less|under|so)|max|tops))?\b/;
/** "Quick" is a dish of 30 minutes or less; "weeknight" 45 (63b). */
const QUICK = /\b(?:quick|fast)\b/;
const WEEKNIGHT = /\bweeknights?\b/;
const FILLER =
  /\b(?:nights?|dinners?|suppers?|something|anything|usually|always|dish(?:es)?|recipes?|meals?|with|made|easy|the|an?|in|for|and|is)\b/g;
const WITHOUT = /^(?:no|not|without|never|skip)\s+/;

/** A line's words, folded: lower case, plain letters, no weekday, no stray marks. */
function lineWords(text: string): string {
  return fold(text)
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9',;/\s-]+/g, " ")
    .replace(WEEKDAY, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function thingOf(raw: string): UsualThing | undefined {
  const said = raw.trim();
  const without = WITHOUT.test(said);
  const words = said
    .replace(WITHOUT, "")
    /* "Rice and beans" keeps its "and": only the ends are trimmed. */
    .replace(/^(?:\s*(?:and|a|an|the|with|some|something|anything)\s+)+/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!words.replace(FILLER, " ").trim()) return undefined;
  const bare = words
    .replace(
      /\s+(?:nights?|dinners?|suppers?|dish(?:es)?|recipes?|meals?)$/,
      "",
    )
    .trim();
  const kind = readPlanKind(bare, { bare: true });
  return {
    words: bare,
    ...(kind && kind.kinds.length === 1 && kind.count === 1
      ? { kind: kind.kinds[0] }
      : {}),
    without,
  };
}

/** A line, or `undefined` when its words say nothing a dinner can be. */
export function readUsualNight(text: string): UsualNight | undefined {
  let words = lineWords(text);
  const plain = words
    .replace(/\b(?:nights?|usually|always|for dinner)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (OUT.test(plain)) return { is: "out" };
  if (LEFTOVERS.test(plain)) return { is: "leftovers" };
  let minutes: number | undefined;
  const time = TIME.exec(words);
  if (time) {
    minutes = time[1] ? Number(time[1]) : time[2] ? 30 : 60;
    words = words.replace(time[0], ",");
  } else if (QUICK.test(words)) {
    minutes = 30;
    words = words.replace(QUICK, " ");
  } else if (WEEKNIGHT.test(words)) {
    minutes = 45;
    words = words.replace(WEEKNIGHT, " ");
  }
  if (minutes !== undefined && minutes < 1) return undefined;
  const all: UsualThing[][] = [];
  for (const part of words.split(/[,;]/)) {
    const things = part
      .split(/\s+or\s+|\//)
      .map(thingOf)
      .filter((thing): thing is UsualThing => thing !== undefined);
    if (things.length > 0) all.push(things);
  }
  if (all.length === 0 && minutes === undefined) return undefined;
  return { is: "dish", all, ...(minutes !== undefined ? { minutes } : {}) };
}

/** A line as it was read: "eating out", "fish, in 30 minutes or less". */
export function usualNightWords(night: UsualNight): string {
  if (night.is === "out") return "eating out, so nothing to cook";
  if (night.is === "leftovers") return "an earlier dinner again";
  const parts = night.all.map((things) =>
    things
      .map((thing) => `${thing.without ? "no " : ""}${thing.words}`)
      .join(" or "),
  );
  if (night.minutes !== undefined) {
    parts.push(
      `${parts.length > 0 ? "in " : ""}${night.minutes} minutes or less`,
    );
  }
  return parts.join(", ");
}

/**
 * A usual week, checked (never trusted): only weekdays, each a short line it
 * can read; blank ones left out. Throws `UsualWeekError` naming the day.
 */
export function parseUsualWeek(input: unknown): UsualWeek {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new UsualWeekError("Your usual week is a line for each weekday.");
  }
  const value = input as Record<string, unknown>;
  for (const key of Object.keys(value)) {
    if (!(USUAL_DAYS as readonly string[]).includes(key)) {
      throw new UsualWeekError(`Unknown day “${key}”.`);
    }
  }
  const out: UsualWeek = {};
  for (const day of USUAL_DAYS) {
    const raw = value[day];
    if (raw === undefined || raw === null) continue;
    const name = USUAL_DAY_NAMES[day];
    if (typeof raw !== "string") {
      throw new UsualWeekError(`${name} is a line of words.`);
    }
    if (/[\u0000-\u001f\u007f]/.test(raw)) {
      throw new UsualWeekError(`${name} has a control character.`);
    }
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (text.length > USUAL_LINE_MAX) {
      throw new UsualWeekError(`${name} is over ${USUAL_LINE_MAX} characters.`);
    }
    if (!readUsualNight(text)) {
      throw new UsualWeekError(
        `${name}: “${text}” doesn't say what dinner is. Try “fish”, “30 minutes or less”, “leftovers” or “eating out”.`,
      );
    }
    out[day] = text;
  }
  return out;
}

/** The settings' key of a date's short weekday ("Tue"). */
export function usualDayOf(weekday: string): UsualDay {
  return weekday.slice(0, 3).toLowerCase() as UsualDay;
}

/** Never what a usual night means by its words: a dessert, a snack, a drink. */
const NO_DINNER = ["dessert", "snack"];

/**
 * The recipes a dish night may be (see the module note), or all of a
 * time-only line's. A recipe with no times is quick only when tagged so.
 */
export function usualDishes(
  book: SuggestBook,
  night: Extract<UsualNight, { is: "dish" }>,
): string[] {
  const groups = night.all.map((things) =>
    things.map((thing) => ({
      ...thing,
      matcher: wishMatcher(thing.words, book.lookup),
    })),
  );
  const inTime = (entry: SuggestEntry) =>
    night.minutes === undefined ||
    (entry.minutes !== undefined
      ? entry.minutes <= night.minutes
      : night.minutes >= 30 && entry.tags.has("quick"));
  /** How well it fits: 2 by its tags or name, 1 by a line, 0 not at all. */
  const fit = (entry: SuggestEntry): number => {
    let least = 2;
    for (const things of groups) {
      let best = 0;
      for (const { kind, matcher, without } of things) {
        const where = kind
          ? entry.kinds.includes(kind)
            ? "tag"
            : undefined
          : wishMeets(entry, matcher);
        const found = where === undefined ? 0 : where === "line" ? 1 : 2;
        best = Math.max(best, without ? (found > 0 ? 0 : 2) : found);
      }
      least = Math.min(least, best);
    }
    return least;
  };
  const dinners: string[] = [];
  const others: string[] = [];
  const lines: string[] = [];
  for (const entry of book) {
    if (!entry.dish || !inTime(entry)) continue;
    const how = fit(entry);
    if (how === 0) continue;
    if (how === 1) {
      if (entry.dinner) lines.push(entry.recipe.slug);
    } else if (entry.dinner) {
      dinners.push(entry.recipe.slug);
    } else if (
      groups.some((things) => things.some((thing) => !thing.without)) &&
      !NO_DINNER.some((tag) => entry.tags.has(tag))
    ) {
      others.push(entry.recipe.slug);
    }
  }
  return dinners.length > 0 ? dinners : others.length > 0 ? others : lines;
}

/** One night as the plan has it, in a line. */
export function usualReportLine(report: PlanUsualReport): string {
  const night = `${report.weekday}, ${report.text}`;
  const dish = report.dish;
  switch (report.how) {
    case "out":
      return `${night}: nothing to cook.`;
    case "met":
      return `${night}: ${dish}.`;
    case "asked":
      return `${night}: set aside for ${dish}.`;
    case "short":
      return `${night}: not this time. ${report.why}${dish ? ` It's ${dish} instead.` : ""}`;
  }
}
