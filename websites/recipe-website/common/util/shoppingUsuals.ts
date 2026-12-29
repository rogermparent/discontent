/**
 * Your usuals on the shopping list (`docs/shopping-usuals.md`): the milk, eggs
 * and bread typed in every week, added with one tap, and what is offered as a
 * usual because it was typed most weeks lately.
 *
 * Pure, and safe in the browser: "now" is passed in.
 */
import type { ShoppingItem } from "./shoppingTypes";
import { shoppingNameOf } from "./shoppingView";

/** The usuals as stored: lines as they go on the list, "1 gallon milk". */
export interface ShoppingUsuals {
  items: string[];
  /** Names somebody said aren't usuals, so they aren't offered again. */
  declined: string[];
}

export const NO_USUALS: ShoppingUsuals = { items: [], declined: [] };

export const MAX_USUALS = 100;
export const MAX_USUAL_LENGTH = 300;

/** What two usuals, or a usual and a line, are the same thing by. */
export function usualKey(text: string): string {
  return shoppingNameOf(text).key;
}

/** One each, in the order they came. */
export function distinctUsuals(lines: readonly string[]): string[] {
  const seen = new Set<string>();
  return lines.filter((line) => {
    const key = usualKey(line);
    if (!line.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The stored file, read leniently: anything malformed is left out. */
export function parseUsuals(raw: unknown): ShoppingUsuals {
  const lines = (value: unknown) =>
    distinctUsuals(
      Array.isArray(value)
        ? value.flatMap((line) =>
            typeof line === "string" && line.length <= MAX_USUAL_LENGTH
              ? [line.trim()]
              : [],
          )
        : [],
    );
  const { items, declined } = (
    typeof raw === "object" && raw !== null ? raw : {}
  ) as Record<string, unknown>;
  return { items: lines(items), declined: lines(declined) };
}

/** A line and when it was typed, or bought (ms). */
export interface UsualLine {
  text: string;
  at: number;
}

const WEEK = 7 * 86_400_000;

/** How far back what was typed is counted. */
export const USUAL_WEEKS = 6;
/** Typed in this many of them, it is offered. */
export const USUAL_MIN_WEEKS = 4;
/** Bought within this long, it isn't added again by itself. */
export const BOUGHT_LATELY_MS = WEEK;
/** At most this many questions at once. */
const MAX_OFFERS = 3;

/** "You've added milk in 5 of the last 6 weeks." */
export interface UsualOffer {
  /** The line as last typed: what the usual would add. */
  text: string;
  name: string;
  weeks: number;
}

/**
 * What was typed in at least four of the last six weeks and is neither a
 * usual nor turned down, the most often first.
 */
export function usualOffers(
  typed: readonly UsualLine[],
  usuals: ShoppingUsuals,
  now: number,
): UsualOffer[] {
  const known = new Set(
    [...usuals.items, ...usuals.declined].map((text) => usualKey(text)),
  );
  const found = new Map<
    string,
    { last: UsualLine; name: string; weeks: Set<number> }
  >();
  for (const line of typed) {
    const week = Math.floor(Math.max(0, now - line.at) / WEEK);
    const { key, label } = shoppingNameOf(line.text);
    if (week >= USUAL_WEEKS || known.has(key)) continue;
    const entry = found.get(key);
    if (!entry) {
      found.set(key, { last: line, name: label, weeks: new Set([week]) });
      continue;
    }
    entry.weeks.add(week);
    if (line.at > entry.last.at) {
      entry.last = line;
      entry.name = label;
    }
  }
  return [...found.values()]
    .filter(({ weeks }) => weeks.size >= USUAL_MIN_WEEKS)
    .sort((a, b) => b.weeks.size - a.weeks.size || b.last.at - a.last.at)
    .slice(0, MAX_OFFERS)
    .map(({ last, name, weeks }) => ({
      text: last.text,
      name,
      weeks: weeks.size,
    }));
}

export interface UsualRow {
  text: string;
  key: string;
  /** It is on this list to buy, from a recipe or typed. */
  onList: boolean;
  /** It is on this list only as a ticked line: bought, no telling when. */
  ticked: boolean;
  /** When it was last bought or put on the shelf, within the week. */
  bought?: number;
}

/** Each usual, with whether it still needs adding. */
export function usualRows(
  usuals: readonly string[],
  items: readonly ShoppingItem[],
  bought: readonly UsualLine[],
  now: number,
): UsualRow[] {
  const there = new Set<string>();
  const done = new Set<string>();
  for (const { text, checked } of items) {
    (checked ? done : there).add(usualKey(text));
  }
  const lately = new Map<string, number>();
  for (const { text, at } of bought) {
    if (now - at > BOUGHT_LATELY_MS) continue;
    const key = usualKey(text);
    lately.set(key, Math.max(at, lately.get(key) ?? 0));
  }
  return usuals.map((text) => {
    const key = usualKey(text);
    const at = lately.get(key);
    return {
      text,
      key,
      onList: there.has(key),
      ticked: done.has(key) && !there.has(key),
      ...(at !== undefined ? { bought: at } : {}),
    };
  });
}
