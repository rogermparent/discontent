"use client";

/**
 * What a form holds outside its values and a draft has to keep (70d): the
 * marks on changes a model or an import made, each held by a provider of its
 * own above the form (the groups, "Get ready to cook", the grams). The page
 * makes one `DraftParts`; each provider hands in what it holds with
 * `useDraftPart`, and is given it back when a draft is restored.
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";

export interface DraftParts {
  /** Every part that holds something. */
  read(): Record<string, unknown>;
  /** Hand each part its own back; one not in `parts` is emptied. */
  restore(parts: Record<string, unknown>): void;
  /** `heard` runs when a part changes. */
  subscribe(heard: () => void): () => void;
  put(name: string, value: unknown): void;
  hold(name: string, restore: (value: unknown) => void): () => void;
}

export function createDraftParts(): DraftParts {
  const held = new Map<string, unknown>();
  const holders = new Map<string, (value: unknown) => void>();
  const listeners = new Set<() => void>();
  return {
    read: () => Object.fromEntries(held),
    restore(parts) {
      for (const [name, restore] of holders) restore(parts[name]);
    },
    subscribe(heard) {
      listeners.add(heard);
      return () => {
        listeners.delete(heard);
      };
    },
    put(name, value) {
      if (value === undefined) {
        if (!held.delete(name)) return;
      } else {
        held.set(name, value);
      }
      for (const heard of listeners) heard();
    },
    hold(name, restore) {
      holders.set(name, restore);
      return () => {
        if (holders.get(name) === restore) holders.delete(name);
      };
    },
  };
}

const DraftPartsContext = createContext<DraftParts | undefined>(undefined);

export function useDraftParts(onChange: () => void): DraftParts {
  const [parts] = useState(createDraftParts);
  useEffect(() => parts.subscribe(onChange), [parts, onChange]);
  return parts;
}

export function DraftPartsProvider({
  parts,
  children,
}: {
  parts: DraftParts;
  children: ReactNode;
}) {
  return (
    <DraftPartsContext.Provider value={parts}>
      {children}
    </DraftPartsContext.Provider>
  );
}

/**
 * Keep `value` (anything JSON holds; undefined is nothing) with the form's
 * draft, and take it back through `restore`. Outside a form with a draft it
 * does nothing.
 */
export function useDraftPart(
  name: string,
  value: unknown,
  restore: (value: unknown) => void,
): void {
  const parts = useContext(DraftPartsContext);
  /* Layout effects, children first: the page restores in one of its own. */
  useLayoutEffect(() => parts?.hold(name, restore), [parts, name, restore]);
  useLayoutEffect(() => {
    parts?.put(name, value);
  }, [parts, name, value]);
}
