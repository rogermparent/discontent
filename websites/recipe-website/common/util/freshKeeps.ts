/**
 * What to use first of what's on hand: how long fresh food and an opened
 * bottle usually keep, and which of it has been there longest against that.
 *
 * A short written table, as `keepTimes.ts` is for made food, under the same
 * rule: **every number was read on the page it names, on the day it names**.
 * What no page opened gave a time for (simple syrup, fresh mint) has no row
 * and is never listed.
 *
 * The words are "use first" and "here longer than usual", never that food has
 * gone off or is safe: a day on a list can't know. Raw meat and fish past
 * their days are never offered a recipe.
 *
 * Pure, and safe in the browser.
 */
import { daysBetween, parseDayKey } from "./holidays";
import { inventoryKey } from "./inventoryText";
import {
  KEEP_SOURCES,
  keepSpanText,
  keepUntil,
  type KeepSource,
  type KeepSpan,
} from "./keepTimes";
import { canonicalItem, matcherOf } from "./matchers";

export const FRESH_SOURCES = {
  chart: KEEP_SOURCES.chart,
  colorado: KEEP_SOURCES.colorado,
  clemson: {
    who: "Clemson Extension",
    title:
      "Food Storage: Refrigerator (HGIC 3522), Clemson Cooperative Extension",
    url: "https://hgic.clemson.edu/factsheet/food-storage-refrigerator/",
    read: "2026-12-25",
  },
  testKitchen: {
    who: "America's Test Kitchen",
    title: "What's the shelf life of dry vermouth?, America's Test Kitchen",
    url: "https://www.americastestkitchen.com/how_tos/11226-whats-the-shelf-life-of-dry-vermouth",
    read: "2026-12-25",
  },
} as const satisfies Record<string, KeepSource>;

export interface FreshRow {
  /** The end of an item's name, in the singular or the plural. */
  names: RegExp;
  span: KeepSpan;
  source: keyof typeof FRESH_SOURCES;
}

const day = (max: number, min?: number): KeepSpan => ({
  ...(min === undefined ? {} : { min }),
  max,
  unit: "day",
});
const week = (max: number, min?: number): KeepSpan => ({
  ...(min === undefined ? {} : { min }),
  max,
  unit: "week",
});

/** `words` as the last words of a name: "baby spinach", never "spinach dip". */
const ending = (words: string) => new RegExp(`(?:^|\\s)(?:${words})$`);

/** The first row that fits is the item's. In the fridge, all of it. */
export const FRESH_TABLE: readonly FreshRow[] = [
  /* Raw meat and fish: the chart FoodSafety.gov gives. */
  {
    names: ending(
      "(?:ground|minced) (?:beef|chicken|turkey|pork|lamb|veal|meat)|(?:hot |sweet )?italian sausages?|breakfast sausages?|raw sausages?",
    ),
    span: day(2, 1),
    source: "chart",
  },
  {
    names: ending(
      "chickens?|chicken (?:breasts?|thighs?|legs?|wings?|drumsticks?|tenders?|pieces)|turkey (?:breasts?|thighs?|legs?)",
    ),
    span: day(2, 1),
    source: "chart",
  },
  {
    names: ending("salmon|salmon fillets?|catfish|mackerel"),
    span: day(3, 1),
    source: "chart",
  },
  { names: ending("shrimps?|prawns?"), span: day(5, 3), source: "chart" },
  {
    names: ending(
      "steaks?|(?:pork|lamb) chops?|(?:beef|pork|lamb|chuck|rump) roasts?|pork (?:shoulder|loin|tenderloin)",
    ),
    span: day(5, 3),
    source: "chart",
  },
  { names: ending("bacon"), span: week(1), source: "chart" },
  /* Vegetables and herbs. */
  {
    names: ending("corn on the cob|ears? of corn"),
    span: day(2, 1),
    source: "clemson",
  },
  { names: ending("asparagus"), span: day(3, 2), source: "clemson" },
  {
    names: ending(
      "broccoli|zucchinis?|(?:summer|yellow) squash|green onions?|scallions?|(?:snap|snow) peas",
    ),
    span: day(5, 3),
    source: "clemson",
  },
  { names: ending("mushrooms?"), span: day(7, 2), source: "clemson" },
  {
    names: ending(
      "lettuce|romaine|salad greens|mixed greens|spring mix|celery|cauliflower|(?:red |green |napa |savoy )?cabbage|green beans?|(?:bell|red|green|yellow|orange|poblano|sweet) peppers?|jalape[nñ]os?|(?:serrano|thai|fresno) (?:chil(?:i|e)s?|chilies|peppers?)|serranos?|tomatoes|tomato",
    ),
    span: week(1),
    source: "clemson",
  },
  {
    names: ending("spinach|kale|collards?|collard greens|mustard greens|chard"),
    span: week(2, 1),
    source: "clemson",
  },
  { names: ending("cucumbers?"), span: week(2, 1), source: "colorado" },
  {
    names: ending("carrots?|beets?|radish(?:es)?"),
    span: week(2),
    source: "clemson",
  },
  { names: ending("cilantro|parsley"), span: week(3, 2), source: "clemson" },
  /* Fruit. */
  {
    names: ending(
      "(?:straw|blue|rasp|black)berr(?:y|ies)|(?:mixed |fresh )?berries|(?:fresh |sweet |sour )?cherries|pineapples?",
    ),
    span: day(3, 2),
    source: "clemson",
  },
  { names: ending("bananas?"), span: day(3), source: "clemson" },
  {
    names: ending(
      "peach(?:es)?|nectarines?|pears?|plums?|apricots?|grapes|avocados?|kiwis?",
    ),
    span: day(5, 3),
    source: "clemson",
  },
  {
    names: ending("cantaloupes?|honeydews?|melons?|watermelons?"),
    span: week(1),
    source: "clemson",
  },
  {
    names: ending("lemons?|limes?|oranges?|grapefruits?"),
    span: week(2),
    source: "clemson",
  },
  {
    names: ending("apples?"),
    span: { max: 1, unit: "month" },
    source: "clemson",
  },
  /* Dairy and tofu. */
  { names: ending("buttermilk"), span: week(2, 1), source: "clemson" },
  { names: ending("milk"), span: day(7, 5), source: "clemson" },
  { names: ending("sour cream"), span: week(4), source: "clemson" },
  { names: ending("cream cheese"), span: week(2), source: "colorado" },
  {
    names: ending("(?:cottage cheese|ricotta)"),
    span: day(7, 5),
    source: "colorado",
  },
  { names: ending("cream"), span: day(10), source: "clemson" },
  { names: ending("tofu"), span: week(1), source: "colorado" },
  /* The home bar, once opened. */
  {
    names: ending("vermouth"),
    span: { max: 2, unit: "month" },
    source: "testKitchen",
  },
];

/**
 * Kept another way than fresh, or another food by the same last word:
 * "canned tomatoes", "coconut milk", "ice cream", "black pepper".
 */
const NOT_FRESH =
  /\b(?:cann?ed|can|jarred|jar|frozen|dried|dry(?! vermouth)|dehydrated|sun-dried|powdered|powder|pickled|preserved|candied|brandied|maraschino|luxardo|smoked|cured|cooked|rotisserie|roasted|condensed|evaporated|malted|shelf-stable|uht|coconut|almond|oat|soy|rice|cashew|hemp|ice|irish|shaving|crushed|whole peeled|pasta|jicama|water chestnuts?)\b/;

/** An item's row, or `undefined`: a pattern, a jar, or nothing we read. */
export function freshRow(item: string): FreshRow | undefined {
  if (matcherOf(item)) return undefined;
  const name = item
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/,.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!name || NOT_FRESH.test(name)) return undefined;
  return FRESH_TABLE.find(({ names }) => names.test(name));
}

/** The key an item's day is kept under: two spellings of one share it. */
export function shelfKey(item: string): string {
  return inventoryKey(canonicalItem(item));
}

export interface UseFirstItem {
  item: string;
  /** The day it was put on the list, `YYYY-MM-DD`. */
  since: string;
  /** Whole days it has been there. */
  days: number;
  /** Days left of the longest its page gives; negative when over. */
  left: number;
  span: KeepSpan;
  source: KeepSource;
}

export interface UseFirstList {
  /** To cook with now, the least time left first. */
  first: UseFirstItem[];
  /** Here longer than its page gives: to look at, never offered a recipe. */
  over: UseFirstItem[];
}

/**
 * What of `items` to use first: past half its time, or with two days left.
 * An item with no day (put on before days were kept) or no row isn't there.
 */
export function firstToUse(
  items: readonly string[],
  since: Readonly<Record<string, string>>,
  today: string,
): UseFirstList {
  const out: UseFirstList = { first: [], over: [] };
  const now = parseDayKey(today);
  for (const item of items) {
    const key = shelfKey(item);
    const from = Object.hasOwn(since, key) ? since[key] : undefined;
    const row = from && freshRow(item);
    if (!from || !row) continue;
    const days = daysBetween(parseDayKey(from), now);
    const left = daysBetween(now, parseDayKey(keepUntil(from, row.span)));
    if (days < 1 || (days < left && left > 2)) continue;
    (left < 0 ? out.over : out.first).push({
      item,
      since: from,
      days,
      left,
      span: row.span,
      source: FRESH_SOURCES[row.source],
    });
  }
  const soonest = (a: UseFirstItem, b: UseFirstItem) =>
    a.left - b.left || a.item.localeCompare(b.item);
  out.first.sort(soonest);
  out.over.sort(soonest);
  return out;
}

/** "1 day", "9 days", "5 weeks". */
export function daysHereText(days: number): string {
  if (days < 21) return `${days} day${days === 1 ? "" : "s"}`;
  return `${Math.floor(days / 7)} weeks`;
}

/** "Clemson Extension says 1 to 2 weeks." */
export function freshSaysText({ source, span }: UseFirstItem): string {
  return `${source.who} says ${keepSpanText(span)}.`;
}
