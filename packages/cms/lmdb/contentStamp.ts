import { statSync } from "fs";
import { join } from "path";
import { getAggregateDirectory } from "../aggregates/database";
import { getIndexDirectory } from "../content/database";
import type { AnyContentTypeConfig } from "../content/types";
import { getPaginationDirectory } from "../pagination/database";
import { hashValue } from "../pagination/hash";
import { aggregatesOf } from "../taxonomies/aggregates";
import { environmentExists, openCachedEnvironment } from "./environmentCache";

/**
 * Every LMDB environment a site's registry owns, as absolute paths: each
 * type's content index, its pagination indexes and its aggregates (taxonomy
 * aggregates included, through `aggregatesOf`) — the same set
 * `computeIndexVersion` describes, by where it lives.
 */
export function indexEnvironmentPaths(
  registry: readonly AnyContentTypeConfig[],
  contentDirectory?: string,
): string[] {
  return registry.flatMap((config) => [
    getIndexDirectory(config, contentDirectory),
    ...(config.paginationIndexes ?? []).map((index) =>
      getPaginationDirectory(config, index, contentDirectory),
    ),
    ...aggregatesOf(config).map((aggregate) =>
      getAggregateDirectory(config, aggregate, contentDirectory),
    ),
  ]);
}

/**
 * One environment's part of the stamp: which file it is (device and inode)
 * and the id of its last committed write transaction, or `-` when it has no
 * data file yet.
 *
 * LMDB numbers every write transaction, and `mdb_env_info` reads the newest
 * from the shared meta page — so a write made by **another process** (the
 * CLI, the MCP server, a sync's reindex) shows here at once, with no reopen.
 * The inode covers a directory replaced wholesale (a test harness's swap, an
 * index deleted and rebuilt), whose fresh environment starts counting again.
 */
function environmentPart(path: string): string {
  /* F30: opening creates. A reader must never materialise an empty index. */
  if (!environmentExists(path)) return "-";
  try {
    const { dev, ino } = statSync(
      join(/*turbopackIgnore: true*/ path, "data.mdb"),
    );
    const stats = openCachedEnvironment(path).getStats() as {
      lastTxnId?: number;
    };
    return `${dev}:${ino}:${stats.lastTxnId ?? "?"}`;
  } catch {
    /* Removed between the check and the read: reads as absent. */
    return "-";
  }
}

/**
 * A short stamp that changes whenever any of the registry's indexes is
 * written (67r): what a browser holding a copy of the search documents
 * compares to learn that its copy is old.
 *
 * **Why the indexes, and not git.** Everything the `/search/*` documents
 * serve is read from these environments, and every write that can change
 * them writes one: a create, update, delete or rename (with its dependents),
 * a group or term write, a featured entry, a full reindex — and so a git
 * pull, sync, revert or restore, a Pi's post-receive reindex and a
 * workstation's foreign-HEAD reindex, which all end in one. Git's HEAD would
 * miss a content directory that is not a repository, and would move before
 * the reindex that follows a pull has landed.
 *
 * **Cheap.** One `stat` and one `mdb_env_info` per environment — a fixed
 * count per site (about twenty here), never a read of the corpus.
 */
export function readContentStamp(
  registry: readonly AnyContentTypeConfig[],
  contentDirectory?: string,
): string {
  return hashValue(
    indexEnvironmentPaths(registry, contentDirectory).map(environmentPart),
  ).slice(0, 16);
}

export default readContentStamp;
