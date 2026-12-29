import { resolve } from "path";
import type { AnyContentTypeConfig } from "../content/types";
import { getContentDirectory } from "../fs/getContentDirectory";
import { hashValue } from "../pagination/hash";
import {
  aggregateSpace,
  contentSpace,
  indexesOf,
  paginationSpace,
} from "../store/indexes";
import { aggregatesOf } from "../taxonomies/aggregates";

/**
 * Every index space one content type owns: its content index, its pagination
 * indexes and its aggregates (taxonomy aggregates included, through
 * `aggregatesOf`) — what `computeIndexVersion` describes, by where it lives.
 */
export function typeSpaces(config: AnyContentTypeConfig): string[] {
  return [
    contentSpace(config),
    ...(config.paginationIndexes ?? []).map((index) =>
      paginationSpace(config, index),
    ),
    ...aggregatesOf(config).map((aggregate) =>
      aggregateSpace(config, aggregate),
    ),
  ];
}

/**
 * Where LMDB keeps every space the registry owns, as absolute paths
 * (`typeSpaces` of each type).
 */
export function indexEnvironmentPaths(
  registry: readonly AnyContentTypeConfig[],
  contentDirectory: string = getContentDirectory(),
): string[] {
  return registry.flatMap((config) =>
    typeSpaces(config).map((space) => resolve(contentDirectory, space)),
  );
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
 * **Any process's write counts.** A space's stamp moves with every write,
 * whoever made it (`IndexStore.stamp`): the CLI, the MCP server, a sync's
 * reindex. A space nobody wrote stamps as `null` and is not created (F30); a
 * space that can't be read throws, so the route answers 5xx rather than a
 * stamp that would never move.
 *
 * **Cheap.** One stamp per space — a fixed count per site (about twenty
 * here), never a read of the corpus. In LMDB that is one `stat` and one
 * `mdb_env_info`.
 */
export async function readContentStamps(
  registry: readonly AnyContentTypeConfig[],
  contentDirectory?: string,
): Promise<Record<string, string>> {
  const indexes = indexesOf(contentDirectory);
  return Object.fromEntries(
    await Promise.all(
      registry.map(async (config) => {
        const stamps = await Promise.all(
          typeSpaces(config).map((space) => indexes.stamp(space)),
        );
        return [config.contentType, hashValue(stamps).slice(0, 12)] as const;
      }),
    ),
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
