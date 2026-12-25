import type { Key } from "lmdb";
import { createContent, SlugConflictError } from "./createContent";
import { deleteContent } from "./deleteContent";
import { updateContent } from "./updateContent";
import { getContentDirectory } from "../fs/getContentDirectory";
import { MergeInProgressError } from "../git/commit";
import { RepositoryBusyError, withWriteLock } from "../git/writeLock";
import {
  ContentChangedError,
  ContentGoneError,
  FormerSlugConflictError,
  NewerRecordError,
  UploadImportError,
} from "./errors";
import { assertVersion, locateContent } from "./expectVersion";

/**
 * A write the repository refused rather than one that broke: busy (another
 * write holds the lock — retry) or mid-merge — or an upload's import URL
 * that was refused or did not download (47b's `UploadImportError`), or a
 * record newer code wrote (`NewerRecordError`). Its own
 * message, not "Failed to …", so the person knows to wait, to finish the
 * merge, or to pick another image.
 */
function refusalMessage(error: unknown): string | undefined {
  if (
    error instanceof RepositoryBusyError ||
    error instanceof MergeInProgressError ||
    error instanceof NewerRecordError ||
    error instanceof UploadImportError
  ) {
    return error.message;
  }
  return undefined;
}

/**
 * The form's answer to a slug another item was renamed away from
 * (`FormerSlugConflictError`): the same `slugConflict` a taken slug gets, so
 * the form offers its Overwrite — which, for a former slug, deletes nothing
 * and only takes the slug (`reuseFormerSlug`) — plus `formerSlugOf`, the
 * item whose old links would follow it, for the wording.
 */
function formerSlugMessage(label: string, error: FormerSlugConflictError) {
  return `"${error.slug}" used to be the address of the ${label} now at "${error.owner}", and its old links still redirect there. Pick another address, or overwrite to take it: those links will open this ${label} instead.`;
}

/** The form's answer to a slug another item is stored at. */
function slugTakenMessage(label: string, slug: string) {
  return `A ${label} already exists at "${slug}".`;
}
/**
 * The form's answer when the item is not the one it was opened on (nothing
 * is saved over a change the person has not seen), or
 * `undefined` for any other error. The item as it is now rides along, so the
 * form can show both and merge them.
 */
function staleState(
  label: string,
  error: unknown,
): Pick<ContentFormState, "message" | "changed" | "gone"> | undefined {
  if (error instanceof ContentChangedError) {
    return {
      message: `This ${label} changed since you opened it, so nothing was saved yet.`,
      changed: {
        slug: error.slug,
        version: error.version,
        record: error.current,
      },
    };
  }
  if (error instanceof ContentGoneError) {
    return {
      message: `This ${label} was deleted since you opened it, so nothing was saved.`,
      gone: true,
    };
  }
  return undefined;
}

/** The version the form was opened on; `undefined` when it sent none. */
function baseVersionOf(formData: FormData): string | undefined {
  const version = formData.get(BASE_VERSION_FIELD);
  return typeof version === "string" && version ? version : undefined;
}

/**
 * A form's own confirm for a former slug: a `reuseFormerSlug` field of `1`
 * (a form with no Overwrite, such as the group form, offers it as a box).
 */
function confirmsFormerSlug(formData: FormData): boolean {
  return formData.get("reuseFormerSlug") === "1";
}
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  BASE_VERSION_FIELD,
  type ContentFormState,
} from "../forms/formState";
import { revalidateAggregateResults } from "../aggregates/next/revalidate";
import { revalidatePaginationResults } from "../pagination/next/revalidate";
import { revalidateItemWrite } from "./next/revalidate";
import type { ContentWriteResult } from "./types";
import type {
  ContentSuccessConfig,
  EditorContentConfig,
} from "./editorContentConfig";

/**
 * What a failed write leaves behind: nothing to invalidate.
 *
 * Frozen and shared — every action below assigns over it rather than mutating
 * it, and a failed write returns before `handleContentSuccess` anyway.
 */
const EMPTY_RESULT: ContentWriteResult = Object.freeze({
  pagination: [],
  dependents: [],
  aggregates: [],
});

/**
 * Everything a successful write has to invalidate — and nothing about where the
 * caller goes next.
 *
 * Split out of `handleContentSuccess` (D9) because a *form* is no longer the
 * only thing that writes. The editor's API routes call the same
 * `controller/curation/*` functions the CLI does and then have to expire the
 * same caches; what they must not do is `redirect`, which throws a
 * `NEXT_REDIRECT` control-flow error that would escape a route handler as a
 * 500. So the revalidation is the reusable half and the redirect stays in the
 * wrapper.
 *
 * Nothing about the form path changes: `handleContentSuccess` is this call
 * followed by the redirect it always did.
 */
export function revalidateContentWrite(
  config: ContentSuccessConfig,
  contentType: string,
  result: ContentWriteResult,
  slug: string,
  currentSlug?: string,
): void {
  if (currentSlug && currentSlug !== slug) {
    revalidatePath(config.itemBasePath + "/" + currentSlug);
  }
  revalidatePath(config.itemBasePath + "/" + slug);

  /*
   * The same two item URLs, as a tag rather than a path — the fifth derived
   * kind (§2). The path calls above reach the item's *own* page; this reaches
   * every surface that renders the item's record from somewhere else, which is
   * a set the write path cannot enumerate as URLs. `/featured-recipe/<slug>`
   * is in it (and the recipe site's homepage hero was, until 2026-10-15).
   *
   * No config seat: an item tag's only coupling is the content type, which is
   * already an argument here.
   */
  revalidateItemWrite(contentType, { slug, previousSlug: currentSlug });

  /*
   * Precise: exactly the pages the write actually changed. A no-op for a
   * content type that declares no indexes, since `pagination` is then empty.
   */
  revalidatePaginationResults(contentType, result.pagination);

  /*
   * The second derived kind, on the same terms. Usually fires nothing: an
   * aggregate reports `changed` only when its value actually moved, which most
   * writes do not do.
   */
  revalidateAggregateResults(contentType, result.aggregates);

  /*
   * The same, for content of *other* types that borrows fields from this item.
   * Its tags are keyed by its own content type, which is exactly why these
   * could not ride along in the list above and why the write path had to start
   * returning them per type.
   *
   * Nothing else fires for a dependent — no redirect (it is not what the user
   * submitted) and no list paths (they are not in this config). Its item pages
   * need `dependentItemBasePaths`, unset in D1.
   */
  for (const dependent of result.dependents) {
    revalidatePaginationResults(dependent.contentType, dependent.pagination);
    revalidateAggregateResults(dependent.contentType, dependent.aggregates);

    /*
     * And the dependent's *records*, which `updateDependents` rewrites on
     * disk when a referenced slug moves. This is the half `dependentItemBasePaths`
     * could never cover on its own: that seat needs the app to declare a URL,
     * while an item tag is keyed by the dependent's own content type, which
     * `DependentWriteResult` already carries. So it fires whether or not the
     * app declared a base path below.
     */
    for (const dependentSlug of dependent.updatedSlugs) {
      revalidateItemWrite(dependent.contentType, { slug: dependentSlug });
    }

    const basePath = config.dependentItemBasePaths?.[dependent.contentType];
    if (!basePath) continue;
    for (const dependentSlug of dependent.updatedSlugs) {
      revalidatePath(basePath + "/" + dependentSlug);
    }
  }

  /*
   * Imprecise, and the default: every list path plus the homepage, because a
   * surface reading through `readContentIndex` has no tag to be told about.
   * `paginationOnly` drops it once every such surface reads through the
   * pagination indexes instead — proven per content type, not assumed here.
   */
  if (!config.paginationOnly) {
    for (const listPath of config.listPaths) {
      revalidatePath(listPath.path, listPath.type);
    }
    revalidatePath("/");
  }
}

function handleContentSuccess(
  config: ContentSuccessConfig,
  contentType: string,
  result: ContentWriteResult,
  slug: string,
  currentSlug?: string,
) {
  revalidateContentWrite(config, contentType, result, slug, currentSlug);

  const redirectTarget = config.redirectTo
    ? config.redirectTo(slug, {
        result,
        ...(currentSlug !== undefined && currentSlug !== slug
          ? { previousSlug: currentSlug }
          : {}),
      })
    : config.itemBasePath + "/" + slug;
  redirect(redirectTarget);
}

export function createGenericActions<
  TData,
  TIndexValue,
  TKey extends Key,
  TFormState extends ContentFormState,
  TParsed,
>(
  editorConfig: EditorContentConfig<
    TData,
    TIndexValue,
    TKey,
    TFormState,
    TParsed
  >,
) {
  const { contentConfig, successConfig } = editorConfig;
  /* What the messages call one; its commits keep the config's own label. */
  const label = editorConfig.noun ?? editorConfig.label;
  const authenticateUser = editorConfig.authenticate;

  async function create(
    _prevState: TFormState | null,
    formData: FormData,
  ): Promise<TFormState> {
    const email = await authenticateUser();
    if (!email) {
      return { message: "Authentication required" } as TFormState;
    }

    const contentDirectory = getContentDirectory();

    const parseResult = editorConfig.parseFormData(formData);
    if (!parseResult.success) {
      return parseResult.state;
    }

    const { parsed } = parseResult;
    const { slug, data } = await editorConfig.buildCreateData(
      parsed,
      contentDirectory,
    );
    const uploads = editorConfig.buildCreateUploads
      ? await editorConfig.buildCreateUploads(parsed, contentDirectory)
      : undefined;

    let result = EMPTY_RESULT;
    try {
      result = await createContent({
        config: contentConfig,
        slug,
        data,
        contentDirectory,
        author: { name: email, email },
        commitMessage: `Add new ${editorConfig.label}: ${slug}`,
        uploads,
        uploadFetch: editorConfig.uploadFetch,
        alongside: editorConfig.alongside?.(parsed, { name: email, email }),
        reuseFormerSlug: confirmsFormerSlug(formData),
      });
    } catch (e) {
      if (e instanceof FormerSlugConflictError) {
        return {
          message: formerSlugMessage(label, e),
          slugConflict: e.slug,
          formerSlugOf: e.owner,
          formData: editorConfig.extractFormData?.(parsed),
        } as TFormState;
      }
      if (e instanceof SlugConflictError) {
        return {
          message: slugTakenMessage(label, e.slug),
          slugConflict: e.slug,
          formData: editorConfig.extractFormData?.(parsed),
        } as TFormState;
      }
      return {
        message: refusalMessage(e) ?? `Failed to create ${label}`,
        formData: editorConfig.extractFormData?.(parsed),
      } as TFormState;
    }

    handleContentSuccess(
      successConfig,
      contentConfig.contentType,
      result,
      slug,
    );

    return { message: `${label} creation successful!` } as TFormState;
  }

  async function overwriteCreate(
    _prevState: TFormState | null,
    formData: FormData,
  ): Promise<TFormState> {
    const email = await authenticateUser();
    if (!email) {
      return { message: "Authentication required" } as TFormState;
    }

    const contentDirectory = getContentDirectory();

    const parseResult = editorConfig.parseFormData(formData);
    if (!parseResult.success) {
      return parseResult.state;
    }

    const { parsed } = parseResult;
    const { slug, data } = await editorConfig.buildCreateData(
      parsed,
      contentDirectory,
    );
    const uploads = editorConfig.buildCreateUploads
      ? await editorConfig.buildCreateUploads(parsed, contentDirectory)
      : undefined;

    let result = EMPTY_RESULT;
    try {
      /*
       * The delete and the create — two commits — in one lock scope (epic 34,
       * D6), so no other write lands between them and finds the slug free.
       */
      result = await withWriteLock(
        contentDirectory,
        `overwrite ${contentConfig.contentType}/${slug}`,
        async () => {
          if (editorConfig.deleteConflictingContent) {
            await editorConfig.deleteConflictingContent(
              slug,
              contentDirectory,
              email,
            );
          }
          return createContent({
            config: contentConfig,
            slug,
            data,
            contentDirectory,
            author: { name: email, email },
            commitMessage: `Add new ${editorConfig.label}: ${slug}`,
            uploads,
            uploadFetch: editorConfig.uploadFetch,
            /* Overwrite is also the confirm for another item's former
             * slug: there is nothing at the slug to delete, only its old
             * links to take over. */
            reuseFormerSlug: true,
            alongside: editorConfig.alongside?.(parsed, {
              name: email,
              email,
            }),
          });
        },
      );
    } catch (e) {
      return {
        message: refusalMessage(e) ?? `Failed to create ${label}`,
        formData: editorConfig.extractFormData?.(parsed),
      } as TFormState;
    }

    handleContentSuccess(
      successConfig,
      contentConfig.contentType,
      result,
      slug,
    );

    return { message: `${label} creation successful!` } as TFormState;
  }

  /**
   * The item an edit form was opened on, before anything is built or
   * downloaded: where it is now (a form left open over a rename still saves,
   * at the new slug), or the state to answer when it is not the one the form
   * loaded any more. The version is checked again under the write lock.
   */
  async function openedItem(
    openedSlug: string,
    expectVersion: string | undefined,
    parsed: TParsed,
  ): Promise<{ currentSlug: string } | { stale: TFormState }> {
    const contentDirectory = getContentDirectory();
    try {
      const currentSlug = await locateContent(
        contentConfig,
        openedSlug,
        contentDirectory,
      );
      await assertVersion(
        contentConfig,
        currentSlug,
        expectVersion,
        contentDirectory,
      );
      return { currentSlug };
    } catch (e) {
      const stale = staleState(label, e);
      if (!stale) throw e;
      return {
        stale: {
          ...stale,
          formData: editorConfig.extractFormData?.(parsed),
        } as TFormState,
      };
    }
  }

  async function update(
    currentDate: number,
    openedSlug: string,
    _prevState: TFormState | null,
    formData: FormData,
  ): Promise<TFormState> {
    const email = await authenticateUser();
    if (!email) {
      return { message: "Authentication required" } as TFormState;
    }

    const contentDirectory = getContentDirectory();

    const parseResult = editorConfig.parseFormData(formData);
    if (!parseResult.success) {
      return parseResult.state;
    }

    const { parsed } = parseResult;
    const expectVersion = baseVersionOf(formData);
    const opened = await openedItem(openedSlug, expectVersion, parsed);
    if ("stale" in opened) return opened.stale;
    const { currentSlug } = opened;
    const { slug, data } = await editorConfig.buildUpdateData(
      parsed,
      currentSlug,
      currentDate,
      contentDirectory,
    );
    const uploads = editorConfig.buildUpdateUploads
      ? await editorConfig.buildUpdateUploads(
          parsed,
          currentSlug,
          contentDirectory,
        )
      : undefined;

    // Check for slug conflict when renaming
    if (slug !== currentSlug && editorConfig.checkSlugConflict) {
      const hasConflict = await editorConfig.checkSlugConflict(
        slug,
        contentDirectory,
      );
      if (hasConflict) {
        return {
          message: slugTakenMessage(label, slug),
          slugConflict: slug,
          formData: editorConfig.extractFormData?.(parsed),
        } as TFormState;
      }
    }

    const currentIndexKey = editorConfig.buildCurrentIndexKey(
      currentDate,
      currentSlug,
    );

    let result = EMPTY_RESULT;
    try {
      result = await updateContent({
        config: contentConfig,
        slug,
        currentSlug,
        currentIndexKey,
        expectVersion,
        data,
        contentDirectory,
        author: { name: email, email },
        commitMessage: `Update ${editorConfig.label}: ${slug}`,
        uploads,
        uploadFetch: editorConfig.uploadFetch,
        alongside: editorConfig.alongside?.(parsed, { name: email, email }),
        onRename: editorConfig.onRename,
        reuseFormerSlug: confirmsFormerSlug(formData),
      });
    } catch (e) {
      if (e instanceof FormerSlugConflictError) {
        return {
          message: formerSlugMessage(label, e),
          slugConflict: e.slug,
          formerSlugOf: e.owner,
          formData: editorConfig.extractFormData?.(parsed),
        } as TFormState;
      }
      return {
        ...staleState(label, e),
        message:
          staleState(label, e)?.message ??
          refusalMessage(e) ??
          `Failed to update ${label}`,
        formData: editorConfig.extractFormData?.(parsed),
      } as TFormState;
    }

    handleContentSuccess(
      successConfig,
      contentConfig.contentType,
      result,
      slug,
      currentSlug,
    );

    return { message: `${label} update successful!` } as TFormState;
  }

  async function overwriteUpdate(
    currentDate: number,
    openedSlug: string,
    _prevState: TFormState | null,
    formData: FormData,
  ): Promise<TFormState> {
    const email = await authenticateUser();
    if (!email) {
      return { message: "Authentication required" } as TFormState;
    }

    const contentDirectory = getContentDirectory();

    const parseResult = editorConfig.parseFormData(formData);
    if (!parseResult.success) {
      return parseResult.state;
    }

    const { parsed } = parseResult;
    const expectVersion = baseVersionOf(formData);
    const opened = await openedItem(openedSlug, expectVersion, parsed);
    if ("stale" in opened) return opened.stale;
    const { currentSlug } = opened;
    const { slug, data } = await editorConfig.buildUpdateData(
      parsed,
      currentSlug,
      currentDate,
      contentDirectory,
    );
    const uploads = editorConfig.buildUpdateUploads
      ? await editorConfig.buildUpdateUploads(
          parsed,
          currentSlug,
          contentDirectory,
        )
      : undefined;

    const currentIndexKey = editorConfig.buildCurrentIndexKey(
      currentDate,
      currentSlug,
    );

    let result = EMPTY_RESULT;
    try {
      /* The delete and the update in one lock scope — see `overwriteCreate`. */
      result = await withWriteLock(
        contentDirectory,
        `overwrite ${contentConfig.contentType}/${currentSlug}`,
        async () => {
          /* Before the delete: a refused save must not have deleted. */
          await assertVersion(
            contentConfig,
            currentSlug,
            expectVersion,
            contentDirectory,
          );
          // Delete conflicting content at target slug
          if (slug !== currentSlug && editorConfig.deleteConflictingContent) {
            await editorConfig.deleteConflictingContent(
              slug,
              contentDirectory,
              email,
            );
          }
          return updateContent({
            config: contentConfig,
            slug,
            currentSlug,
            currentIndexKey,
            data,
            contentDirectory,
            author: { name: email, email },
            commitMessage: `Update ${editorConfig.label}: ${slug}`,
            uploads,
            uploadFetch: editorConfig.uploadFetch,
            /* The confirm for a former slug too — see `overwriteCreate`. */
            reuseFormerSlug: true,
            alongside: editorConfig.alongside?.(parsed, {
              name: email,
              email,
            }),
            onRename: editorConfig.onRename,
          });
        },
      );
    } catch (e) {
      return {
        ...staleState(label, e),
        message:
          staleState(label, e)?.message ??
          refusalMessage(e) ??
          `Failed to update ${label}`,
        formData: editorConfig.extractFormData?.(parsed),
      } as TFormState;
    }

    handleContentSuccess(
      successConfig,
      contentConfig.contentType,
      result,
      slug,
      currentSlug,
    );

    return { message: `${label} update successful!` } as TFormState;
  }

  async function deleteContent_(date: number, slug: string): Promise<void> {
    const email = await authenticateUser();
    if (!email) {
      throw new Error("Authentication required");
    }

    const contentDirectory = getContentDirectory();
    const indexKey = editorConfig.buildCurrentIndexKey(date, slug);

    const result = await deleteContent({
      config: contentConfig,
      slug,
      indexKey,
      contentDirectory,
      author: { name: email, email },
      commitMessage: `Delete ${editorConfig.label}: ${slug}`,
    });

    const deleteConfig = editorConfig.deleteSuccessConfig || successConfig;
    handleContentSuccess(
      deleteConfig,
      contentConfig.contentType,
      result,
      slug,
    );
  }

  return {
    create,
    overwriteCreate,
    update,
    overwriteUpdate,
    delete: deleteContent_,
  };
}
