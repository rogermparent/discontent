/**
 * The recipe and group forms' half of slug refs: what a form posted as tag
 * names ("Pork Shoulder", a term's label or alias, a slug) stored as term
 * slugs, and — inside the write's own lock and commit, through the engine's
 * `alongside` — a record for each name that is no term yet, labelled as it
 * was typed. The same rules the curation seats follow (`seatTags`), with the
 * editor's cache hints (`curationContextFor`'s `onWrite`), so the new term's
 * page and the tree refresh with the save.
 */
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";
import { curationContextFor } from "./apiContext";
import {
  resolveTagsForWrite,
  tagsAlongside,
  type TagsAlongside,
} from "./tagWrite";

/** The slugs a form's `tags` are stored as; `undefined` for none. */
export async function storedFormTags(
  contentDirectory: string,
  names: readonly string[] | undefined,
): Promise<string[] | undefined> {
  if (!names || names.length === 0) return undefined;
  const { tags } = await resolveTagsForWrite(contentDirectory, names);
  return tags.length > 0 ? tags : undefined;
}

/**
 * The form's `alongside`: the names resolved again inside the write's lock
 * (a term made in between is found, not duplicated), the item's `tags` set
 * to those slugs, and the records still missing created — fatal, and taken
 * back should the item's write fail.
 */
export function formTermsAlongside(
  names: readonly string[] | undefined,
  author: { name: string; email: string },
): TagsAlongside | undefined {
  if (!names || names.length === 0) return undefined;
  const ctx = (contentDirectory: string) =>
    curationContextFor(author.email, contentDirectory);
  return async (contentDirectory, data) => {
    const { onWrite } = ctx(contentDirectory);
    return tagsAlongside(names, {
      author,
      onCreated: (slug, result) =>
        onWrite?.({
          contentType: tagTermContentConfig.contentType,
          kind: "create",
          result,
          slug,
        }),
    })(contentDirectory, data);
  };
}
