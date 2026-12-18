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
 * Every LMDB environment one content type owns, as absolute paths: its
 * content index, its pagination indexes and its aggregates (taxonomy
 * aggregates included, through `aggregatesOf`) — what `computeIndexVersion`
 * describes, by where it lives.
 */
export function typeEnvironmentPaths(
  config: AnyContentTypeConfig,
  contentDirectory?: string,
): string[] {
  return [
    getIndexDirectory(config, contentDirectory),
    ...(config.paginationIndexes ?? []).map((index) =>
      getPaginationDirectory(config, index, contentDirectory),
    ),
    ...aggregatesOf(config).map((aggregate) =>
      getAggregateDirectory(config, aggregate, contentDirectory),
    ),
  ];
}

/** Every environment the registry owns (`typeEnvironmentPaths` of each type). */
export function indexEnvironmentPaths(
  registry: readonly AnyContentTypeConfig[],
  contentDirectory?: string,
): string[] {
  return registry.flatMap((config) =>
    typeEnvironmentPaths(config, contentDirectory),
  );
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

/**
 * One environment's part of a stamp: which file it is (device, inode, birth
 * time, size) and the id of its last committed write transaction, or `-`
 * when it has no data file.
 *
 * LMDB numbers every write transaction, and `mdb_env_info` reads the newest
 * from the shared meta page — so a write made by **another process** (the
 * CLI, the MCP server, a sync's reindex) shows here at once, with no reopen.
 * The file's identity covers an index directory replaced wholesale (a test
 * harness's swap, an index deleted and rebuilt), whose fresh environment
 * starts counting again; the birth time guards against a reused inode.
 *
 * Only a missing file reads as `-`. Anything else (a permission, a corrupt
 * environment) is thrown, so the route answers 5xx rather than a stamp that
 * would never move.
 */
function environmentPart(path: string): string {
  /* F30: opening creates. A reader must never materialise an empty index. */
  if (!environmentExists(path)) return "-";
  try {
    const { dev, ino, size, birthtimeMs } = statSync(
      join(/*turbopackIgnore: true*/ path, "data.mdb"),
    );
    const stats = openCachedEnvironment(path).getStats() as {
      lastTxnId?: number;
    };
    return `${dev}:${ino}:${birthtimeMs}:${size}:${stats.lastTxnId ?? "?"}`;
  } catch (error) {
    /* Removed between the check and the read: reads as absent. */
    if (isMissing(error)) return "-";
    throw error;
  }
}

/**
 * Each content type's stamp (67r), by `contentType`: a short hash that
 * changes whenever any of that type's indexes is written. What a browser
 * holding a copy of the search documents compares to learn which of its
 * copies are old — per type, so a group write does not send it after the
 * whole recipe corpus again.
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
export function readContentStamps(
  registry: readonly AnyContentTypeConfig[],
  contentDirectory?: string,
): Record<string, string> {
  return Object.fromEntries(
    registry.map((config) => [
      config.contentType,
      hashValue(
        typeEnvironmentPaths(config, contentDirectory).map(environmentPart),
      ).slice(0, 12),
    ]),
  );
}

/**
 * `readContentStamps` as one header-safe string, types in registry order:
 * `recipes:<hash>,groups:<hash>,…`. The browser's `parseContentStamps`
 * (`contentFreshness.ts`) reads it back.
 */
export function formatContentStamps(stamps: Record<string, string>): string {
  return Object.entries(stamps)
    .map(([type, stamp]) => `${type}:${stamp}`)
    .join(",");
}
