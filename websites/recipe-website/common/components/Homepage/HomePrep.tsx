"use client";

import { StartToday, TODAY_LIMIT, type PlanTask } from "../PlanPrep";
import { useHomeDay } from "./HomeDay";

/**
 * "Start this today" on the homepage (editor only): what the plans need
 * started on the reader's day — a thaw, a marinade, a dough's chill — each
 * with the plan it is for. Nothing on a day with nothing to start.
 *
 * It draws the server's day in the first paint, as the page does, so it
 * doesn't push the calendar down once the browser's day is known.
 */
export function HomePrep({ prep }: { prep: PlanTask[] }) {
  const page = useHomeDay();
  const due = prep.filter(({ start }) => start === page?.today);
  return (
    <StartToday
      tasks={due}
      showPlan
      limit={TODAY_LIMIT}
      className="max-w-[52rem]"
    />
  );
}
