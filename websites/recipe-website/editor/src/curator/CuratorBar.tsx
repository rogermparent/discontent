"use client";

import Link from "next/link";
import { useEffect } from "react";
import { cn } from "@discontent/component-library/lib/utils";
import {
  CURATOR_DECIDED_EVENT,
  refreshWaitingCount,
  useWaitingCount,
} from "@/pwa/waitingCount";

/** The bar's title, for focus on a change of view (66c review). */
export const CURATOR_TITLE_ID = "curator-title";

/**
 * 66c: the bar over every view — the page's title, then where else to go:
 * a new ask (from a run or the waiting list), "Waiting on you (N)" (the
 * cheap count the app's badge reads, 65h; marked when some wait), and the
 * runs' History. Links, so each view is its own URL and Back works.
 *
 * The count is read again on each change of view and whenever a decision
 * is made on the page (`CURATOR_DECIDED_EVENT`, which the app's badge also
 * hears), whether or not this browser has a badge (66c review).
 */
export function CuratorBar({
  view,
}: {
  view: "ask" | "run" | "waiting" | "history";
}) {
  const count = useWaitingCount();
  useEffect(() => {
    void refreshWaitingCount({ force: true });
  }, [view]);
  useEffect(() => {
    const decided = () => void refreshWaitingCount({ force: true });
    window.addEventListener(CURATOR_DECIDED_EVENT, decided);
    return () => window.removeEventListener(CURATOR_DECIDED_EVENT, decided);
  }, []);
  const link =
    "inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
  return (
    <header
      data-testid="curator-bar"
      className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1"
    >
      <h1
        id={CURATOR_TITLE_ID}
        tabIndex={-1}
        className="m-0 font-display text-3xl font-bold tracking-tight"
      >
        Curator
      </h1>
      <nav aria-label="Curator" className="-mx-2 flex flex-wrap items-center">
        {view !== "ask" && (
          <Link href="/curator" prefetch={false} className={link}>
            New ask
          </Link>
        )}
        <Link
          href="/curator?show=waiting"
          prefetch={false}
          aria-current={view === "waiting" ? "page" : undefined}
          className={cn(link, view === "waiting" && "text-primary")}
          data-testid="curator-waiting-link"
        >
          Waiting on you
          {count ? (
            <span
              data-testid="waiting-count"
              className="inline-flex min-w-6 items-center justify-center rounded-full bg-primary px-1.5 font-mono text-xs leading-6 text-primary-foreground"
            >
              <span className="sr-only">(</span>
              {count}
              <span className="sr-only">)</span>
            </span>
          ) : null}
        </Link>
        <Link
          href="/curator/history"
          prefetch={false}
          aria-current={view === "history" ? "page" : undefined}
          className={cn(link, view === "history" && "text-primary")}
        >
          History
        </Link>
      </nav>
    </header>
  );
}
