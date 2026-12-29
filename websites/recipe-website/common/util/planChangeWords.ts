/**
 * What a change to a plan says (docs/plan-changes.md): "Wednesday is Chili now.
 * Thursday is Tacos now." The day leads, so a dish's name never needs a verb to
 * agree with it. The changes themselves are `planMove.ts`.
 * Pure, and safe in the browser.
 */
import type { GroupItem } from "../controller/types";
import { isLeftoverRow } from "./planDayItems";
import {
  LEFTOVER_DAYS,
  mealOf,
  planSlots,
  type DishChange,
  type MealMove,
  type MoveRefused,
} from "./planMove";

/** A plan's rows, what each is called, and its first day. */
export interface PlanSaid {
  items: readonly GroupItem[];
  names: readonly string[];
  start?: string;
}

const list = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The day's name, as a sentence has it: "Monday", "day 2". */
function dayNames(
  items: readonly GroupItem[],
  start?: string,
): Map<number, string> {
  return new Map(
    planSlots(items, start).flatMap((slot) =>
      slot ? [[slot.day, slot.name] as const] : [],
    ),
  );
}

/** Each day a move changed, and what is on it now; the one asked for first. */
export function moveWords(
  { items, names, start }: PlanSaid,
  change: MealMove,
): string {
  const days = dayNames(change.items, start);
  const lines: string[] = [];
  for (const why of ["asked", "along", "leftovers"] as const) {
    const byDay = new Map<number, number[]>();
    for (const { row, to } of change.moved.filter((each) => each.why === why)) {
      byDay.set(to, [...(byDay.get(to) ?? []), row]);
    }
    for (const [to, rows] of byDay) {
      const day = days.get(to) ?? `day ${to}`;
      const meal = mealOf(items[rows[0]]);
      const when =
        day.charAt(0).toUpperCase() +
        day.slice(1) +
        (meal === "dinner" ? "" : ` ${meal}`);
      const what = list([...new Set(rows.map((row) => names[row]))]);
      lines.push(
        why === "leftovers"
          ? `${when} has the leftover ${what}.`
          : `${when} is ${what} now.`,
      );
    }
  }
  if (change.extraDay !== undefined) {
    lines.push("The plan runs a day longer.");
  }
  if (change.old.length > 0) {
    lines.push(
      `The leftover ${list([...new Set(change.old.map((row) => names[row]))])} would be more than ${LEFTOVER_DAYS} days old by then.`,
    );
  }
  return lines.join(" ");
}

/** Why a move can't be made, with what can be done instead. */
export function refusedWords(
  { names }: PlanSaid,
  { why, rows }: MoveRefused,
): string {
  if (why === "no-day") return "The plan doesn't say which day this is.";
  if (why === "no-room") {
    return "Every day after it is taken. Swap it with another day instead.";
  }
  return `The leftover ${list([...new Set(rows.map((row) => names[row]))])} would be eaten before it is cooked.`;
}

/** What a skipped or replaced dish leaves behind. */
export function dishWords(
  { items, names, start }: PlanSaid,
  row: number,
  change: DishChange,
  /** The new dish; absent when the dish is skipped. */
  instead?: string,
): string {
  const lines: string[] = [];
  const name = isLeftoverRow(items[row], items)
    ? `The leftover ${names[row]}`
    : names[row];
  const slots = planSlots(items, start);
  const cook = instead === undefined ? change.replaced[0] : undefined;
  if (instead !== undefined) {
    lines.push(`${instead} instead of ${names[row]}.`);
    if (change.leftovers.length > 0) {
      lines.push(`Its leftovers take the place of ${name}'s.`);
    }
  } else if (cook !== undefined) {
    lines.push(
      `${name} is skipped and cooked on ${slots[cook]?.name ?? "its next day"} instead.`,
    );
  } else {
    lines.push(
      `${name} is off the plan${change.leftovers.length > 0 ? ", and so are its leftovers" : ""}.`,
    );
  }
  const uses = [...new Set(change.uses.map((at) => names[at]))];
  if (uses.length > 0 && cook === undefined) {
    lines.push(`It was to go into ${list(uses)} too.`);
  }
  if (change.spare) {
    const { row: at, makes, eaten } = change.spare;
    lines.push(
      `${names[change.order[at]]} still makes ${makes} portions, and ${eaten} ${eaten === 1 ? "is" : "are"} eaten now.`,
    );
  }
  return lines.join(" ");
}

/** A day the row's meal could trade places with, and what is on it. */
export interface SwapDay {
  day: number;
  name: string;
  /** Its dishes at that meal; none on a free day. */
  rows: number[];
}

/** Every other day the plan has, in order. */
export function swapDays({ items, start }: PlanSaid, row: number): SwapDay[] {
  const slots = planSlots(items, start);
  const own = slots[row];
  if (!own) return [];
  const meal = mealOf(items[row]);
  return [...dayNames(items, start)]
    .filter(([day]) => day !== own.day)
    .sort(([a], [b]) => a - b)
    .map(([day, name]) => ({
      day,
      name,
      rows: slots.flatMap((slot, at) =>
        slot?.day === day && slot.meal === meal ? [at] : [],
      ),
    }));
}
