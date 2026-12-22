/**
 * The window's open pages (70b) and their places (70c), framework-free and
 * pure.
 *
 * One page is live (D1): the active one. The others are remembered places:
 * an address, a title, the scroll and what the page itself kept. The browser
 * has one history list per window, so each of its entries belongs to the
 * page that made it, by the Navigation API's key: going back past a switch
 * goes back to the page that was there, where it was.
 */

import type { NavigationType } from "./navigationApi";

/** Values by name, each with when it stops counting (null: never). */
export type Kept = Record<string, { value: unknown; until: number | null }>;

/** Where a reader was: the scroll, and the page's own saved state. */
export type Place = { y: number; kept: Kept };

export type OpenPage = {
  id: string;
  /** Path, search and hash. */
  url: string;
  title: string;
  /** Where it was when it was left; the live page's is in `places`. */
  place?: Place;
};

export type Pages = {
  v: 1;
  pages: OpenPage[];
  active: string;
  /** The history entries' owners: entry key → page id. */
  owners: Record<string, string>;
  /** The history entries' places: entry key → place. */
  places: Record<string, Place>;
  /** The entry the window is on. */
  at: string;
};

export const NO_PLACE: Place = { y: 0, kept: {} };

/** Without the Navigation API a page has one place, not one per entry. */
const placeKey = (key: string | null, page: string) => key ?? `page:${page}`;

export function startPages(
  id: string,
  url: string,
  title: string,
  key: string | null = null,
): Pages {
  return {
    v: 1,
    pages: [{ id, url, title }],
    active: id,
    owners: key ? { [key]: id } : {},
    places: {},
    at: placeKey(key, id),
  };
}

export function activePage(state: Pages): OpenPage | undefined {
  return state.pages.find((page) => page.id === state.active);
}

/** The live page's place. */
export function livePlace(state: Pages): Place {
  return state.places[state.at] ?? NO_PLACE;
}

/** Changes the live page's place. */
export function patchPlace(state: Pages, patch: Partial<Place>): Pages {
  return {
    ...state,
    places: { ...state.places, [state.at]: { ...livePlace(state), ...patch } },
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

/** Drops a page from the list; the live one stays. */
export function closePage(state: Pages, id: string): Pages {
  if (id === state.active) return state;
  return { ...state, pages: state.pages.filter((page) => page.id !== id) };
}

export function retitle(state: Pages, title: string): Pages {
  const page = activePage(state);
  if (!page || !title || page.title === title) return state;
  return {
    ...state,
    pages: state.pages.map((p) => (p === page ? { ...p, title } : p)),
  };
}

export type Move = {
  type: NavigationType;
  /** The entry's key; null where the browser has no Navigation API. */
  key: string | null;
  url: string;
  /** A document loaded there: nothing of the page before is mounted. */
  loaded?: boolean;
};

/**
 * The window's address changed. `going` is the page a switch asked for: the
 * push that follows is its. Back and forward return to an entry's owner
 * while that page is still open. `keys` are the entries that still exist.
 */
export function moved(
  state: Pages,
  move: Move,
  going: string | null,
  keys: readonly string[] | null,
): Pages {
  const isOpen = (id: string | null | undefined): id is string =>
    !!id && state.pages.some((page) => page.id === id);
  let active = state.active;
  if (move.type === "traverse") {
    const owner = move.key ? state.owners[move.key] : undefined;
    if (isOpen(owner)) active = owner;
  } else if (isOpen(going)) {
    active = going;
  }
  const switched = active !== state.active;
  const left = livePlace(state);
  const from = activePage(state);
  const to = state.pages.find((page) => page.id === active);
  const at = placeKey(move.key, active);

  /* The same page at another of its addresses is still mounted: what it
   * keeps goes with it, and only the scroll is the entry's own. */
  const stays =
    !switched &&
    !!from &&
    samePath(from.url, move.url) &&
    (!move.loaded || move.type === "replace");
  const known = move.type === "traverse" ? state.places[at] : undefined;
  let place: Place;
  if (switched) place = known ?? to?.place ?? NO_PLACE;
  else if (stays) {
    const y =
      move.type === "traverse"
        ? (known?.y ?? 0)
        : move.type === "push"
          ? 0
          : left.y;
    place = { y, kept: left.kept };
  } else place = known ?? NO_PLACE;

  const owners: Record<string, string> = {};
  const places: Record<string, Place> = {};
  for (const [key, id] of Object.entries(state.owners)) {
    if (!isOpen(id) || (keys && !keys.includes(key))) continue;
    owners[key] = id;
    const kept = state.places[key];
    if (kept) places[key] = kept;
  }
  if (move.key) owners[move.key] = active;
  places[at] = place;
  return {
    ...state,
    active,
    owners,
    places,
    at,
    pages: state.pages.map((page) => {
      if (switched && page === from) return { ...page, place: left };
      if (page.id !== active) return page;
      const { place: _was, ...live } = page;
      return page.url === move.url
        ? live
        : {
            ...live,
            url: move.url,
            /* The old page's title, until the new one says its own. */
            title: samePath(page.url, move.url) ? page.title : "",
          };
    }),
  };
}

export function samePath(a: string, b: string): boolean {
  return a.split(/[?#]/)[0] === b.split(/[?#]/)[0];
}

/** Every page with its place, the live one's included: what a record saves. */
export function withPlaces(state: Pages): OpenPage[] {
  return state.pages.map((page) =>
    page.id === state.active ? { ...page, place: livePlace(state) } : page,
  );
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

/** A stored list of pages, or null when it is not one. */
export function readOpenPages(value: unknown, now: number): OpenPage[] | null {
  if (!Array.isArray(value)) return null;
  const pages: OpenPage[] = [];
  for (const page of value as Partial<OpenPage>[]) {
    if (
      typeof page?.id !== "string" ||
      typeof page.title !== "string" ||
      typeof page.url !== "string" ||
      !page.url.startsWith("/") ||
      page.url.startsWith("//")
    ) {
      return null;
    }
    pages.push({
      id: page.id,
      url: page.url,
      title: page.title,
      ...(page.place ? { place: readPlace(page.place, now) } : {}),
    });
  }
  return pages;
}

/** A stored record, or null when it is not one. */
export function readPages(value: unknown, now = Date.now()): Pages | null {
  const state = value as Partial<Pages> | null;
  if (!state || state.v !== 1) return null;
  const pages = readOpenPages(state.pages, now);
  if (!pages?.some((page) => page.id === state.active)) return null;
  const active = state.active as string;
  const places: Record<string, Place> = {};
  if (isObject(state.places)) {
    for (const [key, place] of Object.entries(state.places)) {
      places[key] = readPlace(place, now);
    }
  }
  return {
    v: 1,
    pages,
    active,
    owners: state.owners ?? {},
    places,
    at: typeof state.at === "string" ? state.at : placeKey(null, active),
  };
}
