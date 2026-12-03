/**
 * A whole-day plan's rows (58e1, D8, D10): the bounds of the optional
 * `day` / `meal` / `portions` / `cook` / `from` fields on a group item, the
 * rule that ties a `from` to a `cook` of the same group, and the small
 * readers the page, the write seat and the planner share.
 *
 * - A row with `cook` is cooked once under that id. A row with no `cook`
 *   and no `from` is cooked too (for its own meal); only a row whose
 *   `from` names a cook of the **same** recipe is not cooked: it eats
 *   leftovers.
 * - A row whose `from` names a cook of **another** recipe uses that cook as
 *   a component (the chili in the chili mac): it is cooked itself, and
 *   takes its portions of the component.
 *
 * Pure, and safe in the browser.
 */
import type { GroupItem } from "../controller/types";

/** A day plan's longest span: a month. */
export const PLAN_DAY_MAX = 31;
/** A meal slot's name, at most ("pre-workout", "second breakfast"). */
export const PLAN_MEAL_MAX = 24;
/** Portions one row eats, at most. */
export const PLAN_PORTIONS_MAX = 48;
/** A cook id, at most. */
export const PLAN_COOK_ID_MAX = 24;
/** A cook id's shape: a word, digits, `-` and `_` ("c1", "sun-chili"). */
export const PLAN_COOK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Does any row carry a day? Then the plan reads by day (`planDayView`). */
export function hasPlanDays(items: readonly GroupItem[]): boolean {
  return items.some((item) => typeof item.day === "number");
}

/**
 * What is wrong with a list's `cook` / `from` links, as a sentence, or
 * `undefined` when nothing is: a cook id used twice, a `from` naming no
 * cook of the list, or a `from` on a day before its cook's (leftovers come
 * after the cooking). Each names the row (1-based) as a person counts.
 */
export function planLinkProblem(
  items: readonly GroupItem[],
): { message: string; index: number; field: "cook" | "from" } | undefined {
  const cooks = new Map<string, number>();
  for (const [index, item] of items.entries()) {
    if (item.cook === undefined) continue;
    if (cooks.has(item.cook)) {
      return {
        message: `Items ${cooks.get(item.cook)! + 1} and ${index + 1} both say \`cook: "${item.cook}"\`: a cook id is used once in a plan.`,
        index,
        field: "cook",
      };
    }
    cooks.set(item.cook, index);
  }
  for (const [index, item] of items.entries()) {
    if (item.from === undefined) continue;
    const at = cooks.get(item.from);
    if (at === undefined) {
      return {
        message: `Item ${index + 1} eats \`from: "${item.from}"\`, but no item in this plan says \`cook: "${item.from}"\`.`,
        index,
        field: "from",
      };
    }
    const cookDay = items[at].day;
    if (
      typeof cookDay === "number" &&
      typeof item.day === "number" &&
      item.day < cookDay
    ) {
      return {
        message: `Item ${index + 1} eats from “${item.from}” on day ${item.day}, before it is cooked on day ${cookDay}.`,
        index,
        field: "from",
      };
    }
  }
  return undefined;
}

/**
 * The rows with every `from` that names no cook among them dropped — what
 * a removal leaves (the plan page's Save, `group_remove_item`): a row that
 * ate from a cook taken off is a row of its own again, not a dangling link.
 */
export function withoutDanglingFrom(items: readonly GroupItem[]): GroupItem[] {
  const cooks = new Set(
    items.flatMap((item) => (item.cook === undefined ? [] : [item.cook])),
  );
  return items.map((item) => {
    if (item.from === undefined || cooks.has(item.from)) return item;
    const { from: _from, ...rest } = item;
    void _from;
    return rest as GroupItem;
  });
}

/** A row that eats leftovers: its `from` names a cook of its own recipe. */
export function isLeftoverRow(
  item: GroupItem,
  items: readonly GroupItem[],
): boolean {
  if (item.from === undefined || item.recipe === undefined) return false;
  const cook = items.find((each) => each.cook === item.from);
  return cook !== undefined && cook.recipe === item.recipe;
}
