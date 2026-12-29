import type { IndexOp, IndexStore, Key } from "../store/types";
import { hashValue } from "../pagination/hash";
import { syncPaginationItems } from "../pagination/syncContentItems";
import type { SyncPaginationItem } from "../pagination/types";
import { contentSpace, indexesOf } from "../store/indexes";
import { indexKeyOf, isDraft } from "./drafts";
import {
  hasStoredRecords,
  readContentFromFilesystem,
  storedSlugs,
  writeContentToFilesystem,
} from "./filesystem";
import { NewerRecordError } from "./errors";
import { rewriteAt, slugsAt } from "./referencePath";
import {
  borrowedFieldsOf,
  resolveReferences,
  type ReferenceResolver,
} from "./references";
import type {
  ContentTypeConfig,
  DependentWriteResult,
  ReferenceSpec,
} from "./types";
import { extractSlugFromKey } from "./updateReferences";

/** A loosely-typed dependent config: this pass never knows the real generics. */
type DependentConfig = ContentTypeConfig<
  Record<string, unknown>,
  Record<string, unknown>,
  Key
>;

export interface UpdateDependentsOptions {
  /** The config of the type that was just written. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: ContentTypeConfig<any, any, any>;
  contentDirectory: string;
  /** The written item's slug, after any rename. */
  slug: string;
  /** The slug it had before, when this write renamed it. */
  previousSlug?: string;
  /** Its data before this write. Absent for a create. */
  previousData?: unknown;
  /** Its data after this write. Absent for a delete. */
  data?: unknown;
  /** The write operation's resolver — see `createReferenceResolver`. */
  resolver: ReferenceResolver;
}

export interface UpdateDependentsResult {
  dependents: DependentWriteResult[];
  /** Data files this pass rewrote, relative to the content directory. */
  touchedPaths: string[];
}

const NOTHING: UpdateDependentsResult = { dependents: [], touchedPaths: [] };

/** One dependent found, with the index entry it currently has if we saw it. */
interface Candidate {
  slug: string;
  key?: Key;
  value?: Record<string, unknown>;
  /** A `rewrite` edge's find (52b): the data file, read and rewritten. */
  rewritten?: Record<string, unknown>;
}

/**
 * Bring every content item that borrows from the just-written item back in
 * step, and report the pages that moved.
 *
 * This replaces the rename-triggered full pagination rebuild of the
 * referencing type (F15). Both halves of that trigger were wrong at once: it
 * fired for the wrong reason — any rename, whether or not anything rendered
 * changed — and missed the right one, a borrowed field changing without a
 * rename. A borrowed-field declaration fixes both, because it names exactly
 * which fields a dependent renders.
 *
 * **A delete does not rewrite dependents' data files.** The reference field
 * keeps pointing at the dead slug; only the borrowed values leave the index.
 * Rewriting it would destroy the only record of what the item pointed at, and
 * a content directory is a git repository whose history is the point.
 *
 * **Array references follow renames too (F32).** A spec's field may be a
 * reference path — `items[].recipe` — and a rename rewrites every element
 * that names the old slug, in the same write, leaving the other elements and
 * their other keys alone (`referencePath.ts`). A delete still leaves them
 * dangling, for the reason above.
 *
 * @example
 * ```ts
 * const { dependents, touchedPaths } = await updateDependents({
 *   config: recipeConfig,
 *   contentDirectory,
 *   slug,
 *   previousSlug: willRename ? currentSlug : undefined,
 *   previousData,
 *   data,
 *   resolver,
 * });
 * ```
 */
export async function updateDependents(
  options: UpdateDependentsOptions,
): Promise<UpdateDependentsResult> {
  const {
    config,
    contentDirectory,
    slug,
    previousSlug,
    previousData,
    data,
    resolver,
  } = options;

  const specs = config.referencedBy;
  if (!specs || specs.length === 0) return NOTHING;

  /*
   * The gate. It opens nothing and reads nothing when neither half holds, and
   * neither half can hold for a content type whose dependents borrow nothing —
   * which is every production type in this repo today. That is D1's
   * behavioural-no-op guarantee, the same property `paginationIndexes` gave P2.
   *
   * A rename is not special-cased so much as included: the slug is a borrowed
   * value like any other, it is simply the one stored in the dependent's own
   * data file rather than copied out of ours.
   */
  const renamed = previousSlug !== undefined && previousSlug !== slug;
  /* A draft lends nothing (`resolveReferences`): publishing it is what fills
   * its dependents in, and unpublishing it empties them. */
  const lent = (item: unknown) =>
    isDraft(config, item) ? undefined : (item as Record<string, unknown>);
  const before = lent(previousData);
  const after = lent(data);
  const borrowedChanged = borrowedFieldsOf(config).some(
    (field) => hashValue(before?.[field]) !== hashValue(after?.[field]),
  );
  if (!renamed && !borrowedChanged) return NOTHING;

  /* Dependents still point at whatever slug the item had before this write. */
  const targetSlug = previousSlug ?? slug;

  const dependents: DependentWriteResult[] = [];
  const touchedPaths: string[] = [];

  for (const spec of specs) {
    /* A `rewrite` edge (52b) follows renames only: it borrows nothing. */
    if (spec.rewrite && !renamed) continue;
    const result = await updateDependentsForSpec({
      spec,
      targetSlug,
      newSlug: slug,
      renamed,
      contentDirectory,
      resolver,
    });
    touchedPaths.push(...result.touchedPaths);
    if (result.dependent) dependents.push(result.dependent);
  }

  return { dependents, touchedPaths };
}

async function updateDependentsForSpec(options: {
  spec: ReferenceSpec;
  targetSlug: string;
  newSlug: string;
  renamed: boolean;
  contentDirectory: string;
  resolver: ReferenceResolver;
}): Promise<{ dependent?: DependentWriteResult; touchedPaths: string[] }> {
  const { spec, targetSlug, newSlug, renamed, contentDirectory, resolver } =
    options;
  const dependentConfig = spec.config() as DependentConfig;
  const { indexField, dataField } = spec;

  /*
   * `indexField` alone means "the same field name in both", which is how every
   * spec in this repo is written.
   */
  const dataFieldName = dataField || indexField;
  const { rewrite } = spec;
  if (!dataFieldName && !rewrite) {
    console.warn(
      `Reference spec for ${dependentConfig.contentType} declares neither indexField nor dataField; skipping`,
    );
    return { touchedPaths: [] };
  }

  /*
   * No data directory means no items of this type, so nothing can borrow from
   * the write that got us here.
   *
   * Checked before anything opens that type's index, which is the whole point:
   * opening an LMDB environment to write creates it. Without this, every write of a referenced type
   * materialized an empty index directory for each of its dependent types, in
   * content directories that have never held one of those items — new derived
   * state appearing in a git-tracked content repository as a side effect of an
   * unrelated write. Found by `git.spec.ts`'s remote-sync tests, which went red
   * the moment recipes gained a dependent that borrows: an untracked
   * `featured-recipes/` left the repo dirty and the Git UI in its
   * uncommitted-changes state.
   *
   * It is also the cheap half of F18. A corpus with no featured recipes now
   * costs a `stat` per recipe write instead of an environment open and a scan.
   */
  if (!(await hasStoredRecords(dependentConfig, contentDirectory))) {
    return { touchedPaths: [] };
  }

  const indexes = indexesOf(contentDirectory);
  const space = contentSpace(dependentConfig);

  const items: SyncPaginationItem<Record<string, unknown>, Key>[] = [];
  const updatedSlugs: string[] = [];
  const touchedPaths: string[] = [];
  /* Written in one batch after the loop (29a), not one commit each. */
  const indexWrites: IndexOp[] = [];

  const candidates = rewrite
    ? await findViaRewrite(
        dependentConfig,
        rewrite,
        targetSlug,
        newSlug,
        contentDirectory,
      )
    : indexField
      ? await findViaIndex(indexes, space, indexField, targetSlug)
      : await findViaDataFiles(
          dependentConfig,
          dataFieldName as string,
          targetSlug,
          contentDirectory,
        );

  for (const candidate of candidates) {
    const { slug } = candidate;
    let writing = false;
    try {
      /*
       * Read once, write at most once. Sequencing a slug rewrite pass and a
       * borrowed-value pass would read and write this file twice, and the
       * two would have to agree about the order they ran in. A `rewrite`
       * candidate arrives read and already rewritten (52b).
       */
      const data =
        candidate.rewritten ??
        (await readContentFromFilesystem<Record<string, unknown>>(
          dependentConfig,
          slug,
          contentDirectory,
        ));

      /*
       * The key as the index actually holds it, when we found it there —
       * which is what has to be removed if the entry moves, even if the data
       * file has drifted from it.
       */
      const oldKey = candidate.key ?? indexKeyOf(dependentConfig, slug, data);
      const oldValue = candidate.value ?? (await indexes.get(space, oldKey));

      if (renamed) {
        if (!candidate.rewritten) {
          rewriteAt(data, dataFieldName as string, targetSlug, newSlug);
        }
        writing = true;
        touchedPaths.push(
          await writeContentToFilesystem(
            dependentConfig,
            slug,
            data,
            contentDirectory,
          ),
        );
        writing = false;
      }

      const refs = await resolveReferences({
        config: dependentConfig,
        data,
        resolver,
      });
      const newKey = indexKeyOf(dependentConfig, slug, data);
      const newValue = dependentConfig.buildIndexValue(data, refs);

      const keyMoved = JSON.stringify(newKey) !== JSON.stringify(oldKey);
      const indexChanged =
        keyMoved || hashValue(newValue) !== hashValue(oldValue);

      if (indexChanged) {
        /*
         * Removing the old key when it moved is not optional: without it the
         * dependent sits in the index twice, which is a latent orphan the
         * rename path had until now.
         */
        if (keyMoved) indexWrites.push({ remove: oldKey });
        indexWrites.push({ put: newKey, value: newValue });
        items.push({ id: slug, entry: { key: newKey, value: newValue } });
      }

      if (indexChanged || renamed) updatedSlugs.push(slug);
    } catch (error) {
      /*
       * One unreadable dependent must not fail the write that triggered
       * this, nor one that newer code wrote. Said out loud rather than
       * swallowed. One that should have been written and wasn't fails it: the
       * rename is taken back, rather than leave a link to the old slug.
       */
      if (writing && !(error instanceof NewerRecordError)) throw error;
      console.warn(
        `Failed to update dependent ${dependentConfig.contentType}/${slug}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  if (indexWrites.length > 0) {
    await indexes.batch(space, indexWrites);
  }

  if (updatedSlugs.length === 0) return { touchedPaths };

  /*
   * Once, for all of them. K dependents cost one phase 2 — and one aggregate
   * walk — not K.
   */
  const { pagination, aggregates } = await syncPaginationItems({
    config: dependentConfig,
    contentDirectory,
    items,
  });

  return {
    dependent: {
      contentType: dependentConfig.contentType,
      pagination,
      aggregates,
      updatedSlugs,
    },
    touchedPaths,
  };
}

/**
 * The index scan. Loads the dependent index into memory, as the rename path
 * already did — §6.2's reverse-dependency keyspace is the release valve if a
 * corpus ever grows big enough for this to show up in a profile.
 */
async function findViaIndex(
  indexes: IndexStore,
  space: string,
  indexFieldName: string,
  targetSlug: string,
): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  /* All of them: one no list shows, a draft, follows its reference too. */
  const entries = await indexes.range<Record<string, unknown>>(space, {
    start: null,
  });

  for (const { key, value } of entries) {
    if (!slugsAt(value, indexFieldName).includes(targetSlug)) continue;
    const slug = extractSlugFromKey(key);
    if (!slug) {
      console.warn(`Could not extract a slug from index key ${String(key)}`);
      continue;
    }
    candidates.push({ slug, key, value });
  }

  return candidates;
}

/**
 * The fallback, for a spec that declares only `dataField` and so has no field
 * in the index to scan. Since F32 the recipe site's group edges take it: a
 * group's index value does not carry its items, so `items[].recipe` is found
 * in the data files. It runs only on a rename — nothing is borrowed along an
 * array edge, so no other write opens the gate.
 */
async function findViaDataFiles(
  config: DependentConfig,
  dataFieldName: string,
  targetSlug: string,
  contentDirectory: string,
): Promise<Candidate[]> {
  /* None, or none that can be read, means no dependents. */
  const slugs =
    (await storedSlugs(config, contentDirectory).catch(() => undefined)) ?? [];

  const candidates: Candidate[] = [];
  for (const slug of slugs) {
    try {
      const data = await readContentFromFilesystem<Record<string, unknown>>(
        config,
        slug,
        contentDirectory,
      );
      if (slugsAt(data, dataFieldName).includes(targetSlug)) {
        candidates.push({ slug });
      }
    } catch {
      /* Unreadable items are not dependents we can do anything about. */
    }
  }
  return candidates;
}

/**
 * A `rewrite` edge's find (52b): every data file of the dependent type, read
 * and run through `rewrite`; the ones it changed are the candidates, carried
 * with their rewritten data so the write needs no second read. Runs only on
 * a rename (the gate in `updateDependents`), and the renamed item itself is
 * one of them when it links to its own old slug — its data file already sits
 * at the new slug.
 */
async function findViaRewrite(
  config: DependentConfig,
  rewrite: NonNullable<ReferenceSpec["rewrite"]>,
  targetSlug: string,
  newSlug: string,
  contentDirectory: string,
): Promise<Candidate[]> {
  const slugs =
    (await storedSlugs(config, contentDirectory).catch(() => undefined)) ?? [];

  const candidates: Candidate[] = [];
  for (const slug of slugs.sort()) {
    let data: Record<string, unknown>;
    try {
      data = await readContentFromFilesystem<Record<string, unknown>>(
        config,
        slug,
        contentDirectory,
      );
    } catch {
      /* Unreadable items are not dependents we can do anything about. */
      continue;
    }
    if (rewrite(data, targetSlug, newSlug) > 0) {
      candidates.push({ slug, rewritten: data });
    }
  }
  return candidates;
}

export default updateDependents;
