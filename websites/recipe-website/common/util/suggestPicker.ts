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
 *   sandwich, a salad with a main ingredient (beans, fish, chicken, …), or
 *   food the book gives no course at all. A few dishes: any food. Never a
 *   drink, never the same recipe twice.
 * - **Kinds** are the curator builder's four (`SUGGEST_KINDS`, 66b), read by
 *   the planner's own reader (`readPlanKind`, 63f) and met by the planner's
 *   own test of a dish (`dishKinds`): a count ("fish twice") is a quota of
 *   different picks; "lots of greens" a weight. A quota that needs more
 *   picks than there are is left out, and said (66b's Db8).
 * - **Weeknight** is 45 minutes or less by the recipe's times (63b) — the
 *   total, else prep and cook — or a `quick` recipe with no times.
 * - **Wishes** are plain words, each a must or a nice-to-have. A wish is
 *   met by a tag (a term's label, slug or alias, or anything under it), the
 *   name, or an ingredient line, as a whole word; "no X" / "without X"
 *   leaves out what X meets.
 * - **Seeded.** One seed gives one set, so Shuffle is a new seed and a test
 *   pins a set. Each pick is the best by a seeded draw plus what it meets,
 *   with a nudge away from a main ingredient already picked.
 *
 * Pure, and safe in the browser.
 */
import { buildTermLookup, type TermNode } from "../controller/tagExpansion";
import { fold } from "./fold";
import { dishKinds, readPlanKind, type PlanKindRead } from "./planKinds";

/** The kinds offered: the curator builder's (66b `SUGGEST_KINDS`), word for word. */
export const SUGGEST_KINDS = [
  "fish twice",
  "a bean or lentil dinner",
  "a couple of meatless nights",
  "lots of greens",
] as const;

export type SuggestWhat = "week" | "dishes";

/** How many, and for how many people (the builder's bounds, 66b). */
export const SUGGEST_BOUNDS = {
  week: { min: 1, max: 7, start: 5 },
  dishes: { min: 1, max: 10, start: 3 },
  people: { min: 1, max: 12, start: 2 },
} as const;

/** 63b: "weeknight" is 45 minutes or less, by the page's times. */
export const WEEKNIGHT_MINUTES = 45;

/** 66b's Db6: at most 8 wishes, each one clause of up to 60 characters. */
export const SUGGEST_WISHES_MAX = 8;
export const SUGGEST_WISH_TEXT_MAX = 60;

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

export interface SuggestWish {
  text: string;
  /** Every pick meets it; else it is weighed. */
  must: boolean;
}

export interface SuggestOptions {
  what: SuggestWhat;
  count: number;
  /** `SUGGEST_KINDS` phrases. */
  kinds: readonly string[];
  weeknight: boolean;
  wishes: readonly SuggestWish[];
  seed: number;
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
export function readBook(
  recipes: readonly SuggestRecipe[],
  terms: readonly TermNode[] = [],
): SuggestEntry[] {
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
  return recipes.map((recipe) => {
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
    const food = !tags.has("drink");
    const has = (list: readonly string[]) => list.some((tag) => tags.has(tag));
    const dinner =
      food &&
      (has(DINNER_COURSES) ||
        (tags.has("salad") &&
          kinds.some((kind) => MAIN_KINDS.includes(kind))) ||
        !has(COURSES));
    return {
      recipe,
      tags,
      kinds,
      minutes: recipeMinutes(recipe),
      food,
      dinner,
      name: words(recipe.name),
      lines: (recipe.ingredients ?? []).map(words).join("\n"),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Wishes                                                               */
/* ------------------------------------------------------------------ */

/** 66b's wish words: one line, no clause breaks (a number's comma stays). */
const WISH_JUNK = /(?<!\d)[,.]|[,.](?!\d)|[;:!?\n]+/g;

export function wishWords(text: string): string {
  return text
    .replace(WISH_JUNK, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SUGGEST_WISH_TEXT_MAX);
}

const WITHOUT = /^(?:no|not|without|skip|avoid|nothing with|hold the)\s+/;
const FILLER =
  /^(?:(?:made|cooked|done) with|with|using|uses|some|a|an|the|more|lots of|plenty of)\s+/;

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

/** A whole-word match, a plural or a singular as well ("lentil", "lentils"). */
function termPattern(term: string): RegExp {
  const base = term.replace(/(?:es|s)$/, "");
  const forms = [...new Set([term, base].filter((form) => form.length > 1))]
    .map((form) => escape(form).replace(/\s+/g, " "))
    .join("|");
  return new RegExp(`\\s(?:${forms})(?:e?s)?\\s`);
}

/** Where a wish's thing is found in a recipe: a tag, the name or a line. */
export function wishMeets(
  entry: SuggestEntry,
  term: string,
  pattern: RegExp = termPattern(term),
): "tag" | "name" | "line" | undefined {
  if (!term) return undefined;
  const slug = term.replace(/\s+/g, "-");
  if (entry.tags.has(term) || entry.tags.has(slug)) return "tag";
  for (const tag of entry.tags) {
    if (pattern.test(` ${tag.replace(/-/g, " ")} `)) return "tag";
  }
  if (pattern.test(entry.name)) return "name";
  if (pattern.test(entry.lines)) return "line";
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

interface Prepared {
  pool: SuggestEntry[];
  kinds: KindAsk[];
  wishes: Array<{
    wish: SuggestWish;
    term: string;
    without: boolean;
    pattern: RegExp;
    matches: number;
  }>;
}

function prepare(
  book: readonly SuggestEntry[],
  options: SuggestOptions,
): Prepared {
  const count = clampCount(options.what, options.count);
  const wishes = options.wishes
    .slice(0, SUGGEST_WISHES_MAX)
    .map((wish) => {
      const { term, without } = readWish(wish.text);
      const pattern = termPattern(term);
      return {
        wish,
        term,
        without,
        pattern,
        matches: term
          ? book.filter(
              (entry) =>
                entry.food && wishMeets(entry, term, pattern) !== undefined,
            ).length
          : 0,
      };
    })
    .filter((wish) => wish.term !== "");
  const pool = book.filter((entry) => {
    if (!(options.what === "week" ? entry.dinner : entry.food)) return false;
    if (options.weeknight && !isWeeknight(entry)) return false;
    for (const wish of wishes) {
      const meets = wishMeets(entry, wish.term, wish.pattern) !== undefined;
      if (wish.without && meets) return false;
      if (!wish.without && wish.wish.must && !meets) return false;
    }
    return true;
  });
  return { pool, kinds: readKinds(options.kinds, count), wishes };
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
): number {
  let total = seededDraw(seed, entry.recipe.slug);
  for (const wish of prepared.wishes) {
    if (wish.without || wish.wish.must) continue;
    if (wishMeets(entry, wish.term, wish.pattern)) total += 0.6;
  }
  for (const kind of prepared.kinds) {
    if (kind.needs === undefined && !kind.over && isKind(entry, kind.read)) {
      total += 0.5;
    }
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
  for (const wish of prepared.wishes) {
    if (wish.without) continue;
    const where = wishMeets(entry, wish.term, wish.pattern);
    if (where === "line") why.push(`with ${wish.term}`);
    else if (where) why.push(wish.term);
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
    wishes: prepared.wishes.map((wish) => ({
      text: wishWords(wish.wish.text),
      must: wish.wish.must,
      without: wish.without,
      matches: wish.matches,
      met: chosen.filter(
        (entry) => wishMeets(entry, wish.term, wish.pattern) !== undefined,
      ).length,
    })),
  };
}

/**
 * Pick a set: each quota kind's picks first (different recipes, best
 * first), then the rest by score, never one recipe twice.
 */
export function suggest(
  book: readonly SuggestEntry[],
  options: SuggestOptions,
): SuggestResult {
  const prepared = prepare(book, options);
  const count = clampCount(options.what, options.count);
  const taken = new Set<string>();
  const families = new Map<string, number>();
  const picks: SuggestPick[] = [];
  const best = (
    fits: (entry: SuggestEntry) => boolean,
  ): SuggestEntry | undefined => {
    let top: SuggestEntry | undefined;
    let topScore = -Infinity;
    for (const entry of prepared.pool) {
      if (taken.has(entry.recipe.slug) || !fits(entry)) continue;
      const value = score(entry, prepared, options.seed, families);
      if (value > topScore) {
        top = entry;
        topScore = value;
      }
    }
    return top;
  };
  const take = (entry: SuggestEntry, fills?: string) => {
    taken.add(entry.recipe.slug);
    const family = familyOf(entry);
    if (family) families.set(family, (families.get(family) ?? 0) + 1);
    picks.push(pickOf(entry, prepared, options, fills));
  };
  for (const kind of prepared.kinds) {
    if (kind.over || kind.needs === undefined) continue;
    /* What earlier quotas' picks already meet counts toward this one. */
    let met = picks.filter((pick) =>
      isKind(
        prepared.pool.find((e) => e.recipe.slug === pick.slug)!,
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
 * Swap the pick at `index` for another: one that fills the same quota kind
 * when it filled one, meets every must, and is none of the picks nor any
 * recipe in `avoid` (what this slot showed before). `undefined` when
 * nothing else fits; the set is otherwise unchanged.
 */
export function swapPick(
  book: readonly SuggestEntry[],
  options: SuggestOptions,
  picks: readonly SuggestPick[],
  index: number,
  avoid: ReadonlySet<string> = new Set(),
): SuggestResult | undefined {
  const prepared = prepare(book, options);
  const current = picks[index];
  if (!current) return undefined;
  const kind = current.fills
    ? prepared.kinds.find((each) => each.kind === current.fills)
    : undefined;
  const taken = new Set(picks.map((pick) => pick.slug));
  const families = new Map<string, number>();
  const bySlug = new Map(book.map((entry) => [entry.recipe.slug, entry]));
  picks.forEach((pick, at) => {
    const family = at === index ? undefined : familyOf(bySlug.get(pick.slug)!);
    if (family) families.set(family, (families.get(family) ?? 0) + 1);
  });
  /* A fresh draw per swap, so a second swap of the slot finds another. */
  const seed = options.seed + 7919 * (avoid.size + 1);
  let top: SuggestEntry | undefined;
  let topScore = -Infinity;
  for (const entry of prepared.pool) {
    const slug = entry.recipe.slug;
    if (taken.has(slug) || avoid.has(slug)) continue;
    if (kind && !isKind(entry, kind.read)) continue;
    const value = score(entry, prepared, seed, families);
    if (value > topScore) {
      top = entry;
      topScore = value;
    }
  }
  if (!top) return undefined;
  const next = [...picks];
  next[index] = pickOf(top, prepared, options, current.fills);
  return { picks: next, ...report(prepared, next, book) };
}

/**
 * The list scale for `people` from a recipe's servings: to the nearest
 * half, at least a half; `undefined` for as written (1×, or servings not
 * known).
 */
export function peopleScale(
  people: number,
  servings: number | undefined,
): string | undefined {
  if (!servings || servings <= 0 || !Number.isFinite(people)) return undefined;
  const halves = Math.max(1, Math.round((people / servings) * 2));
  if (halves === 2) return undefined;
  return halves % 2 === 0 ? String(halves / 2) : `${halves}/2`;
}
