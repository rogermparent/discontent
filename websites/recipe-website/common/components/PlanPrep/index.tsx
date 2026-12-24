"use client";

import Link from "next/link";
import { useId, type ReactNode } from "react";
import { AlarmClock } from "lucide-react";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { cn } from "@discontent/component-library/lib/utils";
import { planStarted } from "../../state/kinds";
import { useAppState } from "../../state/useAppState";
import { daysBetween, formatDayShort, parseDayKey } from "../../util/holidays";
import {
  citesUsda,
  prepByDay,
  prepNote,
  prepWords,
  type PrepTask,
} from "../../util/planCalendar";
import { THAW_SOURCE } from "../../util/prepSteps";

/** A task with the plan it is on: the homepage's cover several. */
export type PlanTask = PrepTask & { plan: { slug: string; name?: string } };

const LINK =
  "inline-flex min-h-6 items-center underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** "today", "tomorrow", "yesterday", or nothing. */
function nearWord(day: string, today: string): string | undefined {
  const days = daysBetween(parseDayKey(today), parseDayKey(day));
  return days === 0
    ? "today"
    : days === 1
      ? "tomorrow"
      : days === -1
        ? "yesterday"
        : undefined;
}

/**
 * One thing to start: a box to tick when it is started, what to do, and whose
 * it is. The ticks are the app's stored state, by plan, so the plan page and
 * the homepage show the same ones; they stay on this device, as "made" does.
 */
function PrepRow({
  task,
  wide,
}: {
  task: PlanTask;
  /** Room beside it: what to do and whose it is on one line. */
  wide?: boolean;
}) {
  const id = useId();
  const [started = [], setStarted] = useAppState(planStarted, task.plan.slug);
  const done = started.includes(task.key);
  const note = prepNote(task.step);
  return (
    <li
      className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2.5"
      data-testid="prep-task"
      data-started={done || undefined}
    >
      <Checkbox
        id={id}
        checked={done}
        className="mt-0.5 size-5"
        aria-describedby={`${id}-for`}
        onCheckedChange={() =>
          setStarted(
            done
              ? started.filter((key) => key !== task.key)
              : [...started, task.key],
          )
        }
      />
      <div
        className={cn(
          "flex min-w-0 flex-col",
          wide && "sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-2.5",
        )}
      >
        <label
          htmlFor={id}
          className={cn(
            "min-h-6 cursor-pointer text-sm leading-6",
            done && "text-muted-foreground line-through",
          )}
        >
          {prepWords(task.step)}
        </label>
        <p id={`${id}-for`} className="text-xs leading-5 text-muted-foreground">
          <Link href={`/recipe/${task.recipe.slug}`} className={LINK}>
            {task.recipe.name}
          </Link>
          {note && <> · {note}</>}
        </p>
      </div>
    </li>
  );
}

/** Where the thawing days come from; nothing when no row uses them. */
export function ThawSource({ tasks }: { tasks: readonly PrepTask[] }) {
  if (!tasks.some(({ step }) => step.kind === "thaw")) return null;
  return (
    <p className="text-xs leading-5 text-muted-foreground">
      Always thaw in the fridge.
      {citesUsda(tasks) && (
        <>
          {" "}
          Thawing times are the{" "}
          <a href={THAW_SOURCE.href} className={LINK}>
            {THAW_SOURCE.name}
          </a>
          &rsquo;s: about 24 hours for every 4 to 5 lb.
        </>
      )}
    </p>
  );
}

/** How many of today's the homepage lists; the rest are on their plan. */
export const TODAY_LIMIT = 6;

/**
 * "Start this today": what has to be started today, on the plan page above
 * its modes and on the homepage under the search. Nothing at all on a day with
 * nothing to start. What is sure comes before "if it's frozen".
 */
export function StartToday({
  tasks,
  showPlan,
  limit,
  className,
}: {
  tasks: readonly PlanTask[];
  /** Say which plan each is for: the homepage. */
  showPlan?: boolean;
  limit?: number;
  className?: string;
}) {
  const id = useId();
  if (tasks.length === 0) return null;
  const sorted = [...tasks].sort(
    (a, b) => Number(!!a.step.ifFrozen) - Number(!!b.step.ifFrozen),
  );
  const shown = sorted.slice(0, limit ?? sorted.length);
  const more = sorted.length - shown.length;
  /* By plan where there are several to tell apart; a week plan's dinners are
   * eaten on different days, so by the day too. */
  const groups = new Map<string, PlanTask[]>();
  for (const task of shown) {
    const key = showPlan ? `${task.plan.slug} ${task.eat}` : "";
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return (
    <section
      aria-labelledby={id}
      data-testid="start-today"
      className={cn(
        "flex w-full min-w-0 flex-col gap-2.5 rounded-xl border border-primary/40 bg-card p-4 text-card-foreground print:hidden",
        className,
      )}
    >
      <h2
        id={id}
        className="flex items-center gap-2 font-display text-lg font-semibold tracking-[-0.02em]"
      >
        <AlarmClock aria-hidden className="size-5" />
        Start this today
      </h2>
      {[...groups].map(([key, rows]) => (
        <div key={key} className="flex flex-col gap-1.5">
          {showPlan && (
            <p className="text-sm text-muted-foreground">
              For{" "}
              <Link href={`/group/${rows[0].plan.slug}`} className={LINK}>
                {rows[0].plan.name}
              </Link>
              , {formatDayShort(parseDayKey(rows[0].eat))}
            </p>
          )}
          <ul className="flex flex-col gap-2 sm:gap-1">
            {rows.map((task) => (
              <PrepRow key={task.key} task={task} wide />
            ))}
          </ul>
        </div>
      ))}
      {more > 0 && (
        <p className="text-xs text-muted-foreground">
          and {more} more on the {showPlan ? "plans" : "plan"}
        </p>
      )}
      <ThawSource tasks={shown} />
    </section>
  );
}

/** Every day of a plan's make-ahead work, in order, today marked. */
export function PrepDays({
  tasks,
  today,
}: {
  tasks: readonly PlanTask[];
  today: string;
}): ReactNode {
  return (
    <>
      <ol className="flex flex-col gap-3" data-testid="plan-prep-days">
        {prepByDay(tasks).map(({ day, tasks: rows }) => {
          const near = nearWord(day, today);
          return (
            <li key={day} className="flex flex-col gap-1.5">
              <h3 className="text-sm font-semibold">
                <time dateTime={day}>{formatDayShort(parseDayKey(day))}</time>
                {near && (
                  <span
                    className={cn(
                      "font-normal",
                      near === "today"
                        ? "text-primary"
                        : "text-muted-foreground",
                    )}
                  >
                    {" · "}
                    {near}
                  </span>
                )}
              </h3>
              <ul className="flex flex-col gap-2">
                {(rows as PlanTask[]).map((task) => (
                  <PrepRow key={task.key} task={task} />
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
      <ThawSource tasks={tasks} />
    </>
  );
}
