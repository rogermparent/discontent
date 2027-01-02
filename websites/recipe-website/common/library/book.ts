import buildRecipeIndexValue from "../controller/buildIndexValue";
import type { MassagedRecipeEntry } from "../controller/data/read";
import {
  drinkChoices,
  drinkRowKeys,
  drinkRows,
  partyDrinks,
  partyLinked,
  partyMades,
  roundDrinks,
  type DrinkMenuData,
} from "../controller/drinkMenuData";
import { isDrinkIn } from "../controller/drinksPage";
import {
  tagOptions,
  vocabularyOfRows,
  type TagOption,
} from "../controller/tagVocabulary";
import {
  currentReviewYear,
  reviewYears,
  yearPage,
  type YearGroupRow,
  type YearPageData,
} from "../controller/yearReview";
import type { CompareSide } from "../util/compareRecipes";
import { compareSide, compareTables } from "../util/compareSide";
import {
  recipesByProduce,
  seasonItems,
  type SeasonItem,
} from "../util/inSeason";
import type { RegionKey } from "../util/produceSeasons";
import { dayInZone } from "../util/timeZone";
import type { Library } from "./library";
import { findRecipe, foldLibrary, libraryDrinks, libraryGroups } from "./views";

/*
 * The pages that go through the whole book (72a): `/make`, `/in-season`,
 * `/compare`, `/year` and the drinks for a round or a party, worked out from
 * the library in the browser as `views.ts` does the others. Apart from those,
 * which every page drawn from the library loads.
 */

const corpora = new WeakMap<Library, MassagedRecipeEntry[]>();

/** Every recipe as the index has it, newest first, without its tools. */
export function libraryCorpus(library: Library): MassagedRecipeEntry[] {
  let corpus = corpora.get(library);
  if (!corpus) {
    corpus = foldLibrary(library).recipes.map(({ slug, date }) => ({
      ...buildRecipeIndexValue(library.recipes[slug]),
      slug,
      date,
    }));
    corpora.set(library, corpus);
  }
  return corpus;
}

/** `/make`'s tags (`readTagOptions`). */
export function libraryTagOptions(library: Library): TagOption[] {
  const { recipeRows, groupRows } = foldLibrary(library);
  return tagOptions(
    vocabularyOfRows({ recipeRows, groupRows, tree: library.tree }),
    library.tree,
  );
}

/** `/in-season` (`readInSeason`). */
export const libraryInSeason = (
  library: Library,
  region: RegionKey,
): SeasonItem[] =>
  seasonItems(
    region,
    recipesByProduce(libraryCorpus(library), isDrinkIn(library.tree)),
  );

/** `/compare`'s recipes (`readCompareSides`), by the slug asked for. */
export function libraryCompareSides(
  library: Library,
  slugs: readonly string[],
): Record<string, CompareSide | null> {
  if (slugs.length === 0) return {};
  const tables = compareTables(library.grams, library.nutrition);
  return Object.fromEntries(
    slugs.map((asked) => {
      const found = findRecipe(library, asked);
      return [
        asked,
        found ? compareSide(found.slug, found.recipe, tables) : null,
      ];
    }),
  );
}

const yearRows = (library: Library): YearGroupRow[] =>
  libraryGroups(library).map(({ slug, date, name, kind, itemCount }) => {
    const { tags } = library.groups[slug];
    return { slug, date, name, kind, itemCount, ...(tags ? { tags } : {}) };
  });

/** `/year/<year>` (`readYearReview`); null for a year with nothing. */
export const libraryYear = (
  library: Library,
  year: number,
  now: number,
  timeZone?: string,
): YearPageData | null =>
  yearPage(year, {
    recipes: libraryCorpus(library),
    groups: yearRows(library),
    tree: library.tree,
    timeZone,
    now,
  });

/** The year `/year` opens (`readCurrentReviewYear`). */
export function libraryCurrentYear(
  library: Library,
  now: number,
  timeZone?: string,
): number | undefined {
  const today = dayInZone(now, timeZone);
  return currentReviewYear(
    reviewYears(
      foldLibrary(library).recipes,
      libraryGroups(library),
      today,
      timeZone,
    ),
    today,
  );
}

function rowsOfDrinks(library: Library) {
  const { recipeRows } = foldLibrary(library);
  return drinkRows(
    library.tree,
    drinkRowKeys(library.tree).map((key) =>
      Object.hasOwn(recipeRows, key) ? recipeRows[key] : undefined,
    ),
  );
}

const finder = (library: Library) => (slug: string) =>
  Object.hasOwn(library.recipes, slug) ? library.recipes[slug] : undefined;

/** The drinks to pick from (`readDrinkMenu`'s). */
export const libraryDrinkChoices = (
  library: Library,
): DrinkMenuData["drinks"] =>
  drinkChoices(
    rowsOfDrinks(library),
    libraryDrinks(library).meta,
    finder(library),
  );

/** `/drinks/round` (`readDrinkRound`). */
export const libraryDrinkRound = (library: Library) =>
  roundDrinks(rowsOfDrinks(library), finder(library));

/** `/drinks/party` (`readDrinkParty`). */
export function libraryDrinkParty(library: Library) {
  const find = finder(library);
  const drinks = partyDrinks(rowsOfDrinks(library), find);
  return { drinks, made: partyMades(partyLinked(drinks), find) };
}
