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
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { CheckIcon, ListChecks } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  formatSelectHash,
  parseSelectHash,
  type SelectHash,
} from "./selection";

/**
 * `/search`'s Select mode (65j), the small half every card and the results
 * header need: the context a card reads, the selection's state in the URL
 * hash, the header's toggle and a card's checkbox. The bar and its dialog
 * (`SearchSelect.tsx`) load only when Select is on, so a page without it —
 * the reader export — never loads them.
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

/**
 * The selection, in page state and the URL hash (`#select=a,b`). Until the
 * first change the hash is the state (so a reload restores it, with no
 * setState in an effect); from then on page state leads and is written back
 * with `replaceState` (no history entry per tick). Leaving the page drops it
 * with the component.
 */
export function useSelectionState(enabled: boolean) {
  const hash = useSyncExternalStore(noSubscription, readHash, serverHash);
  const [own, setOwn] = useState<SelectHash>();
  const fromHash = useMemo(
    () => (enabled ? parseSelectHash(hash) : OFF),
    [enabled, hash],
  );
  const state = own ?? fromHash;

  useEffect(() => {
    if (!enabled || own === undefined) return;
    const url = new URL(window.location.href);
    url.hash = formatSelectHash(own);
    if (url.href !== window.location.href) {
      history.replaceState(history.state, "", url.toString());
    }
  }, [enabled, own]);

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

/**
 * A card's checkbox (Radix, as the site's `Checkbox`), drawn 24 px inside a
 * 44 px target over the picture's corner. Its name is the recipe's.
 */
export function SelectCheck({
  name,
  checked,
  onToggle,
}: {
  name: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <CheckboxPrimitive.Root
      checked={checked}
      onCheckedChange={onToggle}
      aria-label={`Select ${name}`}
      data-testid="search-select-check"
      className="group/check absolute left-1 top-1 z-10 flex size-11 items-center justify-center rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span
        aria-hidden
        className="flex size-6 items-center justify-center rounded-[5px] border-2 border-muted-foreground bg-card text-primary-foreground shadow-sm group-data-[state=checked]/check:border-primary group-data-[state=checked]/check:bg-primary"
      >
        <CheckboxPrimitive.Indicator>
          <CheckIcon className="size-4" strokeWidth={3} />
        </CheckboxPrimitive.Indicator>
      </span>
    </CheckboxPrimitive.Root>
  );
}
