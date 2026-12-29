/**
 * What the cooked log says of a plan (72a): each dish's last time and note,
 * and the rows ticked, its sub-plans' too. For the plan's own page, and for
 * one opened beside a recipe, which asks for it (`readPlanLog`).
 */
import type { ResolvedGroupItem } from "recipe-website-common/controller/data/resolveGroupItems";
import type { Group } from "recipe-website-common/controller/types";
import {
  cookedBefore,
  loggedTicks,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";
import type {
  CookedBefore,
  LoggedTick,
} from "recipe-website-common/util/planCooked";

export interface PlanLog {
  before: Record<string, CookedBefore>;
  ticks: Record<string, LoggedTick[]>;
  /** The plan's own, which an entry may still name. */
  formerSlugs: string[];
}

export function planLog(
  log: readonly CookedEntry[],
  slug: string,
  group: Group,
  items: readonly ResolvedGroupItem[],
): PlanLog {
  const formerSlugs = group.formerSlugs ?? [];
  return {
    before: cookedBefore(
      log,
      items.flatMap(({ item }) => item.recipe ?? []),
    ),
    ticks: loggedTicks(log, [
      { slug, formerSlugs },
      ...items.flatMap(({ item, group: child }) =>
        item.group && child
          ? [{ slug: item.group, formerSlugs: child.formerSlugs }]
          : [],
      ),
    ]),
    formerSlugs,
  };
}
