"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { ListChecks } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  formatSelectHash,
  parseSelectHash,
  type SelectHash,
} from "./selection";

/**
 * `/search`'s Select mode (65j), the small half every card and the results
 * header need: the context a card reads, the selection's state in the URL
 * hash and the header's toggle. A card's checkbox (`SelectCheck.tsx`), the
 * bar and its dialog (`SearchSelect.tsx`) load only when Select is on, so a
 * page without it — the reader export — never loads them.
 */

/** What a result card needs to know (`SearchCard`). */
export interface SearchSelectCard {
  active: boolean;
  isPicked: (slug: string) => boolean;
  toggle: (slug: string) => void;
  /** A long press on a phone: Select on, this card picked. */
  start: (slug: string) => void;
}

const SearchSelectContext = createContext<SearchSelectCard | undefined>(
  undefined,
);

export const SearchSelectProvider = SearchSelectContext.Provider;

/** The page's Select mode, or `undefined` where there is none (the export). */
export function useSearchSelect(): SearchSelectCard | undefined {
  return useContext(SearchSelectContext);
}

/** The attribute every selectable card carries, read for "Select all shown". */
export const SELECT_SLUG_ATTR = "data-select-slug";

const OFF: SelectHash = { active: false, slugs: [] };
const noSubscription = () => () => {};
const readHash = () => window.location.hash;
const serverHash = () => "";

/** `history.state` without the keys Next's router keeps there. */
function pageState(): Record<string, unknown> {
  const state: unknown = history.state;
  if (!state || typeof state !== "object") return {};
  return Object.fromEntries(
    Object.entries(state).filter(
      ([key]) =>
        key !== "__NA" && key !== "_N" && !key.startsWith("__PRIVATE_NEXTJS"),
    ),
  );
}

/**
 * The selection, in page state and the URL hash (`#select=a,b`). A hash the
 * page opens on (a reload, a term page's Select) is taken over as page state,
 * which leads from then on and is written back with `replaceState` (no
 * history entry per tick). Leaving the page drops it with the component.
 *
 * `query` (71d): a new search keeps the picks, so the hash is written again
 * with it. ⌘K's "All N results" opens `/search?q=…` over this very page, and
 * a reload after that would otherwise lose them.
 */
export function useSelectionState(enabled: boolean, query: string) {
  const hash = useSyncExternalStore(noSubscription, readHash, serverHash);
  const [own, setOwn] = useState<SelectHash>();
  const fromHash = useMemo(
    () => (enabled ? parseSelectHash(hash) : OFF),
    [enabled, hash],
  );
  if (own === undefined && fromHash.active) setOwn(fromHash);
  const state = own ?? fromHash;

  useEffect(() => {
    if (!enabled || own === undefined) return;
    const url = new URL(window.location.href);
    url.hash = formatSelectHash(own);
    if (url.href !== window.location.href) {
      /*
       * The page's own state (`{q}`, `useSearchURLSync`'s) without Next's
       * router keys: given those, Next takes the call for its own and doesn't
       * sync its router, whose next commit then writes the old hash back.
       */
      history.replaceState(pageState(), "", url.toString());
    }
  }, [enabled, own, query]);

  const setState = useCallback(
    (next: (current: SelectHash) => SelectHash) =>
      setOwn((current) =>
        next(
          current ?? (enabled ? parseSelectHash(window.location.hash) : OFF),
        ),
      ),
    [enabled],
  );

  return [state, setState] as const;
}

/** The results header's toggle. */
export function SelectToggle({
  active,
  onToggle,
}: {
  active: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      type="button"
      variant={active ? "secondary" : "outline"}
      aria-pressed={active}
      onClick={onToggle}
      className="min-h-11"
      data-testid="search-select-toggle"
    >
      <ListChecks aria-hidden />
      Select
    </Button>
  );
}
