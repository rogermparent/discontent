/**
 * The content write path's errors, in a module with no imports of its own, so
 * a caller that only needs to recognise one (`instanceof`) does not load the
 * write path — LMDB, pagination, references — to do it. The recipe CLI's
 * error vocabulary is the caller that motivated it (35q). `createContent.ts`
 * re-exports `SlugConflictError`, so its existing importers are unchanged.
 */
export class SlugConflictError extends Error {
  constructor(public readonly slug: string) {
    super(`Content with slug "${slug}" already exists`);
    this.name = "SlugConflictError";
  }
}

/**
 * A create or a rename onto a slug that another item of the same type was
 * renamed away from (`formerSlugs`): its old links redirect there, and taking
 * the slug would send them here instead. A `SlugConflictError`, so every
 * caller that already answers a taken slug (`slug_conflict`, the form's
 * Overwrite) answers this one; `owner` is the item that holds it as a former
 * slug, and the write may go ahead with `reuseFormerSlug`.
 */
export class FormerSlugConflictError extends SlugConflictError {
  constructor(
    slug: string,
    public readonly owner: string,
    public readonly contentType: string,
  ) {
    super(slug);
    this.name = "FormerSlugConflictError";
    this.message = `"${slug}" is a former slug of ${contentType}/${owner}: links to the old address redirect there. Pick another slug, or reuse it (reuseFormerSlug) to send those links here instead.`;
  }
}

/**
 * An upload's `fileImportUrl` could not be imported (47b): no fetcher was
 * given (`uploadFetch`), the fetcher refused the URL (a guard's refusal),
 * the download failed, or the answer was not a success. Nothing was
 * written. `message` is for a person: `createGenericActions` shows it on the
 * form as it is.
 */
export class UploadImportError extends Error {
  constructor(
    message: string,
    public readonly url: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "UploadImportError";
  }
}
