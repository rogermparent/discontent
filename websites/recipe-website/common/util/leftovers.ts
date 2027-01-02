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

/** One thing done to what is left, by a tap or kept while away. */
export type LeftoverAct =
  | {
      act: "put";
      /** With an `id`, one put back as it was: Undo. */
      entry: Omit<LeftoverEntry, "id" | "name"> & {
        id?: string;
        name?: string;
      };
    }
  | {
      act: "change";
      id: string;
      made?: string;
      portions?: number;
      /** `null` takes the cook's own day off. */
      eatBy?: string | null;
    }
  | { act: "ate"; id: string; all: boolean }
  | { act: "move"; id: string; place: KeepPlace; day: string }
  | { act: "remove"; id: string };

/** An entry after one of them; `null` when it is gone. */
export function leftoverAfter(
  current: LeftoverEntry,
  act: Exclude<LeftoverAct, { act: "put" }>,
): LeftoverEntry | null {
  switch (act.act) {
    case "remove":
      return null;
    case "ate": {
      const left = act.all ? 0 : current.portions - 1;
      return left > 0 ? { ...current, portions: left } : null;
    }
    case "move": {
      if (current.place === act.place) return current;
      /* The cook's own last day was about the place it leaves. */
      const { eatBy: _eatBy, thawed: _thawed, ...rest } = current;
      void _eatBy;
      void _thawed;
      return {
        ...rest,
        place: act.place,
        since: act.day,
        ...(act.place === "fridge" ? { thawed: true as const } : {}),
      };
    }
    case "change": {
      const { eatBy: held, since, ...rest } = current;
      const eatBy = act.eatBy === undefined ? held : act.eatBy;
      const made = act.made ?? current.made;
      return {
        ...rest,
        made,
        /* Never put away before it was made. */
        ...(since && since > made ? { since } : {}),
        portions: act.portions ?? current.portions,
        ...(eatBy ? { eatBy } : {}),
      };
    }
  }
}

/** What is left once the changes waiting on a device are made, in order. */
export function withLeftoverActs(
  entries: readonly LeftoverEntry[],
  acts: readonly { id: string; name: string; act: LeftoverAct }[],
): LeftoverEntry[] {
  const now = new Map(entries.map((entry) => [entry.id, entry]));
  for (const { id, name, act } of acts) {
    if (act.act === "put") {
      /* A new one is known by the change's own id. */
      const key = act.entry.id ?? id;
      now.set(key, { name, ...act.entry, id: key });
      continue;
    }
    const current = now.get(act.id);
    if (!current) continue;
    const next = leftoverAfter(current, act);
    if (next) now.set(act.id, next);
    else now.delete(act.id);
  }
  return [...now.values()];
}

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
