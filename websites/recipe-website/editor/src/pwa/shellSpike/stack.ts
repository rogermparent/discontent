/**
 * 70a spike: a tab's own back/forward stack, kept beside Next's history.
 *
 * Next's App Router owns `history.state` (`__NA` and its tree) and writes
 * every entry. The shell never writes history itself; it follows the
 * Navigation API's `currententrychange` (push, replace, traverse, reload)
 * and keys each place by `navigation.currentEntry.key`, which survives
 * Next's `replaceState` and comes back on a traverse (measured, 70a). Pure,
 * for the unit test; the spike page feeds it.
 */

export type ShellEntry = {
  /** `navigation.currentEntry.key`: stable for the entry's life. */
  key: string;
  url: string;
  /** Saved when the entry is left; restored when it is traversed back to. */
  scrollY?: number;
  /** A page's own saved state (the spike's note field). */
  state?: Record<string, unknown>;
};

export type TabStack = { entries: ShellEntry[]; index: number };

export type EntryChange = {
  type: "push" | "replace" | "traverse" | "reload";
  key: string;
  url: string;
};

export function emptyStack(key: string, url: string): TabStack {
  return { entries: [{ key, url }], index: 0 };
}

export function applyEntryChange(
  stack: TabStack,
  change: EntryChange,
): TabStack {
  const { entries, index } = stack;
  switch (change.type) {
    case "push":
      return {
        entries: [
          ...entries.slice(0, index + 1),
          { key: change.key, url: change.url },
        ],
        index: index + 1,
      };
    case "replace": {
      const next = entries.slice();
      next[index] = { ...next[index], key: change.key, url: change.url };
      return { entries: next, index };
    }
    case "traverse": {
      const found = entries.findIndex((entry) => entry.key === change.key);
      if (found >= 0) {
        const next = entries.slice();
        next[found] = { ...next[found], url: change.url };
        return { entries: next, index: found };
      }
      /* An entry from before the shell started: start the stack there. */
      return emptyStack(change.key, change.url);
    }
    case "reload":
      return stack;
  }
}

/** Merges `patch` into the current entry (scroll, a page's state). */
export function patchCurrent(
  stack: TabStack,
  patch: Partial<Omit<ShellEntry, "key">>,
): TabStack {
  const next = stack.entries.slice();
  const current = next[stack.index];
  if (!current) return stack;
  next[stack.index] = {
    ...current,
    ...patch,
    state: patch.state ? { ...current.state, ...patch.state } : current.state,
  };
  return { entries: next, index: stack.index };
}

/** The entry with `key`, wherever it is in the stack. */
export function entryByKey(
  stack: TabStack,
  key: string,
): ShellEntry | undefined {
  return stack.entries.find((entry) => entry.key === key);
}
