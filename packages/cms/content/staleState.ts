import {
  BASE_VERSION_FIELD,
  type ContentFormState,
} from "../forms/formState";
import { ContentChangedError, ContentGoneError } from "./errors";

/**
 * The form's answer when the item is not the one it was opened on (nothing
 * is saved over a change the person has not seen), or
 * `undefined` for any other error. The item as it is now rides along, so the
 * form can show both and merge them.
 */
export function staleState(
  label: string,
  error: unknown,
  {
    followsRenames,
  }: {
    /** The type keeps former slugs, so a missing item can't be a renamed one. */
    followsRenames?: boolean;
  } = {},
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
      message: `This ${label} was deleted${followsRenames ? "" : " or renamed"} since you opened it, so nothing was saved.`,
      gone: true,
    };
  }
  return undefined;
}

/** The version the form was opened on; `undefined` when it sent none. */
export function baseVersionOf(formData: FormData): string | undefined {
  const version = formData.get(BASE_VERSION_FIELD);
  return typeof version === "string" && version ? version : undefined;
}
