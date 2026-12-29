/**
 * The window's tabs (70b, 70e) and their places (70c), framework-free and
 * pure. A tab is an open page: what 70g calls a view.
 *
 * One tab is live (D1): the active one. The others are remembered places:
 * an address, a title, the scroll and what the page itself kept, with the
 * steps behind and ahead of it, so each tab has its own back and forward.
 *
 * The browser has one history list per window, so each of its entries
 * belongs to the tab's step that made it, by the Navigation API's key: going
 * back past a switch goes back to the tab that was there, where it was. A
 * step can have several entries (a tab left and come back to), or none (a
 * new document, or entries a later link has replaced).
 */

import { besideAfter, readBeside } from "./beside";
import type { NavigationType } from "./navigationApi";

/** Values by name, each with when it stops counting (null: never). */
export type Kept = Record<string, { value: unknown; until: number | null }>;

/** Where a reader was: the scroll, and the page's own saved state. */
export type Place = { y: number; kept: Kept };

/** One page in a tab's own history. */
export type Step = {
  /** Path, search and hash. */
  url: string;
  title: string;
  /** The browser's history entries that show it, oldest first. */
  keys?: string[];
  /** Where the reader was in it; where they are, in the live one. */
  place?: Place;
  /** The page side by side with it (`beside.ts`); "" is none picked yet. */
  beside?: string;
};

/** A tab: the step it is on, and those before and after it. */
export type OpenPage = Step & {
  id: string;
  /** Oldest first: the last is what the tab's Back shows. */
  back?: Step[];
  /** The first is what the tab's Forward shows. */
  forward?: Step[];
};

export type ClosedPage = {
  page: OpenPage;
  /** Where it was in the list. */
  at: number;
};

export type Pages = {
  v: 2;
  pages: OpenPage[];
  active: string;
  /** The tabs closed last, the latest last. */
  closed: ClosedPage[];
};

/** Where a switch the shell asked the router for is going. */
export type Going = {
  id: string;
  /** To the tab's own page before (-1) or after (1), not the one it is on. */
  step?: -1 | 1;
  /** The tab to close on arrival. */
  close?: string;
};

export const NO_PLACE: Place = { y: 0, kept: {} };

/** A tab remembers this many steps back, and a window this many closed tabs. */
const MAX_STEPS = 20;
const MAX_CLOSED = 10;

export function startPages(
  id: string,
  url: string,
  title: string,
  key: string | null = null,
): Pages {
  return {
    v: 2,
    pages: [{ id, url, title, ...(key ? { keys: [key] } : {}) }],
    active: id,
    closed: [],
  };
}

export function activePage(state: Pages): OpenPage | undefined {
  return state.pages.find((page) => page.id === state.active);
}

/** The live page's place. */
export function livePlace(state: Pages): Place {
  return activePage(state)?.place ?? NO_PLACE;
}

/** Changes the live page's place. */
export function patchPlace(state: Pages, patch: Partial<Place>): Pages {
  const place = { ...livePlace(state), ...patch };
  return {
    ...state,
    pages: state.pages.map((page) =>
      page.id === state.active ? { ...page, place } : page,
    ),
  };
}

/** Changes what is beside the live page; undefined closes it. */
export function patchBeside(state: Pages, beside: string | undefined): Pages {
  return {
    ...state,
    pages: state.pages.map((page) => {
      if (page.id !== state.active) return page;
      const { beside: _was, ...alone } = page;
      return beside === undefined ? alone : { ...alone, beside };
    }),
  };
}

/**
 * Adds a page behind the live one. An address that is already open is that
 * page: a second middle-click on one link is not a second page.
 */
export function addPage(
  state: Pages,
  page: OpenPage,
): { state: Pages; page: OpenPage; added: boolean } {
  const open = state.pages.find((p) => p.url === page.url);
  if (open) return { state, page: open, added: false };
  return {
    state: { ...state, pages: [...state.pages, page] },
    page,
    added: true,
  };
}

/** Drops a page from the list for good; the live one stays. */
export function closePage(state: Pages, id: string): Pages {
  if (id === state.active) return state;
  return { ...state, pages: state.pages.filter((page) => page.id !== id) };
}

/** Closes a tab as the reader does: it can be opened again. */
export function shutPage(state: Pages, id: string): Pages {
  const at = state.pages.findIndex((page) => page.id === id);
  if (at < 0 || id === state.active) return state;
  return {
    ...closePage(state, id),
    closed: [...state.closed, { page: withoutKeys(state.pages[at]), at }].slice(
      -MAX_CLOSED,
    ),
  };
}

/** The tab closed last is back where it was, behind the live one. */
export function reopenPage(
  state: Pages,
  newId: () => string,
): { state: Pages; page: OpenPage } | null {
  const last = state.closed.at(-1);
  if (!last) return null;
  const taken = state.pages.some((page) => page.id === last.page.id);
  const page = taken ? { ...last.page, id: newId() } : last.page;
  const pages = [...state.pages];
  pages.splice(last.at, 0, page);
  return {
    state: { ...state, pages, closed: state.closed.slice(0, -1) },
    page,
  };
}

/** The tab to show once `id` is closed: the one after it, else before. */
export function neighbour(
  pages: readonly OpenPage[],
  id: string,
): OpenPage | undefined {
  const at = pages.findIndex((page) => page.id === id);
  return at < 0 ? undefined : (pages[at + 1] ?? pages[at - 1]);
}

export function retitle(state: Pages, title: string): Pages {
  const page = activePage(state);
  if (!page || !title || page.title === title) return state;
  return {
    ...state,
    pages: state.pages.map((p) => (p === page ? { ...p, title } : p)),
  };
}

// --- a tab's own history ----------------------------------------------------

/** What the tab's Back (-1) or Forward (1) shows, if anything. */
export function stepOf(page: OpenPage, by: -1 | 1): Step | undefined {
  return by < 0 ? page.back?.at(-1) : page.forward?.[0];
}

const stepsOf = ({ id: _id, back, forward, ...step }: OpenPage) => ({
  steps: [...(back ?? []), step, ...(forward ?? [])] as Step[],
  at: back?.length ?? 0,
});

/** The tab, on the step at `at`. */
function onStep(id: string, steps: Step[], at: number): OpenPage {
  const back = steps.slice(0, at);
  const forward = steps.slice(at + 1);
  return {
    id,
    ...steps[at],
    ...(back.length ? { back } : {}),
    ...(forward.length ? { forward } : {}),
  };
}

function stepped(page: OpenPage, by: -1 | 1): OpenPage {
  const { steps, at } = stepsOf(page);
  return steps[at + by] ? onStep(page.id, steps, at + by) : page;
}

/** The tab on the step that has this history entry, if it is one of its. */
function onKey(page: OpenPage, key: string): OpenPage | undefined {
  const { steps } = stepsOf(page);
  const at = steps.findIndex((step) => step.keys?.includes(key));
  return at < 0 ? undefined : onStep(page.id, steps, at);
}

/** The tab with every step's entries changed. */
function mapKeys(
  page: OpenPage,
  change: (keys: string[]) => string[],
): OpenPage {
  const { steps, at } = stepsOf(page);
  const next = steps.map(({ keys, ...step }): Step => {
    const left = keys ? change(keys) : [];
    return left.length ? { ...step, keys: left } : step;
  });
  return onStep(page.id, next, at);
}

/** For a record another document reads: its history has no such entries. */
export const withoutKeys = (page: OpenPage) => mapKeys(page, () => []);

export type Move = {
  type: NavigationType;
  /** The entry's key; null where the browser has no Navigation API. */
  key: string | null;
  url: string;
  /** A document loaded there: nothing of the page before is mounted. */
  loaded?: boolean;
};

/**
 * The window's address changed. `going` is the tab (or its step) a switch
 * asked for: the push that follows is its. Back and forward return to the
 * step an entry belongs to, while its tab is still open. Any other push is a
 * new step in the live tab. `alive` are the entries that still exist.
 */
export function moved(
  state: Pages,
  move: Move,
  going: Going | null,
  alive: readonly string[] | null,
): Pages {
  const from = activePage(state);
  if (!from) return state;
  const { key, url } = move;

  let to: OpenPage | undefined;
  if (move.type === "traverse") {
    for (const page of key ? state.pages : []) to ??= onKey(page, key!);
  } else {
    to = state.pages.find((page) => page.id === going?.id);
    if (to && going?.step) to = stepped(to, going.step);
  }
  const known = to !== undefined;
  if (!to) {
    if (move.type === "push" || move.type === "traverse") {
      const { steps, at } = stepsOf(from);
      const back = steps.slice(0, at + 1).slice(-MAX_STEPS);
      const title = samePath(from.url, url) ? from.title : "";
      const beside = besideAfter(from.beside, from.url, url);
      const step = { url, title, ...(beside === undefined ? {} : { beside }) };
      to = onStep(from.id, [...back, step], back.length);
    } else to = from;
  }
  const switched = to.id !== from.id;

  /* The same page at another of its addresses is still mounted: what it
   * keeps goes with it, and only the scroll is the entry's own. */
  const stays =
    !switched &&
    samePath(from.url, url) &&
    (!move.loaded || move.type === "replace");
  const own = known || stays ? (to.place ?? NO_PLACE) : NO_PLACE;
  const place = stays ? { ...own, kept: livePlace(state).kept } : own;

  /* A pushed or replaced entry is this step's now, whoever's it was. */
  const keep = (keys: string[]) =>
    keys.filter(
      (one) =>
        (!alive || alive.includes(one)) &&
        (one !== key || move.type === "traverse"),
    );
  const { beside: was, ...at } = mapKeys(to, keep);
  /* A page sent on to another address (a rename) is still beside the same. */
  const beside = besideAfter(was, at.url, url);
  const live: OpenPage = {
    ...at,
    ...(beside === undefined ? {} : { beside }),
    url,
    /* The old page's title, until the new one says its own. */
    title: samePath(at.url, url) ? at.title : "",
    place,
  };
  if (key && !live.keys?.includes(key)) live.keys = [...(live.keys ?? []), key];
  return {
    ...state,
    active: live.id,
    pages: state.pages.map((page) =>
      page.id === live.id ? live : mapKeys(page, keep),
    ),
  };
}

export function samePath(a: string, b: string): boolean {
  return a.split(/[?#]/)[0] === b.split(/[?#]/)[0];
}

// --- what is read back -------------------------------------------------------

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Stored values still in date. */
export function readKept(value: unknown, now: number): Kept {
  const kept: Kept = {};
  if (!isObject(value)) return kept;
  for (const [name, entry] of Object.entries(value)) {
    if (!isObject(entry) || !("value" in entry)) continue;
    const until = typeof entry.until === "number" ? entry.until : null;
    if (until === null || until > now) {
      kept[name] = { value: entry.value, until };
    }
  }
  return kept;
}

function readPlace(value: unknown, now: number): Place {
  if (!isObject(value)) return NO_PLACE;
  const y = typeof value.y === "number" && value.y > 0 ? value.y : 0;
  return { y, kept: readKept(value.kept, now) };
}

function readStep(value: unknown, now: number): Step | null {
  if (
    !isObject(value) ||
    typeof value.title !== "string" ||
    typeof value.url !== "string" ||
    !value.url.startsWith("/") ||
    value.url.startsWith("//")
  ) {
    return null;
  }
  const keys = Array.isArray(value.keys)
    ? value.keys.filter((key): key is string => typeof key === "string")
    : [];
  const beside = readBeside(value.beside, value.url);
  return {
    url: value.url,
    title: value.title,
    ...(keys.length ? { keys } : {}),
    ...(value.place ? { place: readPlace(value.place, now) } : {}),
    ...(beside === undefined ? {} : { beside }),
  };
}

function readPage(value: unknown, now: number): OpenPage | null {
  const step = readStep(value, now);
  const { id, back, forward } = (value ?? {}) as Record<string, unknown>;
  if (!step || typeof id !== "string") return null;
  /* A step that is not one only shortens the tab's history. */
  const steps = (list: unknown) =>
    (Array.isArray(list) ? list : [])
      .map((one) => readStep(one, now))
      .filter((one) => one !== null);
  const before = steps(back);
  return onStep(id, [...before, step, ...steps(forward)], before.length);
}

/** A stored list of pages, or null when it is not one. */
export function readOpenPages(value: unknown, now: number): OpenPage[] | null {
  if (!Array.isArray(value)) return null;
  const pages: OpenPage[] = [];
  for (const one of value) {
    const page = readPage(one, now);
    if (!page) return null;
    pages.push(page);
  }
  return pages;
}

/** The closed tabs a record has; whatever is not one is left out. */
export function readClosed(value: unknown, now: number): ClosedPage[] {
  return (Array.isArray(value) ? value : []).flatMap((one) => {
    const page = isObject(one) ? readPage(one.page, now) : null;
    if (!page) return [];
    const { at } = one as { at?: unknown };
    return [{ page, at: typeof at === "number" ? at : 0 }];
  });
}

/** A stored record, or null when it is not one. */
export function readPages(value: unknown, now = Date.now()): Pages | null {
  const state = value as Partial<Pages> | null;
  if (!state || state.v !== 2) return null;
  const pages = readOpenPages(state.pages, now);
  if (!pages?.some((page) => page.id === state.active)) return null;
  return {
    v: 2,
    pages,
    active: state.active as string,
    closed: readClosed(state.closed, now),
  };
}
