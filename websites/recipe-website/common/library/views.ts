import { byTermAggregate } from "@discontent/cms/taxonomies/aggregates";
import type {
  AggregateConfig,
  AggregateEntry,
} from "@discontent/cms/aggregates/types";
import type { TaxonomyByTerm } from "@discontent/cms/taxonomies/types";
import {
  groupsByGroup,
  groupsByRecipe,
  type AppearsInEntry,
} from "../controller/groupAggregateConfigs";
import buildGroupIndexValue from "../controller/buildGroupIndexValue";
import { drinksPageData, type DrinksPageData } from "../controller/drinksPage";
import {
  projectGroupListEntry,
  type GroupListEntry,
} from "../controller/groupPaginationConfig";
import { groupTagTaxonomy } from "../controller/groupTagTaxonomy";
import {
  holidayAliasTarget,
  holidayChildren,
  holidayEntries,
  holidayMenuData,
  type HolidayEntry,
  type HolidayMenuData,
} from "../controller/holidaysPage";
import type { RecipeListEntry } from "../controller/paginationConfigs";
import { recipeTagTaxonomy } from "../controller/recipeTagTaxonomy";
import { tagBoardData, type TagBoardData } from "../controller/tagBoardPage";
import {
  aliasTarget,
  tagOptions,
  termPageData,
  vocabularyOfRows,
  type TermPageData,
} from "../controller/tagVocabulary";
import type {
  GroupEntryKey,
  GroupEntryValue,
  RecipeEntryKey,
  RecipeEntryValue,
} from "../controller/types";
import {
  carriersFromRows,
  facetTermsFromOptions,
  facetTermsFromTree,
  type FacetTerm,
} from "../util/facets";
import { buildPlanPage } from "../util/planPageBuild";
import type { PlanPageData } from "../util/planPage";
import { indexTimes } from "../util/readChoices";
import type { Library } from "./library";

/*
 * What each page shows, worked out from the library in the browser (72a) with
 * the rules the server's pages use: the engine's folds over the same index
 * values, then the pages' own pure halves (`termPageData`, `tagBoardData`,
 * `holidayMenuData`, `drinksPageData`, `buildPlanPage`). Nothing here fetches.
 */

const own = <T>(map: Record<string, T>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;

/** An aggregate folded over entries oldest first, as the engine walks them. */
function fold<TValue, TKey extends RecipeEntryKey | GroupEntryKey, TAcc, TOut>(
  config: AggregateConfig<TValue, TKey, TAcc, TOut>,
  entries: readonly AggregateEntry<TValue, TKey>[],
): TOut {
  let acc = config.initial();
  for (const entry of entries) acc = config.fold(acc, entry);
  return config.finalize ? config.finalize(acc) : (acc as unknown as TOut);
}

/** Entries by `[date, slug]`, oldest first: the index's own order. */
function byDate<TValue>(
  entries: AggregateEntry<TValue, [number, string]>[],
): AggregateEntry<TValue, [number, string]>[] {
  return entries.sort(
    (a, b) => a.key[0] - b.key[0] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** What the views share, worked out once a library. */
interface Folded {
  recipes: RecipeListEntry[];
  groups: GroupListEntry[];
  recipeRows: TaxonomyByTerm<RecipeListEntry>;
  groupRows: TaxonomyByTerm<GroupListEntry>;
  recipeIn: Record<string, AppearsInEntry[]>;
  groupIn: Record<string, AppearsInEntry[]>;
  formerRecipes: Map<string, string>;
  formerGroups: Map<string, string>;
}

const folded = new WeakMap<Library, Folded>();

function formerSlugs(
  items: Record<string, { formerSlugs?: string[] }>,
): Map<string, string> {
  const former = new Map<string, string>();
  for (const [slug, item] of Object.entries(items)) {
    for (const old of item.formerSlugs ?? []) former.set(old, slug);
  }
  return former;
}

export function foldLibrary(library: Library): Folded {
  const had = folded.get(library);
  if (had) return had;
  const recipeEntries = byDate<RecipeEntryValue>(
    Object.entries(library.recipes).map(([slug, recipe]) => {
      const times = indexTimes(recipe);
      return {
        id: slug,
        key: [recipe.date, slug],
        value: {
          name: recipe.name,
          image: recipe.image,
          tags: recipe.tags?.length ? recipe.tags : undefined,
          prepTime: times.prepTime || undefined,
          cookTime: times.cookTime || undefined,
          totalTime: times.totalTime || undefined,
        },
      };
    }),
  );
  const groupEntries = byDate<GroupEntryValue>(
    Object.entries(library.groups).map(([slug, group]) => ({
      id: slug,
      key: [group.date, slug],
      value: buildGroupIndexValue(group),
    })),
  );
  const made: Folded = {
    recipes: recipeEntries.map((entry) => recipeTagTaxonomy.project!(entry)),
    groups: groupEntries.map((entry) => projectGroupListEntry(entry)),
    recipeRows: fold(byTermAggregate(recipeTagTaxonomy), recipeEntries),
    groupRows: fold(byTermAggregate(groupTagTaxonomy), groupEntries),
    recipeIn: fold(groupsByRecipe, groupEntries),
    groupIn: fold(groupsByGroup, groupEntries),
    formerRecipes: formerSlugs(library.recipes),
    formerGroups: formerSlugs(library.groups),
  };
  made.recipes.reverse();
  made.groups.reverse();
  folded.set(library, made);
  return made;
}

/** Every recipe as a card shows it, newest first. */
export const libraryRecipes = (library: Library): RecipeListEntry[] =>
  foldLibrary(library).recipes;

/** Every plan as a card shows it, newest first. */
export const libraryGroups = (library: Library): GroupListEntry[] =>
  foldLibrary(library).groups;

/** A recipe or plan by its slug, or one it was renamed away from. */
export function findRecipe(library: Library, slug: string) {
  const at = own(library.recipes, slug)
    ? slug
    : foldLibrary(library).formerRecipes.get(slug);
  const recipe = at === undefined ? undefined : own(library.recipes, at);
  return recipe && at !== undefined ? { slug: at, recipe } : undefined;
}

export function findGroup(library: Library, slug: string) {
  const at = own(library.groups, slug)
    ? slug
    : foldLibrary(library).formerGroups.get(slug);
  const group = at === undefined ? undefined : own(library.groups, at);
  return group && at !== undefined ? { slug: at, group } : undefined;
}

/** The plans a recipe, or a plan, is in. */
export const recipeAppearsIn = (library: Library, slug: string) =>
  own(foldLibrary(library).recipeIn, slug) ?? [];
export const groupAppearsIn = (library: Library, slug: string) =>
  own(foldLibrary(library).groupIn, slug) ?? [];

/** A plan's page (`readPlanPage`). */
export function libraryPlan(
  library: Library,
  slug: string,
): Promise<PlanPageData> | undefined {
  const group = own(library.groups, slug);
  if (!group) return undefined;
  const recipe = (id: string) => own(library.recipes, id) ?? null;
  const plan = (id: string) => own(library.groups, id) ?? null;
  const items = (group.items ?? []).map((item) =>
    item.group !== undefined
      ? { item, recipe: null, group: plan(item.group) }
      : { item, recipe: recipe(item.recipe), group: null },
  );
  return buildPlanPage(group, slug, items, {
    recipe,
    group: plan,
    tree: () => library.tree,
    banks: () => ({ grams: library.grams, nutrition: library.nutrition }),
  });
}

/** Every term as the facet model wants it (records only, as a term page). */
export const libraryFacetTerms = (library: Library): FacetTerm[] =>
  facetTermsFromTree(library.tree);

/** A term's page (`resolveTermPage`), or the term an alias names. */
export function libraryTerm(
  library: Library,
  slug: string,
): { term: TermPageData } | { alias: string } | undefined {
  const { recipeRows, groupRows } = foldLibrary(library);
  const node = own(library.tree, slug);
  const term = termPageData({
    slug,
    tree: library.tree,
    record: node
      ? { ...own(library.terms, slug), label: node.label }
      : undefined,
    recipeRows: (key) => own(recipeRows, key),
    groupRows: (key) => own(groupRows, key),
  });
  if (term) return { term };
  const alias = aliasTarget(library.tree, slug);
  return alias ? { alias } : undefined;
}

/** `/tags` (`readTagBoardPage`). */
export function libraryTagBoard(library: Library): TagBoardData {
  const { recipeRows, groupRows } = foldLibrary(library);
  const vocabulary = vocabularyOfRows({
    recipeRows,
    groupRows,
    tree: library.tree,
  });
  return tagBoardData({
    terms: facetTermsFromOptions(tagOptions(vocabulary, library.tree)),
    recipes: carriersFromRows(recipeRows),
    groups: carriersFromRows(groupRows),
  });
}

/** `/holidays` (`readHolidayAlmanac`). */
export function libraryAlmanac(library: Library): HolidayEntry[] | null {
  const { recipeRows } = foldLibrary(library);
  return holidayEntries({
    tree: library.tree,
    records: (slug) => own(library.terms, slug),
    recipeRows: (key) => own(recipeRows, key),
  });
}

/** `/holidays/<slug>` (`readHolidayMenu`), or the holiday an alias names. */
export function libraryHoliday(
  library: Library,
  slug: string,
): { menu: HolidayMenuData } | { alias: string } | undefined {
  if (!holidayChildren(library.tree).includes(slug)) {
    const alias = holidayAliasTarget(library.tree, slug);
    return alias ? { alias: alias.slug } : undefined;
  }
  const { recipeRows } = foldLibrary(library);
  const menu = holidayMenuData({
    slug,
    tree: library.tree,
    record: own(library.terms, slug),
    recipeRows: (key) => own(recipeRows, key),
  });
  return menu ? { menu } : undefined;
}

/** `/drinks` (`readDrinksPage`). */
export function libraryDrinks(library: Library): DrinksPageData {
  const { recipeRows } = foldLibrary(library);
  return drinksPageData({
    tree: library.tree,
    recipeRows: (key) => own(recipeRows, key),
  });
}

/** What a feature shows, with what it names read now. */
export interface LibraryFeatureView {
  slug: string;
  href: string;
  name: string;
  note?: string;
  recipe?: RecipeListEntry;
}

/** `/featured-recipes`, newest first; one whose target is gone is left out. */
export function libraryFeatures(library: Library): LibraryFeatureView[] {
  const recipes = new Map(
    libraryRecipes(library).map((recipe) => [recipe.slug, recipe]),
  );
  return [...library.features]
    .sort((a, b) => b.date - a.date || (a.slug < b.slug ? 1 : -1))
    .flatMap(({ slug, recipe, group, term, note }): LibraryFeatureView[] => {
      const noted = note ? { note } : {};
      if (term) {
        const label = own(library.tree, term)?.label ?? term;
        return [{ slug, href: `/tags/${term}`, name: label, ...noted }];
      }
      if (group) {
        const found = findGroup(library, group);
        if (!found) return [];
        const href = `/group/${found.slug}`;
        return [{ slug, href, name: found.group.name, ...noted }];
      }
      const found = recipe ? findRecipe(library, recipe) : undefined;
      const entry = found && recipes.get(found.slug);
      if (!entry) return [];
      const href = `/recipe/${entry.slug}`;
      return [{ slug, href, name: entry.name, recipe: entry, ...noted }];
    });
}
