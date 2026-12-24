import { notFound } from "next/navigation";
import { getFeaturedRecipeBySlug } from "recipe-website-common/controller/data/readFeaturedRecipes";
import { readAllFeaturedRecipeIds } from "recipe-website-common/controller/data/readFeaturedRecipePages";
import { featuredRecipeContentConfig } from "recipe-website-common/controller/featuredRecipeContentConfig";
import { featuredRecipesByDate } from "recipe-website-common/controller/paginationConfigs";
import { groupItems } from "recipe-website-common/controller/data/readGroupItem";
import { getGroupBySlug } from "recipe-website-common/controller/data/readGroups";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { resolveGroupItems } from "recipe-website-common/controller/data/resolveGroupItems";
import { resolveTermPage } from "recipe-website-common/controller/data/readTermPage";
import {
  groupShareMetadata,
  recipeShareMetadata,
  termShareMetadata,
} from "recipe-website-common/controller/data/readShareMetadata";
import { tagTermReads } from "recipe-website-common/controller/data/readTagTerms";
import { facetTermsFromTree } from "recipe-website-common/util/facets";
import FeaturedRecipeDetailPage from "recipe-website-common/components/FeaturedRecipeDetailPage";
import { staticSlugParams } from "../../../../staticSlugParams";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let featuredRecipe;
  try {
    featuredRecipe = await getFeaturedRecipeBySlug({ slug });
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      notFound();
    }
    throw e;
  }
  /* A featured term (24c) — see the editor's twin for why it is checked first
   * and why a missing record degrades to the slug. */
  if (featuredRecipe.term) {
    const term = await resolveTermPage(featuredRecipe.term);
    /* A feature is a second address for what it features: the preview and the
     * address a search engine lists are the original's. */
    return term ? termShareMetadata(term) : { title: featuredRecipe.term };
  }
  /* A featured group (22g) — see the editor's twin for why this read is the
   * cached one and why a missing group degrades to the slug. */
  if (featuredRecipe.group) {
    const group = await groupItems.read(featuredRecipe.group);
    return group
      ? groupShareMetadata(featuredRecipe.group, group)
      : { title: featuredRecipe.group };
  }
  /*
   * A dangling reference has always been possible here — the recipe can be
   * deleted while the feature remains — so `null` was already the answer. The
   * cached read hands it back as a value instead of as a swallowed exception.
   */
  const recipe = featuredRecipe.recipe
    ? await recipeItems.read(featuredRecipe.recipe)
    : null;
  return recipe && featuredRecipe.recipe
    ? recipeShareMetadata(featuredRecipe.recipe, recipe)
    : { title: featuredRecipe.recipe || slug };
}

export default async function FeaturedRecipePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let featuredRecipe;
  try {
    featuredRecipe = await getFeaturedRecipeBySlug({ slug });
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      notFound();
    }
    throw e;
  }
  const {
    recipe: recipeSlug,
    group: groupSlug,
    term: termSlug,
    note,
  } = featuredRecipe;

  /* The same body as the editor's, minus the actions — see that file. */
  if (termSlug) {
    const [term, tree] = await Promise.all([
      resolveTermPage(termSlug),
      tagTermReads.tree.read(),
    ]);
    if (!term) notFound();
    return (
      <FeaturedRecipeDetailPage
        kind="term"
        term={term}
        terms={facetTermsFromTree(tree)}
        note={note}
      />
    );
  }

  if (groupSlug) {
    let group;
    try {
      group = await getGroupBySlug({ slug: groupSlug });
    } catch (e) {
      if (e instanceof Error && "code" in e && e.code === "ENOENT") {
        notFound();
      }
      throw e;
    }
    return (
      <FeaturedRecipeDetailPage
        kind="group"
        group={group}
        groupSlug={groupSlug}
        items={await resolveGroupItems(group)}
        note={note}
      />
    );
  }

  /*
   * The whole recipe record, rendered under the *featured recipe's* slug. This
   * is the surface that proves the item tag has to be keyed by item rather than
   * by path: this URL is a function of the feature's slug, and nothing the
   * recipe write knows could name it (§2, F19).
   */
  const recipe = recipeSlug ? await recipeItems.read(recipeSlug) : null;
  if (!recipe || !recipeSlug) notFound();

  return (
    <FeaturedRecipeDetailPage
      kind="recipe"
      recipe={recipe}
      recipeSlug={recipeSlug}
      note={note}
    />
  );
}

/*
 * A keys-only walk of the sorted keyspace, not a read of the content index
 * (F7) — see `recipe/[slug]`. Unblocked here by D2b, which gave featured
 * recipes a keyspace of their own.
 *
 * Never empty, for the reason `createPaginatedIndexRoute` and
 * `generateTagStaticParams` both document: `output: "export"` rejects a dynamic
 * route whose params come back empty — "Page … is missing
 * generateStaticParams()" is raised for an empty array, not just for a missing
 * function. A content directory with no featured recipes is an ordinary state
 * (a new site, and the `search-corpus` fixture), and without this the build
 * fails outright rather than emitting a site with no featured recipes in it.
 * §12.3 recorded this as a latent defect; it is reproducible, and this is the
 * fix. The placeholder names no feature, and the route `notFound()`s it exactly
 * as it would at runtime, so the export writes a 404 body there. A missing
 * index with features on disk fails the build instead (F30).
 */
export async function generateStaticParams() {
  return staticSlugParams(
    readAllFeaturedRecipeIds,
    featuredRecipeContentConfig,
    featuredRecipesByDate,
  );
}
