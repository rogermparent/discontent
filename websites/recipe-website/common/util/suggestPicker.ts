/**
 * Suggestions without a model (67b, Roger's b02 note: "a usable non ai
 * version that searches metadata and can work on export"): a week of
 * dinners, or a few dishes, picked from what the site already knows of each
 * recipe — its tags and the terms above them (course, main ingredient,
 * cuisine, speed & effort), its times, its name and its ingredient lines.
 * The static export's `/suggest` runs it in the browser over the search
 * documents it already keeps offline (`/search/all`, `/search/ingredients`,
 * `/search/terms`); nothing here reads a file or a model.
 *
 * - **What can be picked.** A week of dinners: a main, a soup, a pizza or a
 *   sandwich, a savory pie, an egg dish (59c), a salad with a main
 *   ingredient (beans, fish, chicken, …), or food the book gives no course
 *   at all. A few dishes: any food but a sauce, a brine or a syrup. Never a
 *   drink (its own `drink` tag, not the terms), never the same recipe twice.
 * - **Kinds** are the curator builder's four (`SUGGEST_KINDS`, 66b; one copy
 *   since 68s, `suggestCore.ts`), read by
 *   the planner's own reader (`readPlanKind`, 63f) and met by the planner's
 *   own test of a dish (`dishKinds`): a count ("fish twice") is a quota of
 *   different picks; "lots of greens" a weight. A quota that needs more
 *   picks than there are is left out, and said (66b's Db8).
 * - **Weeknight** is 45 minutes or less by the recipe's times (63b) — the
 *   total, else prep and cook — or a `quick` recipe with no times.
 * - **Wishes** are plain words, each a must or a nice-to-have. A wish is
 *   met by a tag (a term's label, slug or alias, singular or plural,
 *   resolved through the terms, or anything under it), the name, or an
 *   ingredient line, as a whole word — a line weaker than a tag or the name,
 *   and never as what is made from it ("fish sauce", "chicken stock", 62e).
 *   "no X" / "without X" leaves out what X meets.
 * - **Seeded.** One seed gives one set, so Shuffle is a new seed and a test
 *   pins a set. Each pick is the best by a seeded draw plus what it meets,
 *   with a nudge away from a main ingredient already picked.
 * - **Had lately** (72a): given the cook's recent dishes, it picks them only
 *   when too few others fit.
 *
 * Pure, and safe in the browser.
 */
import { buildTermLookup, type TermNode } from "../controller/tagExpansion";
import { fold } from "./fold";
import { dishKinds, readPlanKind, type PlanKindRead } from "./planKinds";
import {
  BUILD_WISHES_MAX,
  COUNT_BOUNDS,
  PEOPLE_BOUNDS,
  SUGGEST_KINDS,
  wishWords,
  type SuggestWish,
} from "./suggestCore";

export type { SuggestWish };

export type SuggestWhat = "week" | "dishes";

/**
 * How many, and for how many people: the builder's bounds (68s: one copy,
 * `suggestCore.ts`); people start at 2, where the curator starts from My
 * days.
 */
export const SUGGEST_BOUNDS = {
  week: COUNT_BOUNDS.week,
  dishes: COUNT_BOUNDS.dishes,
  people: { ...PEOPLE_BOUNDS, start: 2 },
} as const;

/** 63b: "weeknight" is 45 minutes or less, by the page's times. */
export const WEEKNIGHT_MINUTES = 45;

/** What the picker reads of a recipe: the search corpus's own fields. */
export interface SuggestRecipe {
  slug: string;
  name: string;
  tags?: readonly string[];
  /** Minutes. */
  totalTime?: number;
  prepTime?: number;
  cookTime?: number;
  /** The ingredient lines, flattened (`/search/ingredients`). */
  ingredients?: readonly string[];
}

export interface SuggestOptions {
  what: SuggestWhat;
  count: number;
  /** `SUGGEST_KINDS` phrases. */
  kinds: readonly string[];
  weeknight: boolean;
  wishes: readonly SuggestWish[];
  seed: number;
  /**
   * 72a: what was had lately, by slug, 1 (just cooked) fading toward 0:
   * picked again only when too few others fit. The signed-in cook's own;
   * the export passes none.
   */
  recent?: ReadonlyMap<string, number>;
  /**
   * Your usual week's dish nights, in order: each filled first from its own
   * recipes, when one is left. The editor's own; the export passes none.
   */
  nights?: readonly ReadonlySet<string>[];
  /**
   * R15: the foods on hand each recipe uses, by slug, and what each is worth
   * (1 goes off soon, less keeps). A food counts for one pick: the next is
   * worth what it uses that no pick did yet.
   */
  useUp?: ReadonlyMap<string, readonly { name: string; weight: number }[]>;
}

/** One picked recipe, and why. */
export interface SuggestPick {
  slug: string;
  name: string;
  minutes?: number;
  /** The quota kind this pick fills ("fish twice"): a swap keeps to it. */
  fills?: string;
  /** What it meets, short: "fish twice", "with chicken", "35 min". */
  why: string[];
  /** The usual night it is for (an index into `nights`). */
  night?: number;
}

export interface SuggestKindReport {
  kind: string;
  /** A quota's count; none for a weight. */
  needs?: number;
  /** Picks that are this kind. */
  met: number;
  /** A quota met, or a weight with at least one pick. */
  ok: boolean;
  /** It needs more picks than there are: left out. */
  over: boolean;
}

export interface SuggestWishReport {
  text: string;
  must: boolean;
  /** "no X": a leaving-out. */
  without: boolean;
  /** Recipes in the book that meet it (before the other wishes). */
  matches: number;
  /** Picks that meet it. */
  met: number;
  /** It folds to nothing to look for ("the", "some"): left out, and said. */
  empty?: boolean;
}

export interface SuggestResult {
  picks: SuggestPick[];
  kinds: SuggestKindReport[];
  wishes: SuggestWishReport[];
  /** Recipes that pass every must: what the picks are drawn from. */
  pool: number;
}

/* ------------------------------------------------------------------ */
/* Reading the book                                                     */
/* ------------------------------------------------------------------ */

/** Courses a dinner can be. */
const DINNER_COURSES = ["main", "soup", "pizza", "sandwich"];
/** The food vocabulary's courses (33): a recipe with none may be a dinner. */
const COURSES = [
  "main",
  "dessert",
  "bread",
  "salad",
  "sauce",
  "soup",
  "breakfast",
  "side",
  "snack",
  "sandwich",
  "pizza",
  "course",
];
/** Sweet or baked courses: a pie or an egg dish among them is no dinner. */
const SWEET_COURSES = ["dessert", "bread"];
/** Courses that go into a dish rather than being one. */
const NEVER_A_DISH = ["sauce"];
/** Names of things that go into a dish: a brine, a syrup, a stock. */
const NOT_A_DISH_NAME =
  /\s(?:brine|syrup|stock|broth|marinade|rub|dressing|vinaigrette)\s*$/;
/** A salad with one of these is a dinner. */
const MAIN_KINDS = [
  "seafood",
  "beans",
  "chicken",
  "beef",
  "pork",
  "turkey",
  "tofu",
  "eggs",
];
/** Main-ingredient families, for the nudge toward variety. */
const FAMILIES = [...MAIN_KINDS, "pasta", "vegetables"];

/** A recipe as the picker reads it, worked out once. */
export interface SuggestEntry {
  recipe: SuggestRecipe;
  /** Folded: its tags, each tag's term slug and every term above it. */
  tags: Set<string>;
  kinds: string[];
  minutes?: number;
  food: boolean;
  /** Food that is a dish of its own: not a sauce, a brine or a syrup. */
  dish: boolean;
  dinner: boolean;
  /** Folded, padded with spaces: the name, and the lines. */
  name: string;
  lines: string;
}

function words(text: string): string {
  return ` ${fold(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;
}

/** Minutes, by the total, else prep and cook. */
export function recipeMinutes(recipe: SuggestRecipe): number | undefined {
  if (recipe.totalTime && recipe.totalTime > 0) return recipe.totalTime;
  const sum = (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0);
  return sum > 0 ? sum : undefined;
}

/**
 * Each recipe as the picker reads it. `terms` (`/search/terms`) lets a tag
 * reach the terms above it — `salmon` under `seafood`, `main` under
 * `course`; without them each tag is only itself.
 */
/** The book: every recipe read, and the terms' spellings for wishes. */
export type SuggestBook = readonly SuggestEntry[] & {
  /** A spelling (label, slug or alias, folded) to its term's slug. */
  lookup?: (spelling: string) => string | undefined;
};

export function readBook(
  recipes: readonly SuggestRecipe[],
  terms: readonly TermNode[] = [],
): SuggestBook {
  const lookup = buildTermLookup(terms);
  const parents = new Map<string, string>();
  for (const term of terms) {
    if (term.parent && term.parent !== term.slug) {
      parents.set(term.slug, term.parent);
    }
  }
  const above = (slug: string): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (let at: string | undefined = slug; at && !seen.has(at);) {
      seen.add(at);
      out.push(at);
      at = parents.get(at);
    }
    return out;
  };
  const entries = recipes.map((recipe): SuggestEntry => {
    const tags = new Set<string>();
    for (const tag of recipe.tags ?? []) {
      tags.add(fold(tag).trim());
      const slug = lookup(tag);
      if (slug) for (const each of above(slug)) tags.add(fold(each));
    }
    const kinds = dishKinds({
      name: recipe.name,
      tags: [...tags],
      ingredients: (recipe.ingredients ?? []).map((ingredient) => ({
        ingredient,
      })),
    });
    /* A drink by its own `drink` tag (25a), whatever the terms say. */
    const own = new Set((recipe.tags ?? []).map((tag) => fold(tag).trim()));
    const food = !own.has("drink") && !tags.has("drink");
    const has = (list: readonly string[]) => list.some((tag) => tags.has(tag));
    const name = words(recipe.name);
    const sweet = has(SWEET_COURSES);
    /* A savory pie is a main course: pot pie, shepherd's pie, a quiche. */
    const pie =
      !sweet &&
      (tags.has("pie") ||
        tags.has("pies") ||
        /\s(?:pie|pies|quiche)\s/.test(name));
    const dinner =
      food &&
      !has(NEVER_A_DISH) &&
      !NOT_A_DISH_NAME.test(name) &&
      (has(DINNER_COURSES) ||
        pie ||
        /* 59c: an egg dish may be dinner, a breakfast one too. */
        (!sweet && kinds.includes("eggs")) ||
        (tags.has("salad") &&
          kinds.some((kind) => MAIN_KINDS.includes(kind))) ||
        !has(COURSES));
    const dish = food && !has(NEVER_A_DISH) && !NOT_A_DISH_NAME.test(name);
    return {
      recipe,
      tags,
      kinds,
      minutes: recipeMinutes(recipe),
      food,
      dish,
      dinner,
      name,
      lines: (recipe.ingredients ?? []).map(words).join("\n"),
    };
  });
  return Object.assign(entries, { lookup });
}

/* ------------------------------------------------------------------ */
/* Wishes                                                               */
/* ------------------------------------------------------------------ */

const WITHOUT = /^(?:no|not|without|skip|avoid|nothing with|hold the)\s+/;
const FILLER =
  /^(?:(?:made|cooked|done) with|with|using|uses|some|a|an|the|more|lots of|plenty of)(?:\s+|$)/;

/** A wish's thing, folded, and whether it leaves it out. */
export function readWish(text: string): { term: string; without: boolean } {
  let term = fold(wishWords(text))
    .replace(/[^a-z0-9' -]+/g, " ")
    .trim();
  const without = WITHOUT.test(term);
  term = term.replace(WITHOUT, "");
  for (let before = ""; before !== term;) {
    before = term;
    term = term.replace(FILLER, "");
  }
  return { term: term.replace(/\s+/g, " ").trim(), without };
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A word's singular, roughly: "lentils" lentil, "berries" berry, "dishes" dish. */
function singular(term: string): string {
  if (/ies$/.test(term)) return term.replace(/ies$/, "y");
  if (/(?:sh|ch|x|ss|o)es$/.test(term)) return term.replace(/es$/, "");
  if (/[^s]s$/.test(term)) return term.replace(/s$/, "");
  return term;
}

/** 62e: what is made from a food is not the food ("fish sauce", "chicken stock"). */
const NOT_THE_FOOD_AFTER =
  "sauce|stock|broth|bouillon|oil|paste|powder|flour|seasoning|sprouts?|extract";

/** A whole-word match, a plural or a singular as well ("lentil", "lentils"). */
function termPattern(term: string, onLine = false): RegExp {
  const forms = [...new Set([term, singular(term)].filter((f) => f.length > 1))]
    .map((form) => escape(form).replace(/\s+/g, " "))
    .join("|");
  const after = onLine ? `(?!(?:${NOT_THE_FOOD_AFTER})\\s)` : "";
  return new RegExp(`\\s(?:${forms})(?:e?s)?\\s${after}`);
}

/** A wish, read once: its thing, and how a recipe meets it. */
export interface WishMatcher {
  term: string;
  without: boolean;
  /** The terms it names (by label, slug or alias): a tag under one meets it. */
  slugs: Set<string>;
  pattern: RegExp;
  linePattern: RegExp;
}

export function wishMatcher(
  text: string,
  lookup?: (spelling: string) => string | undefined,
): WishMatcher {
  const { term, without } = readWish(text);
  const slugs = new Set<string>();
  if (term) {
    for (const spelling of new Set([term, singular(term)])) {
      const dashed = spelling.replace(/\s+/g, "-");
      slugs.add(dashed);
      const slug = lookup?.(spelling) ?? lookup?.(dashed);
      if (slug) slugs.add(fold(slug));
    }
  }
  return {
    term,
    without,
    slugs,
    pattern: termPattern(term),
    linePattern: termPattern(term, true),
  };
}

/**
 * Where a wish's thing is found in a recipe: a tag (a term it names, or a
 * tag spelling it), the name, or — weaker — a line, never as what is made
 * from it.
 */
export function wishMeets(
  entry: SuggestEntry,
  wish: WishMatcher,
): "tag" | "name" | "line" | undefined {
  if (!wish.term) return undefined;
  for (const slug of wish.slugs) if (entry.tags.has(slug)) return "tag";
  for (const tag of entry.tags) {
    if (wish.pattern.test(` ${tag.replace(/-/g, " ")} `)) return "tag";
  }
  if (wish.pattern.test(entry.name)) return "name";
  if (wish.linePattern.test(entry.lines)) return "line";
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Kinds                                                                */
/* ------------------------------------------------------------------ */

interface KindAsk {
  kind: string;
  read: PlanKindRead;
  /** A quota's count. */
  needs?: number;
  over: boolean;
}

/** The kinds asked, each read, a quota over `count` left out (Db8). */
export function readKinds(kinds: readonly string[], count: number): KindAsk[] {
  const out: KindAsk[] = [];
  for (const kind of SUGGEST_KINDS) {
    if (!kinds.includes(kind)) continue;
    const read = readPlanKind(kind);
    if (!read) continue;
    out.push({
      kind,
      read,
      ...(read.count !== undefined ? { needs: read.count } : {}),
      over: read.count !== undefined && read.count > count,
    });
  }
  return out;
}

function isKind(entry: SuggestEntry, read: PlanKindRead): boolean {
  return read.kinds.some((kind) => entry.kinds.includes(kind));
}

/* ------------------------------------------------------------------ */
/* The draw                                                             */
/* ------------------------------------------------------------------ */

/** FNV-1a over a string, then a float in [0, 1): one draw per seed and slug. */
export function seededDraw(seed: number, key: string): number {
  /* The seed only as text: XORed in as well, it cancelled its own digit
   * (1 ^ "1" is 2 ^ "2"), and seeds 1–9 drew alike. */
  let hash = 2166136261;
  const text = `${seed >>> 0}:${key}`;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  /* A final mix, so neighbouring seeds don't draw alike. */
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x2c1b3c6d);
  hash ^= hash >>> 12;
  return (hash >>> 0) / 4294967296;
}

/** A new seed, for Shuffle. */
export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

/**
 * 72a: a dish had lately, times its weight: past every other reason to be
 * picked together (the draw 1, a wish 0.6, a kind 0.5).
 */
const RECENT_PICK_COST = 10;

/**
 * R15: a food on hand that no pick uses yet, times what it is worth: over a
 * whole draw (1) for one that goes off, so asked to, it leads.
 */
const USE_UP_PICK = 1.2;

interface Prepared {
  recent?: ReadonlyMap<string, number>;
  pool: SuggestEntry[];
  kinds: KindAsk[];
  wishes: Array<{
    wish: SuggestWish;
    matcher: WishMatcher;
    matches: number;
  }>;
  /** Wishes that fold to nothing to look for ("the", "some"): said. */
  empty: SuggestWish[];
  useUp?: SuggestOptions["useUp"];
}

/** How many recipes in the book meet a wish (food only). */
export function wishCount(book: SuggestBook, text: string): number {
  const matcher = wishMatcher(text, book.lookup);
  if (!matcher.term) return 0;
  return book.filter(
    (entry) => entry.food && wishMeets(entry, matcher) !== undefined,
  ).length;
}

function prepare(book: SuggestBook, options: SuggestOptions): Prepared {
  const count = clampCount(options.what, options.count);
  const read = options.wishes.slice(0, BUILD_WISHES_MAX).map((wish) => {
    const matcher = wishMatcher(wish.text, book.lookup);
    return {
      wish,
      matcher,
      matches: matcher.term
        ? book.filter(
            (entry) => entry.food && wishMeets(entry, matcher) !== undefined,
          ).length
        : 0,
    };
  });
  const wishes = read.filter((each) => each.matcher.term !== "");
  const empty = read
    .filter((each) => each.matcher.term === "")
    .map((each) => each.wish);
  const pool = book.filter((entry) => {
    if (!(options.what === "week" ? entry.dinner : entry.dish)) return false;
    if (options.weeknight && !isWeeknight(entry)) return false;
    for (const { wish, matcher } of wishes) {
      const meets = wishMeets(entry, matcher) !== undefined;
      if (matcher.without && meets) return false;
      if (!matcher.without && wish.must && !meets) return false;
    }
    return true;
  });
  return {
    pool,
    kinds: readKinds(options.kinds, count),
    wishes,
    empty,
    ...(options.recent ? { recent: options.recent } : {}),
    ...(options.useUp ? { useUp: options.useUp } : {}),
  };
}

export function isWeeknight(entry: SuggestEntry): boolean {
  if (entry.minutes !== undefined) return entry.minutes <= WEEKNIGHT_MINUTES;
  return entry.tags.has("quick");
}

function clampCount(what: SuggestWhat, count: number): number {
  const { min, max } = SUGGEST_BOUNDS[what];
  if (!Number.isFinite(count)) return SUGGEST_BOUNDS[what].start;
  return Math.min(max, Math.max(min, Math.round(count)));
}

/** A recipe's main-ingredient family, for variety. */
function familyOf(entry: SuggestEntry): string | undefined {
  return FAMILIES.find((family) => entry.kinds.includes(family));
}

function score(
  entry: SuggestEntry,
  prepared: Prepared,
  seed: number,
  families: ReadonlyMap<string, number>,
  usedUp: ReadonlySet<string> = new Set(),
): number {
  let total = seededDraw(seed, entry.recipe.slug);
  total -= RECENT_PICK_COST * (prepared.recent?.get(entry.recipe.slug) ?? 0);
  for (const { wish, matcher } of prepared.wishes) {
    if (matcher.without || wish.must) continue;
    const where = wishMeets(entry, matcher);
    /* A line is weaker than a tag or the name. */
    if (where === "line") total += 0.3;
    else if (where) total += 0.6;
  }
  for (const kind of prepared.kinds) {
    if (kind.needs === undefined && !kind.over && isKind(entry, kind.read)) {
      total += 0.5;
    }
  }
  for (const { name, weight } of prepared.useUp?.get(entry.recipe.slug) ?? []) {
    if (!usedUp.has(name)) total += USE_UP_PICK * weight;
  }
  const family = familyOf(entry);
  if (family) total -= 0.35 * (families.get(family) ?? 0);
  return total;
}

function whyOf(
  entry: SuggestEntry,
  prepared: Prepared,
  options: Pick<SuggestOptions, "weeknight">,
): string[] {
  const why: string[] = [];
  for (const kind of prepared.kinds) {
    if (!kind.over && isKind(entry, kind.read)) why.push(kind.kind);
  }
  for (const { matcher } of prepared.wishes) {
    if (matcher.without) continue;
    const where = wishMeets(entry, matcher);
    if (where === "line") why.push(`with ${matcher.term}`);
    else if (where) why.push(matcher.term);
  }
  const uses = prepared.useUp?.get(entry.recipe.slug) ?? [];
  if (uses.length > 0) {
    why.push(`uses ${uses.map((each) => each.name).join(", ")}`);
  }
  if (options.weeknight && entry.minutes !== undefined) {
    why.push(`${entry.minutes} min`);
  } else if (options.weeknight) {
    why.push("quick");
  }
  return why;
}

function pickOf(
  entry: SuggestEntry,
  prepared: Prepared,
  options: SuggestOptions,
  fills?: string,
): SuggestPick {
  return {
    slug: entry.recipe.slug,
    name: entry.recipe.name,
    ...(entry.minutes !== undefined ? { minutes: entry.minutes } : {}),
    ...(fills ? { fills } : {}),
    why: whyOf(entry, prepared, options),
  };
}

function report(
  prepared: Prepared,
  picks: readonly SuggestPick[],
  book: readonly SuggestEntry[],
): Pick<SuggestResult, "kinds" | "wishes" | "pool"> {
  const bySlug = new Map(book.map((entry) => [entry.recipe.slug, entry]));
  const chosen = picks.flatMap((pick) => bySlug.get(pick.slug) ?? []);
  return {
    pool: prepared.pool.length,
    kinds: prepared.kinds.map((kind) => {
      const met = kind.over
        ? 0
        : chosen.filter((entry) => isKind(entry, kind.read)).length;
      return {
        kind: kind.kind,
        ...(kind.needs !== undefined ? { needs: kind.needs } : {}),
        met,
        ok: !kind.over && met >= (kind.needs ?? 1),
        over: kind.over,
      };
    }),
    wishes: [
      ...prepared.wishes.map(({ wish, matcher, matches }) => ({
        text: wishWords(wish.text),
        must: wish.must,
        without: matcher.without,
        matches,
        met: chosen.filter((entry) => wishMeets(entry, matcher) !== undefined)
          .length,
      })),
      ...prepared.empty.map((wish) => ({
        text: wishWords(wish.text),
        must: wish.must,
        without: false,
        matches: 0,
        met: 0,
        empty: true,
      })),
    ],
  };
}

/**
 * Pick a set: each quota kind's picks first (different recipes, best
 * first), then the rest by score, never one recipe twice.
 */
export function suggest(
  book: SuggestBook,
  options: SuggestOptions,
): SuggestResult {
  const prepared = prepare(book, options);
  const count = clampCount(options.what, options.count);
  const taken = new Set<string>();
  const families = new Map<string, number>();
  const usedUp = new Set<string>();
  const picks: SuggestPick[] = [];
  const best = (
    fits: (entry: SuggestEntry) => boolean,
    from: readonly SuggestEntry[] = prepared.pool,
  ): SuggestEntry | undefined => {
    let top: SuggestEntry | undefined;
    let topScore = -Infinity;
    for (const entry of from) {
      if (taken.has(entry.recipe.slug) || !fits(entry)) continue;
      const value = score(entry, prepared, options.seed, families, usedUp);
      if (value > topScore) {
        top = entry;
        topScore = value;
      }
    }
    return top;
  };
  const take = (entry: SuggestEntry, fills?: string, night?: number) => {
    taken.add(entry.recipe.slug);
    const family = familyOf(entry);
    if (family) families.set(family, (families.get(family) ?? 0) + 1);
    for (const { name } of prepared.useUp?.get(entry.recipe.slug) ?? []) {
      usedUp.add(name);
    }
    picks.push({
      ...pickOf(entry, prepared, options, fills),
      ...(night !== undefined ? { night } : {}),
    });
  };
  /* Your usual nights first, the shortest list before the longer ones, so
   * "30 minutes" doesn't take the only tacos. */
  const nights = (options.nights ?? [])
    .map((slugs, night) => ({ slugs, night }))
    .sort((a, b) => a.slugs.size - b.slugs.size || a.night - b.night);
  for (const { slugs, night } of nights) {
    if (picks.length >= count) break;
    const entry = best((each) => slugs.has(each.recipe.slug), book);
    if (entry) take(entry, undefined, night);
  }
  for (const kind of prepared.kinds) {
    if (kind.over || kind.needs === undefined) continue;
    /* What earlier quotas' picks already meet counts toward this one. */
    let met = picks.filter((pick) =>
      isKind(
        book.find((e) => e.recipe.slug === pick.slug)!,
        kind.read,
      ),
    ).length;
    while (met < kind.needs && picks.length < count) {
      const entry = best((each) => isKind(each, kind.read));
      if (!entry) break;
      take(entry, kind.kind);
      met++;
    }
  }
  while (picks.length < count) {
    const entry = best(() => true);
    if (!entry) break;
    take(entry);
  }
  return { picks, ...report(prepared, picks, book) };
}

/**
 * Swap the pick at `index` for another: one that keeps every quota the
 * pick held up (each kind it is whose count the rest of the set would fall
 * short of without it), meets every must, and is none of the picks nor any
 * recipe in `avoid` (what this slot showed before). `undefined` when
 * nothing else fits; the set is otherwise unchanged.
 */
export function swapPick(
  book: SuggestBook,
  options: SuggestOptions,
  picks: readonly SuggestPick[],
  index: number,
  avoid: ReadonlySet<string> = new Set(),
): SuggestResult | undefined {
  const prepared = prepare(book, options);
  const current = picks[index];
  if (!current) return undefined;
  const taken = new Set(picks.map((pick) => pick.slug));
  const families = new Map<string, number>();
  const bySlug = new Map(book.map((entry) => [entry.recipe.slug, entry]));
  const old = bySlug.get(current.slug);
  /* The quotas this pick holds up: met now, short without it. */
  const held = prepared.kinds.filter((kind) => {
    if (kind.over || kind.needs === undefined || !old) return false;
    if (!isKind(old, kind.read)) return false;
    const others = picks.filter((pick, at) => {
      const entry = at === index ? undefined : bySlug.get(pick.slug);
      return entry !== undefined && isKind(entry, kind.read);
    }).length;
    return others < kind.needs;
  });
  const usedUp = new Set<string>();
  picks.forEach((pick, at) => {
    if (at === index) return;
    const family = familyOf(bySlug.get(pick.slug)!);
    if (family) families.set(family, (families.get(family) ?? 0) + 1);
    for (const { name } of prepared.useUp?.get(pick.slug) ?? []) {
      usedUp.add(name);
    }
  });
  /* A fresh draw per swap, so a second swap of the slot finds another. */
  const seed = options.seed + 7919 * (avoid.size + 1);
  let top: SuggestEntry | undefined;
  let topScore = -Infinity;
  for (const entry of prepared.pool) {
    const slug = entry.recipe.slug;
    if (taken.has(slug) || avoid.has(slug)) continue;
    if (held.some((kind) => !isKind(entry, kind.read))) continue;
    const value = score(entry, prepared, seed, families, usedUp);
    if (value > topScore) {
      top = entry;
      topScore = value;
    }
  }
  if (!top) return undefined;
  const next = [...picks];
  /* It fills the old pick's quota only when it is of that kind. */
  const filled = prepared.kinds.find((kind) => kind.kind === current.fills);
  next[index] = pickOf(
    top,
    prepared,
    options,
    filled && isKind(top, filled.read) ? current.fills : undefined,
  );
  return { picks: next, ...report(prepared, next, book) };
}
