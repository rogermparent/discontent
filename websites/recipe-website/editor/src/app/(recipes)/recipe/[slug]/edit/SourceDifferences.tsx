"use client";

import { useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  EDIT_FIELD_LABELS,
  fieldDiff,
  sameEditValue,
  type EditValues,
} from "recipe-website-common/util/editRequest";
import type {
  Ingredient,
  InstructionEntry,
} from "recipe-website-common/controller/types";
import type {
  ComparedField,
  SourceDifference,
} from "recipe-editor/controller/curation/sourceCompare";
import { FieldDiff } from "./FieldDiff";

/** A field the form took from the page: what it held, and what it was given. */
interface Taken {
  before: unknown;
  after: unknown;
}

/** How many ingredients or steps a list has, its headings left out. */
function lineCount(field: ComparedField, value: unknown): number {
  if (field === "ingredients") {
    return ((value ?? []) as Ingredient[]).filter(
      (line) => line.type !== "heading",
    ).length;
  }
  if (field === "instructions") {
    return ((value ?? []) as InstructionEntry[]).reduce(
      (sum, entry) =>
        sum + ("instructions" in entry ? entry.instructions.length : 1),
      0,
    );
  }
  return 0;
}

/**
 * Where the page and the form differ, after "Re-read the page": each field
 * with its change and a button that takes the page's. Nothing is taken by
 * itself, and "Put mine back" undoes one — unless it was edited since, which
 * is the person's and stays.
 */
export function SourceDifferences({
  differences,
  readValues,
  onTake,
}: {
  differences: readonly SourceDifference[];
  /** The form's values as they are now. */
  readValues(): EditValues | undefined;
  /** Put `value` in the form; `fromSource` marks it as the page's. */
  onTake(field: ComparedField, value: unknown, fromSource: boolean): void;
}) {
  const [taken, setTaken] = useState<Partial<Record<ComparedField, Taken>>>({});
  /* What the form held when the page was read: the list's own "before". */
  const [shown] = useState(() => readValues());
  const [said, setSaid] = useState("");

  const take = ({ field, value }: SourceDifference) => {
    const now = readValues();
    if (!now) return;
    setTaken((all) => ({
      ...all,
      [field]: { before: now[field], after: value },
    }));
    onTake(field, value, true);
    setSaid(
      `The form has the page's ${EDIT_FIELD_LABELS[field]} now. Not saved yet.`,
    );
  };
  const putBack = (field: ComparedField) => {
    const one = taken[field];
    const now = readValues();
    if (!one || !now) return;
    setTaken((all) => ({ ...all, [field]: undefined }));
    if (!sameEditValue(now[field], one.after)) {
      onTake(field, now[field], false);
      setSaid(
        `You edited the ${EDIT_FIELD_LABELS[field]} since, so your edit was kept.`,
      );
      return;
    }
    onTake(field, one.before, false);
    setSaid(`Your ${EDIT_FIELD_LABELS[field]} went back in the form.`);
  };

  return (
    <div
      className="flex flex-col gap-2 rounded-r-md border-l-2 border-primary bg-muted px-3 py-2.5"
      data-testid="source-differences"
    >
      <div className="text-sm">
        <h4 className="font-semibold">The page says something else</h4>
        <p className="text-muted-foreground">
          Your recipe is unchanged. Take what you want from the page, then Save.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {differences.map((difference) => {
          const { field, value } = difference;
          const label = EDIT_FIELD_LABELS[field];
          const one = taken[field];
          const before = one ? one.before : shown?.[field];
          const more = one
            ? 0
            : lineCount(field, value) - lineCount(field, before);
          return (
            <li
              key={field}
              className="flex flex-col gap-1.5 rounded-md border border-border bg-card px-3 py-2"
              data-testid={`source-field-${field}`}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                <span className="text-sm font-semibold first-letter:uppercase">
                  {label}
                </span>
                {one ? (
                  <span className="make-tape px-2 py-1 font-mono text-[0.75rem] leading-none">
                    from the page · not saved yet
                  </span>
                ) : more > 0 ? (
                  <span className="text-sm text-muted-foreground">
                    The page has {more} more.
                  </span>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="ml-auto min-h-9"
                  aria-label={
                    one
                      ? `Put my ${label} back`
                      : `Use the ${label} from the page`
                  }
                  onClick={() => (one ? putBack(field) : take(difference))}
                >
                  {one ? "Put mine back" : "Use the page's"}
                </Button>
              </div>
              <FieldDiff
                title="Yours → the page's"
                rows={fieldDiff(
                  field,
                  one ? one.before : shown?.[field],
                  value,
                )}
              />
            </li>
          );
        })}
      </ul>
      <p role="status" className="text-sm empty:hidden">
        {said}
      </p>
    </div>
  );
}
