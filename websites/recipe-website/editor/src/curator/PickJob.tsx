"use client";

import Link from "next/link";
import {
  ArrowLeftIcon,
  BookOpenIcon,
  CalendarDaysIcon,
  ChevronRightIcon,
  CookingPotIcon,
  GlobeIcon,
  PencilLineIcon,
  ScaleIcon,
  TagsIcon,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@discontent/component-library/lib/utils";
import { JOBS, JOBS_HREF, jobHref, type Job, type JobId } from "./jobs";

const ICONS: Readonly<Record<JobId, LucideIcon>> = {
  find: GlobeIcon,
  mine: BookOpenIcon,
  plan: CalendarDaysIcon,
  have: CookingPotIcon,
  compare: ScaleIcon,
  tidy: TagsIcon,
  ask: PencilLineIcon,
};

/** The heading of the list and of a job's ask, for focus on a change of view. */
export const JOB_HEADING_ID = "curator-job-heading";

/**
 * A link between the curator's own screens. They are one page with one set of
 * data, so the address changes in place and the next screen is there at
 * once, with no trip to the editor; a new tab, a reload and Back all work.
 */
export function ScreenLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      className={className}
      onNavigate={(event) => {
        event.preventDefault();
        window.history.pushState(null, "", href);
        window.scrollTo(0, 0);
      }}
    >
      {children}
    </Link>
  );
}

const headingClass =
  "font-display text-xl leading-snug font-semibold tracking-tight outline-none sm:text-2xl";

/**
 * The curator's first screen (2026-12-26, Roger): what do you need? Each job
 * leads to the ask, which knows then what kind it is. `kept` is what is still
 * in the box, unsent: said here, or it would seem lost.
 */
export function PickJob({ kept }: { kept?: string }) {
  return (
    <section
      aria-labelledby={JOB_HEADING_ID}
      data-testid="curator-jobs"
      className="flex min-w-0 flex-col gap-3"
    >
      <h2 id={JOB_HEADING_ID} tabIndex={-1} className={headingClass}>
        What do you need?
      </h2>
      {kept && (
        <p
          data-testid="curator-jobs-kept"
          className="text-sm [overflow-wrap:anywhere] text-muted-foreground"
        >
          You typed “{kept}”. Pick a job to go on with it.
        </p>
      )}
      <ul className="divide-y divide-border border-y border-border">
        {JOBS.map((job) => {
          const Icon = ICONS[job.id];
          return (
            <li key={job.id}>
              <ScreenLink
                href={jobHref(job.id)}
                className="flex min-h-16 w-full items-center gap-4 px-1 py-3 transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
              >
                <Icon aria-hidden className="size-6 shrink-0 text-primary" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-base font-semibold">{job.title}</span>
                  <span className="text-sm text-muted-foreground">
                    {job.hint}
                  </span>
                </span>
                <ChevronRightIcon
                  aria-hidden
                  className="size-5 shrink-0 text-muted-foreground"
                />
              </ScreenLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const switchClass =
  "inline-flex min-h-11 items-center rounded-md text-sm font-medium text-primary underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none";

/**
 * The top of the ask: the way back to the jobs, which one is on and where it
 * looks. The two that are easily taken for each other each have the other
 * one tap away, with what's typed kept.
 */
export function JobHead({ job }: { job: Job }) {
  const other =
    job.id === "find"
      ? { to: "mine" as const, words: "Pick from my recipes instead" }
      : job.id === "mine"
        ? { to: "find" as const, words: "Find new ones online instead" }
        : undefined;
  return (
    <div
      className="flex min-w-0 flex-col items-start"
      data-testid="curator-job"
      data-job={job.id}
    >
      <ScreenLink
        href={JOBS_HREF}
        className={cn(switchClass, "gap-1.5 no-underline hover:underline")}
      >
        <ArrowLeftIcon aria-hidden className="size-4" />
        All jobs
      </ScreenLink>
      <h2 id={JOB_HEADING_ID} tabIndex={-1} className={headingClass}>
        {job.title}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{job.does}</p>
      {other && (
        <ScreenLink href={jobHref(other.to)} className={switchClass}>
          {other.words}
        </ScreenLink>
      )}
    </div>
  );
}

/** The other place, from an ask in the person's own words. */
export function JobSwitch({ to, words }: { to: JobId; words: string }) {
  return (
    <ScreenLink href={jobHref(to)} className={switchClass}>
      {words}
    </ScreenLink>
  );
}
