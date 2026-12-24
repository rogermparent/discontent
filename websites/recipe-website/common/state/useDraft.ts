"use client";

import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { PageKeeperContext } from "../context/PageKeeper";
import { appState } from "./appState";
import {
  createDraftKeeper,
  NO_DRAFT,
  type DraftForm,
  type DraftKeeper,
  type DraftView,
} from "./draftKeeper";

/** The keeper of the form this is called in, for as long as it is open. */
export function useDraftKeeper<Held>(): DraftKeeper<Held> {
  return useState(() => createDraftKeeper<Held>(appState))[0];
}

const MEMORY = "draft";

/**
 * Which draft a page had: in the installed app the page's own place knows (it
 * survives a tab switch and the app being closed), in a browser tab its
 * address does, for as long as the tab is open.
 */
function useDraftMemory(): DraftForm<unknown>["memory"] {
  const place = useContext(PageKeeperContext)?.page;
  /* The address the form opened at: by the time it is left, and writes what
   * was typed last, the address is the next page's. */
  const address = useRef("");
  useLayoutEffect(() => {
    address.current ||= `${location.pathname}${location.search}`;
  }, []);
  return useMemo(() => {
    const key = () => `${MEMORY}:${address.current}`;
    return {
      read() {
        const kept = place?.read(MEMORY);
        if (typeof kept === "string") return kept;
        try {
          return sessionStorage.getItem(key()) ?? undefined;
        } catch {
          return undefined;
        }
      },
      write(about) {
        place?.write(MEMORY, about ?? undefined);
        try {
          if (about === null) sessionStorage.removeItem(key());
          else sessionStorage.setItem(key(), about);
        } catch {
          /* No storage: the newest draft is the one found. */
        }
      },
    };
  }, [place]);
}

/**
 * Keeps a form's work as it is typed, and brings it back when the form is
 * opened again (70d). `signal` is anything whose change may mean that the
 * form says something else without the person touching it: a fill's answer.
 */
export function useDraft<Held>(
  keeper: DraftKeeper<Held>,
  form: Omit<DraftForm<Held>, "memory">,
  signal?: unknown,
): DraftView {
  const memory = useDraftMemory();
  /* No dependencies: what it reads and fills is this render's. */
  useLayoutEffect(() => {
    keeper.follow({ ...form, memory });
  });
  /* Before paint where it can be: a page come back to starts with its draft. */
  useLayoutEffect(() => keeper.start(), [keeper]);
  useEffect(() => {
    keeper.touch();
  }, [keeper, signal]);
  useEffect(() => {
    keeper.remember();
  }, [keeper, memory]);
  return useSyncExternalStore(
    keeper.subscribe,
    keeper.getSnapshot,
    () => NO_DRAFT,
  );
}
