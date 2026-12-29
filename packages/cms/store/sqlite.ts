import { join } from "node:path";
import { setIndexStore } from "./indexes";
import { setRecordStore } from "./records";
import { sqliteIndex } from "./sqliteIndex";
import { sqliteRecords } from "./sqliteRecords";

const at = (contentDirectory: string, name: string) =>
  join(/*turbopackIgnore: true*/ contentDirectory, name);

/** A content directory's records: `content.sqlite` in it. */
export const recordsIn = (contentDirectory: string) =>
  sqliteRecords({ file: at(contentDirectory, "content.sqlite") });

/** Its lists: `lists.sqlite`, which can be deleted and made again. */
export const listsIn = (contentDirectory: string) =>
  sqliteIndex({ file: at(contentDirectory, "lists.sqlite") });

/**
 * Keep this site in SQLite: no git, no LMDB and no file per record. Called
 * once, before anything reads or writes; in a Next app, from
 * `instrumentation.ts`.
 */
export function keepInSqlite(): void {
  setRecordStore(recordsIn);
  setIndexStore(listsIn);
}
