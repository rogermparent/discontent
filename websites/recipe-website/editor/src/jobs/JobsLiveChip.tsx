"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { cn } from "@discontent/component-library/lib/utils";
import type { LiveJobCounts } from "recipe-editor/controller/jobs/views";
import { refreshContent } from "recipe-website-common/context/contentFreshness";

/** How often the chip reads while something runs, and while all is idle. */
export const LIVE_CHIP_POLL_MS = 5_000;
export const LIVE_CHIP_IDLE_POLL_MS = 20_000;

/*
 * One reader for every chip on the page (the masthead draws one for the
 * desktop row and one for the phone's): the first subscriber starts it,
 * the last one stops it, and nothing is read while the tab is hidden. One
 * chain of reads at a time: each start bumps `generation`, and a read of
 * an older generation (StrictMode's subscribe-unsubscribe-subscribe, a tab
 * shown while a read is in flight) schedules nothing.
 */
/** 62m: and the pasted links that wait for the person. */
type ChipCounts = LiveJobCounts & { needsYou: number };

const NONE: ChipCounts = { running: 0, queued: 0, live: [], needsYou: 0 };
let counts: ChipCounts = NONE;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
let inFlight = false;
/* Signed out or refused (401/403): asking again would only repeat it — until
 * the next first subscriber (a later page, after signing in again). */
let refused = false;

function emit(next: ChipCounts) {
  /* 67r: a job ended (an import, a queued curator Import, a batch link, a
   * reindex or sync), wherever it was started — the page that started it
   * may be gone: the tab's search documents are read again if it wrote.
   * By id, not by count: `/import/batch` starts its next link's job as one
   * ends, so the count can stay at 1 the whole batch. */
  const now = new Set(next.live);
  const ended = counts.live.some((id) => !now.has(id));
  const same =
    next.running === counts.running &&
    next.queued === counts.queued &&
    next.needsYou === counts.needsYou &&
    next.live.join("\n") === counts.live.join("\n");
  if (same) return;
  counts = next;
  for (const listener of listeners) listener();
  if (ended) void refreshContent();
}

function schedule(mine: number, ms: number) {
  if (mine !== generation || listeners.size === 0 || refused) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void read(mine), ms);
}

async function read(mine: number) {
  timer = undefined;
  if (mine !== generation || listeners.size === 0 || refused) return;
  if (!document.hidden && !inFlight) {
    inFlight = true;
    try {
      const response = await fetch("/api/jobs/live", { cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        refused = true;
        emit(NONE);
        return;
      }
      if (response.ok) {
        const body = (await response.json()) as Partial<ChipCounts>;
        emit({
          running: Number(body.running) || 0,
          queued: Number(body.queued) || 0,
          live: Array.isArray(body.live)
            ? body.live.filter((id): id is string => typeof id === "string")
            : [],
          needsYou: Number(body.needsYou) || 0,
        });
      }
    } catch {
      /* A failed read keeps what was shown; the next one tries again. */
    } finally {
      inFlight = false;
    }
  }
  schedule(
    mine,
    counts.running + counts.queued > 0
      ? LIVE_CHIP_POLL_MS
      : LIVE_CHIP_IDLE_POLL_MS,
  );
}

/** A new chain of reads, ending any other: on the first subscriber, and when shown. */
function restart() {
  generation += 1;
  if (timer) clearTimeout(timer);
  timer = undefined;
  void read(generation);
}

function onVisible() {
  if (!document.hidden && listeners.size > 0 && !refused) restart();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    refused = false;
    document.addEventListener("visibilitychange", onVisible);
    restart();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      generation += 1;
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearTimeout(timer);
      timer = undefined;
    }
  };
}

const current = () => counts;
const serverCounts = () => NONE;

/**
 * The masthead's live chip (48c, canvas B): "2 running · 1 queued" while a
 * job runs or waits, linking to `/jobs`; nothing at all while every job is
 * idle, so the masthead is as it was. Signed in only (the root layout
 * passes it to an owner). `compact` is the phone's "2 · 1", its words in
 * the name for a screen reader.
 */
export function JobsLiveChip({ compact = false }: { compact?: boolean }) {
  const { running, queued, needsYou } = useSyncExternalStore(
    subscribe,
    current,
    serverCounts,
  );
  const path = usePathname();
  const here = path === "/jobs";
  /* 62m: pasted links held for the person — its own chip, to the batches. */
  const held =
    needsYou > 0 ? (
      <Link
        href="/import/batch"
        data-testid="links-need-you-chip"
        aria-current={path === "/import/batch" ? "page" : undefined}
        className={cn(
          "inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-warning bg-warning/15 px-3 text-sm font-medium text-foreground hover:bg-warning/25",
          compact && "px-2.5",
        )}
      >
        {compact ? (
          <>
            {needsYou}
            <span className="sr-only">
              {/* The desktop chip's words, so both are named alike. */}
              {` link${needsYou === 1 ? " needs" : "s need"} you`}
            </span>
            <span aria-hidden>{" ⚑"}</span>
          </>
        ) : (
          `${needsYou} link${needsYou === 1 ? " needs" : "s need"} you`
        )}
      </Link>
    ) : null;
  if (running + queued === 0) return held;
  const words = [
    running > 0 ? `${running} running` : undefined,
    queued > 0 ? `${queued} queued` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      {held}
      <Link
        href="/jobs"
        data-testid="jobs-live-chip"
        aria-current={here ? "page" : undefined}
        className={cn(
          "inline-flex min-h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-primary/55 bg-accent px-3 text-sm font-medium text-accent-foreground hover:bg-accent/80",
          compact && "px-2.5",
        )}
      >
        <span
          aria-hidden
          className="size-2 rounded-full bg-primary shadow-[0_0_0_3px] shadow-primary/25 motion-safe:animate-pulse"
        />
        {/* The name holds what shows (2.5.3): "Jobs: 2 running · 1 queued",
          or on the phone "Jobs: 2 · 1 (2 running, 1 queued)". */}
        <span className="sr-only">Jobs: </span>
        {compact ? (
          <>
            {[running, queued].filter((count) => count > 0).join(" · ")}
            <span className="sr-only">{` (${words.replace(" · ", ", ")})`}</span>
          </>
        ) : (
          words
        )}
      </Link>
    </>
  );
}
