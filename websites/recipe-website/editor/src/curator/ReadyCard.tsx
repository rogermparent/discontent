"use client";

import type { ReactNode } from "react";
import { cn } from "@discontent/component-library/lib/utils";
import type {
  ReadyPartView,
  ReadyRecipe,
  ReadyTimesView,
} from "recipe-editor/controller/agent/intents/ready";
import { cookViewWords } from "recipe-website-common/util/stepGroups";

/**
 * 65i2: "get the pernil ready to cook" — one recipe's held update as its
 * card shows it, Before and After for each part: its groups (each with its
 * steps and lines), what the steps it reads now use, and its times (an
 * estimate marked so, with its basis). Then what the cook view shows now
 * and with the update. A part with nothing to change says what is so. The
 * card's shell (its chip, Save and Skip) is `ResultCards`' `ReadyResult`.
 */

/** The most lines a part shows before "and N more". */
const LINES_SHOWN = 6;

function steps(list: readonly number[]): string {
  if (list.length === 0) return "no steps";
  if (list.length === 1) return `step ${list[0]}`;
  const run = list.every((each, i) => i === 0 || each === list[i - 1] + 1);
  return run
    ? `steps ${list[0]}–${list.at(-1)}`
    : `steps ${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <dt className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {title}
      </dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

/** A part's own words: its marked state, then Before/After when it changes. */
function Part({
  title,
  said,
  changes,
  testId,
  children,
}: {
  title: string;
  said: string;
  changes: boolean;
  testId: string;
  children?: ReactNode;
}) {
  return (
    <section
      data-testid={testId}
      data-changes={changes ? "true" : "false"}
      aria-label={title}
      className="flex min-w-0 flex-col gap-2 border-t border-border pt-3"
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <p className="m-0 text-sm font-semibold">{title}</p>
        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded-full border px-2 text-xs leading-5 font-semibold",
            changes ? "border-success" : "border-border text-muted-foreground",
          )}
        >
          {changes ? "Changes" : "No change"}
        </span>
      </div>
      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
        {said}
      </p>
      {changes && children}
    </section>
  );
}

function PartsList({
  parts,
  label,
}: {
  parts: readonly ReadyPartView[];
  label: string;
}) {
  return (
    <ol aria-label={label} className="flex flex-col gap-2">
      {parts.map((part, index) => (
        <li
          key={`${index}:${part.name}`}
          data-testid="curator-ready-part"
          className="flex min-w-0 flex-col gap-0.5"
        >
          <span className="font-semibold [overflow-wrap:anywhere]">
            {part.name || "Before the first part"}
            <span className="font-normal text-muted-foreground">
              {" "}
              · {steps(part.steps)}
            </span>
          </span>
          {part.lines.length > 0 && (
            <span className="text-muted-foreground [overflow-wrap:anywhere]">
              {part.lines.slice(0, LINES_SHOWN).join(" · ")}
              {part.lines.length > LINES_SHOWN
                ? ` · and ${part.lines.length - LINES_SHOWN} more`
                : ""}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function timeWords(times: ReadyTimesView, field: keyof ReadyTimesView) {
  return times[field] !== undefined ? `${times[field]} min` : "—";
}

/** One recipe's Before/After, part by part, and the cook view's numbers. */
export function ReadyParts({ recipe }: { recipe: ReadyRecipe }) {
  const { groups, uses, times } = recipe;
  const lines = groups.before.reduce((sum, part) => sum + part.lines.length, 0);
  const stepCount = recipe.cookView.before.steps;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Part
        title="Groups"
        said={groups.said}
        changes={groups.status === "done"}
        testId="curator-ready-groups"
      >
        <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Column title="Before · now">
            {groups.before.length > 0 ? (
              <PartsList parts={groups.before} label="Groups now" />
            ) : (
              <p className="text-muted-foreground">
                No groups: {stepCount} {stepCount === 1 ? "step" : "steps"}
                {lines > 0
                  ? ` and ${lines} ingredient ${lines === 1 ? "line" : "lines"}`
                  : ""}{" "}
                in one list.
              </p>
            )}
          </Column>
          <Column title="After · proposed">
            <PartsList parts={groups.after} label="Groups proposed" />
            {groups.moved && (
              <p className="mt-1.5 text-muted-foreground">
                Ingredient lines move under their groups, in the order the steps
                use them.
              </p>
            )}
          </Column>
        </dl>
      </Part>
      <Part
        title="What each step uses"
        said={uses.said}
        changes={uses.status === "done"}
        testId="curator-ready-uses"
      >
        <ol
          aria-label="Steps given their ingredients"
          className="flex flex-col gap-1.5"
        >
          {uses.steps.map((step) => (
            <li
              key={step.number}
              data-testid="curator-ready-step"
              className="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] gap-x-2 text-sm"
            >
              <span className="font-mono text-xs leading-5 uppercase tracking-wider text-muted-foreground">
                Step {step.number}
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="text-muted-foreground">{step.text}</span>
                <span className="block">
                  <span className="font-semibold">Uses:</span>{" "}
                  {step.uses.length > 0 ? step.uses.join(", ") : "nothing new"}
                </span>
                {step.groups?.map((group) => (
                  <span key={group} className="block">
                    <span className="font-semibold">Measured together:</span>{" "}
                    {group}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ol>
      </Part>
      <Part
        title="Times"
        said={times.said}
        changes={times.status === "done"}
        testId="curator-ready-times"
      >
        <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Column title="Before · now">
            Prep {timeWords(times.before, "prepTime")}, cook{" "}
            {timeWords(times.before, "cookTime")}
          </Column>
          <Column title="After · estimated">
            Prep {timeWords(times.after, "prepTime")}
            {times.after.prepTime !== times.before.prepTime
              ? " (estimated)"
              : ""}
            , cook {timeWords(times.after, "cookTime")}
            {times.after.cookTime !== times.before.cookTime
              ? " (estimated)"
              : ""}
            {times.basis ? (
              <span className="mt-1 block text-muted-foreground">
                {times.basis}
              </span>
            ) : null}
          </Column>
        </dl>
      </Part>
      <p
        data-testid="curator-ready-cookview"
        className="border-t border-border pt-3 text-sm"
      >
        <span className="font-semibold">Cook view now:</span>{" "}
        {cookViewWords(recipe.cookView.before)}
        {recipe.already ? (
          "."
        ) : (
          <>
            . <span className="font-semibold">With these:</span>{" "}
            {cookViewWords(recipe.cookView.after)}.
          </>
        )}
      </p>
    </div>
  );
}
