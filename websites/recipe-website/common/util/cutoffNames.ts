/**
 * 53c: a cut-off ingredient name settled from the recipe's own words
 * (Roger's d01 note: "something like butterm could look into instructions
 * to distinguish if it means butter or buttermilk").
 *
 * "1/4 cup butterm, at room temperature" names nothing anybody sells; its
 * steps say "add the buttermilk". When a line's name is not a known
 * ingredient and its last word is the start of exactly one word in the
 * recipe's steps, notes or other ingredient lines, the completion is
 * proposed: "buttermilk". Never applied here — the shopping tidy offers it
 * as a card and the edit page as a marked suggestion on the row, and a
 * person accepts it (`ai-changes-need-approval`).
 *
 * The rules (53c's Dc decisions, `agent-epic-53.md`):
 * - **A known name is never completed** (Dc1): the line's last word, or its
 *   whole name, is in the vocabulary — the aisle words, the gram chart's
 *   names, the bare names, the staples, `CUTOFF_KNOWN_EXTRA` — or in what
 *   the caller adds (the grams bank's entries). "butter" stays "butter"
 *   whatever the steps say.
 * - **Where words are read** (Dc2): steps (and their group names), the
 *   recipe's notes, and every other ingredient line. Not the title or the
 *   description: "Buttermilk Doughnuts" is no evidence for one line.
 * - **One word, or nothing** (Dc3): the cut-off word (3 letters or more)
 *   must be the start of the candidate with at least one letter more, a
 *   plural is the same word ("egg" → "eggs" is no completion), and an
 *   inflected form counts as its base ("buttered" is butter, "creamy"
 *   cream) when the base is a known word or in the recipe too. Two words
 *   left → nothing, and the reason names them ("fits both butter and
 *   buttermilk").
 * - **The completion must be an ingredient** (Dc4): a known name's last
 *   word, or the last word of another line's name, written in the recipe
 *   as such. "crea" with only "creamy" in the steps proposes nothing.
 * - **The word itself in the recipe** (Dc5): when the steps use the line's
 *   own word too ("masarep" beside "masarepa"), that is what the recipe
 *   calls it, and nothing is proposed.
 *
 * Pure, and safe in the browser: the edit page runs it on every render of
 * the ingredient rows.
 */
import type { Ingredient, InstructionEntry } from "../controller/types";
import { DEFAULT_AISLE_WORDS } from "./aisles";
import { fold } from "./fold";
import { BUILT_IN_GRAMS } from "./gramsChart";
import { BARE_NAMES, singular, stripMarkup } from "./ingredientNames";
import { DEFAULT_STAPLES } from "./makeable";
import { shoppingNameOf } from "./shoppingView";
import { stepPlainText } from "./stepPlainText";

/** What a recipe offers as evidence: its steps, notes and lines. */
export interface CutoffRecipe {
  ingredients?: readonly (Ingredient | string)[];
  instructions?: readonly InstructionEntry[];
  notes?: readonly string[];
}

/** Where the completing word was read, most telling first. */
export type CutoffWhere = "steps" | "notes" | "ingredients";

export const CUTOFF_WHERE_WORDS: Record<CutoffWhere, string> = {
  steps: "the recipe’s steps",
  notes: "the recipe’s notes",
  ingredients: "the recipe’s other ingredient lines",
};

/** A completion: the word, the name and the line with it in. */
export interface CutoffCompletion {
  status: "complete";
  /** The cut-off word as the line writes it: "butterm". */
  word: string;
  /** The word it completes to, as the recipe writes it: "buttermilk". */
  completion: string;
  /** The line's name with the word completed: "buttermilk". */
  name: string;
  /** The whole line with the word completed (markup kept). */
  text: string;
  where: CutoffWhere;
  /** "The recipe’s steps say buttermilk." */
  reason: string;
}

/** Why nothing is proposed. */
export type CutoffWhy =
  | "heading"
  | "unnamed"
  | "known"
  | "short"
  | "in-recipe"
  | "no-match"
  | "ambiguous"
  | "not-an-ingredient";

export interface CutoffNone {
  status: "none";
  why: CutoffWhy;
  word?: string;
  /** The words a prefix fitted, when that is why (`ambiguous`). */
  candidates?: string[];
  reason: string;
}

export type CutoffAnswer = CutoffCompletion | CutoffNone;

/** The shortest cut-off word that is read as one (Dc3). */
export const CUTOFF_MIN_LETTERS = 3;

// --- the vocabulary ------------------------------------------------------------

function wordsOf(text: string): string[] {
  return fold(text)
    .replace(/['’]/g, "")
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
}

/**
 * Words that are whole names the lists below lack, each a real word that is
 * also the start of another (Dc1, measured on the corpus): "pork butt" is
 * no cut-off butter, "pork mince" no cut-off "minced". Cuts of meat, mostly.
 */
export const CUTOFF_KNOWN_EXTRA: readonly string[] = [
  "butt",
  "mince",
  "hock",
  "shank",
  "loin",
  "chuck",
  "rump",
  "flank",
  "chop",
  "tip",
];

/**
 * What counts as known (Dc1), singular and folded: `words` — every word of
 * a known name, which a line's word must not be to be completed — and
 * `heads`, each known name's last word, which a completion must be (or be a
 * head of another line in the recipe) to be offered (Dc4). A descriptor in
 * a known phrase ("minced garlic") is a word, never a head.
 */
export interface CutoffVocabulary {
  words: ReadonlySet<string>;
  heads: ReadonlySet<string>;
}

function vocabularyOf(names: readonly string[]): CutoffVocabulary {
  const words = new Set<string>();
  const heads = new Set<string>();
  for (const name of names) {
    const each = wordsOf(name).map(singular);
    for (const word of each) words.add(word);
    if (each.length > 0) heads.add(each[each.length - 1]);
  }
  return { words, heads };
}

let builtIn: CutoffVocabulary | undefined;

/**
 * The built-in vocabulary: the aisle list's entries, the gram chart's keys,
 * the bare names and their kinds, the staples and `CUTOFF_KNOWN_EXTRA`.
 */
export function builtInVocabulary(): CutoffVocabulary {
  builtIn ??= vocabularyOf([
    ...Object.keys(DEFAULT_AISLE_WORDS),
    ...Object.keys(BUILT_IN_GRAMS),
    ...Object.entries(BARE_NAMES).flat(),
    ...DEFAULT_STAPLES,
    ...CUTOFF_KNOWN_EXTRA,
  ]);
  return builtIn;
}

/** The built-in vocabulary with the caller's names added (a bank's keys). */
export function cutoffVocabulary(
  extra: Iterable<string> = [],
): CutoffVocabulary {
  const base = builtInVocabulary();
  const added = vocabularyOf([...extra]);
  if (added.words.size === 0) return base;
  return {
    words: new Set([...base.words, ...added.words]),
    heads: new Set([...base.heads, ...added.heads]),
  };
}

// --- reading the recipe -----------------------------------------------------------

function lineText(line: Ingredient | string): string {
  return typeof line === "string" ? line : (line.ingredient ?? "");
}

/** Two lines that read alike, stored markup or not (a list item's text). */
function sameLine(a: string, b: string): boolean {
  const read = (text: string) =>
    fold(stripMarkup(text)).replace(/\s+/g, " ").trim();
  return read(a) === read(b);
}

function isHeading(line: Ingredient | string): boolean {
  return typeof line !== "string" && line.type === "heading";
}

function stepTexts(entries: readonly InstructionEntry[] | undefined): string[] {
  return (entries ?? []).flatMap((entry) =>
    "instructions" in entry
      ? [entry.name ?? "", ...stepTexts(entry.instructions)]
      : [stepPlainText(entry.text)],
  );
}

/** Each place's words, folded, in order. */
interface Evidence {
  where: CutoffWhere;
  words: string[];
}

function evidenceOf(
  recipe: CutoffRecipe,
  skip: number | undefined,
  own: string,
) {
  const others = (recipe.ingredients ?? []).filter(
    (line, index) =>
      index !== skip && (skip !== undefined || !sameLine(lineText(line), own)),
  );
  const evidence: Evidence[] = [
    { where: "steps", words: stepTexts(recipe.instructions).flatMap(wordsOf) },
    {
      where: "notes",
      words: (recipe.notes ?? []).flatMap((note) =>
        wordsOf(stepPlainText(note)),
      ),
    },
    {
      where: "ingredients",
      words: others.flatMap((line) => wordsOf(stripMarkup(lineText(line)))),
    },
  ];
  /* The other lines' names' last words: ingredients by this recipe's say. */
  const lineHeads = new Set(
    others.flatMap((line) => {
      if (isHeading(line)) return [];
      const named = shoppingNameOf(stripMarkup(lineText(line)));
      const words = named.requirement?.alternatives.flatMap((name) =>
        name.words.length ? [name.words[name.words.length - 1]] : [],
      );
      return (words ?? []).flatMap(wordsOf).map(singular);
    }),
  );
  return { evidence, lineHeads };
}

// --- forms ------------------------------------------------------------------------

const INFLECTIONS = ["y", "ed", "d", "ing", "ly", "s", "es"] as const;

/**
 * `word` read as an inflected form of `base` (Dc3): "buttered" of butter,
 * "creamy" of cream, "chopped" of chop, "baking" of bake.
 */
function isFormOf(word: string, base: string): boolean {
  if (word === base || !word.startsWith(base.replace(/e$/, ""))) return false;
  for (const ending of INFLECTIONS) {
    if (word === base + ending) return true;
    if (word === base + base.at(-1) + ending) return true;
    if (base.endsWith("e") && word === base.slice(0, -1) + ending) return true;
  }
  return false;
}

/** The base an inflected word is read as, among the words given. */
function baseAmong(word: string, bases: Iterable<string>): string | undefined {
  for (const base of bases) {
    if (base.length >= CUTOFF_MIN_LETTERS && isFormOf(word, base)) return base;
  }
  return undefined;
}

/** A word that reads as a description or an action, not a thing. */
const DERIVED_RE = /(?:ed|ing|ly|y)$/;

// --- the helper -------------------------------------------------------------------

function none(
  why: CutoffWhy,
  reason: string,
  extra: Partial<CutoffNone> = {},
): CutoffNone {
  return { status: "none", why, reason, ...extra };
}

function matchCase(written: string, completion: string): string {
  if (written === written.toUpperCase() && written.length > 1) {
    return completion.toUpperCase();
  }
  if (written[0] && written[0] === written[0].toUpperCase()) {
    return completion[0].toUpperCase() + completion.slice(1);
  }
  return completion;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The completion of a line's cut-off name from its recipe, or why there is
 * none. `index` is the line's place in `recipe.ingredients` (that line is
 * not its own evidence); without it, lines with the same text are skipped.
 * `known` is the vocabulary (`cutoffVocabulary`), built in by default.
 */
export function completeCutoffName(
  line: Ingredient | string,
  recipe: CutoffRecipe,
  {
    index,
    known = builtInVocabulary(),
  }: { index?: number; known?: CutoffVocabulary } = {},
): CutoffAnswer {
  if (isHeading(line)) return none("heading", "A heading names nothing.");
  const text = lineText(line);
  const plain = stripMarkup(text);
  const named = shoppingNameOf(plain);
  const name = named.requirement?.alternatives[0];
  if (!name || name.words.length === 0) {
    return none("unnamed", "The line names no ingredient that reads.");
  }
  const nameWords = name.words.flatMap(wordsOf);
  const last = nameWords[nameWords.length - 1];
  if (!last) return none("unnamed", "The line names no ingredient that reads.");
  /* The word as the line writes it, last first: "Butterm" for `butterm`. */
  const written = [...plain.matchAll(/\p{L}[\p{L}'’]*/gu)]
    .map((match) => match[0])
    .reverse()
    .find((each) => {
      const folded = wordsOf(each).join("");
      return folded === last || singular(folded) === last;
    });
  if (!written) {
    return none("unnamed", "The line's name is not written in it as a word.");
  }
  const word = wordsOf(written).join("");
  if (
    known.words.has(last) ||
    known.words.has(singular(word)) ||
    named.key.split(" ").every((each) => known.words.has(each))
  ) {
    return none("known", `“${written}” is a known ingredient name.`, { word });
  }
  if (word.length < CUTOFF_MIN_LETTERS) {
    return none(
      "short",
      `“${written}” is too short to complete (${CUTOFF_MIN_LETTERS} letters or more).`,
      { word },
    );
  }
  const { evidence, lineHeads } = evidenceOf(recipe, index, text);
  const all = evidence.flatMap((each) => each.words);
  if (all.some((each) => each === word || singular(each) === singular(word))) {
    return none(
      "in-recipe",
      `The recipe itself says “${written}” elsewhere: that is what it calls it.`,
      { word },
    );
  }
  const isIngredient = (identity: string) =>
    known.heads.has(identity) ||
    (lineHeads.has(identity) && !DERIVED_RE.test(identity));
  /* Every word the cut-off starts, by what it is (its singular), with the
   * forms seen and where first. */
  const found = new Map<
    string,
    { forms: Map<string, number>; where: CutoffWhere }
  >();
  for (const place of evidence) {
    for (const each of place.words) {
      if (each.length <= word.length || !each.startsWith(word)) continue;
      const identity = singular(each);
      if (identity === singular(word)) continue;
      const entry = found.get(identity) ?? {
        forms: new Map<string, number>(),
        where: place.where,
      };
      entry.forms.set(each, (entry.forms.get(each) ?? 0) + 1);
      found.set(identity, entry);
    }
  }
  if (found.size === 0) {
    return none(
      "no-match",
      `No word in the recipe's steps, notes or other lines starts with “${written}”.`,
      { word },
    );
  }
  /* An inflected word counts as its base (Dc3): "buttered" is butter when
   * butter is a word here or a known one. */
  const bases = [...found.keys()];
  const order: CutoffWhere[] = ["steps", "notes", "ingredients"];
  const identities = new Map<
    string,
    { forms: Map<string, number>; seen: string[]; where: CutoffWhere }
  >();
  const knownHere = [...known.words].filter((each) => each.startsWith(word));
  for (const [identity, entry] of found) {
    const base =
      baseAmong(identity, bases) ?? baseAmong(identity, knownHere) ?? identity;
    const into = identities.get(base) ?? {
      forms: new Map<string, number>(),
      seen: [],
      where: entry.where,
    };
    if (base === identity) {
      for (const [form, n] of entry.forms) into.forms.set(form, n);
    }
    into.seen.push(...entry.forms.keys());
    if (order.indexOf(entry.where) < order.indexOf(into.where)) {
      into.where = entry.where;
    }
    identities.set(base, into);
  }
  if (identities.size > 1) {
    const candidates = [...identities.keys()].sort();
    const list = `${candidates.slice(0, -1).join(", ")} and ${candidates.at(-1)}`;
    return none(
      "ambiguous",
      `“${written}” fits both ${list} in the recipe: not one word.`,
      { word, candidates },
    );
  }
  const [[identity, entry]] = [...identities];
  /* Dc4: the completion is a thing to buy, written in the recipe as such —
   * not "creamy" for "crea", nor "cream" read off "creamy" alone. */
  if (entry.forms.size === 0 || !isIngredient(identity)) {
    const seen = [...new Set(entry.seen)];
    return none(
      "not-an-ingredient",
      `“${written}” starts only “${seen.join("”, “")}” in the recipe, which names no ingredient.`,
      { word, candidates: seen },
    );
  }
  /* The form the recipe writes most, the first seen on a tie. */
  const completion = [...entry.forms.entries()].sort(
    (a, b) => b[1] - a[1],
  )[0][0];
  const label = named.label;
  const at = label.toLowerCase().lastIndexOf(last);
  return {
    status: "complete",
    word: written,
    completion,
    name:
      at >= 0
        ? `${label.slice(0, at)}${completion}${label.slice(at + last.length)}`
        : completion,
    text: replaceLast(text, written, matchCase(written, completion)),
    where: entry.where,
    reason: `${capitalize(CUTOFF_WHERE_WORDS[entry.where])} say ${completion}.`,
  };
}

/** The last `word` in `text` (between non-letters) put as `by`. */
function replaceLast(text: string, word: string, by: string): string {
  const pattern = new RegExp(
    `(?<!\\p{L})${escapeRegExp(word)}(?!\\p{L})`,
    "gu",
  );
  let at = -1;
  for (const match of text.matchAll(pattern)) at = match.index;
  return at < 0
    ? text
    : `${text.slice(0, at)}${by}${text.slice(at + word.length)}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** One line's completion, by its place in the list. */
export interface CutoffSuggestion extends CutoffCompletion {
  index: number;
  /** The line as it is now: the suggestion is for it, and goes when it changes. */
  before: string;
}

/** Every line of a recipe that has a completion (the edit page's rows). */
export function cutoffSuggestions(
  recipe: CutoffRecipe,
  { known }: { known?: CutoffVocabulary } = {},
): CutoffSuggestion[] {
  return (recipe.ingredients ?? []).flatMap((line, index) => {
    const answer = completeCutoffName(line, recipe, {
      index,
      ...(known ? { known } : {}),
    });
    return answer.status === "complete"
      ? [{ ...answer, index, before: lineText(line) }]
      : [];
  });
}

// --- the shopping tidy (53c) -------------------------------------------------------

/** A tidy row as this reads it: its number, items and name. */
export interface CutoffTidyRow {
  n: number;
  ids: readonly string[];
  name: string;
}

/** A shopping item as this reads it (`ShoppingItem`'s fields it needs). */
export interface CutoffTidyItem {
  id: string;
  text: string;
  recipe?: string;
  line?: number;
  for?: readonly { slug: string }[];
}

/**
 * A rename the tidy offers before the model's (53c), in the model's answer
 * shape so the same structural check reads it (`checkTidyAnswer`).
 */
export interface CutoffTidyAnswer {
  kind: "rename";
  title: string;
  reason: string;
  ops: [{ op: "rename"; rows: [number]; text: string }];
  confidence: 1;
}

/**
 * The tidy's renames from the recipes' own words: a row whose recipe lines
 * that complete all complete to the same name (and at least one does) is
 * offered that name. A row two recipes would complete apart, or a typed-in
 * row, is offered nothing.
 */
export function tidyCutoffRenames(
  rows: readonly CutoffTidyRow[],
  items: readonly CutoffTidyItem[],
  recipes: ReadonlyMap<string, CutoffRecipe>,
  { known }: { known?: CutoffVocabulary } = {},
): CutoffTidyAnswer[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const out: CutoffTidyAnswer[] = [];
  for (const row of rows) {
    const found: CutoffCompletion[] = [];
    for (const id of row.ids) {
      const item = byId.get(id);
      if (!item) continue;
      const slug = item.for?.length ? item.for.at(-1)!.slug : item.recipe;
      const recipe = slug ? recipes.get(slug) : undefined;
      if (!recipe) continue;
      const atLine =
        item.line !== undefined &&
        sameLine(lineText(recipe.ingredients?.[item.line] ?? ""), item.text)
          ? item.line
          : undefined;
      const answer = completeCutoffName(item.text, recipe, {
        ...(atLine !== undefined ? { index: atLine } : {}),
        ...(known ? { known } : {}),
      });
      if (answer.status === "complete") found.push(answer);
    }
    const names = new Set(found.map((each) => each.name.toLowerCase()));
    if (found.length === 0 || names.size !== 1) continue;
    const [first] = found;
    if (first.name.toLowerCase() === row.name.toLowerCase()) continue;
    out.push({
      kind: "rename",
      title: `Rename ${row.name} to ${first.name}`,
      reason: `${first.reason.replace(/\.$/, "")}: “${first.word}” is cut off.`,
      ops: [{ op: "rename", rows: [row.n], text: first.name }],
      confidence: 1,
    });
  }
  return out;
}
