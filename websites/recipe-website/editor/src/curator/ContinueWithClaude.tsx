"use client";

import { Cloud } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { CuratorModelOption } from "recipe-editor/controller/agent/curator";
import { dollarText } from "recipe-editor/controller/llm/cost";

/**
 * 62i: what "Continue with Claude" does, beside it: the same ask on this
 * editor's Claude, from here, at its cap; its changes held as these were.
 */
export function continueLine(claude?: CuratorModelOption): string {
  return [
    `Asks the same again on ${claude?.name ?? "Claude"}, picking up this conversation`,
    ...(claude?.maxCostUsd !== undefined
      ? [`stops at ${dollarText(claude.maxCostUsd)}`]
      : []),
    "its changes wait for you, as this run's would have",
  ].join(" · ");
}

/**
 * 62i: the "Continue with Claude" button under a run that stopped on a
 * full GPU, its line, and (62i review) what stopped an earlier pick-up
 * (`note`). `onContinue` starts the pick-up and answers whether it did;
 * the button is disabled meanwhile (`continuing`).
 *
 * 62i review: a click that failed gives focus back to the button — once
 * React has committed the answer, when the button is enabled again (55a:
 * a counter and an effect, never a focus straight after the `await`,
 * which can run before the commit while the button is still disabled).
 */
export function ContinueWithClaude({
  onContinue,
  continuing,
  claude,
  note,
  errorId,
}: {
  onContinue: () => Promise<boolean>;
  continuing: boolean;
  claude?: CuratorModelOption;
  note?: string;
  /** The failed click's alert, when it shows: the button is described by it. */
  errorId?: string;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [failed, setFailed] = useState(0);
  useEffect(() => {
    if (failed > 0) button.current?.focus();
  }, [failed]);
  return (
    <div
      data-testid="curator-continue-claude"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5"
    >
      {note && (
        <p
          data-testid="curator-continue-note"
          className="basis-full text-sm text-muted-foreground"
        >
          {note}
        </p>
      )}
      <Button
        ref={button}
        type="button"
        size="sm"
        disabled={continuing}
        {...(errorId ? { "aria-describedby": errorId } : {})}
        onClick={() =>
          void onContinue().then((ok) => {
            if (!ok) setFailed((count) => count + 1);
          })
        }
      >
        <Cloud aria-hidden />
        {continuing ? "Starting…" : "Continue with Claude"}
      </Button>
      <p className="min-w-0 flex-1 basis-56 text-xs text-muted-foreground">
        {continueLine(claude)}
      </p>
    </div>
  );
}
