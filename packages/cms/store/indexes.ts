import { posix, resolve } from "node:path";
import type { ContentTypeConfig } from "../content/types";
import { getContentDirectory } from "../fs/getContentDirectory";
import { journaled } from "../git/journal";
import { lmdbIndex } from "./lmdbIndex";
import type { IndexOp, IndexStore } from "./types";

type Located = Pick<ContentTypeConfig, "indexDirectory">;

/*
 * The three kinds of space one content type owns: its own index, each
 * paginated index and each aggregate, the last two beside the first. A space
 * each, because they are written apart and never contend.
 */

export function contentSpace(config: Located): string {
  return config.indexDirectory;
}

export function paginationSpace(
  config: Located,
  { name }: { name: string },
): string {
  return posix.join(posix.dirname(config.indexDirectory), "pagination", name);
}

export function aggregateSpace(
  config: Located,
  { name }: { name: string },
): string {
  return posix.join(posix.dirname(config.indexDirectory), "aggregates", name);
}

/**
 * What the content index lists: every key but the ones that begin with `null`,
 * which an item with no date and a draft (`content/drafts.ts`) are filed
 * under. LMDB's own default range leaves
 * them out, so no list or count has ever had them; named, it holds for every
 * adapter.
 */
export const LISTED = { start: false } as const;

type OpenIndexes = (contentDirectory: string) => IndexStore;

interface Registry {
  open: OpenIndexes;
  stores: Map<string, IndexStore>;
}

/* The process's, not the module's: a Next server can load this more than once. */
const registry: Registry = ((globalThis as unknown as Record<symbol, Registry>)[
  Symbol.for("@discontent/cms/indexes")
] ??= {
  open: lmdbIndex,
  stores: new Map(),
});

/** The lists of a content directory, wherever this process keeps them. */
export function indexesOf(contentDirectory?: string): IndexStore {
  const directory = resolve(contentDirectory || getContentDirectory());
  let store = registry.stores.get(directory);
  if (!store) {
    store = journaled(registry.open(directory), directory);
    registry.stores.set(directory, store);
  }
  return store;
}

/**
 * Keep this process's lists somewhere else, for every content directory; no
 * argument goes back to LMDB. Called once, before anything reads. What was
 * already open is let go of, and a new store starts with no lists until a
 * reindex writes them.
 */
export function setIndexStore(open: OpenIndexes = lmdbIndex): void {
  registry.open = open;
  registry.stores.clear();
}

/** Two writers can meet again and again; past this, something is wrong. */
const ATTEMPTS = 100;

/**
 * Read a space, work out what to write, and write it only if nothing else
 * wrote meanwhile; start over if something did. `plan` returns the changes and
 * what to answer, and changes nothing itself.
 */
export async function updateSpace<T>(
  store: IndexStore,
  space: string,
  plan: () => Promise<{ ops: IndexOp[]; clear?: boolean; result: T }>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const expect = await store.stamp(space);
    const { ops, clear, result } = await plan();
    if (ops.length === 0 && !clear) return result;
    try {
      await store.batch(space, ops, { clear, expect });
      return result;
    } catch (error) {
      /* By name: another bundle's copy of the class is not `instanceof`. */
      const conflict = (error as Error)?.name === "IndexConflictError";
      if (!conflict || attempt >= ATTEMPTS) throw error;
    }
  }
}
