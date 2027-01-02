import type { TermTree } from "@discontent/cms/taxonomies/tree";
import {
  daysBetween,
  nextOccurrence,
  type CalendarDay,
} from "../util/holidays";
import { dayInZone } from "../util/timeZone";
import { DRINK_ROOT, DRINK_STYLE_SLUGS, SPIRIT_ROOT } from "./drinksPage";
import { holidayChildren, holidayRule } from "./holidaysPage";
import { explicitShape, planOccurrenceYear } from "./homepagePlans";
import { tagSlug } from "./tagSlug";
import { subtreeKeys } from "./tagVocabulary";
import type { GroupKind } from "./types";

/**
 * `/year/<year>`, a look back at one year of the book, the pure half: every
 * recipe and plan row in, what the page prints out. `data/readYearReview.ts`
 * reads; the `drinksPage.ts` split, for the same reasons.
 *
 * **What it can say.** Only what was collected and planned. Nothing here is a
 * record of cooking, and the page says so in words.
 *
 * **Which month a recipe is in** is its `date`'s, the day it was added unless
 * someone typed another, on the calendar of `timeZone`: the owner's
 * (Settings › Site details), the server's own when not given. A date that is a day's start in UTC names a day rather than a
 * moment (`explicitShape`), so it is read in UTC.
 */

export const CUISINE_ROOT = "cuisine";
/** Sites listed by name; the rest are one line. */
export const YEAR_SOURCE_LIMIT = 10;
/** Photos a month shows; the rest are a count. */
export const YEAR_MONTH_PHOTOS = 6;
/** Drink names listed as new; the rest are a count. */
export const YEAR_NEW_DRINK_LIMIT = 12;
/** Plans outside a holiday listed by name; the rest are a count. */
export const YEAR_OTHER_PLAN_LIMIT = 6;

/** A recipe row, as little of the index entry as the page reads. */
export interface YearRecipeRow {
  slug: string;
  name: string;
  date: number;
  image?: string;
  tags?: readonly string[];
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
  sourceName?: string;
  sourceHost?: string;
}

/** A plan or collection row. */
export interface YearGroupRow {
  slug: string;
  name: string;
  date: number;
  kind: GroupKind;
  tags?: readonly string[];
  itemCount: number;
}

export interface YearRecipe {
  slug: string;
  name: string;
  image?: string;
}

export interface YearMonth {
  /** 0 for January. */
  month: number;
  count: number;
  /** Up to `YEAR_MONTH_PHOTOS`, spread over the month, oldest first. */
  photos: YearRecipe[];
  /** Recipes of the month with a photo that are not in `photos`. */
  morePhotos: number;
}

export interface YearSource {
  host: string;
  name: string;
  count: number;
}

/** A term under which the book had no recipe before this year. */
export interface YearNewTerm {
  slug: string;
  label: string;
  /** Recipes added under it this year. */
  count: number;
  /** The first of them. */
  first: YearRecipe;
  /** The first of them with a photo. */
  photo?: YearRecipe;
}

export interface YearPlan {
  slug: string;
  name: string;
  itemCount: number;
}

export interface YearHoliday {
  slug: string;
  label: string;
  /** Set when the plans are for next year's holiday, made this year. */
  forYear?: number;
  plans: YearPlan[];
}

export interface YearTimedRecipe extends YearRecipe {
  minutes: number;
}

export interface YearReview {
  year: number;
  recipes: number;
  dishes: number;
  drinks: number;
  /** All twelve, January first; empty months have a count of 0. */
  months: YearMonth[];
  /** The `YEAR_SOURCE_LIMIT` sites most recipes came from. */
  sources: YearSource[];
  /** How many sites there were in all. */
  sourceCount: number;
  /** Recipes from the sites not listed. */
  otherSources: number;
  /** Recipes with no source page. */
  unsourced: number;
  newCuisines: YearNewTerm[];
  newDrinks: YearNewTerm[];
  /** New drink names not listed. */
  moreNewDrinks: number;
  /** This year's drinks by spirit or base, most first. */
  spirits: Array<{ slug: string; label: string; count: number }>;
  holidays: YearHoliday[];
  /** Distinct plans for a holiday. */
  holidayPlans: number;
  /** Other meal plans, newest first. */
  otherPlans: YearPlan[];
  moreOtherPlans: number;
  /** Dishes only: most drinks take five minutes. */
  longest?: YearTimedRecipe;
  quickest?: YearTimedRecipe;
}

/** The calendar day of a stored date (see the module's note on months). */
export function yearDay(date: number, timeZone?: string): CalendarDay {
  return dayInZone(date, explicitShape(date) ? "UTC" : timeZone);
}

/** The holidays a plan serves in `year`, or was made in `year` for the next. */
function planYears(
  group: YearGroupRow,
  rule: string | undefined,
  year: number,
  timeZone?: string,
): number | undefined {
  const made = yearDay(group.date, timeZone).year;
  if (!rule) return made === year ? year : undefined;
  const serves = planOccurrenceYear(group.date, rule);
  if (serves === year) return year;
  return serves === year + 1 && made === year ? serves : undefined;
}

/**
 * Every year with a recipe or a plan in it, newest first, up to `today`'s: a
 * plan made for next year is no look back at it.
 */
export function reviewYears(
  recipes: readonly Pick<YearRecipeRow, "date">[],
  groups: readonly Pick<YearGroupRow, "date">[],
  today: Pick<CalendarDay, "year">,
  timeZone?: string,
): number[] {
  const years = new Set(
    [...recipes, ...groups].map((row) => yearDay(row.date, timeZone).year),
  );
  return [...years]
    .filter((year) => year >= 1000 && year <= today.year)
    .sort((a, b) => b - a);
}

/**
 * The year `/year` opens: the one just over all through January, else this
 * one; the nearest earlier year when that has nothing in it, else the newest.
 */
export function currentReviewYear(
  years: readonly number[],
  today: CalendarDay,
): number | undefined {
  const wanted = today.month === 1 ? today.year - 1 : today.year;
  return years.find((year) => year <= wanted) ?? years[0];
}

/** `count` items spread evenly over `list`, first and last included. */
function spread<T>(list: readonly T[], count: number): T[] {
  if (list.length <= count) return [...list];
  if (count < 2) return list.slice(0, count);
  return Array.from(
    { length: count },
    (_, index) => list[Math.round((index * (list.length - 1)) / (count - 1))],
  );
}

const byDate = <T extends { date: number; slug: string }>(a: T, b: T) =>
  a.date - b.date || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

const byCountThenLabel = (
  a: { count: number; label: string },
  b: { count: number; label: string },
) => b.count - a.count || a.label.localeCompare(b.label);

function recipeOf({ slug, name, image }: YearRecipeRow): YearRecipe {
  return { slug, name, ...(image ? { image } : {}) };
}

/** A recipe's whole time, as its card gives it (`cardTime`). */
function minutesOf(recipe: YearRecipeRow): number {
  return recipe.totalTime || (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0);
}

export function yearReview({
  year,
  recipes,
  groups,
  tree,
  timeZone,
}: {
  year: number;
  /** Every recipe, not only the year's: "new" needs the years before. */
  recipes: readonly YearRecipeRow[];
  groups: readonly YearGroupRow[];
  tree: TermTree | null | undefined;
  timeZone?: string;
}): YearReview {
  const labelOf = (slug: string) => tree?.[slug]?.label ?? slug;
  const keysOf = new Map<string, Set<string>>();
  /* Under a term: tagged with it, an alias of it, or anything below it. */
  const under = (row: { tags?: readonly string[] }, term: string) => {
    let keys = keysOf.get(term);
    if (!keys) {
      keys = new Set(subtreeKeys(tree, term));
      keysOf.set(term, keys);
    }
    return (row.tags ?? []).some((tag) => keys.has(tagSlug(tag)));
  };

  const all = [...recipes].sort(byDate);
  const monthOf = new Map<YearRecipeRow, number>();
  const before: YearRecipeRow[] = [];
  const added: YearRecipeRow[] = [];
  for (const recipe of all) {
    const day = yearDay(recipe.date, timeZone);
    if (day.year < year) before.push(recipe);
    if (day.year !== year) continue;
    added.push(recipe);
    monthOf.set(recipe, day.month - 1);
  }
  const drinks = added.filter((recipe) => under(recipe, DRINK_ROOT));
  const isDrink = new Set(drinks);
  const dishes = added.filter((recipe) => !isDrink.has(recipe));

  const months = Array.from({ length: 12 }, (_, month): YearMonth => {
    const rows = added.filter((recipe) => monthOf.get(recipe) === month);
    const pictured = rows.filter((recipe) => recipe.image);
    const photos = spread(pictured, YEAR_MONTH_PHOTOS);
    return {
      month,
      count: rows.length,
      photos: photos.map(recipeOf),
      morePhotos: pictured.length - photos.length,
    };
  });

  /* One row per site, under the name most of its recipes give it. */
  const sites = new Map<string, Map<string, number>>();
  for (const { sourceHost, sourceName } of added) {
    if (!sourceHost) continue;
    const names = sites.get(sourceHost) ?? new Map<string, number>();
    const name = sourceName ?? sourceHost;
    names.set(name, (names.get(name) ?? 0) + 1);
    sites.set(sourceHost, names);
  }
  const ranked = [...sites]
    .map(([host, names]): YearSource => {
      const counts = [...names].sort(
        ([a, m], [b, n]) => n - m || a.localeCompare(b),
      );
      return {
        host,
        name: counts[0][0],
        count: counts.reduce((sum, [, count]) => sum + count, 0),
      };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const sources = ranked.slice(0, YEAR_SOURCE_LIMIT);

  /*
   * The terms below `root` with a recipe this year and none before. One
   * under another new one is left out: "Thai" says it, "Isan" would say it
   * again.
   */
  const newTerms = (
    root: string,
    now: readonly YearRecipeRow[],
    earlier: readonly YearRecipeRow[],
    skip: ReadonlySet<string> = new Set(),
  ): YearNewTerm[] => {
    const found: YearNewTerm[] = [];
    const seen = new Set([root]);
    const walk = (term: string) => {
      for (const child of tree?.[term]?.children ?? []) {
        if (seen.has(child)) continue;
        seen.add(child);
        const rows = skip.has(child)
          ? []
          : now.filter((recipe) => under(recipe, child));
        if (
          rows.length > 0 &&
          !earlier.some((recipe) => under(recipe, child))
        ) {
          const photo = rows.find((recipe) => recipe.image);
          found.push({
            slug: child,
            label: labelOf(child),
            count: rows.length,
            first: recipeOf(rows[0]),
            ...(photo ? { photo: recipeOf(photo) } : {}),
          });
        } else {
          walk(child);
        }
      }
    };
    walk(root);
    return found.sort(byCountThenLabel);
  };
  const newDrinks = newTerms(
    DRINK_ROOT,
    drinks,
    before.filter((recipe) => under(recipe, DRINK_ROOT)),
    new Set(DRINK_STYLE_SLUGS),
  );
  const spirits = (tree?.[SPIRIT_ROOT]?.children ?? [])
    .map((slug) => ({
      slug,
      label: labelOf(slug),
      count: drinks.filter((drink) => under(drink, slug)).length,
    }))
    .filter((spirit) => spirit.count > 0)
    .sort(byCountThenLabel);

  const planOf = ({ slug, name, itemCount }: YearGroupRow): YearPlan => ({
    slug,
    name,
    itemCount,
  });
  const newestGroups = [...groups].sort((a, b) => byDate(b, a));
  const forHoliday = new Set<string>();
  const yearStart: CalendarDay = { year, month: 1, day: 1 };
  const holidays = holidayChildren(tree)
    .flatMap((slug) => {
      const rule = holidayRule(tree, slug);
      const filed = newestGroups.filter((group) => under(group, slug));
      return [year, year + 1].flatMap((serves) => {
        const plans = filed.filter(
          (group) => planYears(group, rule, year, timeZone) === serves,
        );
        if (plans.length === 0) return [];
        for (const plan of plans) forHoliday.add(plan.slug);
        const day = rule
          ? nextOccurrence(rule, { ...yearStart, year: serves })
          : undefined;
        return [
          {
            /* An undated holiday goes last. */
            at: day ? daysBetween(yearStart, day) : Infinity,
            holiday: {
              slug,
              label: labelOf(slug),
              ...(serves === year ? {} : { forYear: serves }),
              plans: plans.map(planOf),
            } satisfies YearHoliday,
          },
        ];
      });
    })
    .sort((a, b) => (a.at === b.at ? 0 : a.at - b.at))
    .map(({ holiday }) => holiday);
  const otherPlans = newestGroups.filter(
    (group) =>
      group.kind === "meal-plan" &&
      !holidayChildren(tree).some((slug) => under(group, slug)) &&
      yearDay(group.date, timeZone).year === year,
  );

  const timed = dishes
    .map((recipe) => ({ ...recipeOf(recipe), minutes: minutesOf(recipe) }))
    .filter((recipe) => recipe.minutes > 0)
    .sort((a, b) => a.minutes - b.minutes);

  return {
    year,
    recipes: added.length,
    dishes: dishes.length,
    drinks: drinks.length,
    months,
    sources,
    sourceCount: ranked.length,
    otherSources: ranked
      .slice(YEAR_SOURCE_LIMIT)
      .reduce((sum, source) => sum + source.count, 0),
    unsourced: added.filter((recipe) => !recipe.sourceHost).length,
    newCuisines: newTerms(CUISINE_ROOT, added, before),
    newDrinks: newDrinks.slice(0, YEAR_NEW_DRINK_LIMIT),
    moreNewDrinks: Math.max(0, newDrinks.length - YEAR_NEW_DRINK_LIMIT),
    spirits,
    holidays,
    holidayPlans: forHoliday.size,
    otherPlans: otherPlans.slice(0, YEAR_OTHER_PLAN_LIMIT).map(planOf),
    moreOtherPlans: Math.max(0, otherPlans.length - YEAR_OTHER_PLAN_LIMIT),
    ...(timed.length > 1
      ? { longest: timed[timed.length - 1], quickest: timed[0] }
      : {}),
  };
}

/** What `/year/<year>` shows: the year, and those either side with a page. */
export interface YearPageData {
  review: YearReview;
  earlier?: number;
  later?: number;
}

/** `/year/<year>` from every recipe and plan; null for a year with nothing. */
export function yearPage(
  year: number,
  {
    now,
    ...book
  }: Omit<Parameters<typeof yearReview>[0], "year"> & {
    /** This moment (ms): a year yet to come has no page. */
    now: number;
  },
): YearPageData | null {
  const years = reviewYears(
    book.recipes,
    book.groups,
    dayInZone(now, book.timeZone),
    book.timeZone,
  );
  const at = years.indexOf(year);
  if (at < 0) return null;
  return {
    review: yearReview({ year, ...book }),
    ...(at + 1 < years.length ? { earlier: years[at + 1] } : {}),
    ...(at > 0 ? { later: years[at - 1] } : {}),
  };
}
