"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@discontent/component-library/components/ui/button";
import { HALF_DAY_MS } from "../../context/PageKeeper";
import { appState } from "../../state/appState";
import {
  cookingNow,
  dinnerPlan,
  drinkRound,
  newsSeen,
} from "../../state/kinds";
import { useAppState } from "../../state/useAppState";
import {
  NEWS,
  firstSeen,
  isBrowsing,
  newsHeading,
  told,
  untold,
  type NewsItem,
} from "../../whatsNew/whatsNew";
import { useIsOwner } from "../AppLayout/OwnerContext";
import { TimersProvider, useTimers } from "../View/Timers";

/*
 * What changed, after an update (`docs/whats-new.md`): two lines under the
 * masthead, the rest behind "N more", until Got it; and the whole list, which
 * Settings shows. The notice is in the page, so it covers nothing, and takes
 * no focus.
 */

/** The public site's lines are for all its readers; the editor's, about the
 * editor, for its owner. */
const IN_EDITOR = process.env.NEXT_PUBLIC_RECIPE_APP === "editor";

/** Said at once. */
const SHOWN = 2;

/* A page that already has a worker is on a device that ran the app before,
 * whatever its record says. Read as the module loads, before a first visit
 * registers one. */
const CAME_BEFORE =
  typeof navigator !== "undefined" && !!navigator.serviceWorker?.controller;

/** Somebody is cooking, or pouring a round, on this device. */
function cooking(now: number): boolean {
  const state = appState();
  return (
    (state.get(cookingNow)?.length ?? 0) > 0 ||
    !!state.get(drinkRound)?.pouring ||
    state
      .all(dinnerPlan)
      .some(({ value }) =>
        Object.values(value.started ?? {}).some(
          ({ at }) => now - at < HALF_DAY_MS,
        ),
      )
  );
}

/** A new version waiting, or a kept copy on screen, says so itself. */
const otherNotice = () =>
  document.querySelector(
    '[data-testid="app-update"], [data-testid="kept-copy"]',
  ) !== null;

/** Starts this device's count the first time; undefined until it is known. */
function useSeen(items: readonly NewsItem[]) {
  const [seen, setSeen] = useAppState(newsSeen);
  useEffect(() => {
    const state = appState();
    if (state.get(newsSeen)) return;
    const now = Date.now();
    /* Not kept, nothing is told: it would be the same list every time. */
    if (!state.set(newsSeen, "", firstSeen(items, CAME_BEFORE, now))) {
      state.set(newsSeen, "", firstSeen(items, false, now));
    }
  }, [items, seen]);
  return [seen, setSeen] as const;
}

function Line({ item, dated = false }: { item: NewsItem; dated?: boolean }) {
  return (
    <li data-testid="whats-new-line">
      {item.text}
      {item.to && (
        <>
          {" "}
          <Link
            href={item.to}
            aria-label={`Show me: ${item.text}`}
            className="font-medium whitespace-nowrap underline underline-offset-2 hover:text-primary"
          >
            Show me
          </Link>
        </>
      )}
      {dated && item.at !== undefined && (
        <time
          dateTime={new Date(item.at).toISOString()}
          className="ml-2 text-xs whitespace-nowrap text-muted-foreground"
        >
          {new Date(item.at).toLocaleDateString(undefined, {
            day: "numeric",
            month: "short",
          })}
        </time>
      )}
    </li>
  );
}

/**
 * The notice. It comes with a page for looking around (`isBrowsing`) and
 * never into one already being read, and waits, unread, while somebody cooks
 * or a timer is there. A guest in the editor is told nothing, but the count is
 * kept. `ShellProvider` has it, for both apps.
 */
export function WhatsNew({
  items = NEWS,
  inEditor = IN_EDITOR,
}: {
  items?: readonly NewsItem[];
  inEditor?: boolean;
}) {
  const isOwner = useIsOwner();
  const [seen, setSeen] = useSeen(items);
  const pathname = usePathname();
  /** The page it was found a good moment on, and when. */
  const [arrival, setArrival] = useState<
    { page: string; at: number } | undefined
  >(undefined);
  useEffect(() => {
    const at = Date.now();
    const good = isBrowsing(pathname) && !cooking(at) && !otherNotice();
    /* What is on screen is only known once the page is. */
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setArrival(good ? { page: pathname, at } : undefined);
  }, [pathname]);
  const news = untold(items, seen);
  if (
    (inEditor && !isOwner) ||
    !seen ||
    news.length === 0 ||
    arrival?.page !== pathname
  ) {
    return null;
  }
  return (
    <TimersProvider>
      <Notice
        news={news}
        heading={newsHeading(seen.at, arrival.at)}
        onRead={() => setSeen(told(items, seen, Date.now()))}
      />
    </TimersProvider>
  );
}

function Notice({
  news,
  heading,
  onRead,
}: {
  news: readonly NewsItem[];
  heading: string;
  onRead: () => void;
}) {
  const [open, setOpen] = useState(false);
  const timers = useTimers()?.timers.length ?? 0;
  if (timers > 0) return null;
  const more = news.length - SHOWN;
  return (
    <section
      aria-labelledby="whats-new-heading"
      data-testid="whats-new"
      className="w-full border-b border-border bg-muted/60 print:hidden"
    >
      <div className="mx-auto max-w-4xl px-4 py-3 text-sm">
        <h2 id="whats-new-heading" className="font-semibold">
          {heading}
        </h2>
        <ul id="whats-new-lines" className="mt-1 space-y-1">
          {(open ? news : news.slice(0, SHOWN)).map((item) => (
            <Line key={item.id} item={item} />
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" className="min-h-11" onClick={onRead}>
            Got it
          </Button>
          {more > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              aria-expanded={open}
              aria-controls="whats-new-lines"
              onClick={() => setOpen(!open)}
            >
              {open ? "Show less" : `${more} more`}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

/** Every change this build knows of, told or not. Opening it reads it. */
export function WhatsNewList({
  items = NEWS,
}: {
  items?: readonly NewsItem[];
}) {
  const [seen] = useAppState(newsSeen);
  useEffect(() => {
    const state = appState();
    state.set(newsSeen, "", told(items, state.get(newsSeen), Date.now()));
  }, [items]);
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        This version doesn’t know what changed.
      </p>
    );
  }
  return (
    <ul data-testid="whats-new-list" className="space-y-2 text-sm">
      {items.map((item) => (
        /* In the reader's own time zone, so never on the server. */
        <Line key={item.id} item={item} dated={seen !== undefined} />
      ))}
    </ul>
  );
}
