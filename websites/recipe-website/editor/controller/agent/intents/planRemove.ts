/**
 * "Take the pernil off my Christmas plan" (55c): the plan intent's remove
 * path. 54c sends that ask to the plan intent, which only made plans, so it
 * held a brand-new Christmas plan with the pernil on it. Now the ask is
 * read in code, and it never makes a plan:
 *
 * 1. **The ask** (`removalAsk`) — the whole ask is "take X off / out of
 *    <plan>", "take off X from <plan>", "remove / drop / delete / get rid
 *    of X from (off, on) <plan>" or "I don't want X on <plan>". "Plan
 *    Christmas without the pernil" still makes a plan. An ask that goes on
 *    ("… and give me a plan for 8") is split into its parts (56b,
 *    `compound.ts`); one whose rest the split can't read holds nothing and
 *    asks for one thing at a time. One that has a removal's words and a
 *    plan's but none of these shapes holds nothing either
 *    (`looksLikeRemoval`, the dispatch in `index.ts`): a removal ask never
 *    makes a plan. No model call.
 * 2. **The plan, in code**, by 54c's rules (Dc7-2): this, next or last
 *    week's plan by its week's date (`weekAsked`, `weekPlan`); any other by
 *    its own name (`planName`: "my Christmas plan" is "Christmas"), found
 *    as `resolveThing` finds a meal plan (the name, then its words); and a
 *    holiday the name says, by the holiday's label or an alias
 *    (`holidayIn`), adds the plans tagged with that holiday. Several
 *    plans: the one that has the dish. "My meal plan" with no name asks
 *    which.
 * 3. **The dish, among that plan's items** (`group_get`): its slug, else
 *    `resolveDish` over the items' names (the name, every word of it, a
 *    close name). Two or more that answer it equally are said, not picked.
 *    56a: several dishes ("the turkey, the stuffing and the rolls") are
 *    split in code (`dishList`, `dishesOnPlan`) unless the whole is one
 *    dish on the plan ("mac and cheese").
 * 4. **One held `group_remove_item` per dish** — never `group_set_items`
 *    (54b) — each a card to Save or Skip (56a: and "Save all").
 *
 * When the plan isn't found, the dish isn't on it, or the dish could be
 * more than one, nothing is held and the answer says what was found ("“Christmas
 * Baking” has no “pernil”. It has: …"). Of several dishes, one that isn't
 * on the plan or could be more than one is said the same way, and the
 * others are still held (56a).
 */
import { slugCandidates } from "@discontent/cms/util/slugCandidates";
import { nameWords } from "recipe-website-common/util/closeRecipeName";
import { fold } from "recipe-website-common/util/fold";
import { holidayList, type HolidayListRow } from "../../curation/holidays";
import { holidayIn } from "./plan";
import type { IntentRun } from "./runner";
import {
  changeOf,
  changesAnswer,
  namesWords,
  plainAsk,
  rawObject,
  readThingBank,
  resolveThing,
  thingLink,
  type ChangesOutcome,
  type ThingBank,
  type ThingRef,
} from "./lists";
import { planName, weekAsked, weekPlan } from "./shopping";
import { resolveDish, type NamedRecipe } from "./text";

export type PlanChangesOutcome = ChangesOutcome & { kind: "plan" };

/** What a removal ask names: the dish and the plan, in its words. */
export interface RemovalAsk {
  dish: string;
  plan: string;
  /** What the ask goes on to say after the plan ("and add the ham"). */
  rest?: string;
  /**
   * 56b: the part of `rest` the split couldn't read as an ask of its own
   * ("add the ham"), said in the answer — or, with `why`, couldn't run
   * here.
   */
  unread?: { text: string; why?: string };
}

/** Words that may lead an ask and are no part of it. */
const LEAD =
  "(?:(?:please|pls|ok|okay|hey|so|now|also|actually|can you|could you|would you|will you|i want to|i'?d like to|let'?s)[\\s,]+)*";

/** The removal verbs other than "take": "remove", "get rid of", … */
const REMOVE_VERB = "(?:remove|drop|delete|cut|scrap|nix|get\\s+rid\\s+of)";

/**
 * The removal shapes, tried in order (55c; review 1 added the first, the
 * last two and "get rid of"). A dish's own "in" or "on" ("the chicken in
 * mushroom sauce") is read as the place only when no "from" or "off" is.
 */
const REMOVALS: readonly RegExp[] = [
  /* "take off / take out the pernil from (of, on, in) my Christmas plan" */
  new RegExp(
    `^${LEAD}take\\s+(?:off|out)\\s+(.+?)\\s+(?:from|of|on|in)\\s+(.+)$`,
  ),
  /* "take the pernil off / off of / out of my Christmas plan" */
  new RegExp(`^${LEAD}take\\s+(.+?)\\s+(?:off(?:\\s+of)?|out\\s+of)\\s+(.+)$`),
  /* "remove / drop / get rid of the pernil from (off, out of) <plan>" */
  new RegExp(
    `^${LEAD}${REMOVE_VERB}\\s+(.+?)\\s+(?:from|off(?:\\s+of)?|out\\s+of)\\s+(.+)$`,
  ),
  /* "remove the pernil on (in) my Christmas plan" */
  new RegExp(`^${LEAD}${REMOVE_VERB}\\s+(.+?)\\s+(?:on|in)\\s+(.+)$`),
  /* "I don't want the pernil on (in) my Christmas plan" */
  new RegExp(
    `^${LEAD}(?:i|we)\\s+(?:don'?t|do\\s+not)\\s+want\\s+(.+?)\\s+(?:on|in)\\s+(.+)$`,
  ),
];

/** What may close an ask: "please", "thanks", punctuation. */
const CLOSE = /[\s,]*(?:please|thanks|thank you)?[\s.!?]*$/;

/**
 * Where a clause may start after the plan: ", and …", "and then …", "then
 * …", "but …", "also …" (review 2: any clause, not a list of verbs, so
 * "… and give me a plan for 8" is one).
 */
export const CLAUSE =
  /(?:\s*[,;]\s*|\s+)(?:and\s+(?:then\s+)?|then\s+|but\s+|also\s+)(?=\S)/g;

/** A clause's own lead word at the start of its words (56b). */
export const CLAUSE_LEAD = /^(?:and\s+(?:then\s+)?|then\s+|but\s+|also\s+)/;

/** A plan's words: what the plan phrase before a clause must say. */
const PLAN_WORD = /\b(?:plan|menu)s?\b|\bweek\b/;

/**
 * The plan phrase and what the ask goes on to say: the first clause that
 * follows a phrase saying "plan" or "menu" ("the thanksgiving menu" + "and
 * give me a plan for 8"). An "and" before any plan word is the plan's own
 * name ("my soup and salad plan").
 */
function splitClause(phrase: string): { plan: string; rest?: string } {
  for (const clause of phrase.matchAll(CLAUSE)) {
    const plan = phrase.slice(0, clause.index).trim();
    if (PLAN_WORD.test(plan)) {
      return {
        plan,
        rest: phrase.slice(clause.index).replace(/^[\s,;]+/, ""),
      };
    }
  }
  return { plan: phrase };
}

/** A leading article on a dish: "the pernil" is "pernil". */
const DISH_LEAD = /^(?:the|my|our|a|an|that|this|those|these)\s+/;

/**
 * The dish and the plan a removal ask names (55c), or `undefined` when the
 * ask is not one: the whole ask must be the removal, its verb first ("take
 * the pernil off my Christmas plan", "please remove the pernil from this
 * week's plan"). "Take" goes with "off" or "out of" only, so "take dishes
 * from the Thanksgiving menu and make a plan" is no removal.
 */
export function removalAsk(prompt: string): RemovalAsk | undefined {
  const words = removalWords(prompt);
  let match: RegExpExecArray | null = null;
  for (const shape of REMOVALS) {
    match = shape.exec(words);
    if (match) break;
  }
  if (!match) return undefined;
  const dish = match[1].replace(DISH_LEAD, "").trim();
  const { plan, rest } = splitClause(match[2].trim());
  if (!dish || !plan) return undefined;
  return { dish, plan, ...(rest ? { rest } : {}) };
}

/**
 * The words `removalAsk` reads: the ask made plain, its closing "please"
 * and punctuation gone. A removal's `rest` is always their tail (56b).
 */
export function removalWords(prompt: string): string {
  return plainAsk(prompt).replace(CLOSE, "");
}

/**
 * A removal's words anywhere in an ask (the backstop, review 1; 56c review
 * 2 reads a replace ask's new list with it too).
 */
export const REMOVAL_WORDS =
  /\btake\s+(?:\S+\s+){0,6}?(?:off|out)\b|\bremove\b|\bdrop\b(?!-)|\bdelete\b|\bget\s+rid\s+of\b|\b(?:don'?t|do\s+not)\s+want\b/;

/**
 * Whether an ask `removalAsk` can't read still asks to take something off
 * a plan (55c review 1): a removal's words and a plan's ("I really don't
 * want the pernil anywhere near my Christmas plan"). Such an ask holds
 * nothing and asks to be put plainly: making a plan from it would hold
 * the opposite of the ask.
 */
export function looksLikeRemoval(prompt: string): boolean {
  const words = plainAsk(prompt);
  return REMOVAL_WORDS.test(words) && /\b(?:plan|menu)s?\b/.test(words);
}

/** What the plan intent says to a removal ask it couldn't read. */
export const REMOVAL_UNCLEAR =
  "I couldn't tell which dish comes off which plan, so I changed nothing and made no plan. Say it as “take the pernil off the Christmas plan”.";

/** The backstop's run: nothing held, `REMOVAL_UNCLEAR` said. */
export async function runRemovalUnclear(
  run: IntentRun,
): Promise<{ text: string; outcome: PlanChangesOutcome }> {
  const outcome: PlanChangesOutcome = {
    kind: "plan",
    changes: [],
    notes: [REMOVAL_UNCLEAR],
  };
  return { text: changesAnswer(outcome, run.hold), outcome };
}

/** One row of a plan, as the dish is looked for among them. */
export interface PlanRow extends NamedRecipe {
  /** A nested plan's row (`subgroup`), not a recipe's. */
  sub: boolean;
  /**
   * 65k: the recipe is on the plan more than once — a batch of almonds
   * and a batch of pistachios — each copy with its picks and the words
   * that name it (its picks' sides, its label). Only then.
   */
  copies?: PlanCopy[];
}

/** One of a recipe's rows on a plan that has it more than once (65k). */
export interface PlanCopy {
  picks: Record<string, string>;
  /** Folded words naming it: its picks' option words, its label's. */
  words: string[];
  /** "pistachios", or "as written" for a copy with no picks. */
  called: string;
}

/** A word compared loosely: folded, a plural's "s" / "es" off. */
function stemWord(word: string): string {
  return word.replace(/(?:es|s)$/, "");
}

function copyOf(item: Record<string, unknown>): PlanCopy {
  const variation = rawObject(item.variation);
  const picks: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawObject(variation.picks))) {
    if (typeof value === "string") picks[key] = value;
  }
  const sides = Object.values(picks).map((slug) => slug.replace(/-/g, " "));
  const label = typeof item.label === "string" ? item.label : "";
  const words = fold([...sides, label].join(" "))
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2)
    .map(stemWord);
  return {
    picks,
    words: [...new Set(words)],
    called: sides.length > 0 ? sides.join(" + ") : "as written",
  };
}

/**
 * 65k: the copy of `row` the ask's `words` name — exactly one whose own
 * words (its sides, its label) the ask says and no other copy's — or
 * `undefined` with the copies to list.
 */
export function copyNamed(row: PlanRow, words: string): PlanCopy | undefined {
  if (!row.copies || row.copies.length < 2) return undefined;
  const said = new Set(
    fold(words)
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map(stemWord),
  );
  const own = (copy: PlanCopy) =>
    copy.words.filter(
      (word) =>
        said.has(word) &&
        !row.copies!.every((other) => other.words.includes(word)),
    );
  const named = row.copies.filter((copy) => own(copy).length > 0);
  return named.length === 1 ? named[0] : undefined;
}

/**
 * 65k: the ask's dish without the words that only name a copy ("the
 * pistachio linzers" → "linzers"), so the dish finds its recipe's row.
 */
export function withoutCopyWords(
  dish: string,
  rows: readonly PlanRow[],
): string {
  const copyWords = new Set(
    rows.flatMap((row) => (row.copies ?? []).flatMap((copy) => copy.words)),
  );
  if (copyWords.size === 0) return dish;
  const kept = dish
    .split(/\s+/)
    .filter((word) => {
      const folded = stemWord(fold(word).replace(/[^a-z0-9]+/g, ""));
      return !folded || !copyWords.has(folded);
    })
    .join(" ")
    .trim();
  return kept || dish;
}

/** A plan's rows from `group_get`'s answer, one per recipe or nested plan. */
function planRows(raw: unknown): PlanRow[] {
  const items = rawObject(raw).items;
  if (!Array.isArray(items)) return [];
  const rows = new Map<string, PlanRow>();
  const copies = new Map<string, PlanCopy[]>();
  for (const each of items) {
    const item = rawObject(each);
    const sub = typeof item.group === "string";
    const slug = sub ? item.group : item.recipe;
    if (typeof slug !== "string" || !slug) continue;
    const at = `${sub ? "group" : "recipe"}:${slug}`;
    if (!sub) copies.set(at, [...(copies.get(at) ?? []), copyOf(item)]);
    if (rows.has(at)) continue;
    rows.set(at, {
      slug,
      name:
        typeof item.name === "string" && item.name
          ? item.name
          : slug.replace(/-/g, " "),
      sub,
    });
  }
  for (const [at, list] of copies) {
    if (list.length > 1) rows.set(at, { ...rows.get(at)!, copies: list });
  }
  return [...rows.values()];
}

/** What `dishOnPlan` finds: one row, several that answer it, or none. */
export type DishFound = { row: PlanRow } | { ambiguous: PlanRow[] } | undefined;

/**
 * How a dish answered its row (56a review): its slug, its exact name
 * (`nameWords` alike), every word of it in the row's name, or a close name.
 * The last two are loose: a list is not read as one of them, and a held
 * removal they found says the words it was found by.
 */
export type DishHow = "slug" | "name" | "words" | "close";

/** `dishOnPlan`'s answer, and how it was found (56a review). */
export function matchDish(
  dish: string,
  rows: readonly PlanRow[],
): { found: DishFound; how?: DishHow } {
  /* Wave 2e: the typed dish against the stored slug, as today's generator
   * proposes it or as the frozen key every older slug was made with. */
  const slugs = slugCandidates(dish);
  const bySlug = rows.filter((row) => slugs.includes(row.slug));
  if (bySlug.length === 1) return { found: { row: bySlug[0] }, how: "slug" };
  /* Review 4: a recipe and a nested plan of one slug. */
  if (bySlug.length > 1) return { found: { ambiguous: bySlug }, how: "slug" };
  const found = resolveDish(dish, rows);
  if (!found) return { found: undefined };
  const pick = rows.find((row) => row.slug === found.slug)!;
  if (found.others?.length) {
    return {
      found: {
        ambiguous: [
          pick,
          ...found.others.flatMap(
            (other) => rows.find((row) => row.slug === other.slug) ?? [],
          ),
        ],
      },
      how: found.how,
    };
  }
  return { found: { row: pick }, how: found.how };
}

/**
 * The row of `rows` that `dish` is (55c): its slug, else `resolveDish`
 * over the rows' names. `ambiguous` when two or more answer it and nothing
 * settles which.
 */
export function dishOnPlan(dish: string, rows: readonly PlanRow[]): DishFound {
  return matchDish(dish, rows).found;
}

/** One row, found by its slug or exact name: a sure match (56a review). */
const sure = (match: { found: DishFound; how?: DishHow }): boolean =>
  !!match.found &&
  "row" in match.found &&
  (match.how === "slug" || match.how === "name");

/**
 * A name's words with its "and"s kept (56a re-review): "and", "&", "+",
 * "plus", a comma and a semicolon each one "and", every run between them
 * read by `nameWords`. "the turkey and the gravy" is "turkey and gravy";
 * "Turkey Gravy" is "turkey gravy"; "Chicken & Dumplings" is "chicken and
 * dumpling".
 */
export function andWords(name: string): string {
  return fold(name)
    .split(/\s*(?:[,;&+]|\band\b|\bplus\b)\s*/)
    .map((part) => nameWords(part).join(" "))
    .filter(Boolean)
    .join(" and ");
}

/**
 * Whether several dishes' words (`text`, joined by "and" or a comma) are
 * one row whole (56a re-review): by its slug, a comma read as "and"
 * ("turkey, gravy" is never `turkey-gravy`), or by its exact name with the
 * "and"s kept, so "the chicken and the dumplings" is Chicken and Dumplings
 * but "the turkey and the gravy" is never Turkey Gravy.
 */
const sureWhole = (
  text: string,
  match: { found: DishFound; how?: DishHow },
): boolean => {
  if (!sure(match)) return false;
  const { row } = match.found as { row: PlanRow };
  return match.how === "slug"
    ? slugCandidates(text.replace(/\s*[,;]\s*/g, " and ")).includes(row.slug)
    : andWords(text) === andWords(row.name);
};

/** What may lead one dish of a list and is no part of it ("both the …"). */
const LIST_LEAD = /^(?:both|either)\s+/;

/**
 * A dish's own article after "and": "the turkey and **the** stuffing" is a
 * list's "and"; "fish and chips" may be one dish's name.
 */
const PIECE_LEAD =
  /^["“”']*(?:the|my|our|a|an|that|this|those|these|both|either)\s/i;

/** "and", "&", "plus" between two dishes (kept by `split`). */
const AND = /(\s+(?:and|plus)\s+|\s*[&+]\s*)/i;

/** One piece of a list, its quotes and leading words gone. */
const cleanPiece = (piece: string): string =>
  piece
    .replace(/^["“”']+|["“”']+$/g, "")
    .trim()
    .replace(LIST_LEAD, "")
    .replace(DISH_LEAD, "")
    .trim();

/**
 * The dishes a removal names (56a), read in code (D3), as **segments**:
 * each one dish or, when its pieces are joined by a bare "and", maybe one
 * dish's name ("fish and chips", "mac and cheese").
 *
 * - A list splits at commas (an Oxford comma's "and" dropped), and at an
 *   "and", "&" or "plus" whose dish has its own article ("the turkey and
 *   the stuffing").
 * - In "X, Y and Z" the last part's first "and" is the list's too.
 * - Any other "and" is weak: its pieces stay one segment, to be read as
 *   one dish unless each piece is a dish by its slug or exact name
 *   (`dishesOnPlan`).
 *
 * "turkey and the stuffing" is `[["turkey"], ["stuffing"]]`; "fish and
 * chips" is `[["fish", "chips"]]`; "turkey, stuffing and rolls" is
 * `[["turkey"], ["stuffing"], ["rolls"]]`.
 */
export function dishList(dish: string): string[][] {
  const parts = dish
    .split(/\s*[,;]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const segments: string[][] = [];
  parts.forEach((raw, index) => {
    const bits = raw.replace(/^(?:and|&|plus)\s+/i, "").split(AND);
    const listEnd = parts.length > 1 && index === parts.length - 1;
    let current: string[] = [];
    for (let at = 0; at < bits.length; at += 2) {
      const piece = bits[at];
      const strong =
        at > 0 && (PIECE_LEAD.test(piece) || (listEnd && at === 2));
      if (strong && current.length > 0) {
        segments.push(current);
        current = [];
      }
      const clean = cleanPiece(piece);
      if (clean) current.push(clean);
    }
    if (current.length > 0) segments.push(current);
  });
  return segments;
}

/** A dish as the ask named it, the plan's row it is, and how it was found. */
export interface DishReading {
  dish: string;
  found: DishFound;
  how?: DishHow;
  /**
   * A bare-"and" dish the whole matched loosely while its pieces found
   * other rows (56a re-review): the pieces' own reading. `found` is then
   * `ambiguous` over every row either reading names, and nothing is held.
   */
  twoWays?: DishReading[];
}

/** A row's key: a recipe and a nested plan of one slug are two rows. */
const rowKey = (row: PlanRow) => `${row.sub ? "group" : "recipe"}:${row.slug}`;

/**
 * Readings settled by each other: a dish that could be more than one row,
 * of which every row but one is another dish's, is the one left ("the
 * turkey and the gravy" with Roast Turkey and Turkey Gravy). A reading
 * with `twoWays` is never settled so.
 */
function settled(readings: readonly DishReading[]): DishReading[] {
  const claimed = new Set(
    readings.flatMap((reading) =>
      reading.found && "row" in reading.found
        ? [rowKey(reading.found.row)]
        : [],
    ),
  );
  return readings.map((reading) => {
    if (!reading.found || !("ambiguous" in reading.found) || reading.twoWays)
      return reading;
    const left = reading.found.ambiguous.filter(
      (row) => !claimed.has(rowKey(row)),
    );
    return left.length === 1
      ? { dish: reading.dish, found: { row: left[0] }, how: "words" }
      : reading;
  });
}

/** Every row a reading names: its row, or each it could be. */
const rowsOf = (reading: DishReading): PlanRow[] =>
  !reading.found
    ? []
    : "row" in reading.found
      ? [reading.found.row]
      : reading.found.ambiguous;

/**
 * One segment's dishes: the whole segment when it is one row by its slug
 * or exact name (its "and"s kept, `sureWhole`); else, of several pieces,
 * each run of them that is a row so ("mac and cheese and rolls"), when
 * every piece is covered so; else the whole segment as one dish, as 55c
 * read it — found loosely, ambiguous, or not there ("fish and chips" is
 * never "Fish Tacos" and "Chocolate Chip Cookies").
 *
 * The 56a re-review's one exception: a whole found loosely (by its words or
 * a close name, or by a name without its "and") whose pieces find other
 * rows could be either, so it holds nothing and says both readings
 * (`twoWays`): "turkey and gravy" with Roast Turkey and Make-Ahead Turkey
 * Gravy is never the gravy alone.
 */
function readSegment(
  pieces: readonly string[],
  rows: readonly PlanRow[],
  named = pieces.join(" and "),
): DishReading[] {
  const whole: DishReading = { dish: named, ...matchDish(named, rows) };
  if (pieces.length <= 1 || sureWhole(named, whole)) return [whole];
  const cover: DishReading[] = [];
  let at = 0;
  while (at < pieces.length) {
    let got: DishReading | undefined;
    for (let end = pieces.length; end > at; end -= 1) {
      const run = pieces.slice(at, end).join(" and ");
      const match = matchDish(run, rows);
      if (sureWhole(run, match)) {
        got = { dish: run, ...match };
        at = end;
        break;
      }
    }
    if (!got) return [eitherWay(whole, pieces, rows)];
    cover.push(got);
  }
  return cover;
}

/**
 * A whole found as one row loosely, against its pieces read one by one
 * (56a re-review): when the pieces find a row the whole didn't, the
 * reading is `twoWays`, ambiguous over both readings' rows; otherwise the
 * whole as it was ("chicken and rice" for a Chicken Rice Bowl alone).
 */
function eitherWay(
  whole: DishReading,
  pieces: readonly string[],
  rows: readonly PlanRow[],
): DishReading {
  if (!whole.found || !("row" in whole.found)) return whole;
  const one = whole.found.row;
  const split = settled(
    pieces.map((piece) => ({ dish: piece, ...matchDish(piece, rows) })),
  );
  const others = new Map<string, PlanRow>();
  for (const row of split.flatMap(rowsOf)) {
    if (rowKey(row) !== rowKey(one)) others.set(rowKey(row), row);
  }
  if (others.size === 0) return whole;
  return {
    dish: whole.dish,
    found: { ambiguous: [one, ...others.values()] },
    how: whole.how,
    twoWays: split,
  };
}

/**
 * The dishes a removal names, each with its row of the plan (56a).
 *
 * - One segment (`dishList`) — one dish, or pieces joined by a bare "and"
 *   — is read by `readSegment` against the ask's own words, so every 55c
 *   ask reads as it did, and "fish and chips" stays one dish.
 * - A whole that is one row by its slug or exact name, its "and"s kept, is
 *   that row ("the chicken and the dumplings" for Chicken and Dumplings,
 *   never "the turkey and the gravy" for Turkey Gravy: `sureWhole`).
 * - Otherwise each segment is read on its own. A dish that could be more
 *   than one row, of which every row but one is another dish the ask
 *   named, is the one left ("the turkey and the gravy" with Roast Turkey
 *   and Turkey Gravy).
 */
export function dishesOnPlan(
  dish: string,
  rows: readonly PlanRow[],
): DishReading[] {
  const segments = dishList(dish);
  if (segments.length <= 1)
    return readSegment(segments[0] ?? [dish], rows, dish);
  const whole = matchDish(dish, rows);
  if (sureWhole(dish, whole)) return [{ dish, ...whole }];
  return settled(segments.flatMap((pieces) => readSegment(pieces, rows)));
}

/**
 * A hint for a dish not on the plan that a bare "and" kept whole: "If you
 * meant 2 dishes, name each: “the fish and the chips”." (56a review).
 */
export function splitHint(dish: string): string | undefined {
  const segments = dishList(dish);
  if (segments.length !== 1 || segments[0].length < 2) return undefined;
  const each = segments[0].map((piece) => `the ${piece}`);
  return `If you meant ${each.length} dishes, name each: “${namesWords(each)}”.`;
}

/** The most dishes or plans a note names before "and N more". */
const LISTED_MAX = 12;

function listed(names: readonly string[]): string {
  const shown = names.slice(0, LISTED_MAX);
  const more = names.length - shown.length;
  return more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
}

/** The ask's example, for a note that asks for a plan's name. */
const NAME_IT = "(“take the pernil off the Christmas plan”)";

/** A plan the ask's name answers to, and how (review 3: said when not by name). */
export type NamedPlan = ThingRef & {
  how: "name" | "words" | "holiday";
  /** The holiday's label, for a plan found by its tag. */
  holiday?: string;
};

/**
 * Words a plan's name may add to a holiday's and still mean its plan
 * ("Christmas dinner"), as `nameWords` reads them. Any other word ("the
 * thanksgiving menu and give me a plan for 8") is no holiday's plan
 * (review 2).
 */
const HOLIDAY_PLAN_WORDS = new Set([
  "dinner",
  "lunch",
  "brunch",
  "breakfast",
  "supper",
  "meal",
  "feast",
  "party",
  "menu",
  "plan",
  "day",
  "holiday",
  "baking",
  "cooking",
  "food",
  "spread",
  "year",
  "this",
  "our",
]);

/**
 * The plans the ask's plan name answers to (55c): the plan itself by name,
 * else by its words — every one that does — and the plans tagged with a
 * holiday the name says (its label or an alias), when the name says
 * nothing but the holiday and a plan's words.
 */
export function plansNamed(
  name: string,
  bank: ThingBank,
  holidays: readonly Pick<HolidayListRow, "slug" | "label" | "aliases">[],
): NamedPlan[] {
  const out = new Map<string, NamedPlan>();
  const found = resolveThing(name, bank, ["group"]);
  if (found) {
    const how = found.how === "name" ? "name" : "words";
    out.set(found.slug, {
      type: "group",
      slug: found.slug,
      name: found.name,
      how,
    });
    for (const other of found.others ?? []) {
      out.set(other.slug, { ...other, how });
    }
  }
  /* An exact name is the plan: "Christmas" is not also every Christmas plan. */
  if (found?.how === "name") return [...out.values()];
  const slug = holidayIn(name, holidays);
  const holiday = holidays.find((each) => each.slug === slug);
  if (holiday) {
    const own = new Set(
      [holiday.label, holiday.slug, ...(holiday.aliases ?? [])].flatMap(
        (each) => nameWords(each.replace(/-/g, " ")),
      ),
    );
    const extra = nameWords(name).filter(
      (word) => !own.has(word) && !HOLIDAY_PLAN_WORDS.has(word),
    );
    if (extra.length > 0) return [...out.values()];
    for (const group of bank.groups) {
      if (group.tags?.includes(holiday.slug) && !out.has(group.slug)) {
        out.set(group.slug, {
          type: "group",
          slug: group.slug,
          name: group.name,
          how: "holiday",
          holiday: holiday.label,
        });
      }
    }
  }
  return [...out.values()];
}

export async function runPlanRemove(
  run: IntentRun,
  ask: RemovalAsk,
): Promise<{
  text: string;
  outcome: PlanChangesOutcome;
  /** 56b: the rows held to come off, for a later part's new plan. */
  removed: PlanRow[];
}> {
  const outcome: PlanChangesOutcome = { kind: "plan", changes: [], notes: [] };
  const removed: PlanRow[] = [];
  /* Review 3: a plan not found by its own name is named first. */
  let lead: string | undefined;
  const done = () => ({
    text: changesAnswer(outcome, run.hold, lead),
    outcome,
    removed,
  });
  const dish = ask.dish;

  /* Review 2: an ask that goes on ("… and give me a plan for 8") does two
   * things. Taking the dish off and dropping the rest, or making a plan
   * with it, would each do only half: hold nothing and ask for each. 56b
   * splits the asks it can read into parts (`compound.ts`); one that
   * reaches here is one it couldn't, and `unread` is the part it couldn't
   * read as an ask of its own. */
  if (ask.rest) {
    outcome.notes.push(
      `That ask does more than take “${dish}” off a plan (“${ask.rest}”), so I changed nothing and made no plan.${ask.unread ? (ask.unread.why ? ` “${ask.unread.text}” can't run here: ${ask.unread.why}.` : ` I couldn't tell what “${ask.unread.text}” asks for on its own.`) : ""} Ask for one thing at a time: ${NAME_IT.slice(1, -1)}, then the rest.`,
    );
    return done();
  }

  /* 2. The plan, in code. */
  run.say("Finding the plan you named.");
  const bank = await readThingBank(run, { terms: false });
  const plans = bank.groups;
  const week = weekAsked(ask.plan);
  let candidates: NamedPlan[];
  let called: string;
  if (week) {
    const found = weekPlan(bank, week);
    if (!found) {
      outcome.notes.push(
        `I couldn't tell which meal plan is ${week} week's, so I changed nothing: name it ${NAME_IT}.`,
      );
      return done();
    }
    candidates = [
      { type: "group", slug: found.slug, name: found.name, how: "name" },
    ];
    called = `${week} week's plan`;
  } else {
    called = planName(ask.plan);
    if (!called) {
      outcome.notes.push(
        `Which meal plan should “${dish}” come off? Name it ${NAME_IT}; I changed nothing.`,
      );
      return done();
    }
    const holidays = await holidayList(run.ctx).then(
      (list) => list.holidays,
      () => [] as HolidayListRow[],
    );
    candidates = plansNamed(called, bank, holidays);
  }
  if (candidates.length === 0) {
    const newest = [...plans]
      .sort((a, b) => (b.date ?? 0) - (a.date ?? 0))
      .map((plan) => plan.name);
    outcome.notes.push(
      `I couldn't find a meal plan called “${called}”, so I changed nothing. ${newest.length ? `Your plans: ${listed(newest)}.` : "You have no meal plans yet."}`,
    );
    return done();
  }

  /* 3. The dish, among each plan's items. */
  const read: { plan: NamedPlan; rows: PlanRow[] }[] = [];
  for (const plan of candidates.slice(0, 6)) {
    run.say(`Reading the plan “${plan.name}”.`);
    const got = await run.tool("group_get", { slug: plan.slug });
    if (got.isError) continue;
    read.push({ plan, rows: planRows(got.raw) });
  }
  if (read.length === 0) {
    outcome.notes.push(
      `I couldn't read the plan “${candidates[0].name}”, so I changed nothing.`,
    );
    return done();
  }
  /* 56a: "the turkey and the stuffing" is read as each dish on each plan,
   * unless the whole is one dish there ("mac and cheese"). */
  const answers = read.map((each) => ({
    ...each,
    /* 65k: "the pistachio linzers" finds the linzers' row; the copy is
     * told apart when the removal is held. */
    dishes: dishesOnPlan(withoutCopyWords(dish, each.rows), each.rows),
  }));
  const has = (each: (typeof answers)[number]) =>
    each.dishes.some((reading) => reading.found !== undefined);
  const having = answers.filter(has);
  /* What the ask named, for a note: the dish, or each of a list's. */
  const named = answers
    .reduce((most, each) =>
      each.dishes.length > most.dishes.length ? each : most,
    )
    .dishes.map((reading) => reading.dish);
  const asked = quotedOr(named);
  /* 56a review: "fish and chips" kept whole may have meant two dishes. */
  const hint = hintsFor(named);

  if (having.length === 0) {
    /* Not on the plan: say so, and what it has. */
    if (answers.length === 1) {
      const { plan, rows } = answers[0];
      outcome.target = refOf(plan);
      lead = tookWords(called, plan);
      outcome.notes.push(
        rows.length === 0
          ? `${thingLink(plan)} has no dishes, so there's nothing to take off.`
          : `${thingLink(plan)} has no ${asked}, so I changed nothing. It has: ${listed(rows.map((row) => row.name))}.${hint}`,
      );
    } else {
      outcome.notes.push(
        `None of the plans called “${called}” has ${asked}, so I changed nothing: ${answers
          .map(
            ({ plan, rows }) =>
              `${thingLink(plan)} has ${rows.length ? listed(rows.map((row) => row.name)) : "no dishes"}`,
          )
          .join("; ")}.${hint}`,
      );
    }
    return done();
  }
  /* 56a: of several plans with some of the dishes, the one plan that has
   * every one of them; else it's said, never picked. */
  const whole = having.filter((each) =>
    each.dishes.every((reading) => reading.found !== undefined),
  );
  const taken =
    having.length === 1 ? having[0] : whole.length === 1 ? whole[0] : undefined;
  if (!taken) {
    outcome.notes.push(
      `${having.some((each) => each.dishes.length > 1) ? `The dishes you named are` : `“${dish}” is`} on more than one plan called “${called}”: ${namesWords(having.map(({ plan }) => thingLink(plan)))}. Name the one to change; I changed nothing.`,
    );
    return done();
  }
  const { plan, rows, dishes } = taken;
  outcome.target = refOf(plan);
  lead = tookWords(called, plan);
  if (dishes.length > 1) {
    removed.push(
      ...(await holdRemovals(run, outcome, plan, rows, dishes, dish)),
    );
    return done();
  }
  const [{ found }] = dishes;
  if (found && "ambiguous" in found) {
    outcome.notes.push(unclearNote(dishes[0], plan, "I changed nothing."));
    return done();
  }
  /* 4. One held group_remove_item. */
  if (
    await holdRemoval(run, outcome, plan, found!.row, saidFor(dishes[0]), dish)
  ) {
    removed.push(found!.row);
  }
  return done();
}

/**
 * One held `group_remove_item` for `row` off `plan`, as a change card;
 * whether it was held (56b: a later part leaves the row out).
 */
async function holdRemoval(
  run: IntentRun,
  outcome: PlanChangesOutcome,
  plan: NamedPlan,
  row: PlanRow,
  /** The ask's words, when they found the row loosely (56a review). */
  said?: string,
  /** 65k: the ask's own words, which tell a recipe's copies apart. */
  asked = said ?? "",
): Promise<boolean> {
  /* 65k: a recipe the plan has more than once comes off only as the one
   * copy the ask names; else nothing is held and the copies are said. */
  let copy: PlanCopy | undefined;
  if (row.copies && row.copies.length > 1) {
    copy = copyNamed(row, asked);
    if (!copy) {
      outcome.notes.push(
        `${thingLink(plan)} has ${row.name} ${row.copies.length} times: ${row.copies
          .map((each) => each.called)
          .join(
            "; ",
          )}. Say which to take off (“the ${row.copies[0].called} ${row.name}”); I held nothing for it.`,
      );
      return false;
    }
  }
  const name = copy ? `${row.name} (${copy.called})` : row.name;
  /* The batch's words were the ask's too: say them whole. */
  const saidWords = copy && said ? asked : said;
  run.say(
    `${run.hold ? "Holding" : "Making"} the change: ${name} off “${plan.name}”.`,
  );
  const removed = await run.tool("group_remove_item", {
    group: plan.slug,
    ...(row.sub ? { subgroup: row.slug } : { recipe: row.slug }),
    ...(copy ? { variation: { picks: copy.picks } } : {}),
  });
  const change = changeOf(removed, {
    tool: "group_remove_item",
    words: `Take ${name}${saidWords ? ` (you said “${saidWords}”)` : ""} off the plan “${plan.name}”`,
    items: [name],
    href: `/group/${plan.slug}`,
    hrefWords: "Open the plan",
  });
  outcome.changes.push(change);
  return change.proposed;
}

/**
 * Several dishes off one plan (56a): one held `group_remove_item` per row
 * found, in the ask's order, a row named twice held once. A dish the plan
 * hasn't got, or that could be more than one of its rows, is said and
 * never guessed; the rest are still held.
 */
async function holdRemovals(
  run: IntentRun,
  outcome: PlanChangesOutcome,
  plan: NamedPlan,
  rows: readonly PlanRow[],
  dishes: readonly DishReading[],
  /** 65k: the ask's own words, copy words and all. */
  asked: string,
): Promise<PlanRow[]> {
  const held: PlanRow[] = [];
  const found = new Map<
    string,
    { row: PlanRow; said?: string; dish: string }
  >();
  const missing: string[] = [];
  const unclear: DishReading[] = [];
  for (const reading of dishes) {
    const { dish, found: answer } = reading;
    if (!answer) missing.push(dish);
    else if ("ambiguous" in answer) {
      unclear.push(reading);
    } else {
      const at = rowKey(answer.row);
      if (!found.has(at)) {
        found.set(at, { row: answer.row, said: saidFor(reading), dish: asked });
      }
    }
  }
  for (const { row, said, dish } of found.values()) {
    if (await holdRemoval(run, outcome, plan, row, said, dish)) {
      held.push(row);
    }
  }
  if (missing.length > 0) {
    outcome.notes.push(
      `${thingLink(plan)} has no ${quotedOr(missing)}, so there was nothing to take off for ${missing.length === 1 ? "it" : "them"}. It has: ${listed(rows.map((row) => row.name))}.${hintsFor(missing)}`,
    );
  }
  for (const reading of unclear) {
    outcome.notes.push(unclearNote(reading, plan, "I held nothing for it."));
  }
  return held;
}

/**
 * The note for a dish that could be more than one row: each it could be,
 * or, for a `twoWays` reading, both readings (56a re-review): "“turkey and
 * gravy” could be Make-Ahead Turkey Gravy, or 2 dishes: Roast Turkey and
 * Make-Ahead Turkey Gravy. Say which (for 2, name each: “the turkey and
 * the gravy”); I changed nothing.", led by "On <the plan>,".
 */
function unclearNote(
  reading: DishReading,
  plan: NamedPlan,
  tail: string,
): string {
  const could =
    reading.found && "ambiguous" in reading.found
      ? reading.found.ambiguous
      : [];
  if (!reading.twoWays) {
    return `“${reading.dish}” could be more than one dish on ${thingLink(plan)}: ${namesWords(could.map((row) => row.name))}. Name the one to take off; ${tail}`;
  }
  const split = reading.twoWays;
  const each = split.map((piece) =>
    !piece.found
      ? `“${piece.dish}” (not on the plan)`
      : "row" in piece.found
        ? piece.found.row.name
        : `“${piece.dish}” (${piece.found.ambiguous.map((row) => row.name).join(" or ")})`,
  );
  const named = split.map((piece) => `the ${piece.dish}`);
  return `On ${thingLink(plan)}, “${reading.dish}” could be ${could[0].name}, or ${split.length} dishes: ${namesWords(each)}. Say which (for ${split.length}, name each: “${namesWords(named)}”); ${tail}`;
}

/** The ask's words for a row they found loosely (every word, a close name). */
function saidFor(reading: DishReading): string | undefined {
  return reading.how === "words" || reading.how === "close"
    ? reading.dish
    : undefined;
}

/** `splitHint` for each dish that has one, as a note's last sentences. */
function hintsFor(dishes: readonly string[]): string {
  return dishes
    .flatMap((dish) => splitHint(dish) ?? [])
    .map((hint) => ` ${hint}`)
    .join("");
}

/** “a”, “b” or “c”: the names, quoted, for a note. */
function quotedOr(names: readonly string[]): string {
  const quoted = names.map((name) => `“${name}”`);
  if (quoted.length <= 1) return quoted[0] ?? "";
  return `${quoted.slice(0, -1).join(", ")} or ${quoted[quoted.length - 1]}`;
}

/** A plan as the outcome names it. */
function refOf(plan: NamedPlan): ThingRef {
  return { type: plan.type, slug: plan.slug, name: plan.name };
}

/**
 * The answer's first sentence when the plan was found by its words or a
 * holiday's tag, not by its own name (review 3): "I took “christmas” to be
 * Christmas Baking (tagged Christmas)." `undefined` for an exact name.
 */
export function tookWords(called: string, plan: NamedPlan): string | undefined {
  if (plan.how === "name") return undefined;
  return `I took “${called}” to be the plan ${thingLink(plan)}${plan.how === "holiday" && plan.holiday ? ` (tagged ${plan.holiday})` : ""}.`;
}
