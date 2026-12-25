/**
 * What changed, said once after an update (`docs/whats-new.md`). A build
 * carries its newest changes, a plain line each (`readNews.mjs`); this device
 * keeps which of them it was told, by id and never by date or version. So a
 * change merged late, a device that skipped ten updates and one that was put
 * back a version all come out right, as one list of what is new here.
 */

import type { NewsSeen } from "../state/kinds";

export interface NewsItem {
  id: string;
  text: string;
  /** A page of the app that shows it. */
  to?: string;
  /** When it was merged (ms), where the build could tell. */
  at?: number;
  /** For the public site's readers too; gone by the time a build has it. */
  everyone?: true;
}

function baked(): NewsItem[] {
  try {
    const items: unknown = JSON.parse(
      process.env.NEXT_PUBLIC_WHATS_NEW || "[]",
    );
    return Array.isArray(items) ? (items as NewsItem[]) : [];
  } catch {
    return [];
  }
}

/** This build's changes, newest first. */
export const NEWS: readonly NewsItem[] = baked();

/** What a device that had the app before it kept count is told: a few, not
 * everything the build carries. */
export const FIRST_TOLD = 5;
/** Ids kept, well past what a build carries, so a version put back and
 * brought in again tells nothing twice. */
export const SEEN_KEPT = 300;

/** A device's first record: new to the app, nothing is news to it. */
export const firstSeen = (
  items: readonly NewsItem[],
  cameBefore: boolean,
  now: number,
): NewsSeen =>
  cameBefore
    ? { seen: items.slice(FIRST_TOLD).map(({ id }) => id), at: null }
    : { seen: items.map(({ id }) => id), at: now };

export function untold(
  items: readonly NewsItem[],
  record: NewsSeen | undefined,
): readonly NewsItem[] {
  if (!record) return [];
  const seen = new Set(record.seen);
  return items.filter(({ id }) => !seen.has(id));
}

export const told = (
  items: readonly NewsItem[],
  record: NewsSeen | undefined,
  now: number,
): NewsSeen => ({
  seen: [
    ...new Set([...items.map(({ id }) => id), ...(record?.seen ?? [])]),
  ].slice(0, SEEN_KEPT),
  at: now,
});

const DAY_MS = 24 * 60 * 60_000;

/** "New since Tuesday": since this device last read the list. */
export function newsHeading(
  at: number | null,
  now: number,
  locale?: string,
): string {
  const [then, today] = [new Date(at ?? now), new Date(now)];
  if (then > today || then.toDateString() === today.toDateString()) {
    return "What’s new";
  }
  const words = then.toLocaleDateString(
    locale,
    now - then.getTime() < 6 * DAY_MS
      ? { weekday: "long" }
      : {
          day: "numeric",
          month: "long",
          ...(then.getFullYear() === today.getFullYear()
            ? {}
            : { year: "numeric" }),
        },
  );
  return `New since ${words}`;
}

/** The pages for looking around: home, and the lists. Never a recipe or a
 * plan, the store, a form or anything else somebody is in the middle of. */
const BROWSING =
  /^\/(recipes|groups|featured-recipes|bookmarks|tags|drinks|holidays|year)?(\/\d+)?\/?$/;

export const isBrowsing = (pathname: string): boolean =>
  BROWSING.test(pathname);
