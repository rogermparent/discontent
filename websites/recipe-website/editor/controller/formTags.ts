/**
 * The recipe and group forms' half of slug refs: what a form posted as tag
 * names ("Pork Shoulder", a term's label or alias, a slug) stored as term
 * slugs, and — inside the write's own lock and commit, through the engine's
 * `alongside` — a record for each name that is no term yet, labelled as it
 * was typed. The same rules the curation seats follow (`seatTags`), with the
 * editor's cache hints (`curationContextFor`'s `onWrite`), so the new term's
 * page and the tree refresh with the save.
 */
import { curationContextFor } from "./apiContext";
import { resolveTagsForWrite, seatTags } from "./tagWrite";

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
 * The form's `alongside`: resolved again inside the lock (a record made in
 * between is found, not duplicated), creating what is still missing.
 */
export function formTermsAlongside(
  names: readonly string[] | undefined,
  author: { name: string; email: string },
): ((contentDirectory: string) => Promise<string[]>) | undefined {
  if (!names || names.length === 0) return undefined;
  return async (contentDirectory) => {
    const seat = await seatTags(
      curationContextFor(author.email, contentDirectory),
      names,
    );
    return seat.alongside ? seat.alongside(contentDirectory) : [];
  };
}
