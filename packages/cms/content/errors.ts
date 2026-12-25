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

/**
 * The item is not the one the write was made over: something else wrote it
 * after the caller read it (`UpdateContentOptions.expectVersion`). Nothing
 * was written. `current` is the stored record now and `version` its version,
 * so the caller can show both and write again over this one.
 */
export class ContentChangedError extends Error {
  constructor(
    public readonly slug: string,
    public readonly version: string,
    public readonly current: unknown,
  ) {
    super(`"${slug}" changed since it was read, so nothing was written.`);
    this.name = "ContentChangedError";
  }
}

/**
 * The item a write means to change is not there any more: deleted since the
 * caller read it (a rename leaves a former slug, which a form's write
 * follows). Nothing was written.
 */
export class ContentGoneError extends Error {
  constructor(public readonly slug: string) {
    super(`"${slug}" was deleted since it was read, so nothing was written.`);
    this.name = "ContentGoneError";
  }
}

/**
 * The stored record is of a shape this code does not know: a newer version of
 * the site wrote it (`schema.ts`), on another machine or before a rollback.
 * Saving over it would lose what is new in it, so nothing was written; nor
 * is it deleted here.
 */
export class NewerRecordError extends Error {
  constructor(
    public readonly contentType: string,
    public readonly slug: string,
  ) {
    super(
      `"${slug}" was last saved by a newer version of this site, so it can't be changed here yet. Update this one first.`,
    );
    this.name = "NewerRecordError";
  }
}

/** A stored record could not be brought to the shape this code reads. */
export class RecordUpgradeError extends Error {
  constructor(
    public readonly contentType: string,
    public readonly slug: string,
    public readonly version: number,
    reason: string,
    options?: { cause?: unknown },
  ) {
    super(
      `${contentType}/${slug} could not be upgraded to version ${version}: ${reason}`,
      options,
    );
    this.name = "RecordUpgradeError";
  }
}
