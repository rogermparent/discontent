/**
 * What was eaten lately (72a): the recipes cooked in the last three weeks
 * (the cooked log, 71f) or on a saved meal plan's days in that time, or up
 * to the end of the plan being made — so a new week leaves them out where it
 * can.
 *
 * A preference, never a rule: each dish has a weight from 1 (cooked just
 * now) down to `OLDEST_WEIGHT` (three weeks ago), and one only planned
 * weighs `PLANNED_WEIGHT` of that, since a plan is not always cooked. The
 * planners cost it (`RECENT_COST`) or put it last; a dish the ask names, a
 * meal a follow-up keeps and a holiday's menu are untouched.
 *
 * The log is the cook's own: what is read here goes into the run's answer
 * and never into the plan that is saved.
 */
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import type {
  GroupEntryKey,
  GroupEntryValue,
} from "recipe-website-common/controller/types";
import { cookedDayText } from "recipe-website-common/util/cookedEntry";
import { dishWords, sameDishWords } from "recipe-website-common/util/dishNames";
import { isLeftoverRow } from "recipe-website-common/util/planDayItems";
import {
  PLAN_DAYS_MAX,
  dayDate,
  type RecentDish,
} from "recipe-website-common/util/planDays";
import type { CurationContext } from "./context";
import { readCookedLog } from "./cooked";
import { getGroup } from "./groups";

/** How long a dish stays away. */
export const RECENT_DAYS = 21;
/** A dish cooked the whole `RECENT_DAYS` ago. */
const OLDEST_WEIGHT = 0.4;
/** A dish on a plan, not (known to be) cooked. */
const PLANNED_WEIGHT = 0.6;
/** Dishes named in the note; the rest are counted. */
const NAMED_MAX = 5;

const DAY_MS = 86_400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

/** Each recent recipe, by slug. */
export type RecentDishes = ReadonlyMap<string, RecentDish>;

/**
 * The dishes of the `RECENT_DAYS` before `start` (`YYYY-MM-DD`), and those
 * planned for the `days` from it. `leaveOut`: plans not counted — the one a
 * follow-up is changing. What can't be read is said in `warnings`.
 */
export async function readRecentDishes(
  ctx: CurationContext,
  {
    start,
    days = 1,
    leaveOut = [],
  }: { start: string; days?: number; leaveOut?: readonly string[] },
): Promise<{ recent: RecentDishes; warnings: string[] }> {
  const recent = new Map<string, RecentDish>();
  const warnings: string[] = [];
  const first = dayNumber(start);
  if (!Number.isFinite(first)) return { recent, warnings };
  const note = (slug: string, date: string, how: RecentDish["how"]) => {
    const age = Math.max(0, first - dayNumber(date));
    if (!(age <= RECENT_DAYS)) return;
    const faded = 1 - ((1 - OLDEST_WEIGHT) * age) / RECENT_DAYS;
    const weight = how === "made" ? faded : faded * PLANNED_WEIGHT;
    const known = recent.get(slug);
    if (!known || known.weight < weight)
      recent.set(slug, { date, how, weight });
  };
  const failed = (what: string) => (error: unknown) => {
    warnings.push(
      `I couldn't read ${what} (${error instanceof Error ? error.message : String(error)}), so a dish you had lately may be in here.`,
    );
  };

  await (async () => {
    for (const { recipe, date } of await readCookedLog(ctx)) {
      note(recipe, date, "made");
    }
  })().catch(failed("what you made lately"));

  await (async () => {
    /* A plan's date is its first day: one that began up to a plan's longest
     * span before the window may still reach into it. */
    const from = (first - RECENT_DAYS - PLAN_DAYS_MAX) * DAY_MS;
    const end = (first + days) * DAY_MS;
    const { entries } = await readContentIndex<
      GroupEntryValue,
      GroupEntryKey,
      { slug: string; date: number; plan: boolean }
    >({
      config: groupContentConfig,
      reverse: true,
      contentDirectory: ctx.contentDirectory,
      map: ({ key: [date, slug], value }) => ({
        slug,
        date,
        plan: value.kind === "meal-plan",
      }),
    });
    for (const { slug, date, plan } of entries) {
      if (!plan || date < from || date >= end || leaveOut.includes(slug)) {
        continue;
      }
      const { group } = await getGroup(ctx, slug);
      const items = group.items ?? [];
      for (const item of items) {
        /* Leftovers are their cook's dish. */
        if (item.recipe === undefined || isLeftoverRow(item, items)) continue;
        const day = dayDate(dayOf(date), item.day ?? 1).date;
        if (dayNumber(day) < first + days) note(item.recipe, day, "planned");
      }
    }
  })().catch(failed("your saved plans"));
  return { recent, warnings };
}

/**
 * `dishes`, each recent one marked: by its slug, or as another recipe of
 * the same dish (`sameDish`: two pad thais are one dinner). `names`: the
 * recent recipes' names by slug.
 */
export function markRecent<T extends { slug: string; name: string }>(
  dishes: readonly T[],
  recent: RecentDishes,
  names: ReadonlyMap<string, string>,
): (T & { recent?: RecentDish })[] {
  if (recent.size === 0) return [...dishes];
  const twins = [...recent].flatMap(([slug, dish]) => {
    const name = names.get(slug);
    return name === undefined ? [] : [{ words: dishWords(name), dish }];
  });
  return dishes.map((dish) => {
    let found = recent.get(dish.slug);
    if (!found) {
      const words = dishWords(dish.name);
      for (const twin of twins) {
        if (found && found.weight >= twin.dish.weight) continue;
        if (sameDishWords(words, twin.words)) found = twin.dish;
      }
    }
    return found ? { ...dish, recent: found } : dish;
  });
}

const listed = (names: readonly string[]) => {
  const shown = names.slice(0, NAMED_MAX);
  const more = names.length - shown.length;
  return `${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
};

/** "made Dec 10, 2026" / "planned for Dec 28, 2026". */
export const recentWords = ({ how, date }: RecentDish) =>
  `${how === "made" ? "made" : "planned for"} ${cookedDayText(date)}`;

/**
 * What the answer says: the dishes left out, newest first, and any the plan
 * holds all the same. `asked`: slugs the person named, or kept.
 */
export function recentNotes(
  dishes: readonly { slug: string; name: string; recent?: RecentDish }[],
  picked: Iterable<string>,
  asked: ReadonlySet<string> = new Set(),
): string[] {
  const chosen = new Set(picked);
  const marked = dishes
    .filter((dish) => dish.recent && !asked.has(dish.slug))
    .sort((a, b) => (a.recent!.date < b.recent!.date ? 1 : -1));
  const out = marked.filter((dish) => !chosen.has(dish.slug));
  const again = marked.filter((dish) => chosen.has(dish.slug));
  return [
    ...(out.length > 0
      ? [
          `I left out what you made or planned in the last ${RECENT_DAYS / 7} weeks: ${listed(out.map((dish) => dish.name))}. Name a dish to have it anyway.`,
        ]
      : []),
    ...(again.length > 0
      ? [
          `Had lately, and here again because it fits best: ${listed(again.map((dish) => `${dish.name} (${recentWords(dish.recent!)})`))}.`,
        ]
      : []),
  ];
}
