"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@discontent/component-library/components/ui/button";
import { keptFrom } from "./keptAge";
import { askWorker } from "./worker";

/** What the worker wrote on `<html>` (`sw.js`, `noted`). */
interface KeptCopy {
  /** When it was fetched, or 0: it doesn't say. */
  at: number;
  /** The site's own page is still on its way. */
  slow: boolean;
  pathname: string;
  path: string;
}

/** undefined: not read yet. The document stays the one it was served as. */
let copy: KeptCopy | null | undefined;

function readCopy(): KeptCopy | null {
  if (copy === undefined) {
    const { keptAt, keptWhy } = document.documentElement.dataset;
    copy =
      keptAt === undefined
        ? null
        : {
            at: Number(keptAt) || 0,
            slow: keptWhy === "slow",
            pathname: location.pathname,
            path: location.pathname + location.search,
          };
  }
  return copy;
}

const never = () => () => undefined;

/** Longer than the worker's own limits: it answers "failed" by itself. */
const LOOK_MS = 45_000;
/** While the site isn't answering, tried again this often in view. */
const AGAIN_MS = 30_000;

type State = "looking" | "away" | "same" | "changed";

const SAYS: Record<State, string> = {
  looking: "Newer one loading.",
  away: "The site can’t be reached right now.",
  same: "It’s still the newest.",
  changed: "A newer one is here.",
};

function timersRunning(): boolean {
  return (
    document.querySelector(
      '[data-timer-status="running"], [data-timer-status="paused"]',
    ) !== null
  );
}

/**
 * The line over a page served from this device: that it is a kept copy, how
 * old it is, and what became of the newer one. A kept page always has it; the
 * worker marks the document itself, and the line is in every page's HTML, shown
 * by that mark (`globals.css`), so it doesn't wait for a script. It never puts a newer
 * page in place of the one being read: it offers it.
 */
export function KeptNote() {
  const pathname = usePathname();
  const kept = useSyncExternalStore(never, readCopy, () => null);
  /* Before hydration, and on every page the site itself served. */
  if (!kept) return <NoteLine>Your kept copy.</NoteLine>;
  /* A link followed since: that page came from the site. */
  if (kept.pathname !== pathname) return null;
  return <KeptCopyNote kept={kept} />;
}

function KeptCopyNote({ kept }: { kept: KeptCopy }) {
  const [state, setState] = useState<State>(kept.slow ? "looking" : "away");
  const [sure, setSure] = useState(false);
  const settled = useRef(false);

  useEffect(() => {
    let left = false;
    let looking = false;
    const look = async () => {
      if (settled.current || looking) return;
      if (document.visibilityState !== "visible") return;
      looking = true;
      const answer = await askWorker<{ state: string }>(
        { type: "newer", path: kept.path },
        LOOK_MS,
      );
      looking = false;
      if (left) return;
      if (answer?.state === "changed" || answer?.state === "same") {
        settled.current = true;
        setState(answer.state);
      } else {
        setState("away");
      }
    };
    const again = () => {
      if (navigator.onLine) void look();
    };
    if (kept.slow) void look();
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    const timer = setInterval(again, AGAIN_MS);
    return () => {
      left = true;
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
      clearInterval(timer);
    };
  }, [kept]);

  const from = keptFrom(kept.at);
  const show = async () => {
    if (!sure && timersRunning()) {
      setSure(true);
      return;
    }
    await askWorker({ type: "show", path: kept.path }, 2_000);
    window.location.reload();
  };
  return (
    <NoteLine
      action={
        state === "changed" && (
          <Button type="button" size="sm" className="min-h-11" onClick={show}>
            {sure ? "Show it anyway" : "Show it"}
          </Button>
        )
      }
    >
      Your kept copy, from{" "}
      {from ? (
        <time
          dateTime={new Date(kept.at).toISOString()}
          title={new Date(kept.at).toLocaleString()}
        >
          {from}
        </time>
      ) : (
        "an earlier visit"
      )}
      . {sure ? "Timers are running, and this stops them." : SAYS[state]}
    </NoteLine>
  );
}

function NoteLine({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div
      data-kept-note
      className="w-full border-b border-border bg-secondary px-4 py-2 text-sm text-secondary-foreground print:hidden"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1">
        <p role="status" className="m-0 min-w-0 flex-1">
          {children}
        </p>
        {action}
      </div>
    </div>
  );
}
