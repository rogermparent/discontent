import {
  PLAN_LOOKBACK_DAYS,
  explicitShape,
  planSpan,
  type DayPlan,
} from "../controller/homepagePlans";
import type { GroupKind } from "../controller/types";

/** A meal plan an empty shopping list can point at, with the days it covers. */
export interface ShoppingPlanAhead extends DayPlan {
  name: string;
}

/** Plans read at most on each side of today: the list shows two of them. */
export const PLANS_AHEAD_READ = 6;

const DAY_MS = 86_400_000;

/** A group as the index lists it. */
interface PlanRow {
  slug: string;
  name: string;
  date: number;
  kind?: GroupKind;
}

/**
 * The meal plans that may still be ahead or under way on the reader's day,
 * soonest first. `now` only narrows what is read, with room to spare for any
 * time zone and for a plan of several weeks; which plans show is the
 * browser's call (`upcomingPlans`), as on the homepage.
 *
 * A plan whose items can't be read counts as its one day.
 */
export async function plansAhead(
  rows: readonly PlanRow[],
  readItems: (
    slug: string,
  ) => Promise<ReadonlyArray<{ day?: number }> | undefined>,
  now: number,
): Promise<ShoppingPlanAhead[]> {
  const near = rows
    .filter((row) => row.kind === "meal-plan" && Number.isFinite(row.date))
    .sort((a, b) => a.date - b.date);
  /* Plans that may have begun, the latest first, then the next to come. */
  const begun = near
    .filter(
      (row) =>
        row.date <= now + DAY_MS &&
        row.date >= now - (PLAN_LOOKBACK_DAYS + 1) * DAY_MS,
    )
    .slice(-PLANS_AHEAD_READ);
  const coming = near
    .filter((row) => row.date > now + DAY_MS)
    .slice(0, PLANS_AHEAD_READ);
  return Promise.all(
    [...begun, ...coming].map(async (row): Promise<ShoppingPlanAhead> => {
      const items = (await readItems(row.slug).catch(() => undefined)) ?? [];
      return {
        slug: row.slug,
        name: row.name || row.slug,
        date: row.date,
        ...(explicitShape(row.date) ? { shape: true } : {}),
        ...(items.some((item) => typeof item.day === "number")
          ? { wholeDay: true }
          : {}),
        ...planSpan(row.date, items),
        holidays: [],
      };
    }),
  );
}
