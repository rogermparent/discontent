"use client";

import { PureRecipeImage } from "../RecipeImage/PureRecipeImage";
import { GroupThumbnailPlaceholder } from "../GroupThumbnail/Placeholder";
import GroupList from "../List/Group";
import { recipeCardImageClassName } from "../List/shared";
import type { SearchCorrection } from "./correction";
import { useSearch } from "./SearchContext";

/**
 * The groups a search matched, as a strip above the recipe grid (22f).
 *
 * Above the recipes rather than mixed into them: a group is a different kind of
 * answer — one card stands for a dozen recipes — and interleaving the two would
 * make the result count under the field a lie. `SearchTicker` goes on counting
 * recipes only, for the same reason.
 *
 * Matching is on the query's **free text**, never its filters (see
 * `matchedGroups`), so `tag:dessert` shows no groups at all and a plain
 * `weeknight` shows the collection even when it matches no recipe.
 */
export function GroupResults({
  correction,
}: {
  /** The search shown in place of a typo's, whose groups these then are. */
  correction?: SearchCorrection;
}) {
  const search = useSearch();
  const { recordSearch } = search;
  const matchedGroups = correction?.groups ?? search.matchedGroups;
  const text = correction?.text ?? search.parsedQuery.text;
  const query = correction?.query ?? search.query;

  if (matchedGroups.length === 0) return null;

  /* The list hands back its own entry; the borrowed photo is on the corpus's. */
  const thumbnails = new Map(
    matchedGroups.map((group) => [group.slug, group.thumbnail]),
  );

  return (
    <section
      className="my-4 flex flex-col gap-2"
      aria-label="Matching groups"
      data-testid="group-results"
    >
      {/* The section's heading (41f, axe heading-order): the cards are h3s. */}
      <h2 className="font-mono text-[0.65rem] uppercase tracking-widest text-muted-foreground">
        Groups
      </h2>
      <GroupList
        groups={matchedGroups.map((group) => ({
          slug: group.slug,
          date: group.date,
          name: group.name,
          kind: group.kind,
          // The *deduped* membership count, where `/groups` prints the raw
          // item count. They differ only for a plan that lists one recipe
          // twice, and this is the number the `group:` filter would return.
          itemCount: group.recipes.length,
          /*
           * Zero, not the real count: `recipes` on the corpus is already the
           * *transitive* membership (23c), so a nested group's recipes are in
           * that number and counting the sub-groups again would count them
           * twice. What this card promises is what the `group:` filter would
           * return, which is recipes.
           */
          groupCount: 0,
          image: group.image,
        }))}
        /*
         * A picture on a client-rendered card (22h). Two facts make it work,
         * and both are worth stating because neither is local:
         *
         * The URL resolves because the *server* has already produced this
         * variant — `PureStaticImage` only rebuilds a `/image/<src>/…-w<n>q75
         * .webp` path (`next/image` maps a 400-wide image to its 640 and 828
         * device sizes) that `GroupImage` wrote when a server-rendered card at
         * `standardRecipeImageProps` rendered the same group. That is exactly
         * the assumption the recipe search cards have always made
         * (`SearchList`), at the same 400×600.
         *
         * The member fallback the server card has comes precomputed (30c): the
         * corpus's `thumbnail` is the same walk `GroupThumbnail` runs, resolved
         * when `/search/groups` is built, so the precedence matches — own image,
         * else a member's (or a sub-group's) photo, else the placeholder. The
         * member's variant exists for the same reason: its recipe card, or the
         * group's server card, rendered it at the same 400×600.
         */
        renderThumbnail={(group) => {
          const borrowed = thumbnails.get(group.slug);
          const picture = group.image
            ? {
                uploadsDirectory: "uploads/group",
                slug: group.slug,
                image: group.image,
              }
            : borrowed;
          return picture ? (
            <PureRecipeImage
              uploadsDirectory={picture.uploadsDirectory}
              slug={picture.slug}
              image={picture.image}
              /* Decorative, as on the server card: the link names it. */
              alt=""
              width={400}
              height={600}
              className={recipeCardImageClassName}
              fallback={<GroupThumbnailPlaceholder />}
            />
          ) : (
            <GroupThumbnailPlaceholder />
          );
        }}
        // The free text, never the raw query — the same rule the recipe cards
        // follow, so `group:x` cannot go on to <mark> the word "x".
        highlightQuery={text}
        // Opening a result is a commit, exactly as it is for a recipe card.
        onSelect={() => recordSearch(query)}
      />
    </section>
  );
}

export default GroupResults;
