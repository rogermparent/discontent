"use client";

import { useId } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  PICKER_LEAD,
  composeAsk,
  specOf,
  type BuildChoices,
} from "recipe-editor/controller/agent/askComposer";
import { BuildPanel } from "./BuildPanel";

/**
 * The Ask step with no model set up (68s, Roger's f02): the Build it
 * panel's A week of dinners is the whole ask, and "Pick dinners" runs the
 * no-AI picker over your recipes' tags, times and ingredients — 67b's
 * Suggestions, on the server (`pickerRun.ts`). Its plan comes back as a
 * run, held on the same plan card a model's plan is: nothing saves until
 * you press Save. One muted line says why there is no ask box.
 */
export function PickerAsk({
  choices,
  onChange,
  meals,
  start,
  starting,
  startError,
}: {
  choices: BuildChoices;
  onChange: (next: BuildChoices) => void;
  meals: readonly string[];
  start: () => void;
  starting: boolean;
  startError?: string;
}) {
  const noteId = useId();
  const errorId = useId();
  const { prompt } = composeAsk(specOf(choices));
  return (
    <section
      aria-label="Your ask"
      aria-describedby={noteId}
      className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-card p-3 sm:p-4"
      data-testid="curator-picker"
    >
      <p
        id={noteId}
        className="text-sm text-muted-foreground"
        data-testid="curator-picker-note"
      >
        {PICKER_LEAD}
      </p>
      <BuildPanel
        choices={choices}
        onChange={onChange}
        meals={meals}
        paused={false}
        setAside={false}
        onResume={() => {}}
        onBackToText={() => {}}
        onClose={() => {}}
        picker
      />
      <p
        className="font-mono text-xs break-words text-muted-foreground"
        data-testid="curator-picker-ask"
      >
        Asks: {prompt}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          type="button"
          className="min-h-11"
          disabled={starting}
          onClick={start}
          {...(startError ? { "aria-describedby": errorId } : {})}
        >
          {starting ? "Picking…" : "Pick dinners"}
        </Button>
        <p className="text-sm text-muted-foreground">
          Held for your OK: nothing is saved until you press Save.
        </p>
      </div>
      {startError && (
        <p
          id={errorId}
          role="alert"
          className="border-l-2 border-destructive pl-2 text-sm"
          data-testid="curator-picker-error"
        >
          {startError}
        </p>
      )}
    </section>
  );
}
