"use client";

import { createContext, useContext } from "react";

/**
 * The address a page reads its own state from (a scale, a pick, the cook view)
 * and writes it to. The window's, but for the page beside another
 * (`docs/side-by-side.md`), whose address isn't in the address bar: a component
 * that such a page can hold asks here, never `window.location` or `history`.
 */
export interface PageAddress {
  /** As it is now. */
  read(): URL;
  /** The same page at another of its addresses. */
  replace(to: URL): void;
}

const windowAddress: PageAddress = {
  read: () => new URL(window.location.href),
  replace: (to) =>
    window.history.replaceState(window.history.state, "", to.href),
};

/** What a page beside another is given. */
export interface Pane extends PageAddress {
  /** Its search as it was opened: `useSearchParams` is the window's. */
  search: string;
  /** Its frame, over which its cook view lies. */
  frame: HTMLElement | null;
  /** What it is called, in the frame's bar rather than on the tab. */
  title(said: string): void;
}

export const PaneContext = createContext<Pane | null>(null);

/** The pane this is in; null in the window's own page. */
export const usePane = () => useContext(PaneContext);

export const usePageAddress = (): PageAddress =>
  useContext(PaneContext) ?? windowAddress;
