"use client";

import { useId } from "react";
import { Slice } from "lucide-react";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { cn } from "@discontent/component-library/lib/utils";
import { planChopped } from "../../state/kinds";
import { useAppState } from "../../state/useAppState";
import type { ChopView } from "../../util/prepOnce";
import { panelClass } from "./PlanRail";

const LINK =
  "underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function ChopRow({
  job,
  done,
  onToggle,
}: {
  job: ChopView;
  done: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  return (
    <li
      className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2.5"
      data-testid="chop-job"
    >
      <Checkbox
        id={id}
        checked={done}
        className="mt-0.5 size-5"
        aria-describedby={`${id}-for`}
        onCheckedChange={onToggle}
      />
      <div className="flex min-w-0 flex-col">
        <label
          htmlFor={id}
          className={cn(
            "min-h-6 cursor-pointer text-sm leading-6",
            done && "text-muted-foreground line-through",
          )}
        >
          {job.title}
          {job.dayName && job.keeps ? ` on ${job.dayName}` : ""}
        </label>
        <p id={`${id}-for`} className="text-xs leading-5 text-muted-foreground">
          {job.shares}
          {job.keeps && <> · {job.keeps}</>}
        </p>
      </div>
    </li>
  );
}

/**
 * What the plan's dishes can have chopped in one go (`prepOnce.ts`), with a
 * tick for each. A job's key is its dishes and days, so a tick goes when the
 * plan changes under it. Says where the fridge days are from.
 */
export function ChopOnceBody({
  slug,
  jobs,
}: {
  slug: string;
  jobs: readonly ChopView[];
}) {
  const [done = [], setDone] = useAppState(planChopped, slug);
  const sources = new Map(
    jobs.flatMap(({ source }) => (source ? [[source.href, source]] : [])),
  );
  return (
    <>
      <ul className="flex flex-col gap-2.5">
        {jobs.map((job) => (
          <ChopRow
            key={job.key}
            job={job}
            done={done.includes(job.key)}
            onToggle={() =>
              setDone(
                done.includes(job.key)
                  ? done.filter((key) => key !== job.key)
                  : [...done, job.key],
              )
            }
          />
        ))}
      </ul>
      {sources.size > 0 && (
        <p className="text-xs leading-5 text-muted-foreground">
          In a closed container. Days from{" "}
          {[...sources.values()].map(({ name, href }, index) => (
            <span key={href}>
              {index > 0 && " and "}
              <a href={href} className={LINK}>
                {name}
              </a>
            </span>
          ))}
          .
        </p>
      )}
    </>
  );
}

export function ChopOncePanel(props: {
  slug: string;
  jobs: readonly ChopView[];
}) {
  return (
    <section
      className={panelClass}
      aria-labelledby="plan-chop-heading"
      data-testid="plan-chop"
    >
      <h2
        id="plan-chop-heading"
        className="flex items-center gap-2 font-display text-lg font-semibold tracking-[-0.02em]"
      >
        <Slice aria-hidden className="size-5" />
        Chop once
      </h2>
      <ChopOnceBody {...props} />
    </section>
  );
}
