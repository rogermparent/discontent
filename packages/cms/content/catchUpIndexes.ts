import { posix } from "node:path";
import { getContentDirectory } from "../fs/getContentDirectory";
import {
  addIndexedSince,
  readIndexedSince,
  resetIndexedSince,
} from "../git/indexedSince";
import {
  readHead,
  readIndexFreshness,
  writeIndexVersion,
  writeIndexedHead,
} from "../git/indexStamp";
import { directoryIsGitRepo, GitCommandError, runGit } from "../git/run";
import { withWriteLock } from "../git/writeLock";
import { syncPaginationItems } from "../pagination/syncContentItems";
import type { SyncPaginationItem } from "../pagination/types";
import { contentSpace, indexesOf } from "../store/indexes";
import type { IndexEntry, IndexOp, Key } from "../store/types";
import { RecordUpgradeError } from "./errors";
import { indexKeyOf } from "./drafts";
import { readContentFromFilesystem } from "./filesystem";
import { slugsAt } from "./referencePath";
import {
  createReferenceResolver,
  resolveReferences,
  type ReferenceResolver,
} from "./references";
import { isContentSlug } from "./slugShape";
import type { AnyContentTypeConfig, ContentTypeConfig } from "./types";
import { extractSlugFromKey } from "./updateReferences";

/** A loosely-typed config: this pass never knows the real generics. */
type Config = ContentTypeConfig<
  Record<string, unknown>,
  Record<string, unknown>,
  Key
>;

export interface CatchUpOptions {
  /** Every content type of the site: a stamp speaks for all of its lists. */
  types: readonly AnyContentTypeConfig[];
  contentDirectory?: string;
  /** What the running code's lists are built as (`computeIndexVersion`). */
  version: string;
}

export type CatchUpResult =
  | {
      /** The lists describe HEAD again. */
      caughtUp: true;
      /** The records read again, by content type; types with none are left out. */
      changed: Record<string, string[]>;
    }
  | {
      caughtUp: false;
      /** Why only a full rebuild will do. Nothing was changed. */
      reason: string;
    };

/** Past this share of the records, reading them all again costs no more. */
const TOO_MANY = 0.5;

/**
 * Bring every list up to HEAD by reading only the records that changed since
 * the lists were last known to be right: what a pull, a revert, a restore or a
 * push from elsewhere needs.
 *
 * It asks git what differs between that commit and HEAD, adds what is changed
 * and uncommitted, then and now, and what the engine itself wrote in between.
 * Each of those records is read again, with every record that borrows a field
 * from one. The outcome is what `rebuildIndex` over every type gives, row for
 * row (`test/catchUp.test.ts` compares the two); when that can't be known it
 * changes nothing and says why, and the caller rebuilds.
 */
export async function catchUpIndexes(
  options: CatchUpOptions,
): Promise<CatchUpResult> {
  const contentDirectory = options.contentDirectory || getContentDirectory();
  return withWriteLock(contentDirectory, "catch up the indexes", () =>
    catchUpLocked({ ...options, contentDirectory }),
  );
}

const full = (reason: string): CatchUpResult => ({ caughtUp: false, reason });

async function catchUpLocked({
  types,
  contentDirectory,
  version,
}: CatchUpOptions & { contentDirectory: string }): Promise<CatchUpResult> {
  const configs = types as unknown as readonly Config[];
  const { head, indexedHead, versionStale } = await readIndexFreshness(
    contentDirectory,
    { version },
  );
  if (!head) return full("there is no commit to compare with");
  if (!(await directoryIsGitRepo(contentDirectory))) {
    return full("only git can say which records changed");
  }
  if (!indexedHead) return full("no full rebuild is on record");
  if (versionStale) return full("the lists were built by other code");
  const indexes = indexesOf(contentDirectory);
  for (const config of configs) {
    if (!(await indexes.has(contentSpace(config)))) {
      return full(`${config.contentType} has no list yet`);
    }
  }

  const dirty = await uncommitted(configs, contentDirectory);
  const paths = await changedPaths(contentDirectory, indexedHead, head);
  if (typeof paths === "string") return full(paths);
  for (const path of dirty) paths.add(path);

  /* Which records those files are. */
  const changed = new Map<Config, Set<string>>();
  for (const config of configs) changed.set(config, slugsIn(config, paths));

  /* The rows as they are, for the types with anything to do. */
  const rows = new Map<Config, IndexEntry<Record<string, unknown>>[]>();
  const rowsOf = async (config: Config) => {
    let found = rows.get(config);
    if (!found) {
      found = await indexes.range(contentSpace(config), { start: null });
      rows.set(config, found);
    }
    return found;
  };

  /*
   * And what borrows from them. One hop: a borrowed field comes from the other
   * record's file and is never itself borrowed on (`references.ts`).
   */
  const direct = new Map(
    configs.map((config) => [
      config.contentType,
      new Set(changed.get(config)),
    ]),
  );
  for (const config of configs) {
    for (const reference of config.references ?? []) {
      const target = reference.config();
      const targets = direct.get(target.contentType);
      if (reference.fields.length === 0 || !targets?.size) continue;
      /* The other half of the edge says where the list holds the slug. */
      const { indexField } =
        target.referencedBy?.find(
          (spec) =>
            spec.config().contentType === config.contentType &&
            (spec.dataField || spec.indexField) === reference.dataField,
        ) ?? {};
      for (const { key, value } of await rowsOf(config)) {
        const slug = slugOf(config, key);
        const names = indexField
          ? slugsAt(value, indexField)
          : slugsAt(
              await readContentFromFilesystem(
                config as unknown as ContentTypeConfig,
                slug,
                contentDirectory,
              ).catch(() => undefined),
              reference.dataField,
            );
        if (names.some((name) => targets.has(name))) {
          changed.get(config)!.add(slug);
        }
      }
    }
  }

  for (const config of configs) {
    const { size } = changed.get(config)!;
    if (size === 0) continue;
    if (size > 20 && size > (await rowsOf(config)).length * TOO_MANY) {
      return full(`${size} ${config.contentType} changed`);
    }
  }

  /* Before any list is touched: if this stops half way, the next one has to
   * read these again, wherever HEAD is by then. */
  await addIndexedSince(contentDirectory, {
    paths: configs.flatMap((config) =>
      [...changed.get(config)!].map((slug) =>
        posix.join(config.dataDirectory, slug, config.dataFilename),
      ),
    ),
  });

  const resolver = createReferenceResolver(contentDirectory);
  const read: Record<string, string[]> = {};
  const beside = besideRecords(configs, paths);
  for (const config of configs) {
    const slugs = [...changed.get(config)!].sort();
    if (slugs.length === 0) {
      if (beside.has(config)) {
        await touch(config, await rowsOf(config), contentDirectory);
      }
      continue;
    }
    await readAgain(
      config,
      slugs,
      await rowsOf(config),
      contentDirectory,
      resolver,
    );
    read[config.contentType] = slugs;
  }
  await markIndexed(contentDirectory, head, version, dirty);
  return { caughtUp: true, changed: read };
}

/**
 * Put `slugs` of one type right, in its list and all that is made from it.
 *
 * Every row is written, also one that reads as it did: what a site made from
 * the record itself, steps and notes included, is kept for as long as its
 * type's stamp stands (`lmdb/contentStamp.ts`). And what is made from the list
 * is checked each time, for the last one may have stopped between the two.
 */
async function readAgain(
  config: Config,
  slugs: string[],
  rows: IndexEntry<Record<string, unknown>>[],
  contentDirectory: string,
  resolver: ReferenceResolver,
): Promise<void> {
  const wanted = new Set(slugs);
  const current = new Map<string, IndexEntry<Record<string, unknown>>[]>();
  for (const row of rows) {
    const slug = slugOf(config, row.key);
    if (!wanted.has(slug)) continue;
    const found = current.get(slug);
    if (found) found.push(row);
    else current.set(slug, [row]);
  }

  const ops: IndexOp[] = [];
  const items: SyncPaginationItem<Record<string, unknown>, Key>[] = [];
  for (const slug of slugs) {
    const entry = await entryOf(config, slug, contentDirectory, resolver);
    const before = current.get(slug) ?? [];
    const same = (a: Key, b: Key) => JSON.stringify(a) === JSON.stringify(b);
    const kept =
      entry && before.find(({ key }) => same(plain(key), plain(entry.key)));
    for (const row of before) if (row !== kept) ops.push({ remove: row.key });
    if (entry) ops.push({ put: entry.key, value: entry.value });
    items.push({ id: slug, ...(entry ? { entry } : {}) });
  }
  if (ops.length > 0) {
    await indexesOf(contentDirectory).batch(contentSpace(config), ops);
  }
  await syncPaginationItems({ config, contentDirectory, items });
}

/** Move a type's stamp without changing its list. */
async function touch(
  config: Config,
  rows: IndexEntry<Record<string, unknown>>[],
  contentDirectory: string,
): Promise<void> {
  const [row] = rows;
  if (!row) return;
  await indexesOf(contentDirectory).batch(contentSpace(config), [
    { put: row.key, value: row.value },
  ]);
}

/**
 * The types a changed file that is no record may show in: its own, for one in
 * a record's folder, and all of them for one that belongs to no type, since a
 * site can read any file beside its records.
 */
function besideRecords(
  configs: readonly Config[],
  paths: Iterable<string>,
): Set<Config> {
  const touched = new Set<Config>();
  for (const path of paths) {
    const own = configs.filter((config) =>
      path.startsWith(`${config.dataDirectory.replace(/\/+$/, "")}/`),
    );
    for (const config of own.length > 0 ? own : configs) touched.add(config);
  }
  return touched;
}

/** The record a row is of. */
function slugOf(config: Config, key: Key): string {
  const slug = extractSlugFromKey(key);
  if (slug) return slug;
  throw new Error(
    `${config.contentType} has a row with no slug in its key: ${JSON.stringify(key)}`,
  );
}

/** `["a"]` and `"a"` are one key (`store/keys.ts`). */
function plain(key: Key): Key {
  return Array.isArray(key) && key.length === 1 ? key[0] : key;
}

/** The record's row, or undefined for one a full rebuild would leave out. */
async function entryOf(
  config: Config,
  slug: string,
  contentDirectory: string,
  resolver: ReferenceResolver,
): Promise<{ key: Key; value: Record<string, unknown> } | undefined> {
  try {
    const data = await readContentFromFilesystem<Record<string, unknown>>(
      config as unknown as ContentTypeConfig<Record<string, unknown>>,
      slug,
      contentDirectory,
    );
    const refs = await resolveReferences({ config, data, resolver });
    return {
      key: indexKeyOf(config, slug, data),
      value: config.buildIndexValue(data, refs),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") {
      console.warn(
        error instanceof RecordUpgradeError
          ? `${error.message}, skipping`
          : `Failed to read ${config.contentType} at ${slug}, skipping`,
      );
    }
    return undefined;
  }
}

/** The records of `config` whose own file is among `paths`. */
function slugsIn(config: Config, paths: Iterable<string>): Set<string> {
  const start = `${config.dataDirectory.replace(/\/+$/, "")}/`;
  const slugs = new Set<string>();
  for (const path of paths) {
    if (!path.startsWith(start)) continue;
    const [slug, ...rest] = path.slice(start.length).split("/");
    if (rest.join("/") === config.dataFilename && isContentSlug(slug)) {
      slugs.add(slug);
    }
  }
  return slugs;
}

const list = (out: string) => out.split("\0").filter(Boolean);

/**
 * The files whose rows may be wrong: what differs between the two commits, and
 * what the rows held beside the first one (`git/indexedSince.ts`). A reason
 * instead when that can't be said.
 */
async function changedPaths(
  contentDirectory: string,
  from: string,
  to: string,
): Promise<Set<string> | string> {
  const since = await readIndexedSince(contentDirectory);
  if (since.all) return "the lists were changed in a way git can't show";
  const names = ["--name-only", "--no-renames", "-z"];
  try {
    const paths = new Set(since.paths);
    if (from !== to) {
      const between = await runGit(contentDirectory, [
        "diff-tree",
        "-r",
        ...names,
        from,
        to,
      ]);
      for (const path of list(between)) paths.add(path);
    }
    if (since.commits.length > 0) {
      const written = await runGit(contentDirectory, [
        "show",
        "--format=",
        ...names,
        ...since.commits,
        "--",
      ]);
      for (const path of list(written)) paths.add(path.trim());
    }
    return paths;
  } catch (error) {
    if (!(error instanceof GitCommandError)) throw error;
    return "git no longer has a commit the lists were made from";
  }
}

/** Record files changed or added and not committed. */
async function uncommitted(
  configs: readonly Pick<
    AnyContentTypeConfig,
    "dataDirectory" | "dataFilename"
  >[],
  contentDirectory: string,
): Promise<string[]> {
  const out = await runGit(contentDirectory, [
    "status",
    "--porcelain",
    "--no-renames",
    "--untracked-files=all",
    "-z",
    "--",
    ...configs.map(
      ({ dataDirectory, dataFilename }) =>
        `:(glob)${posix.join(dataDirectory, "*", dataFilename)}`,
    ),
  ]);
  return list(out).map((entry) => entry.slice(3));
}

/** After a full rebuild of every type: the lists describe what is there now. */
export async function noteFullRebuild({
  types,
  contentDirectory = getContentDirectory(),
  version,
  head,
}: CatchUpOptions & {
  /** HEAD as it was before the first file was read. */
  head?: string | null;
}): Promise<void> {
  const at = head === undefined ? await readHead(contentDirectory) : head;
  if (!at) return;
  await markIndexed(
    contentDirectory,
    at,
    version,
    (await directoryIsGitRepo(contentDirectory))
      ? await uncommitted(types, contentDirectory)
      : [],
  );
}

/** The stamps first: between the two there is more to read again, not less. */
async function markIndexed(
  contentDirectory: string,
  head: string,
  version: string,
  dirty: string[],
): Promise<void> {
  await writeIndexedHead(contentDirectory, head);
  await writeIndexVersion(contentDirectory, version);
  await resetIndexedSince(contentDirectory, { paths: dirty });
}

