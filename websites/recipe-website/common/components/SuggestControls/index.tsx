"use client";

import { useId, type ReactNode } from "react";
import { MinusIcon, PlusIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";

/*
 * The Suggestions builder's controls (68s, Roger's f05): the stepper, the
 * pill and the checkbox row that the editor's `/curator` (its no-model
 * picker, and − and + on "How I read it") and the export's Suggestions page (67b) both draw.
 * One copy, beside the core they set (`util/suggestCore.ts`).
 */

/** The panel's eyebrow: a mono, tracked, muted label. */
export const eyebrow =
  "font-mono text-xs leading-4 font-medium tracking-[0.08em] text-muted-foreground uppercase";

/** − n + : two 44 px buttons and the number between them. */
export function Stepper({
  label,
  noun,
  value,
  min,
  max,
  onChange,
  testId,
}: {
  label: string;
  /** What it counts, for the buttons' names: "Fewer dinners", "More people". */
  noun: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  testId: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <span id={id} className="text-sm font-semibold">
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="flex items-center">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 rounded-r-none aria-disabled:opacity-50"
          /* aria-disabled, not disabled: at its bound the button keeps the
           * focus a keyboard put there (66b review). */
          aria-disabled={value <= min}
          onClick={() => {
            if (value > min) onChange(value - 1);
          }}
        >
          <MinusIcon aria-hidden />
          <span className="sr-only">Fewer {noun}</span>
        </Button>
        <output
          aria-live="polite"
          className="flex h-11 min-w-12 items-center justify-center border-y border-input px-2 font-mono text-base tabular-nums"
        >
          {value}
        </output>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 rounded-l-none aria-disabled:opacity-50"
          aria-disabled={value >= max}
          onClick={() => {
            if (value < max) onChange(value + 1);
          }}
        >
          <PlusIcon aria-hidden />
          <span className="sr-only">More {noun}</span>
        </Button>
      </div>
    </div>
  );
}

/** A labelled checkbox, the whole row the target. */
export function Check({
  checked,
  onChange,
  children,
  note,
  testId,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  note?: string;
  testId: string;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        data-testid={testId}
        className="mt-0.5 size-5 shrink-0 accent-primary"
      />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold">{children}</span>
        {note && <span className="text-sm text-muted-foreground">{note}</span>}
      </span>
    </label>
  );
}

/** A choice that is on or off: a pill. */
export function Pill({
  pressed,
  onClick,
  children,
  describedBy,
  off = false,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  describedBy?: string;
  /** It can't hold here: shown, said why, and left out. */
  off?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-describedby={describedBy}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        pressed && !off
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-background hover:bg-accent hover:text-accent-foreground",
        off && "border-dashed text-muted-foreground",
        pressed && off && "line-through",
      )}
    >
      {children}
    </button>
  );
}
