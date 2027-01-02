import { RecipeImage } from "../RecipeImage";
import { Monogram } from "./Monogram";
import { CARD_IMAGE, THUMB_IMAGE } from "./thumbImage";

export { CARD_IMAGE, THUMB_IMAGE };

/**
 * A recipe's photo as a small square, else its initial. Decorative
 * (`alt=""`): every caller names the recipe beside it, or on the link
 * around it.
 */
export function RecipeThumb({
  slug,
  image,
  name,
  size = "thumb",
}: {
  slug: string;
  image?: string;
  name?: string;
  /** `card` for 48e's course cards and the warm drink. */
  size?: "thumb" | "card";
}) {
  const monogram = <Monogram label={name ?? slug} small={size === "thumb"} />;
  if (!image) return monogram;
  return (
    <RecipeImage
      slug={slug}
      image={image}
      alt=""
      {...(size === "card" ? CARD_IMAGE : THUMB_IMAGE)}
      className="h-full w-full object-cover"
      fallback={monogram}
    />
  );
}

export default RecipeThumb;
