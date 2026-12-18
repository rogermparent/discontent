"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode, type Ref } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";

/** How the run stands, for the readout's mark. */
export type WorkTone = "opening" | "live" | "done" | "stopped" | "failed";

/**
 * 66c (Roger, 2026-12-18: "work log condensed with status readout and
 * optional expansion under it"): a run's work in one line under what it
 * suggests — how it stands (the page's one polite live line, as before),
 * then its step count, how long and what it cost — with Stop while it
 * runs and "Show steps" opening the full log: the plan's steps, the
 * budget, what each ask did and its tool calls, the numbers.
 *
 * The log stays in the page while folded (`hidden`), so what it holds is
 * still the run's and nothing is read twice. It is never sticky: the
 * readout sits where it is in the column.
 */
export function WorkLog({
  status,
  statusRef,
  tone,
  facts,
  actions,
  alerts,
  children,
}: {
  /** "Working: read the best pages…", "Finished", "Stopped by you". */
  status: string;
  statusRef?: Ref<HTMLParagraphElement>;
  tone: WorkTone;
  /** "step 3 of 7", "1 min 12 s", "about $0.04": short, in order. */
  facts: readonly string[];
  /** Stop, while the run is live. */
  actions?: ReactNode;
  /** Read errors and the like: shown whether or not the log is open. */
  alerts?: ReactNode;
  /** The full log, behind "Show steps". */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <section
      aria-label="Work log"
      data-testid="curator-worklog"
      data-open={String(open)}
      className="flex min-w-0 flex-col rounded-lg border border-border bg-card print:hidden"
    >
      <div
        data-testid="curator-readout"
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2"
      >
        <span
          aria-hidden
          data-tone={tone}
          className={cn(
            "size-2.5 shrink-0 rounded-full",
            tone === "live" || tone === "opening"
              ? "bg-primary motion-safe:animate-pulse"
              : tone === "done"
                ? "bg-success"
                : tone === "failed"
                  ? "bg-destructive"
                  : "bg-muted-foreground",
          )}
        />
        <div className="flex min-w-0 grow basis-48 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <p
            ref={statusRef}
            tabIndex={-1}
            role="status"
            data-testid="curator-status"
            className="text-sm font-semibold"
          >
            {status}
          </p>
          {facts.length > 0 && (
            <p
              data-testid="curator-readout-facts"
              className="font-mono text-xs text-muted-foreground tabular-nums"
            >
              {facts.join(" · ")}
            </p>
          )}
        </div>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {actions}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11 sm:min-h-8"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Hide steps" : "Show steps"}
            <ChevronDown
              aria-hidden
              className={cn(
                "motion-safe:transition-transform",
                open && "rotate-180",
              )}
            />
          </Button>
        </span>
      </div>
      {alerts}
      <div
        id={panelId}
        hidden={!open}
        data-testid="curator-worklog-steps"
        className="flex min-w-0 flex-col gap-4 border-t border-border p-3"
      >
        {children}
      </div>
    </section>
  );
}
