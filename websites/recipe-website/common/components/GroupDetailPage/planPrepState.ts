"use client";

import { useMemo } from "react";
import { planPrep } from "../../util/planCalendar";
import type { PlanPageData } from "../../util/planPage";
import { usePageTime, useToday } from "../Homepage/useToday";
import type { PlanTask } from "../PlanPrep";

/** A plan's make-ahead work on its days, as the page's parts show it. */
export interface PlanPrep {
  /** The reader's day; none until the browser's is known on a static page. */
  today: string | null;
  /** On their days, earliest first; empty with no day or the plan past. */
  tasks: PlanTask[];
  /** The ones to start today. */
  due: PlanTask[];
  /** Something to start early, and nothing that says which day it is eaten. */
  undated: boolean;
}

/**
 * The plan's make-ahead work counted back from the day it is eaten
 * (`planPrep`). Only a meal plan has one: a collection filed under Christmas
 * isn't dinner on Christmas. `serverDay`: the editor's page is rendered on
 * request, so its first paint already has the day; the static export waits for
 * the browser's.
 */
export function usePlanPrep(data: PlanPageData, serverDay?: string): PlanPrep {
  const today = useToday(serverDay ?? null);
  const now = usePageTime();
  return useMemo(() => {
    const none = { today, tasks: [], due: [], undated: false };
    if (data.kind !== "meal-plan") return none;
    const all = planPrep(
      {
        date: data.date,
        ...(data.holiday?.rule ? { rule: data.holiday.rule } : {}),
      },
      data.rows,
      now,
    );
    if (all.length === 0) {
      return {
        ...none,
        undated: data.rows.some((row) => row.recipe?.prep?.length),
      };
    }
    if (!today || all.every(({ eat }) => eat < today)) return none;
    const tasks = all.map((task) => ({ ...task, plan: { slug: data.slug } }));
    return {
      today,
      tasks,
      due: tasks.filter(({ start }) => start === today),
      undated: false,
    };
  }, [data, today, now]);
}
