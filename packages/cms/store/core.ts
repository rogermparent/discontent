/**
 * A small core over the three adapters, run with the content types the sites
 * already declare. It covers what a write has to do (records, slugs, renames
 * that follow into other records, borrowed fields, tags, counts, lists) to
 * show the contract is enough for it. It is a proof, not the engine: forms,
 * uploads from a URL, `alongside`, `onRename` and Next's caching stay where
 * they are.
 *
 * One rule replaces the engine's order of files, indexes, commit:
 *
 *     1. write the records, all or nothing (`ContentStore.transact`)
 *     2. `catchUp()`: ask what changed since the revision the index names, and
 *        bring exactly that into the index
 *
 * A save, a git pull, a restore, a save by another process and a crash between
 * the two steps are then the same case.
 */
import type { AggregateConfig } from "../aggregates/types";
import {
  KEYED_ENTRY_PREFIX,
  KEYED_HASHES_KEY,
  RECORD_KEY,
  computeAggregateSpecHash,
  keyedEntryKey,
} from "../aggregates/database";
import type {
  AggregateRecord,
  AggregateUpdateResult,
} from "../aggregates/types";
import { contentVersion } from "../content/contentVersion";
import {
  ContentChangedError,
  ContentGoneError,
  FormerSlugConflictError,
  SlugConflictError,
} from "../content/errors";
import {
  FORMER_SLUGS_AGGREGATE,
  formerSlugsOf,
  nextFormerSlugs,
  withFormerSlugs,
} from "../content/formerSlugs";
import { rewriteAt, slugsAt } from "../content/referencePath";
import {
  resolveReferences,
  type ReferenceResolver,
} from "../content/references";
import type { AnyContentTypeConfig } from "../content/types";
import {
  LOOKUP,
  META,
  META_KEY,
  PAGED,
  PAGE_SUMMARY,
  SORTED,
  computeHeadPage,
  computeSpecHash,
  getId,
  pagedKey,
  pagedPageRange,
  sortedKey,
} from "../pagination/database";
import { hashValue } from "../pagination/hash";
import type {
  PageSummary,
  PaginationIndexConfig,
  PaginationLookup,
  PaginationMeta,
  PaginationUpdateResult,
  SortedEntryValue,
} from "../pagination/types";
import { projectEntry } from "../pagination/writeSortedEntry";
import { aggregatesOf } from "../taxonomies/aggregates";
import { compareKeys, sameKey } from "./keys";
import type {
  Author,
  CollectionLayout,
  ContentStore,
  ContentTx,
  IndexEntry,
  IndexKey,
  IndexOp,
  IndexStore,
  MediaStore,
  RecordChange,
  RecordData,
  TransactResult,
} from "./types";

/** A content type plus what the engine's config has no word for yet. */
export interface CoreType {
  config: AnyContentTypeConfig;
  /**
   * How records of an older shape become today's. `upgrade[2]` turns a
   * version 1 record into version 2. A record that says nothing is version 1,
   * so declaring this rewrites no file: records are upgraded as they are read,
   * and stored in the new shape when someone next saves them.
   */
  schema?: {
    version: number;
    upgrade: Record<number, (data: RecordData) => RecordData>;
  };
}

/**
 * Records a site keeps with its content but lists nowhere: a shopping item, a
 * line of the cooked log, a menu. They get the same all-or-nothing writes,
 * history and renames, and cost the index nothing.
 */
export interface PlainRecords {
  collection: string;
  directory: string;
  filename?: string;
  /** Fields that name another type's record, by type: `{ recipes: "recipe" }`. */
  follows?: Record<string, string>;
}

export const SCHEMA_FIELD = "schemaVersion";

/** A record written by newer code. Reading it is fine; saving over it is not. */
export class NewerRecordError extends Error {
  constructor(collection: string, id: string) {
    super(
      `${collection}/${id} was saved by a newer version of this site. Update this one before changing it.`,
    );
    this.name = "NewerRecordError";
  }
}

export interface TypeResult {
  updated: string[];
  pagination: PaginationUpdateResult[];
  aggregates: AggregateUpdateResult[];
}

export interface CatchUpResult {
  /** `none`: the index was current. `changes`: only what moved was read. */
  mode: "none" | "changes" | "rebuild";
  revision: string | null;
  /** Records read to do it. */
  read: number;
  types: Record<string, TypeResult>;
}

export interface WriteInput {
  author?: Author;
  message?: string;
}

const STATE_SPACE = "discontent-index-state";
const REVISION_KEY: IndexKey = ["revision"];

export function layoutsOf(
  types: readonly CoreType[],
  records: readonly PlainRecords[] = [],
): CollectionLayout[] {
  return [
    ...types.map(({ config }) => ({
      collection: config.contentType,
      directory: config.dataDirectory,
      filename: config.dataFilename,
      media: config.uploadsDirectory ?? `uploads/${config.contentType}`,
    })),
    ...records.map(({ collection, directory, filename }) => ({
      collection,
      directory,
      filename,
      media: `uploads/${collection}`,
    })),
  ];
}

const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");

/** The space names are the directories the engine's LMDB indexes live in. */
export const spaces = {
  index: (config: AnyContentTypeConfig) => config.indexDirectory,
  pagination: (config: AnyContentTypeConfig, name: string) =>
    `${parentOf(config.indexDirectory)}/pagination/${name}`,
  aggregate: (config: AnyContentTypeConfig, name: string) =>
    `${parentOf(config.indexDirectory)}/aggregates/${name}`,
};

export function createCore({
  types,
  records = [],
  content,
  index,
  media,
}: {
  types: readonly CoreType[];
  records?: readonly PlainRecords[];
  content: ContentStore;
  index: IndexStore;
  media?: MediaStore;
}) {
  const byName = new Map(types.map((t) => [t.config.contentType, t]));
  const typeOf = (name: string): CoreType => {
    const type = byName.get(name);
    if (!type) throw new Error(`Unknown content type "${name}"`);
    return type;
  };

  /* ------------------------------------------------- records and shapes */

  function upgrade({ schema }: CoreType, stored: RecordData): RecordData {
    if (!schema) return stored;
    let version = Number(stored[SCHEMA_FIELD] ?? 1);
    if (version >= schema.version) return stored;
    const { [SCHEMA_FIELD]: _old, ...rest } = stored;
    let data: RecordData = rest;
    while (version < schema.version) {
      version += 1;
      data = schema.upgrade[version](data);
    }
    return { ...data, [SCHEMA_FIELD]: version };
  }
  function toStore(type: CoreType, data: RecordData): RecordData {
    const version = type.schema?.version ?? 1;
    return version > 1 ? { ...data, [SCHEMA_FIELD]: version } : data;
  }
  function refuseNewer(type: CoreType, id: string, stored: RecordData) {
    if (Number(stored[SCHEMA_FIELD] ?? 1) > (type.schema?.version ?? 1)) {
      throw new NewerRecordError(type.config.contentType, id);
    }
  }
  async function read(name: string, id: string) {
    const stored = await content.read(name, id);
    return stored && upgrade(typeOf(name), stored);
  }

  /** The engine's reference resolver, over any store. */
  function resolverOver(
    readOne: (
      collection: string,
      id: string,
    ) => Promise<RecordData | undefined>,
  ): ReferenceResolver {
    const cache = new Map<string, Promise<RecordData | undefined>>();
    return {
      read(config, id) {
        const key = `${config.contentType}\0${id}`;
        let found = cache.get(key);
        if (!found) cache.set(key, (found = readOne(config.contentType, id)));
        return found;
      },
      seed(name, id, data) {
        cache.set(`${name}\0${id}`, Promise.resolve(data as RecordData));
      },
      forget(name, id) {
        cache.delete(`${name}\0${id}`);
      },
    };
  }

  /* ------------------------------------------------------------- writes */

  async function ownerOfFormer(config: AnyContentTypeConfig, slug: string) {
    if (!config.formerSlugs) return undefined;
    const record = await index.get<AggregateRecord<Record<string, string>>>(
      spaces.aggregate(config, FORMER_SLUGS_AGGREGATE),
      RECORD_KEY as IndexKey,
    );
    return record?.value[slug];
  }

  /** Refuses a former slug of another item, or takes it off that item. */
  async function claimSlug(
    tx: ContentTx,
    type: CoreType,
    slug: string,
    self: string | undefined,
    reuse: boolean | undefined,
  ) {
    const name = type.config.contentType;
    const owner = await ownerOfFormer(type.config, slug);
    if (!owner || owner === self) return;
    const stored = await tx.read(name, owner);
    if (!stored || !formerSlugsOf(stored).includes(slug)) return;
    if (!reuse) throw new FormerSlugConflictError(slug, owner, name);
    await tx.put(
      name,
      owner,
      withFormerSlugs(
        stored,
        nextFormerSlugs(formerSlugsOf(stored), { release: slug }),
      ),
    );
  }

  /** After a rename, every record that names the old slug names the new one. */
  async function followRename(
    tx: ContentTx,
    type: CoreType,
    from: string,
    to: string,
  ) {
    for (const spec of type.config.referencedBy ?? []) {
      const dependent = spec.config().contentType;
      if (!byName.has(dependent)) continue;
      const field = spec.dataField || spec.indexField;
      for (const id of await tx.ids(dependent)) {
        const data = await tx.read(dependent, id);
        if (!data) continue;
        const moved = spec.rewrite
          ? spec.rewrite(data, from, to)
          : field
            ? rewriteAt(data, field, from, to)
            : 0;
        if (moved > 0) await tx.put(dependent, id, data);
      }
    }
    for (const { collection, follows } of records) {
      const field = follows?.[type.config.contentType];
      if (!field) continue;
      for (const id of await tx.ids(collection)) {
        const data = await tx.read(collection, id);
        if (data && rewriteAt(data, field, from, to) > 0) {
          await tx.put(collection, id, data);
        }
      }
    }
  }

  /** What one `write` may do; every step lands in one revision. */
  function writerFor(tx: ContentTx) {
    return {
      read: async (name: string, id: string) => {
        const stored = await tx.read(name, id);
        return stored && upgrade(typeOf(name), stored);
      },
      async create(
        name: string,
        slug: string,
        data: RecordData,
        options: { reuseFormerSlug?: boolean } = {},
      ) {
        const type = typeOf(name);
        if (await tx.read(name, slug)) throw new SlugConflictError(slug);
        await claimSlug(tx, type, slug, undefined, options.reuseFormerSlug);
        const next = type.config.formerSlugs
          ? withFormerSlugs(data, undefined)
          : data;
        await tx.put(name, slug, toStore(type, next));
      },
      async update(
        name: string,
        currentSlug: string,
        data: RecordData,
        options: {
          slug?: string;
          expectVersion?: string;
          reuseFormerSlug?: boolean;
        } = {},
      ) {
        const type = typeOf(name);
        const slug = options.slug ?? currentSlug;
        const stored = await tx.read(name, currentSlug);
        if (!stored) throw new ContentGoneError(currentSlug);
        refuseNewer(type, currentSlug, stored);
        const version = contentVersion(stored);
        if (options.expectVersion && options.expectVersion !== version) {
          throw new ContentChangedError(currentSlug, version, stored);
        }
        const renamed = slug !== currentSlug;
        if (renamed) {
          if (await tx.read(name, slug)) throw new SlugConflictError(slug);
          await claimSlug(tx, type, slug, currentSlug, options.reuseFormerSlug);
          await tx.move(name, currentSlug, slug);
          await media?.move(tx, name, currentSlug, slug);
        }
        const next = type.config.formerSlugs
          ? withFormerSlugs(
              data,
              nextFormerSlugs(formerSlugsOf(stored), {
                ...(renamed ? { from: currentSlug } : {}),
                to: slug,
              }),
            )
          : data;
        await tx.put(name, slug, toStore(type, next));
        if (renamed) await followRename(tx, type, currentSlug, slug);
      },
      async delete(name: string, slug: string) {
        if (!(await tx.read(name, slug))) throw new ContentGoneError(slug);
        await tx.delete(name, slug);
      },
      tx,
    };
  }

  async function write(
    input: WriteInput & { message: string },
    fn: (writer: ReturnType<typeof writerFor>) => Promise<void>,
  ): Promise<CatchUpResult> {
    /* Former slugs are read from the index, so it has to be current first. */
    await catchUp();
    const done = await content.transact(input, (tx) => fn(writerFor(tx)));
    return catchUp(done);
  }

  /* -------------------------------------------------------------- index */

  /**
   * Bring the index to the content's revision, reading only what moved.
   * `just` is the write that led here, which already knows what it changed.
   */
  async function catchUp(
    just?: Pick<TransactResult<unknown>, "from" | "revision" | "changes">,
  ): Promise<CatchUpResult> {
    /* The usual answer, without taking the lock for it. */
    const [now, state] = [await content.revision(), await readState()];
    if (now && state?.revision === now && state.specs === specHash()) {
      return { mode: "none", revision: now, read: 0, types: {} };
    }
    return index.exclusive(() => catchUpNow(just));
  }

  const readState = () =>
    index.get<{ revision: string | null; specs: string }>(
      STATE_SPACE,
      REVISION_KEY,
    );

  async function catchUpNow(
    just?: Pick<TransactResult<unknown>, "from" | "revision" | "changes">,
  ): Promise<CatchUpResult> {
    const now = await content.revision();
    const state = await readState();
    const specs = specHash();
    if (state?.specs === specs) {
      if (state.revision === now) {
        return { mode: "none", revision: now, read: 0, types: {} };
      }
      const known =
        just && just.from === state.revision && just.revision === now;
      const changes = known
        ? just.changes
        : state.revision
          ? await content.changesSince(state.revision)
          : null;
      if (changes) return applyChanges(changes, now, specs);
    }
    return rebuildAt(now, specs);
  }

  /** Everything a stored index depends on besides the content itself. */
  function specHash(): string {
    return hashValue(
      types.map(({ config, schema }) => [
        config.contentType,
        config.indexVersion,
        schema?.version,
        config.paginationIndexes?.map((p) => computeSpecHash(p as never)),
        aggregatesOf(config).map((a) => computeAggregateSpecHash(a as never)),
      ]),
    ).slice(0, 16);
  }

  const setState = (revision: string | null, specs: string) =>
    index.batch(STATE_SPACE, [
      { put: REVISION_KEY, value: { revision, specs } },
    ]);

  async function project(
    type: CoreType,
    id: string,
    resolver: ReferenceResolver,
  ): Promise<IndexEntry | undefined> {
    const { config } = type;
    const data = await resolver.read(config, id);
    if (!data) return undefined;
    const refs = await resolveReferences({ config, data, resolver });
    return {
      key: config.buildIndexKey(id, data) as IndexKey,
      value: config.buildIndexValue(data, refs),
    };
  }

  async function rebuildAt(
    revision: string | null,
    specs: string,
  ): Promise<CatchUpResult> {
    const resolver = resolverOver(read);
    const result: CatchUpResult = {
      mode: "rebuild",
      revision,
      read: 0,
      types: {},
    };
    for (const type of types) {
      const { config } = type;
      const ids = await content.ids(config.contentType);
      const entries: IndexEntry[] = [];
      let next = 0;
      const worker = async () => {
        while (next < ids.length) {
          const id = ids[next++];
          try {
            const entry = await project(type, id, resolver);
            if (entry) entries.push(entry);
          } catch {
            /* One bad record does not take the list down with it. */
            console.warn(
              `Failed to read ${config.contentType}/${id}, skipping`,
            );
          }
        }
      };
      await Promise.all(Array.from({ length: 16 }, worker));
      entries.sort((a, b) => compareKeys(a.key, b.key));
      result.read += ids.length;
      await index.batch(
        spaces.index(config),
        entries.map(({ key, value }) => ({ put: key, value })),
        { clear: true },
      );
      result.types[config.contentType] = {
        updated: ids,
        ...(await derive(config, entries, undefined)),
      };
    }
    await setState(revision, specs);
    return result;
  }

  async function applyChanges(
    changes: RecordChange[],
    revision: string | null,
    specs: string,
  ): Promise<CatchUpResult> {
    const resolver = resolverOver(read);
    const result: CatchUpResult = {
      mode: "changes",
      revision,
      read: 0,
      types: {},
    };
    const dirty = new Map<string, Set<string>>();
    const mark = (name: string, id: string) => {
      if (!dirty.has(name)) dirty.set(name, new Set());
      dirty.get(name)!.add(id);
    };
    for (const { collection, id } of changes) {
      if (byName.has(collection)) mark(collection, id);
    }

    /* Records whose list entry borrows a field from one that changed. */
    const loaded = new Map<string, IndexEntry[]>();
    /** Each list's stamp from before it was read, for its batch to expect. */
    const stamps = new Map<string, string | null>();
    const load = async (config: AnyContentTypeConfig) => {
      let entries = loaded.get(config.contentType);
      if (!entries) {
        stamps.set(config.contentType, await index.stamp(spaces.index(config)));
        entries = await index.range(spaces.index(config));
        loaded.set(config.contentType, entries);
      }
      return entries;
    };
    for (const { config } of types) {
      for (const declaration of config.references ?? []) {
        if (declaration.fields.length === 0) continue;
        const moved = dirty.get(declaration.config().contentType);
        if (!moved) continue;
        const field = declaration.indexField ?? declaration.dataField;
        for (const { key, value } of await load(config)) {
          if (slugsAt(value, field).some((slug) => moved.has(slug))) {
            mark(config.contentType, getId({}, key as never));
          }
        }
      }
    }

    for (const type of types) {
      const { config } = type;
      const ids = dirty.get(config.contentType);
      if (!ids) continue;
      const space = spaces.index(config);
      const before = await load(config);
      const expect = stamps.get(config.contentType);
      const ops: IndexOp[] = [];
      const kept = before.filter(
        ({ key }) => !ids.has(getId({}, key as never)),
      );
      const old = new Map(
        before
          .filter(({ key }) => ids.has(getId({}, key as never)))
          .map((entry) => [getId({}, entry.key as never), entry]),
      );
      const fresh: IndexEntry[] = [];
      const moved = new Map<string, IndexEntry | undefined>();
      for (const id of [...ids].sort()) {
        const entry = await project(type, id, resolver);
        result.read += 1;
        const previous = old.get(id);
        if (previous && (!entry || !sameKey(previous.key, entry.key))) {
          ops.push({ remove: previous.key });
        }
        if (entry) {
          fresh.push(entry);
          ops.push({ put: entry.key, value: entry.value });
        }
        moved.set(id, entry);
      }
      if (ops.length > 0) await index.batch(space, ops, { expect });
      const entries = [...kept, ...fresh].sort((a, b) =>
        compareKeys(a.key, b.key),
      );
      result.types[config.contentType] = {
        updated: [...ids].sort(),
        ...(await derive(config, entries, moved)),
      };
    }
    await setState(revision, specs);
    return result;
  }

  /** The lists and folded values of one type, from its entries in key order. */
  async function derive(
    config: AnyContentTypeConfig,
    entries: IndexEntry[],
    /** What changed; `undefined` derives everything again. */
    moved: Map<string, IndexEntry | undefined> | undefined,
  ): Promise<Omit<TypeResult, "updated">> {
    /* Each is a space of its own, so none waits for another. */
    const [pagination, aggregates] = await Promise.all([
      Promise.all(
        (config.paginationIndexes ?? []).map((paginated) =>
          paginate(config, paginated, entries, moved),
        ),
      ),
      Promise.all(
        aggregatesOf(config).map((aggregate) =>
          fold(config, aggregate, entries),
        ),
      ),
    ]);
    return { pagination, aggregates };
  }

  async function paginate(
    config: AnyContentTypeConfig,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    paginated: PaginationIndexConfig<any, any, any>,
    entries: IndexEntry[],
    moved: Map<string, IndexEntry | undefined> | undefined,
  ): Promise<PaginationUpdateResult> {
    const space = spaces.pagination(config, paginated.name);
    const { name, perPage, newestFirst = true } = paginated;
    const specHash = computeSpecHash(paginated as never);
    const expect = await index.stamp(space);
    const meta = await index.get<PaginationMeta>(space, META_KEY as IndexKey);
    const rebuilt =
      !moved ||
      !meta ||
      meta.specHash !== specHash ||
      meta.rebuildInProgress === true;
    const ops: IndexOp[] = [];

    interface Row {
      id: string;
      sortKey: IndexKey[];
      key: IndexKey;
      value: SortedEntryValue;
    }
    const row = ({ key, value }: IndexEntry): Row | undefined => {
      const id = getId(paginated, key as never);
      const entry = { key, value, id };
      if (paginated.filter && !paginated.filter(entry as never)) return;
      const raw = paginated.key(entry as never) as IndexKey;
      const sortKey = (Array.isArray(raw) ? raw : [raw]) as IndexKey[];
      return {
        id,
        sortKey,
        key: sortedKey(sortKey as never, id) as IndexKey,
        value: projectEntry(paginated, entry as never) as SortedEntryValue,
      };
    };

    let rows: Row[];
    if (rebuilt) {
      rows = entries.map(row).filter((r) => r !== undefined);
      for (const { key, value } of rows) ops.push({ put: key, value });
    } else {
      rows = (
        await index.range<SortedEntryValue>(space, {
          start: [SORTED],
          end: [PAGED],
        })
      ).map(({ key, value }) => {
        const parts = key as IndexKey[];
        return {
          id: String(parts.at(-1)),
          sortKey: parts.slice(1, -1),
          key,
          value,
        };
      });
      const stale = rows.filter(({ id }) => moved.has(id));
      rows = rows.filter(({ id }) => !moved.has(id));
      for (const { id, key } of stale) {
        ops.push({ remove: key });
        ops.push({ remove: [LOOKUP, id] });
      }
      for (const entry of moved.values()) {
        const fresh = entry && row(entry);
        if (!fresh) continue;
        rows.push(fresh);
        ops.push({ put: fresh.key, value: fresh.value });
      }
    }
    rows.sort((a, b) => compareKeys(a.key, b.key));

    const summaries = new Map<number, PageSummary>();
    if (meta) {
      for (const { key, value } of await index.range<PageSummary>(space, {
        start: [PAGE_SUMMARY],
        end: [LOOKUP],
      })) {
        summaries.set((key as number[])[1], value);
      }
    }
    const dirtyPages: number[] = [];
    for (let page = 0; page * perPage < rows.length; page++) {
      const items = rows.slice(page * perPage, (page + 1) * perPage);
      const hash = hashValue(
        items.map(({ id, value }) => [id, value.fingerprint]),
      );
      const old = summaries.get(page);
      summaries.delete(page);
      const same = old && old.hash === hash && old.count === items.length;
      if (!same) dirtyPages.push(page);
      items.forEach(({ id, sortKey, value }, i) => {
        if (same && !rebuilt && !moved?.has(id)) return;
        ops.push({
          put: [LOOKUP, id],
          value: { sortKey, pageIndex: page } as PaginationLookup,
        });
        if (same && !rebuilt) return;
        ops.push({
          put: pagedKey(page, page * perPage + i, id, newestFirst) as IndexKey,
          value: value.item,
        });
      });
      if (!same || rebuilt) {
        ops.push({
          put: [PAGE_SUMMARY, page],
          value: { hash, count: items.length } satisfies PageSummary,
        });
      }
    }
    const removedPages = [...summaries.keys()].sort((a, b) => a - b);
    const total = rows.length;
    const headPage = computeHeadPage(total, perPage);
    const changed =
      rebuilt ||
      dirtyPages.length > 0 ||
      removedPages.length > 0 ||
      meta.total !== total;
    const clearing: IndexOp[] = rebuilt
      ? []
      : [
          ...[...dirtyPages, ...removedPages].map((page) => ({
            removeRange: pagedPageRange(page) as {
              start: IndexKey;
              end: IndexKey;
            },
          })),
          ...removedPages.map((page) => ({
            remove: [PAGE_SUMMARY, page] as IndexKey,
          })),
        ];
    if (changed) {
      ops.push({
        put: META_KEY as IndexKey,
        value: {
          total,
          headPage,
          perPage,
          specHash,
          updatedAt: Date.now(),
          rebuildInProgress: false,
        } satisfies PaginationMeta,
      });
    }
    if (ops.length > 0) {
      await index.batch(space, [...clearing, ...ops], {
        clear: rebuilt,
        expect,
      });
    }
    return {
      name,
      total,
      headPage,
      previousHeadPage: meta?.headPage ?? 0,
      dirtyPages,
      removedPages,
      unchanged: !changed,
      rebuilt,
    };
  }

  async function fold(
    config: AnyContentTypeConfig,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    aggregate: AggregateConfig<any, any, any, any>,
    entries: IndexEntry[],
  ): Promise<AggregateUpdateResult> {
    let accumulator = aggregate.initial();
    for (const { key, value } of entries) {
      accumulator = aggregate.fold(accumulator, {
        key,
        value,
        id: getId({}, key as never),
      });
    }
    const value = aggregate.finalize
      ? aggregate.finalize(accumulator)
      : accumulator;
    const { name } = aggregate;
    const total = entries.length;
    const space = spaces.aggregate(config, name);
    const specHash = computeAggregateSpecHash(aggregate as never);
    const expect = await index.stamp(space);
    const record = await index.get<AggregateRecord>(
      space,
      RECORD_KEY as IndexKey,
    );
    const specMoved = record?.specHash !== specHash;
    const stored = (what: unknown, hash: string): IndexOp => ({
      put: RECORD_KEY as IndexKey,
      value: { value: what, hash, specHash, updatedAt: Date.now() },
    });

    if (!aggregate.keyed) {
      const hash = hashValue(value);
      const changed = record?.hash !== hash;
      if (changed || specMoved) {
        await index.batch(space, [stored(value, hash)], { expect });
      }
      return { name, changed, total };
    }

    const map = value as Record<string, unknown>;
    const hashes = Object.fromEntries(
      Object.entries(map).map(([key, entry]) => [key, hashValue(entry)]),
    );
    const hash = hashValue(hashes);
    if (!specMoved && record?.hash === hash) {
      return { name, changed: false, total, keys: [] };
    }
    const before = specMoved
      ? {}
      : ((await index.get<Record<string, string>>(
          space,
          KEYED_HASHES_KEY as IndexKey,
        )) ?? {});
    const put = Object.keys(hashes).filter((k) => before[k] !== hashes[k]);
    const gone = Object.keys(before).filter((k) => !(k in hashes));
    await index.batch(
      space,
      [
        ...put.map((k) => ({
          put: keyedEntryKey(k) as IndexKey,
          value: map[k],
        })),
        ...gone.map((k) => ({ remove: keyedEntryKey(k) as IndexKey })),
        { put: KEYED_HASHES_KEY as IndexKey, value: hashes },
        stored({ keys: Object.keys(hashes).length }, hash),
      ],
      { clear: specMoved, expect },
    );
    const changed = record?.hash !== hash;
    return {
      name,
      changed,
      total,
      keys: changed ? [...put, ...gone].sort() : [],
    };
  }

  /* -------------------------------------------------------------- reads */

  return {
    content,
    index,
    media,
    read,
    write,
    catchUp,
    rebuild: () =>
      index.exclusive(async () =>
        rebuildAt(await content.revision(), specHash()),
      ),

    create: (
      name: string,
      slug: string,
      data: RecordData,
      input: WriteInput & { reuseFormerSlug?: boolean } = {},
    ) =>
      write(
        { ...input, message: input.message ?? `Create ${name}: ${slug}` },
        (w) => w.create(name, slug, data, input),
      ),
    update: (
      name: string,
      currentSlug: string,
      data: RecordData,
      input: WriteInput & {
        slug?: string;
        expectVersion?: string;
        reuseFormerSlug?: boolean;
      } = {},
    ) =>
      write(
        {
          ...input,
          message:
            input.message ?? `Update ${name}: ${input.slug ?? currentSlug}`,
        },
        (w) => w.update(name, currentSlug, data, input),
      ),
    delete: (name: string, slug: string, input: WriteInput = {}) =>
      write(
        { ...input, message: input.message ?? `Delete ${name}: ${slug}` },
        (w) => w.delete(name, slug),
      ),

    async list<V = unknown>(
      name: string,
      options: { limit?: number; offset?: number; reverse?: boolean } = {},
    ) {
      const space = spaces.index(typeOf(name).config);
      return {
        total: await index.count(space),
        entries: await index.range<V>(space, { reverse: true, ...options }),
      };
    },
    /** One page of a list, in display order. */
    async page<V = unknown>(name: string, list: string, page: number) {
      const space = spaces.pagination(typeOf(name).config, list);
      const range = pagedPageRange(page);
      return (
        await index.range<V>(space, {
          start: range.start as IndexKey,
          end: range.end as IndexKey,
        })
      ).map(({ value }) => value);
    },
    /** A folded value, such as the tags with their counts. */
    async aggregate<V = unknown>(name: string, aggregate: string) {
      const { config } = typeOf(name);
      const space = spaces.aggregate(config, aggregate);
      const record = await index.get<AggregateRecord>(
        space,
        RECORD_KEY as IndexKey,
      );
      if (!aggregatesOf(config).find((a) => a.name === aggregate)?.keyed) {
        return record?.value as V | undefined;
      }
      const rows = await index.range(space, {
        start: [KEYED_ENTRY_PREFIX],
        end: [KEYED_ENTRY_PREFIX + 1],
      });
      return Object.fromEntries(
        rows.map(({ key, value }) => [(key as IndexKey[])[1], value]),
      ) as V;
    },
  };
}

export type Core = ReturnType<typeof createCore>;
export { META };
