/**
 * The shape a content server action returns to `useActionState`.
 *
 * This lives in `@discontent/cms` rather than in a site, because
 * `createGenericActions` is generic over it — and for a while that one type
 * import was the *only* thing keeping the generic write path tied to the recipe
 * site. Any site can now build on the same actions without depending on
 * recipe-website-common.
 *
 * `formData` is the echo-back channel: on a failed round-trip the action returns
 * the values it parsed, and the form shell remounts keyed on `message` so the
 * fields pick them up (`useForm` captures its defaults at mount, so without the
 * remount a user's typing is silently discarded).
 */
export type ContentFormState<
  TErrors extends Record<string, string[] | undefined> = Record<
    string,
    string[] | undefined
  >,
  TFormData = Record<string, unknown>,
> = {
  errors?: TErrors;
  message: string;
  slugConflict?: string;
  /**
   * Set with `slugConflict` when the slug is not another item's but one an
   * item was renamed away from: that item's current slug. The form's
   * Overwrite then only takes the slug (`reuseFormerSlug`); nothing is
   * deleted.
   */
  formerSlugOf?: string;
  /**
   * The item changed since the form was opened (its `baseVersion` is not the
   * stored version any more), and nothing was saved: the item as it is now,
   * where it is now (renamed since, another slug than the form's), and its
   * version, which the next save sends. The form shows both and merges them.
   */
  changed?: ContentChange;
  /** The item was deleted since the form was opened; nothing was saved. */
  gone?: boolean;
  formData?: TFormData;
};

/** The stored item a stale form is told about (`ContentFormState.changed`). */
export interface ContentChange {
  slug: string;
  version: string;
  record: unknown;
}

/**
 * The hidden field an edit form sends the version it loaded in
 * (`contentVersion` of the record its page read). `createGenericActions`
 * refuses a save over any other version (`ContentFormState.changed`); a post
 * without the field is written as it always was. Here, not beside the check,
 * so a client form can import it without the write path.
 */
export const BASE_VERSION_FIELD = "baseVersion";
