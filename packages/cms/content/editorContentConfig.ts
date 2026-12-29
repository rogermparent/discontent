import type { ContentFormState } from "../forms/formState";
import type {
  ContentTypeConfig,
  ContentWriteResult,
  AlongsideHook,
  UpdateContentOptions,
  UploadFetch,
  UploadSpec,
} from "./types";
import type { Key } from "../store/types";

export type ContentSuccessConfig = {
  itemBasePath: string;
  listPaths: Array<{ path: string; type?: "page" | "layout" }>;
  /**
   * Where a successful write lands. `write` (52b) is what the write reported
   * and, for an update that moved the slug, the slug it had — so a rename can
   * carry what it rewrote to the page it lands on.
   */
  redirectTo?: (
    slug: string,
    write?: { result: ContentWriteResult; previousSlug?: string },
  ) => string;
  /**
   * Trust the pagination tags alone: skip the blanket `revalidatePath` over
   * every list path and `/`.
   *
   * Off by default, so wiring pagination into the write path changes no
   * revalidation behaviour. A content type turns it on once every surface that
   * lists it reads through `createCachedPaginationReads` — otherwise a page
   * built from `readContentIndex` would never be told the corpus moved.
   */
  paginationOnly?: boolean;

  /**
   * Where a dependent content type's item pages live, keyed by its content
   * type — `{ "featured-recipes": "/featured-recipe" }`.
   *
   * A dependent's *detail* page renders borrowed fields too, and nothing
   * invalidates it today: the write path knows which of its items changed, but
   * only the app knows what URL they are served at. Unset everywhere in D1;
   * D2 fills it in for the first content type that borrows.
   */
  dependentItemBasePaths?: Record<string, string>;
};

export interface EditorContentConfig<
  TData,
  TIndexValue,
  TKey extends Key,
  TFormState extends ContentFormState,
  TParsed = Record<string, unknown>,
> {
  contentConfig: ContentTypeConfig<TData, TIndexValue, TKey>;
  successConfig: ContentSuccessConfig;

  parseFormData: (
    formData: FormData,
  ) =>
    | { success: true; parsed: TParsed }
    | { success: false; state: TFormState };

  buildCreateData: (
    parsed: TParsed,
    contentDirectory: string,
  ) => Promise<{ slug: string; data: TData }>;

  buildUpdateData: (
    parsed: TParsed,
    currentSlug: string,
    currentDate: number,
    contentDirectory: string,
  ) => Promise<{ slug: string; data: TData }>;

  buildCreateUploads?: (
    parsed: TParsed,
    contentDirectory: string,
  ) => Promise<Record<string, UploadSpec>>;

  buildUpdateUploads?: (
    parsed: TParsed,
    currentSlug: string,
    contentDirectory: string,
  ) => Promise<Record<string, UploadSpec>>;

  buildCurrentIndexKey: (currentDate: number, currentSlug: string) => TKey;

  extractFormData?: (parsed: TParsed) => TFormState["formData"];

  label: string;

  /**
   * What the form's messages call one, where people know it by another name
   * than its commits do (a `group` is a plan). Absent: `label`.
   */
  noun?: string;

  /**
   * Returns the signed-in author's identity, or null when unauthenticated.
   *
   * Injected rather than imported because auth is app-specific (`@/auth` is a
   * Next path alias resolved per app) — and *required*, not optional, so a new
   * content type cannot accidentally ship an unauthenticated write path. That is
   * exactly what projects-collection did: three "use server" actions with no
   * check at all, callable by anyone who could reach the action endpoint.
   */
  authenticate: () => Promise<string | null>;

  /**
   * What downloads an upload's `fileImportUrl` (47b), injected for the same
   * reason as `authenticate`: the guard is the app's to choose (the portfolio
   * editor's is `@discontent/url-guard`'s). Without one, an upload's
   * `fileImportUrl` is refused and the form says so.
   */
  uploadFetch?: UploadFetch;

  checkSlugConflict?: (
    slug: string,
    contentDirectory: string,
  ) => Promise<boolean>;

  /**
   * What an overwriting create stores: `data`, with whatever of the item it
   * replaces should outlast it. Called under the write lock, before
   * `deleteConflictingContent`. Absent: `data` as it is.
   */
  keepFromOverwritten?: (
    data: TData,
    slug: string,
    contentDirectory: string,
  ) => Promise<TData>;

  deleteConflictingContent?: (
    slug: string,
    contentDirectory: string,
    email: string,
  ) => Promise<void>;

  deleteSuccessConfig?: ContentSuccessConfig;

  /**
   * Passed to `updateContent` by the update actions (52b): on a rename, the
   * app's own state that names the item by slug, rewritten in the same write.
   */
  onRename?: UpdateContentOptions["onRename"];

  /**
   * More for an update's commit message, under its subject: what the app
   * finds the save by later.
   */
  commitNote?: (formData: FormData) => string | undefined;

  /**
   * The engine's `alongside` for a create or update from the form (slug
   * refs): records the write implies — the recipe site's term record for a
   * tag no term has yet — written in the same lock and commit. Given the
   * parsed form and the commit's author; `undefined` writes nothing beside.
   */
  alongside?: (
    parsed: TParsed,
    author: { name: string; email: string },
  ) => AlongsideHook<TData> | undefined;
}
