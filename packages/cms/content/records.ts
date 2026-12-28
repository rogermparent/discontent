/**
 * Records in a database (`store/records.ts`), as a save sees them: with its
 * own changes, which nobody else sees until they land. `filesystem.ts` calls
 * these where a content directory has a store, and reads files where it has
 * none.
 */
import type { CommitAuthor } from "../git/commit";
import { advanceIndexedHead } from "../git/indexStamp";
import {
  holdRecord,
  landRecordsWith,
  pendingRecords,
} from "../git/journal";
import { recordsOf } from "../store/records";
import type { RecordStore } from "../store/types";
import type { AnyContentTypeConfig } from "./types";

/** Where a type's records are filed: its data directory, spelled one way. */
export function recordSpace(
  config: Pick<AnyContentTypeConfig, "dataDirectory">,
): string {
  return config.dataDirectory.replace(/^(\.?\/)+|\/+$/g, "");
}

export async function readRecord(
  store: RecordStore,
  contentDirectory: string,
  space: string,
  id: string,
): Promise<string | undefined> {
  const held = pendingRecords(contentDirectory).find(
    (change) => change.space === space && change.id === id,
  );
  return held ? (held.data ?? undefined) : store.read(space, id);
}

export async function recordIds(
  store: RecordStore,
  contentDirectory: string,
  space: string,
): Promise<string[]> {
  const ids = new Set(await store.ids(space));
  for (const { data, ...change } of pendingRecords(contentDirectory)) {
    if (change.space !== space) continue;
    if (data === null) ids.delete(change.id);
    else ids.add(change.id);
  }
  return [...ids].sort();
}

/**
 * Store a record, or remove it (`null`). Inside a save it waits for the rest;
 * on its own, as from a script, it lands at once.
 */
export async function writeRecord(
  store: RecordStore,
  contentDirectory: string,
  space: string,
  id: string,
  record: unknown | null,
): Promise<void> {
  /* Text from here on, so what the caller does to it next changes nothing. */
  const data = record === null ? null : JSON.stringify(record);
  if (holdRecord(contentDirectory, { space, id, data })) return;
  await store.apply([{ space, id, data }], {
    message: `${data === null ? "Delete" : "Save"} ${space}/${id}`,
  });
}

/**
 * What a commit is to records in files: the changes of the write this is in
 * land in the database, all of them or none. Nothing for a directory whose
 * records are files.
 */
export async function landRecords(
  contentDirectory: string,
  message: string,
  author?: CommitAuthor,
): Promise<void> {
  const store = recordsOf(contentDirectory);
  if (!store) return;
  const landed = await landRecordsWith(contentDirectory, (changes, expect) =>
    store.apply(changes, { message: message.trim(), author, expect }),
  );
  if (landed?.to && landed.to !== landed.from) {
    await advanceIndexedHead(contentDirectory, landed.from, landed.to);
  }
}
