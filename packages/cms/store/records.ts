import { resolve } from "node:path";
import { getContentDirectory } from "../fs/getContentDirectory";
import type { RecordStore } from "./types";

/** `undefined` leaves that directory's records in files. */
type OpenRecords = (contentDirectory: string) => RecordStore | undefined;

interface Registry {
  open?: OpenRecords;
  stores: Map<string, RecordStore | undefined>;
}

/* The process's, not the module's: a Next server can load this more than once. */
const registry: Registry = ((globalThis as unknown as Record<symbol, Registry>)[
  Symbol.for("@discontent/cms/records")
] ??= { stores: new Map() });

/**
 * The database a content directory's records are in, or `undefined` where they
 * are files, which they are unless `setRecordStore` said otherwise.
 */
export function recordsOf(contentDirectory?: string): RecordStore | undefined {
  if (!registry.open) return undefined;
  const directory = resolve(
    /*turbopackIgnore: true*/ contentDirectory || getContentDirectory(),
  );
  if (!registry.stores.has(directory)) {
    registry.stores.set(directory, registry.open(directory));
  }
  return registry.stores.get(directory);
}

/**
 * Keep records in a database instead of in files, for every content directory
 * `open` answers a store for; no argument goes back to files. Called once,
 * before anything reads or writes.
 *
 * Git is then not used for that directory, even if it is a repository: a save
 * lands in the store, and so does what a commit would say.
 */
export function setRecordStore(open?: OpenRecords): void {
  registry.open = open;
  registry.stores.clear();
}
