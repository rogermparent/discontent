"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { lineDiff } from "../../util/editRequest";
import {
  mergedValues,
  openClashes,
  planMerge,
  type MergeField,
  type MergeRow,
  type MergeSide,
} from "../../util/threeWayMerge";

/** Before → after, line by line, long runs of unchanged lines left out. */
export function Changes({
  before,
  after,
}: {
  before: string[];
  after: string[];
}) {
  const rows = lineDiff(before, after);
  const shown = rows.filter((row) => row.kind !== "same");
  const same = rows.length - shown.length;
  return (
    <div className="flex flex-col gap-0.5">
      <ol className="flex flex-col gap-0.5 font-mono text-[0.8125rem] leading-5">
        {shown.map((row, index) => (
          <li
            key={index}
            className={cn(
              "flex gap-2 rounded-sm px-1.5",
              row.kind === "removed"
                ? "bg-destructive/10 line-through"
                : "bg-primary/10",
            )}
          >
            <span aria-hidden className="w-3 shrink-0">
              {row.kind === "removed" ? "−" : "+"}
            </span>
            <span className="sr-only">
              {row.kind === "removed" ? "Before: " : "After: "}
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{row.text}</span>
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="px-1.5 text-muted-foreground">
            A detail this view doesn&apos;t spell out.
          </li>
        ) : null}
      </ol>
      {same > 0 ? (
        <p className="px-1.5 text-xs text-muted-foreground">
          {same} {same === 1 ? "line" : "lines"} unchanged
        </p>
      ) : null}
    </div>
  );
}

function Row<Values>({
  row,
  pick,
  onPick,
}: {
  row: MergeRow<Values>;
  pick?: MergeSide;
  onPick(side: MergeSide): void;
}) {
  const { field } = row;
  const lines = field.lines;
  const box = "flex flex-col gap-2 rounded-lg border border-border bg-card p-3";
  if (row.kind !== "clash") {
    return (
      <li className={box} data-testid={`merge-${field.key}`}>
        <p className="text-sm">
          <span className="font-semibold">{field.label}</span>{" "}
          <span className="text-muted-foreground">
            {row.kind === "theirs"
              ? "changed in the newer version"
              : "changed in both, and both fit"}
          </span>
        </p>
        <Changes before={lines(row.mine)} after={lines(row.merged)} />
      </li>
    );
  }
  const sides: [MergeSide, string, unknown][] = [
    ["mine", "Yours", row.mine],
    ["theirs", "The newer version", row.theirs],
  ];
  return (
    <li data-testid={`merge-${field.key}`}>
      <fieldset className={box}>
        <legend className="sr-only">
          Both changed {field.label.toLowerCase()}: keep which?
        </legend>
        <p aria-hidden className="text-sm">
          <span className="font-semibold">{field.label}</span>{" "}
          <span>changed in both. Keep which?</span>
        </p>
        {sides.map(([side, label, value]) => (
          <div key={side} className="flex flex-col gap-1">
            <label className="flex min-h-9 items-center gap-2 text-sm">
              {/* Answers this panel, not the form: the save parses no such field. */}
              <input
                type="radio"
                name={`merge-pick:${field.key}`}
                value={side}
                checked={pick === side}
                onChange={() => onPick(side)}
                className="size-4 accent-primary"
              />
              {label}
            </label>
            <Changes before={lines(row.base)} after={lines(value)} />
          </div>
        ))}
      </fieldset>
    </li>
  );
}

/**
 * "This recipe changed since you opened it": what a refused save shows. What
 * the newer version changed, what both changed, and a choice for whatever
 * can't be joined; then the form is filled with the result, over the newer
 * version, for a look before Save. Nothing is written from here.
 *
 * Told what the form was opened on (`base`), what it holds (`mine`, live or
 * read again by `readMine` when a button is pressed) and what is stored now
 * (`theirs`); it knows nothing of where any of them came from, so a kept
 * draft over a changed item can use it as it is.
 */
export function ChangedSinceOpened<Values extends object>({
  noun,
  since = "since you opened it",
  fields,
  base,
  mine: shownMine,
  theirs,
  readMine,
  notes = [],
  onMerge,
}: {
  /** "recipe", "plan". */
  noun: string;
  /** What it changed after: "since your unsaved changes from 10:42". */
  since?: string;
  fields: readonly MergeField<Values>[];
  base: Values;
  mine: Values;
  theirs: Values;
  readMine?: () => Values | undefined;
  /** What the fields don't show: "Its picture was replaced too…". */
  notes?: readonly string[];
  onMerge(values: Values, kept: "both" | MergeSide): void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [picks, setPicks] = useState<Record<string, MergeSide | undefined>>({});
  /* What the form held at the last press, when that raised a new question. */
  const [reread, setReread] = useState<Values>();
  const mine = reread ?? shownMine;
  /* The save bar is far from here on a phone: bring the answer into view. */
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const { rows, mineOnly } = planMerge(fields, base, mine, theirs);
  const open = openClashes(rows, picks);
  const merge = () => {
    const now = readMine?.() ?? shownMine;
    const plan = planMerge(fields, base, now, theirs).rows;
    if (openClashes(plan, picks).length > 0) {
      setReread(now);
      return;
    }
    onMerge(mergedValues(now, plan, picks), "both");
  };
  /*
   * Only mine: everything the form says, over the newer version — but where
   * the item lives is the newer version's unless the form moved it.
   */
  const keepMine = () => {
    const now = { ...(readMine?.() ?? shownMine) } as Record<string, unknown>;
    const slug = rows.find((row) => row.field.key === "slug");
    if (slug && slug.kind !== "clash") now.slug = slug.merged;
    onMerge(now as Values, "mine");
  };

  return (
    <section
      aria-labelledby="changed-since-opened"
      className="flex flex-col gap-3 rounded-xl border border-warning/60 bg-warning/10 p-4"
      data-testid="changed-since-opened"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="changed-since-opened"
          ref={heading}
          tabIndex={-1}
          className="scroll-mt-[calc(var(--sticky-chrome-offset,0px)+1.5rem)] font-display text-lg font-semibold outline-none"
        >
          This {noun} changed {since}
        </h2>
        <p className="text-sm">
          {rows.length === 0
            ? mineOnly.length === 0
              ? "The newer version already says what you have here."
              : "The change is to something this form doesn't show, so yours stay as they are."
            : "Nothing is saved yet, and what you typed is still in the form below."}
        </p>
      </div>
      {rows.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <Row
              key={row.field.key}
              row={row}
              pick={picks[row.field.key]}
              onPick={(side) =>
                setPicks((now) => ({ ...now, [row.field.key]: side }))
              }
            />
          ))}
        </ul>
      ) : null}
      {mineOnly.length > 0 ? (
        <p className="text-sm" data-testid="merge-mine-only">
          Changed only by you, and kept:{" "}
          {mineOnly.map((field) => field.label.toLowerCase()).join(", ")}.
        </p>
      ) : null}
      {notes.map((note) => (
        <p key={note} className="text-sm">
          {note}
        </p>
      ))}
      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        <Button
          type="button"
          className="min-h-10"
          disabled={open.length > 0}
          onClick={merge}
        >
          {rows.length === 0 ? "Continue" : "Keep both changes"}
        </Button>
        {rows.length > 0 ? (
          <>
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={keepMine}
            >
              Keep only mine
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={() => onMerge(theirs, "theirs")}
            >
              Keep only the newer version
            </Button>
          </>
        ) : null}
      </div>
      {open.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          Choose for{" "}
          {open.map((row) => row.field.label.toLowerCase()).join(", ")} to keep
          both.
        </p>
      ) : rows.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          This fills the form. You still press Save.
        </p>
      ) : null}
    </section>
  );
}
