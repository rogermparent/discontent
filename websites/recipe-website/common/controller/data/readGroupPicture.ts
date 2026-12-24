import { collectThumbnailCandidates } from "../groupThumbnailCandidates";
import type { GroupItem } from "../types";
import { groupItems } from "./readGroupItem";
import { recipeItems } from "./readRecipeItem";

/** One stored photo, by the item whose upload it is. */
export interface PictureRef {
  kind: "recipe" | "group" | "tag-term";
  slug: string;
  image: string;
}

/**
 * The picture that stands for a group: its own, else the first member's in
 * the group's order (`collectThumbnailCandidates`), else none. The card
 * (`GroupThumbnail`) and a shared link's preview show the same one.
 *
 * Pass `image` when the caller already holds it, which skips the group read;
 * `items` alone saves only the walk's reads.
 */
export async function readGroupPicture({
  slug,
  image,
  items,
}: {
  slug: string;
  image?: string;
  items?: GroupItem[];
}): Promise<PictureRef | undefined> {
  if (image) return { kind: "group", slug, image };
  const group = await groupItems.read(slug);
  if (group?.image) return { kind: "group", slug, image: group.image };

  /* The walk the search corpus shares (30c), over the cached group reads. */
  const candidates = await collectThumbnailCandidates(
    slug,
    items ?? group?.items ?? [],
    (child) => groupItems.read(child),
  );
  /*
   * Concurrent, then chosen positionally — `Promise.all` resolves in order, so
   * "the first member with a photo" stays the group's own first, not whichever
   * read settled first. A sub-group candidate already carries its picture: the
   * walk only kept it *because* it had one.
   */
  const pictures = await Promise.all(
    candidates.map(async (candidate): Promise<PictureRef | undefined> => {
      if (candidate.kind === "group") return candidate;
      const own = (await recipeItems.read(candidate.slug))?.image;
      return own ? { ...candidate, image: own } : undefined;
    }),
  );
  return pictures.find(Boolean);
}
