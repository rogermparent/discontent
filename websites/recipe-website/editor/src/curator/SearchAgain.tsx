"use client";

import { useId } from "react";
import type { OnlineOutcome } from "recipe-editor/controller/agent/intents/online";
import { Button } from "@discontent/component-library/components/ui/button";

/**
 * Whether an online search came up short with something in its way: every
 * search failed or found nothing, most results were no recipe, an engine or a
 * site refused. A search nothing refused would find the same again, so it is
 * offered no retry.
 */
export function turnedAway(outcome: OnlineOutcome): boolean {
  return (
    outcome.proposed.length < outcome.count &&
    (outcome.searchDown === true ||
      outcome.searchJunk === true ||
      (outcome.unresponsive?.length ?? 0) > 0 ||
      (outcome.refusedSites?.length ?? 0) > 0 ||
      (outcome.failedSearches ?? 0) > 0)
  );
}

/** The follow-up a retry asks when some were found ("Find 2 more"). */
export function moreWords(missing: number): string {
  return `Find ${missing} more`;
}

/**
 * Under the heads-up that says who refused: try the search again. Runs only
 * on a press, since an ask can cost, and says that what refused may refuse
 * again.
 */
export function SearchAgain({
  found,
  count,
  busy,
  starting,
  error,
  onAgain,
}: {
  found: number;
  count: number;
  /** Another ask is on its way, this button's or not. */
  busy: boolean;
  starting: boolean;
  error?: string;
  onAgain: () => void;
}) {
  const hintId = useId();
  const missing = count - found;
  return (
    <div className="flex flex-col gap-1" data-testid="curator-search-again">
      <div>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={busy}
          aria-describedby={hintId}
          onClick={onAgain}
        >
          {starting
            ? "Starting…"
            : found > 0
              ? `Try again for ${missing} more`
              : "Try again"}
        </Button>
      </div>
      <p id={hintId} className="text-sm text-muted-foreground">
        {found > 0
          ? "Searches again and leaves out what it already showed you. "
          : "Searches again for the same thing. "}
        What refused may refuse again for a while, so it can work better later.
      </p>
      {error && (
        <p role="alert" className="border-l-2 border-destructive pl-2 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
