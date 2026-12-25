import { readGoesWith } from "../../../controller/data/readGoesWith";
import { RecipeThumb } from "../../Homepage/RecipeThumb";
import { GoesWithRows } from "./GoesWithRows";

/**
 * "What goes with this" under a main dish (docs/goes-with.md): nothing at all
 * for any other recipe, or when the book has nothing with a reason.
 */
export async function GoesWith({
  slug,
  name,
  owner = false,
}: {
  slug: string;
  name: string;
  /** Signed in: these are their plans, and they can start one. */
  owner?: boolean;
}) {
  /* Extra to the recipe: a failed read costs the section, not the page. */
  const slots = await readGoesWith(slug, { yours: owner }).catch((error) => {
    console.warn(`Nothing suggested to go with ${slug}:`, error);
    return [];
  });
  if (slots.length === 0) return null;
  return (
    <GoesWithRows
      main={{ slug, name }}
      startPlan={owner}
      slots={slots.map(({ slot, picks }) => ({
        slot,
        picks: picks.map(({ image, ...pick }) => ({
          ...pick,
          picture: (
            <RecipeThumb slug={pick.slug} image={image} name={pick.name} />
          ),
        })),
      }))}
    />
  );
}
