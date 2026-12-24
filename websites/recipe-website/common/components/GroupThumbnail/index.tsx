import { readGroupPicture } from "../../controller/data/readGroupPicture";
import type { GroupItem } from "../../controller/types";
import { GroupImage } from "../GroupImage";
import { RecipeImage } from "../RecipeImage";
import {
  recipeCardImageClassName,
  standardRecipeImageProps,
} from "../List/shared";
import { GroupThumbnailPlaceholder } from "./Placeholder";

/**
 * A group's picture: its own image, else its first member with a photo, else a
 * placeholder.
 *
 * The precedence is *group image › first usable member thumbnail › placeholder
 * icon*; 22g shipped the last two and 22h filled in the first. The member
 * fallback is a **render-time** read rather than a borrowed index value on
 * purpose: borrowing it would mean following `items[].recipe`, which is the
 * array reference the engine's scalar-only machinery cannot address (D3/F32).
 * Doing it here costs cached reads and gets invalidation for free in both
 * directions — a recipe's image change fires `item:recipes:<slug>`, a group's
 * membership or image change fires `item:groups:<slug>`, and both tags are on
 * the entries this walk reads.
 *
 * Async, which is why it arrives at `GroupList` as a prop: that component is
 * rendered from `GroupResults` on the client too, so it cannot itself be a
 * server component (fact 12).
 *
 * Pass `image` when the caller already holds it — every list card does, since
 * 22h put it on `GroupListEntry` (D14) — and the group read is skipped
 * entirely. Passing `items` alone saves only the *walk*'s reads: the record is
 * still what says whether the group has a picture of its own.
 *
 * `data-group-image` on the wrapper says which rung won, so a test can tell an
 * own image from a borrowed member one without matching on the file name.
 *
 * **Decorative: `alt=""`** (41f, axe `image-redundant-alt`). Every caller puts
 * the group's name right beside the picture — inside the same card link, or
 * the heading next to it on a featured group's page — so an alt repeating the
 * name made a screen reader say it twice.
 */
export async function GroupThumbnail({
  slug,
  image,
  items,
  className,
}: {
  slug: string;
  /** The group's own image, when the caller already has it. */
  image?: string;
  items?: GroupItem[];
  /** Replaces the default `h-full w-full` box, for a fixed-size header crop. */
  className?: string;
}) {
  const box = className ?? "h-full w-full";
  const picture = await readGroupPicture({ slug, image, items });
  if (!picture) return <GroupThumbnailPlaceholder className={box} />;

  const Picture = picture.kind === "group" ? GroupImage : RecipeImage;
  /*
   * "member" for a sub-group's picture as for a recipe's. The distinction the
   * attribute exists to make is *whose* picture this is — the group's own, or
   * one it borrowed.
   */
  const own = picture.kind === "group" && picture.slug === slug;
  return (
    <div
      data-testid="group-thumbnail"
      data-group-image={own ? "own" : "member"}
      className={box}
    >
      <Picture
        slug={picture.slug}
        image={picture.image}
        alt=""
        className={recipeCardImageClassName}
        {...standardRecipeImageProps}
      />
    </div>
  );
}

export default GroupThumbnail;
