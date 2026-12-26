/**
 * What is left of a dish, as the editor's leftovers keep it: types, words and
 * the sum of its "eat by" day. The files are read and written by the editor's
 * `controller/curation/leftovers.ts`, and the public site never sees them.
 */
import { daysBetween, parseDayKey } from "./holidays";
import {
  keepFor,
  keepUntil,
  keepWhy,
  type KeepDish,
  type KeepPlace,
} from "./keepTimes";

export interface LeftoverEntry {
  /** The file's name: a lowercase ULID. */
  id: string;
  /** The recipe's slug; absent for something typed in. */
  recipe?: string;
  /** The recipe's name when it was put away, or what was typed. */
  name: string;
  /** The day it was made, `YYYY-MM-DD`, as the cook's calendar had it. */
  made: string;
  place: KeepPlace;
  /** The day it went to `place`; the day it was made, when absent. */
  since?: string;
  /** Back in the fridge from the freezer. */
  thawed?: true;
  portions: number;
  /** The cook's own last day, in place of the worked-out one. */
  eatBy?: string;
}

export const LEFTOVER_PORTIONS_MAX = 48;
export const LEFTOVER_NAME_MAX = 120;

/** "late": its day is over; "soon": today or tomorrow is its last. */
export type LeftoverStatus = "late" | "soon" | "fine" | "undated";

export interface LeftoverView extends LeftoverEntry {
  /** The recipe is still in the book under `recipe`. */
  open: boolean;
  /** The last day, worked out or the cook's own; absent when nothing says. */
  until?: string;
  /** Where that day comes from. */
  why: string;
  status: LeftoverStatus;
}

/** One entry with its last day, `today` on the cook's calendar. */
export function leftoverView(
  entry: LeftoverEntry,
  today: string,
  /** The recipe as it stands; its name is the current one. */
  recipe?: KeepDish,
): LeftoverView {
  const dish = recipe ?? { name: entry.name };
  const answer = keepFor(dish, entry.place, { thawed: entry.thawed });
  const from =
    entry.place === "freezer" || entry.thawed
      ? (entry.since ?? entry.made)
      : entry.made;
  const until =
    entry.eatBy ?? (answer.span ? keepUntil(from, answer.span) : undefined);
  const left = until
    ? daysBetween(parseDayKey(today), parseDayKey(until))
    : undefined;
  return {
    ...entry,
    name: dish.name,
    open: recipe !== undefined,
    ...(until ? { until } : {}),
    why: entry.eatBy
      ? "The day you set."
      : `${entry.thawed && entry.place === "fridge" ? "Once thawed: " : ""}${keepWhy(answer, entry.place)}`,
    status:
      left === undefined
        ? "undated"
        : left < 0
          ? "late"
          : left <= 1
            ? "soon"
            : "fine",
  };
}

/** The soonest last day first, then what has none; the oldest first on a tie. */
export function eatFirst(
  a: Pick<LeftoverView, "until" | "made" | "id">,
  b: Pick<LeftoverView, "until" | "made" | "id">,
): number {
  return (
    (a.until ?? "9999").localeCompare(b.until ?? "9999") ||
    a.made.localeCompare(b.made) ||
    a.id.localeCompare(b.id)
  );
}

/** "Sun, Dec 27", with the year only when it isn't this one. */
export function leftoverDayText(day: string, today: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    ...(Math.abs(daysBetween(parseDayKey(today), parseDayKey(day))) < 7
      ? { weekday: "short" as const }
      : {}),
    month: "short",
    day: "numeric",
    ...(day.slice(0, 4) === today.slice(0, 4)
      ? {}
      : { year: "numeric" as const }),
  });
}

/** "1 portion", "3 portions". */
export function portionsText(portions: number): string {
  return `${portions} portion${portions === 1 ? "" : "s"}`;
}

/**
 * "Eat by Sun, Dec 27"; "Best by Mar 25" in the freezer, where the time is
 * about taste; "Its last day was Dec 20" and
 * "Was best by Dec 20" once that is over.
 */
export function untilText(
  view: Pick<LeftoverView, "until" | "place" | "status">,
  today: string,
): string {
  if (!view.until) return "No last day";
  const day = leftoverDayText(view.until, today);
  if (view.status === "late") {
    return view.place === "freezer"
      ? `Was best by ${day}`
      : `Its last day was ${day}`;
  }
  if (view.until === today) {
    return view.place === "freezer" ? "Best by today" : "Eat by today";
  }
  return `${view.place === "freezer" ? "Best by" : "Eat by"} ${day}`;
}
