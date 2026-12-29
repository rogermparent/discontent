import type { RootDatabase } from "lmdb";
import type { CommitAuthor } from "../git/commit";
import type { Key } from "../store/types";
import type {
  AggregateConfig,
  AggregateUpdateResult,
} from "../aggregates/types";
import type {
  PaginationIndexConfig,
  PaginationUpdateResult,
} from "../pagination/types";
import type { TaxonomyConfig } from "../taxonomies/types";
import type { ReferenceDeclaration, ResolvedReferences } from "./references";
import type { ContentSchema } from "./schema";

/**
 * What one *other* content type's items did as a consequence of this write.
 *
 * Its own list rather than an entry in a uniform per-type map, because the
 * asymmetry is permanent: the written type owns the redirect and the item
 * path, while a dependent type's paths are not even in the caller's success
 * config.
 */
export interface DependentWriteResult {
  contentType: string;
  /** The dependent type's dirty-page diff, keyed by *its* content type. */
  pagination: PaginationUpdateResult[];
  /**
   * And its aggregates. A write to type A can move an aggregate of type B
   * through borrowed fields (§6.1) — rewriting a recipe's name rewrites every
   * featured-recipe index value that borrows it, which is a change to the
   * corpus a featured-recipe aggregate folds.
   */
  aggregates: AggregateUpdateResult[];
  /** Which of its items the write touched. */
  updatedSlugs: string[];
}

/**
 * What a content write reports back: the regeneration set (§2).
 *
 * `pagination` is empty for a content type that declares no indexes, which is
 * every content type until one opts in. It carries the dirty-page diff the
 * caller needs to invalidate precisely instead of blanket-revalidating —
 * `createGenericActions` is the caller this exists for.
 *
 * `dependents` carries the same thing for content of *other* types that
 * borrows fields from the item just written. It is empty unless some type
 * declares `references` against this one, so adding it changed no behaviour
 * for any existing content type. Additive, so every
 * `({ pagination } = await ...)` destructure kept working.
 *
 * `aggregates` is the second derived kind (§2), added on the same terms. It
 * reports one entry per declared aggregate, each carrying whether the value
 * actually moved — which for an aggregate is the whole answer, since there are
 * no pages to name.
 */
export interface ContentWriteResult {
  pagination: PaginationUpdateResult[];
  dependents: DependentWriteResult[];
  aggregates: AggregateUpdateResult[];
  /**
   * The paths the write would have committed, relative to the content
   * directory — set only when the caller passed `commit: false`, which makes
   * committing them the caller's job (F34). Absent otherwise, so a default
   * write's result is exactly what it always was.
   */
  touchedPaths?: string[];
  /**
   * What a rename's `onRename` wrote (52b), relative to the content directory
   * and already in the write's commit. Absent when no hook ran, so a write
   * without one returns what it always did.
   */
  renamePaths?: string[];
  /**
   * What a rename's `onRename` could not do (52b, Db6): the messages it
   * passed to `warn`, or the error it threw. The write still committed.
   * Absent when there is nothing to say.
   */
  warnings?: string[];
}

/**
 * Specification for a content type that references another content type.
 * Used to automatically update references when the referenced content's slug changes.
 */
export interface ReferenceSpec<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TReferencingData = any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TReferencingIndexValue = any,
  TReferencingKey extends Key = Key,
> {
  /**
   * The content type configuration for the referencing type.
   *
   * A thunk, not the config itself. Declaring the edge in both directions —
   * `referencedBy` here and `references` (§6.1) on the borrowing side — makes
   * the two modules import each other, and whichever one the bundler reaches
   * first would evaluate the other's object literal while its `const` is still
   * in the temporal dead zone. That is a `ReferenceError` at import time, not a
   * type error. Deferring the read to first use breaks the cycle from both
   * ends, so neither side has to be the one that loads second.
   */
  config: () => ContentTypeConfig<
    TReferencingData,
    TReferencingIndexValue,
    TReferencingKey
  >;

  /**
   * Field name in the data file that stores the slug reference.
   * Optional if indexField is provided and the field name is the same in both.
   */
  dataField?: string;

  /**
   * Field name in the index value that stores the slug reference.
   * If provided, enables efficient lookup via index iteration instead of reading all data files.
   * If only indexField is provided, assumes the same field name exists in both the index and data.
   */
  indexField?: string;

  /**
   * A reference that is not a slug at a path (52b): the recipe site's
   * `/recipe/<slug>` links inside a dependent's text, or a field mixed with
   * them. Rewrites every one naming `oldSlug` to `newSlug` **in place** and
   * returns how many it rewrote; `0` means the item does not reference it.
   * When set, `dataField` and `indexField` are not read: candidates are found
   * by running it over every data file of the dependent type.
   *
   * Such an edge follows renames and nothing else. Nothing is borrowed along
   * it, so a write that keeps its slug never opens it (no data-file scan on a
   * retitle) and `rebuildIndex` never cascades along it. A dependent whose
   * data it leaves unchanged is not written.
   */
  rewrite?: (
    data: TReferencingData,
    oldSlug: string,
    newSlug: string,
  ) => number;
}

/**
 * Configuration for content types that defines how content is stored and indexed
 * TKey is flexible to support different index key structures (string, number, array, etc.)
 */
export interface ContentTypeConfig<
  TData = Record<string, unknown>,
  TIndexValue = unknown,
  TKey extends Key = Key,
> {
  /** The content type identifier (e.g., "recipes", "featured-recipes") */
  contentType: string;

  /** Directory name for storing data files, relative to content directory */
  dataDirectory: string;

  /** Directory name for the LMDB index, relative to content directory */
  indexDirectory: string;

  /** Filename for the content data file (e.g., "recipe.json") */
  dataFilename: string;

  /**
   * Function to build the index value from the full data, plus whatever the
   * engine resolved for the references this type declares.
   *
   * Stays pure and synchronous. The engine does the reading and hands the
   * values over — which is what lets `project` stay synchronous too (§3.4) and
   * keeps phase 2 a walk over materialized values.
   *
   * The second parameter is **required in the type, optional in practice**: a
   * required parameter cannot be silently forgotten at a new engine call site,
   * while TypeScript still accepts an implementation that declares only the
   * first — which is every config that borrows nothing.
   */
  buildIndexValue: (data: TData, refs: ResolvedReferences) => TIndexValue;

  /** Function to build the index key from slug and data */
  buildIndexKey: (slug: string, data: TData) => TKey;

  /**
   * The declared version of what `buildIndexKey` and `buildIndexValue`
   * produce. The content index carries no spec hash of its own (F23: a
   * projection change there self-heals nowhere), so this is the one way to
   * say it moved: it feeds `computeIndexVersion`, and every instance whose
   * indexes were built under another value rebuilds them once at its next
   * start (epic 39, D1). Optional — absent hashes as it always did; bump it
   * (to `"2"`, and so on) when either function changes its output.
   */
  indexVersion?: string;

  /**
   * How this type's stored records have changed shape (`content/schema.ts`):
   * the current version, and a step up from each older one. An older record is
   * upgraded wherever the engine reads it and stored in the new shape when it
   * is next saved, so a change of shape needs no migration; one written by
   * newer code is never saved over. The version feeds `computeIndexVersion`.
   * Without it every record is version 1, as they all were.
   */
  schema?: ContentSchema;

  /** Optional function to generate a default slug from data */
  createDefaultSlug?: (data: TData) => string;

  /** Optional directory name for uploads, relative to content directory */
  uploadsDirectory?: string;

  /**
   * Optional array of content types that reference this content type.
   * When this content's slug changes, all referencing content will be automatically updated.
   */
  referencedBy?: ReferenceSpec[];

  /**
   * Content types this one borrows index-value fields from — the inbound half
   * of the edge `referencedBy` declares outbound.
   *
   * The engine resolves each one before calling `buildIndexValue` and hands
   * the declared fields over, so the content index becomes covering and a
   * reader stops doing an N+1 enrichment pass. A write to a referenced item
   * then finds its dependents through `referencedBy` and rebuilds exactly
   * these values.
   */
  references?: ReferenceDeclaration[];

  /**
   * Pre-baked paginated queries over this content type. Each one materializes
   * its own keyspace in its own LMDB environment, so a content type can carry
   * any number of orderings and filters.
   *
   * Declared in a separate module and listed here; pagination configs never
   * import the content config back, so there is no cycle.
   *
   * Loosely typed for the same reason as `referencedBy`: naming this config's
   * own generics here would put `TKey` in a parameter position and make the
   * whole interface invariant, which breaks every `config as ContentTypeConfig`
   * cast in the package. The precise types live at the declaration site, and
   * `updatePaginationIndex` still checks the config/index pair when called.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  paginationIndexes?: PaginationIndexConfig<any, any, any>[];

  /**
   * Values folded from this content type's whole index — the aggregate kind
   * (§2). Each one materializes a single record in its own LMDB environment.
   *
   * A sibling of `paginationIndexes`, not a field inside one. An aggregate
   * folds the index *value*, so a content type with no pagination index can
   * still declare one and a fold can see fields no projection carries. The
   * price is a second O(N) walk per write, which the two modules staying
   * independent is worth (§11.1, F10b).
   *
   * Loosely typed for the same variance reason `paginationIndexes` and
   * `referencedBy` are.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  aggregates?: AggregateConfig<any, any, any, any>[];

  /**
   * Which of this type's index-value fields are **vocabularies** rather than
   * bare `string[]` — the taxonomy kind (F33).
   *
   * Not a fourth derived kind: each declaration expands into two ordinary
   * aggregates, which `aggregatesOf(config)` appends after whatever
   * `aggregates` declares. From `{name: "tag", field: "tags"}` the engine
   * derives `tags` (`Array<{slug, label, count}>`, sorted by slug) and
   * `by-tag` (`Record<slug, {label, items}>`, newest-first), and everything
   * downstream — the fold pass, the cache tags, the changes artifact, the
   * ignore list — follows with no further declaration.
   *
   * **The naming rule is `name` and nothing else**: `${name}s` and
   * `by-${name}`, chosen so a site whose hand-written pair already used those
   * strings adopts the kind without moving a cache tag or an LMDB directory.
   *
   * **The version rule**: `TaxonomyConfig.version` is the site's half of the
   * stored spec version and covers `slugOf` / `project`; the engine's fold
   * carries its own half (`TAXONOMY_FOLD_VERSION`). Bump the site's whenever
   * either function changes what it produces.
   *
   * **`field` must already be on the index value.** A fold reads the content
   * index, never a data file, so a field only the data file carries folds as
   * empty — silently, and correctly, since a value that is not an array is
   * simply no terms.
   *
   * Loosely typed for the same variance reason `aggregates` is.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  taxonomies?: TaxonomyConfig<any, any, any>[];

  /**
   * Keep each item's former slugs (`content/formerSlugs.ts`): the engine owns
   * the data file's `formerSlugs` (a rename appends the slug it leaves), a
   * create or rename onto another item's former slug is refused unless the
   * write says `reuseFormerSlug`, and a derived `former-slugs` aggregate maps
   * each former slug to its item's current one. `buildIndexValue` must carry
   * `formerSlugs` for the aggregate to see them.
   */
  formerSlugs?: true;

  /**
   * Let an item be saved as a draft (`content/drafts.ts`): one whose record
   * says `draft: true` is in no list, page, count, tag or aggregate, and lends
   * nothing to what refers to it, until it is saved without it. A page that
   * reads one item by its slug has to ask itself (`publishedOnly`).
   */
  drafts?: true;
}

/**
 * One content type, with its generics erased — the element type of a list of
 * configs a site owns.
 *
 * `ContentTypeConfig[]` would not do: the default generics make `TKey` appear
 * in a parameter position (`buildIndexKey`), so the interface is invariant and
 * `recipeContentConfig` is not assignable to it. That is the same variance
 * problem `paginationIndexes` and `referencedBy` solve the same way, and the
 * reason every engine call site casts through `config as ContentTypeConfig`.
 *
 * A site's registry is a list of *heterogeneous* configs by definition, so it
 * is the one place that has no concrete generics to name. Anything reading a
 * registry entry reads the fields that are the same for every type — the
 * directories, the declared indexes and aggregates — never its data shape.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyContentTypeConfig = ContentTypeConfig<any, any, any>;

/**
 * Upload specification for a single field
 */
export interface UploadSpec {
  /** The File to upload (optional) */
  file?: File;
  /** URL to import file from (optional) */
  fileImportUrl?: string;
  /**
   * What a `fileImportUrl` may answer (47h): `"image"` takes only an image
   * (`image/*`, or an unlabelled body at a URL that names an image file).
   * Absent, any type. Uploaded files are the caller's to check.
   */
  accept?: UploadAccept;
  /**
   * The most bytes a `fileImportUrl` may answer (47h), counted as it streams
   * whatever its `content-length` says. Default `UPLOAD_IMPORT_MAX_BYTES`.
   */
  maxBytes?: number;
  /** Whether to clear/remove the existing file */
  clearFile?: boolean;
  /** The existing filename (if any) */
  existingFile?: string;
}

/**
 * Options for creating content
 */
export interface CreateContentOptions<
  TData = Record<string, unknown>,
  TIndexValue = unknown,
  TKey extends Key = Key,
> {
  /** The content type configuration */
  config: ContentTypeConfig<TData, TIndexValue, TKey>;

  /** The URL-friendly slug for this content */
  slug: string;

  /** The full content data to store in the filesystem */
  data: TData;

  /** Optional content directory override */
  contentDirectory?: string;

  /** Optional author for git commit; `at`, when they did it, if not now. */
  author?: CommitAuthor;

  /** Custom git commit message */
  commitMessage?: string;

  /**
   * `false` skips the git commit and returns the paths it would have staged as
   * `touchedPaths` instead, so a caller making several writes can commit them
   * together (F34, `withBatchCommit` in the recipe site's curation layer).
   * Everything else — files, index, pagination, aggregates, dependents — still
   * happens here. Defaults to `true`; a write that omits it behaves exactly as
   * before.
   */
  commit?: boolean;

  /** Optional uploads to process (keyed by field name) */
  uploads?: Record<string, UploadSpec>;

  /**
   * What downloads an upload's `fileImportUrl` (47b, `UploadFetch`). Without
   * one, a `fileImportUrl` is refused with `UploadImportError` — the engine
   * never fetches a URL with plain `fetch`.
   */
  uploadFetch?: UploadFetch;

  /**
   * Optional custom upload processor. If provided, this will be called
   * instead of the default upload processing. Receives the resolved
   * upload data for each field. Returns paths touched (relative to contentDirectory).
   */
  processUploads?: (
    config: ContentTypeConfig,
    slug: string,
    uploads: Record<string, FileUploadData | undefined>,
    contentDirectory: string,
  ) => Promise<string[] | void>;

  action?: "overwrite";

  /** Other records this write implies — see `AlongsideHook`. */
  alongside?: AlongsideHook<TData>;

  /**
   * Take a slug that is another item's former slug (`formerSlugs`): without
   * it such a create or rename throws `FormerSlugConflictError`; with it the
   * slug comes off the other item's list in this write's commit, and its old
   * links open this item instead. Ignored by a type that keeps no former
   * slugs.
   */
  reuseFormerSlug?: boolean;
}

/**
 * Options for updating content
 */
export interface UpdateContentOptions<
  TData = Record<string, unknown>,
  TIndexValue = unknown,
  TKey extends Key = Key,
> {
  /** The content type configuration */
  config: ContentTypeConfig<TData, TIndexValue, TKey>;

  /** The new slug for this content */
  slug: string;

  /** The current slug (before update) */
  currentSlug: string;

  /**
   * The index key the caller read the item under. The entry the *stored* item
   * is filed under goes as well, whatever is passed here: a caller that read
   * the item before another write moved its date would otherwise leave it in
   * the index twice.
   */
  currentIndexKey: TKey;

  /**
   * The `contentVersion` of the item this write was made over. Checked inside
   * the write lock: `ContentChangedError` when the stored item is another
   * version by then, `ContentGoneError` when it is not there, and nothing is
   * written. Absent: no check, the write replaces whatever is stored.
   */
  expectVersion?: string;

  /** The full content data to store in the filesystem */
  data: TData;

  /** Optional content directory override */
  contentDirectory?: string;

  /** Optional author for git commit; `at`, when they did it, if not now. */
  author?: CommitAuthor;

  /** Custom git commit message */
  commitMessage?: string;

  /**
   * `false` skips the git commit and returns the paths it would have staged as
   * `touchedPaths` instead, so a caller making several writes can commit them
   * together (F34, `withBatchCommit` in the recipe site's curation layer).
   * Everything else — files, index, pagination, aggregates, dependents — still
   * happens here. Defaults to `true`; a write that omits it behaves exactly as
   * before.
   */
  commit?: boolean;

  /** Optional uploads to process (keyed by field name) */
  uploads?: Record<string, UploadSpec>;

  /** What downloads an upload's `fileImportUrl` (47b); as on create. */
  uploadFetch?: UploadFetch;

  /**
   * Optional custom upload processor. If provided, this will be called
   * instead of the default upload processing. Receives the resolved
   * upload data for each field, plus additional context for updates.
   * Returns paths touched (relative to contentDirectory).
   */
  processUploads?: (
    config: ContentTypeConfig,
    slug: string,
    uploads: Record<string, FileUploadData | undefined>,
    contentDirectory: string,
    currentSlug: string,
    uploadSpecs: Record<string, UploadSpec>,
  ) => Promise<string[] | void>;

  /**
   * Called when this write moves the slug, inside the write (its lock), after
   * the dependents are rewritten and before the commit (52b) — for state the
   * engine does not own that names the item by slug, such as the recipe
   * site's shopping-list items. It writes what it must and returns those
   * paths, relative to the content directory; they land in the write's own
   * commit (or its `touchedPaths`) and come back as `renamePaths`. It must
   * not commit. Not called on a write that keeps its slug.
   *
   * It should be best-effort, saying what it skipped through `warn`. If it
   * throws anyway, the write does not fail: it commits what it did without
   * the hook's paths and reports the error in `warnings` (Db6).
   */
  onRename?: (rename: RenameContext) => Promise<string[]>;

  /** Other records this write implies — see `AlongsideHook`. */
  alongside?: AlongsideHook<TData>;

  /**
   * Take a slug that is another item's former slug (`formerSlugs`): without
   * it such a create or rename throws `FormerSlugConflictError`; with it the
   * slug comes off the other item's list in this write's commit, and its old
   * links open this item instead. Ignored by a type that keeps no former
   * slugs.
   */
  reuseFormerSlug?: boolean;
}

/** What an `AlongsideHook` wrote, and what the write should store. */
export interface AlongsideWrite<TData> {
  /** The data to write instead of what was passed (e.g. tags re-resolved). */
  data?: TData;
  /** Paths it wrote, relative to the content directory: in this commit. */
  paths: string[];
  /** Takes back what it wrote, should the write fail after it. */
  undo?: () => Promise<void>;
}

/**
 * Other records a write implies (slug refs: the recipe site's term record
 * for a tag no term has yet), written inside the write's lock **before** the
 * item itself, so they and the item read one state of the repository.
 *
 * Given the data about to be written, it may answer different data (the
 * recipe site re-resolves tag names inside the lock), writes its records
 * through the engine with `commit: false` (the lock is re-entrant), and
 * answers their paths, which join this write's commit (or `touchedPaths`).
 * It must not commit.
 *
 * Fatal: a hook that throws has taken back whatever it wrote, and the write
 * stops before touching the item, so nothing is left in the working tree.
 * Should the write fail after the hook, the engine calls its `undo`.
 */
export type AlongsideHook<TData> = (
  contentDirectory: string,
  data: TData,
) => Promise<AlongsideWrite<TData> | undefined>;

/** What `UpdateContentOptions.onRename` is told (52b). */
export interface RenameContext {
  contentDirectory: string;
  /** The slug the item had. */
  previousSlug: string;
  /** The slug it has now. */
  slug: string;
  /** Says what the hook skipped; it lands in the write's `warnings`. */
  warn: (message: string) => void;
}

/**
 * Options for deleting content
 */
export interface DeleteContentOptions<
  TData = Record<string, unknown>,
  TIndexValue = unknown,
  TKey extends Key = Key,
> {
  /** The content type configuration */
  config: ContentTypeConfig<TData, TIndexValue, TKey>;

  /** The slug of content to delete */
  slug: string;

  /** The index key of content to delete */
  indexKey: TKey;

  /** Optional content directory override */
  contentDirectory?: string;

  /** Optional author for git commit; `at`, when they did it, if not now. */
  author?: CommitAuthor;

  /** Custom git commit message */
  commitMessage?: string;

  /**
   * `false` skips the git commit and returns the paths it would have staged as
   * `touchedPaths` instead, so a caller making several writes can commit them
   * together (F34, `withBatchCommit` in the recipe site's curation layer).
   * Everything else — files, index, pagination, aggregates, dependents — still
   * happens here. Defaults to `true`; a write that omits it behaves exactly as
   * before.
   */
  commit?: boolean;
}

/**
 * Options for reading content from the index
 */
export interface ReadContentIndexOptions<
  TIndexValue = unknown,
  TKey extends Key = Key,
  TResult = { key: TKey; value: TIndexValue },
> {
  /** The content type configuration */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: ContentTypeConfig<any, TIndexValue, TKey>;

  /** Maximum number of entries to return */
  limit?: number;

  /** Number of entries to skip */
  offset?: number;

  /** Whether to return results in reverse order (newest first) */
  reverse?: boolean;

  /**
   * The drafts, and nothing else, for a list only its editor sees. Their keys
   * read as `buildIndexKey` made them.
   */
  drafts?: boolean;

  /** Optional content directory override */
  contentDirectory?: string;

  map?: (arg: { key: TKey; value: TIndexValue }) => TResult;
}

/**
 * Result from reading the content index
 */
export interface ReadContentIndexResult<
  TIndexValue = unknown,
  TKey extends Key = Key,
  TResult = {
    key: TKey;
    value: TIndexValue;
  },
> {
  entries: Array<TResult>;
  total: number;
  more: boolean;
}

/**
 * Options for reading a single content file
 */
export interface ReadContentFileOptions<
  TData = Record<string, unknown>,
  TIndexValue = unknown,
  TKey extends Key = Key,
> {
  /** The content type configuration */
  config: ContentTypeConfig<TData, TIndexValue, TKey>;

  /** The slug of the content to read */
  slug: string;

  /** Optional content directory override */
  contentDirectory?: string;
}

/**
 * How the engine downloads an upload's `fileImportUrl` (47b): `fetch`'s
 * shape, injected by the app — the engine never fetches a URL itself, and
 * never imports an app's guard. The portfolio editor passes the shared SSRF
 * guard's (`@discontent/url-guard`). A fetcher may throw `UploadImportError`
 * with a message for a person (a refusal); anything else it throws is
 * wrapped in one.
 */
export type UploadFetch = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<Response>;

/**
 * File upload information
 */
/** What an upload's `fileImportUrl` may answer (47h; `UploadSpec.accept`). */
export type UploadAccept = "image";

export interface FileUploadData {
  /** The filename to use */
  fileName: string;
  /** The File object if uploading from form */
  file?: File;
  /** URL to import file from */
  fileImportUrl?: string;
  /** The spec's `accept` and `maxBytes` (47h), for the download's checks. */
  accept?: UploadAccept;
  maxBytes?: number;
  /**
   * What downloads `fileImportUrl` — the write's `uploadFetch`, carried here
   * by `getUploadInfo` so every upload processor has it. None: the import is
   * refused (`UploadImportError`).
   */
  uploadFetch?: UploadFetch;
}

/**
 * Options for processing uploads
 */
export interface ProcessUploadsOptions<
  TData = Record<string, unknown>,
  TIndexValue = unknown,
  TKey extends Key = Key,
> {
  /** The content type configuration */
  config: ContentTypeConfig<TData, TIndexValue, TKey>;

  /** The slug for the content */
  slug: string;

  /** Uploads to process */
  uploads: Record<
    string,
    {
      file?: File;
      clearFile?: boolean;
      existingFile?: string;
      fileImportUrl?: string;
    }
  >;

  /** Optional content directory override */
  contentDirectory?: string;
}

/**
 * Generic database instance type
 */
export type ContentDatabase<
  TIndexValue = unknown,
  TKey extends Key = Key,
> = RootDatabase<TIndexValue, TKey>;

/**
 * Options for rebuilding the index
 */
export interface RebuildIndexOptions<
  TData = Record<string, unknown>,
  TIndexValue = unknown,
  TKey extends Key = Key,
> {
  /** The content type configuration */
  config: ContentTypeConfig<TData, TIndexValue, TKey>;

  /** Optional content directory override */
  contentDirectory?: string;

  /**
   * Also rebuild every content type that references this one. Defaults to
   * **true**.
   *
   * A dependent's index value holds fields copied out of *this* type's data
   * files, and the content index carries no spec hash — so nothing detects
   * that those copies went stale and nothing self-heals. Rebuilding this type
   * alone would leave them wrong indefinitely.
   *
   * True by default because every caller of `rebuildIndex` is a "make
   * everything right" operation: the export action, the sync command, the seed
   * scripts, the maintenance button. A caller that genuinely wants one index
   * and no cascade can say so.
   */
  cascadeDependents?: boolean;

  /**
   * Content types already rebuilt in this cascade. Internal: it is what stops
   * a reference cycle from recursing forever, and callers should not pass it.
   */
  visited?: Set<string>;
}
