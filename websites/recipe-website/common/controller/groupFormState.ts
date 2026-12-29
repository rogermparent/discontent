import type { ContentFormState } from "recipe-website-common/controller/formState";
import type { Group } from "recipe-website-common/controller/types";

export interface GroupFormErrors extends Record<string, string[] | undefined> {
  name?: string[];
  kind?: string[];
  description?: string[];
  image?: string[];
  date?: string[];
  slug?: string[];
  /**
   * Flattened field errors are keyed by the *top-level* field, so anything zod
   * rejects inside a row — a blank `recipe`, say — arrives here as one list
   * rather than per row. The form prints them above the item rows.
   */
  items?: string[];
}

/** The values a refused save hands back, as the form parsed them. */
export type GroupFormData = Partial<
  Pick<Group, "name" | "kind" | "description" | "date" | "tags" | "items">
> & { slug?: string };

export type GroupFormState = ContentFormState<
  GroupFormErrors,
  GroupFormData
> & {
  /** With `slugConflict`: an address like it that is free. */
  freeSlug?: string;
};
