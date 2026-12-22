/**
 * The window's open pages (70b), framework-free and pure.
 *
 * One page is live (D1): the active one. The others are remembered places,
 * an address and a title, until 70c gives them their scroll and state and
 * 70e a tab strip. The browser has one history list per window, so each of
 * its entries belongs to the page that made it, by the Navigation API's key:
 * going back past a switch goes back to the page that was there.
 */

import type { NavigationType } from "./navigationApi";

export type OpenPage = {
  id: string;
  /** Path, search and hash. */
  url: string;
  title: string;
};

export type Pages = {
  v: 1;
  pages: OpenPage[];
  active: string;
  /** The history entries' owners: entry key → page id. */
  owners: Record<string, string>;
};

export function startPages(id: string, url: string, title: string): Pages {
  return { v: 1, pages: [{ id, url, title }], active: id, owners: {} };
}

export function activePage(state: Pages): OpenPage | undefined {
  return state.pages.find((page) => page.id === state.active);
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
  const owners: Record<string, string> = {};
  for (const [key, id] of Object.entries(state.owners)) {
    if (isOpen(id) && (!keys || keys.includes(key))) owners[key] = id;
  }
  if (move.key) owners[move.key] = active;
  return {
    ...state,
    active,
    owners,
    pages: state.pages.map((page) =>
      page.id !== active || page.url === move.url
        ? page
        : {
            ...page,
            url: move.url,
            /* The old page's title, until the new one says its own. */
            title: samePath(page.url, move.url) ? page.title : "",
          },
    ),
  };
}

function samePath(a: string, b: string): boolean {
  return a.split(/[?#]/)[0] === b.split(/[?#]/)[0];
}

/** A stored record, or null when it is not one. */
export function readPages(value: unknown): Pages | null {
  const state = value as Partial<Pages> | null;
  if (!state || state.v !== 1 || !Array.isArray(state.pages)) return null;
  const sound = state.pages.every(
    (page) =>
      typeof page?.id === "string" &&
      typeof page.title === "string" &&
      typeof page.url === "string" &&
      page.url.startsWith("/") &&
      !page.url.startsWith("//"),
  );
  if (!sound || !state.pages.some((page) => page.id === state.active)) {
    return null;
  }
  return {
    v: 1,
    pages: state.pages,
    active: state.active as string,
    owners: state.owners ?? {},
  };
}
