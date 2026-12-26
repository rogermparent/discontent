/**
 * Which of a recipe's words name something a guest avoids: "Sam: no nuts"
 * against a dish's ingredients, steps and name, by the list in
 * `avoidWords.ts`.
 *
 * **It never says a dish is safe.** It reads words, not labels, and it can miss
 * things: someone could be made ill by a word it doesn't know. So the three
 * answers are "names it", "check" and "found nothing", and whoever shows one
 * shows `AVOID_CAVEAT` beside it. There is no fourth, and no word like "safe",
 * "ok" or "free of" belongs anywhere near this.
 *
 * Wherever it can't tell, it says check:
 *
 * - a food that often holds the thing, or whose label has to be read;
 * - an "X or Y" line where only one side names it;
 * - "gluten-free flour": the line says it was left out, the packet decides;
 * - a line that links another recipe nobody handed over to read;
 * - something only the steps, a heading or the dish's own name mention;
 * - a word one letter away from a listed one, or with one inside it.
 *
 * What it does not read: a recipe's notes and description, how things are made
 * side by side in a kitchen, or a mill's "may contain". The page has to say so
 * too (`docs/who-cant-eat-what.md`).
 *
 * Pure. It goes through `ingredientNames`, so a page reads it on the server and
 * hands the answer over.
 */
import type { InstructionEntry, Recipe } from "../controller/types";
import {
  AVOID_KINDS,
  LABEL_FOODS,
  ORDINARY_WORDS,
  PLAIN_FOODS,
  TOOLS,
  type AvoidKey,
  type AvoidKind,
} from "./avoidWords";
import { editsBetween } from "./closeWord";
import { fold } from "./fold";
import { singular as singularName, stripMarkup } from "./ingredientNames";
import { readOrLine } from "./orLines";

export { AVOID_KINDS, type AvoidKey, type AvoidKind } from "./avoidWords";

/** Said wherever an answer is shown, whole. */
export const AVOID_CAVEAT =
  "This only reads the recipe's words against a list, and it can miss things. Finding nothing doesn't mean a dish is safe. Check the labels, and ask your guest.";

/** What a guest who eats this way avoids. */
export const AVOID_DIETS: Readonly<Record<string, readonly AvoidKey[]>> = {
  vegetarian: ["meat", "fish", "shellfish"],
  vegan: ["meat", "fish", "shellfish", "milk", "egg"],
};

export type AvoidLevel = "named" | "check";

/** Where a word was found: a line or a step as its index, counted from 0. */
export type AvoidWhere =
  { line: number } | { step: number } | { part: "name" | "garnish" };

export interface AvoidFinding {
  level: AvoidLevel;
  /** The recipe's own words: "heavy cream". */
  words: string;
  where: AvoidWhere;
  /** The line it is in, as a person reads it; absent for a step. */
  text?: string;
  /** Why it is one to check: "usually has cheese in it". */
  why?: string;
}

export interface AvoidReading {
  key: AvoidKey;
  /** `nothing-found` is not "safe": see the module note. */
  level: AvoidLevel | "nothing-found";
  /** What names it first, then what to check, in the recipe's order. */
  findings: AvoidFinding[];
}

export interface AvoidOptions {
  /** The recipes its lines link to, where the caller has them. */
  linked?: (
    slug: string,
  ) => Pick<Recipe, "name" | "ingredients" | "instructions"> | undefined;
}

/**
 * Singular, the same for the list and the line: "brownies" and "brownie",
 * "oats" (which `ingredientNames` leaves alone) and "oat".
 */
function singular(word: string): string {
  const cut = singularName(word)
    .replace(/ie$/, "y")
    /* "brioches" is cut to "brioch". */
    .replace(/(ch|sh|x|ss|z)e$/, "$1");
  return cut.length > 3 ? cut.replace(/([^s])s$/, "$1") : cut;
}

// --- words ------------------------------------------------------------------------

interface Token {
  /** Folded, no apostrophe; "" for punctuation, a number or a bracket. */
  raw: string;
  /** The same, singular. */
  word: string;
  /** As written. */
  text: string;
}

const TOKEN =
  /[\p{L}\p{M}]+(?:['’‘`´][\p{L}\p{M}]+)*['’‘]?|[&]|[^\s\p{L}\p{M}&-]+/gu;

/**
 * The text as words, with a gap wherever something else stands between two:
 * "butter, beans" is not butter beans.
 */
function tokens(text: string): Token[] {
  let words = SPLIT.get(text);
  if (!words) SPLIT.set(text, (words = split(text)));
  return words;
}

/** A recipe's texts, split once for all the things avoided (`readAvoid`). */
const SPLIT = new Map<string, Token[]>();

function split(text: string): Token[] {
  const plain = stripMarkup(text)
    .replace(/&nbsp;|\u00a0/gi, " ")
    .replace(/&(?:#8217|#x2019|#39|rsquo|apos);/gi, "’")
    .replace(/&(?:amp|#38|#x26);/gi, "&")
    .replace(/&[a-z]+;|&#\w+;/gi, " ")
    .replace(/https?:\/\/\S+/g, " , ");
  return [...plain.matchAll(TOKEN)].map(([part]) => {
    if (part === "&") return { raw: "and", word: "and", text: part };
    const raw = fold(part).replace(/[^\p{L}]+/gu, "");
    return raw && /\p{L}/u.test(part)
      ? { raw, word: singular(raw), text: part }
      : { raw: "", word: "", text: part };
  });
}

function phrases(list: string): string[][] {
  return list
    .split(",")
    .map((phrase) => phrase.trim().split(/\s+/).filter(Boolean))
    .filter((words) => words.length > 0);
}

type Meaning = { level: AvoidLevel | "not" | "free"; why?: string };

/** Phrases by their first word, the longest first. */
type Book = Map<string, Array<{ words: string[]; meaning: Meaning }>>;

function addTo(book: Book, list: string, meaning: Meaning) {
  for (const phrase of phrases(list)) {
    const words = phrase.map(singular);
    const at = book.get(words[0]) ?? [];
    /* The first said of a phrase stands: named, before a check. */
    if (at.some((each) => each.words.join(" ") === words.join(" "))) continue;
    at.push({ words, meaning });
    at.sort((a, b) => b.words.length - a.words.length);
    book.set(words[0], at);
  }
}

interface KindBook {
  kind: AvoidKind;
  book: Book;
  inside: string[];
  /** Its long single words, for a slip of the keyboard. */
  long: string[];
  /** Every word in its own lists. */
  own: ReadonlySet<string>;
  /** What `unlisted` made of a word before. */
  seen: Map<string, Meaning | undefined>;
}

const BOOKS: ReadonlyMap<AvoidKey, KindBook> = new Map(
  AVOID_KINDS.map((kind) => {
    const book: Book = new Map();
    addTo(book, TOOLS, { level: "not" });
    addTo(book, kind.free, { level: "free" });
    addTo(book, kind.named, { level: "named" });
    for (const [why, words] of kind.check) {
      addTo(book, words, { level: "check", why });
    }
    addTo(book, kind.not, { level: "not" });
    return [
      kind.key,
      {
        kind,
        book,
        inside: phrases(kind.inside).map(([stem]) => stem),
        long: phrases(kind.named)
          .filter((words) => words.length === 1 && words[0].length >= 6)
          .map(([word]) => singular(word)),
        own: new Set(
          [...book.values()].flatMap((entries) =>
            entries.flatMap(({ words }) => words),
          ),
        ),
        seen: new Map(),
      },
    ];
  }),
);

const LABELS: Book = (() => {
  const book: Book = new Map();
  addTo(book, TOOLS, { level: "not" });
  addTo(book, PLAIN_FOODS, { level: "not" });
  LABEL_FOODS.forEach(({ words }, index) =>
    addTo(book, words, { level: "check", why: String(index) }),
  );
  return book;
})();

const ORDINARY: ReadonlySet<string> = new Set(
  phrases(ORDINARY_WORDS).map(([word]) => singular(word)),
);

/** Every word any list knows, so a known word is never taken for a slip. */
const KNOWN: ReadonlySet<string> = new Set([
  ...ORDINARY,
  ...[LABELS, ...[...BOOKS.values()].map(({ book }) => book)].flatMap((book) =>
    [...book.values()].flatMap((entries) =>
      entries.flatMap(({ words }) => words),
    ),
  ),
]);

/**
 * Words that are as often what a cook does. At the start of a step's clause
 * they are ("Cream the sugar", "then roll it out").
 */
const VERBS = new Set([
  "cream",
  "roll",
  "toast",
  "batter",
  "crumble",
  "crumb",
  "mix",
  "skate",
  "glaze",
  "stock",
  "bread",
  "duck",
  "batch",
  "sponge",
  "crust",
  "rub",
  "dip",
  "spread",
  "top",
]);
/** And these are nearly always, in a step: "sprinkles" are the candy. */
const ONLY_VERBS = new Set(["sprinkle", "poke", "fluff", "punch"]);
/** One thing in a line, another in a step: clam shells, specks of butter. */
const ONLY_IN_LINES = new Set(["shell", "speck", "butt"]);
const BEFORE_VERB = new Set([
  "",
  "and",
  "then",
  "to",
  "you",
  "gently",
  "lightly",
  "or",
  "will",
  "just",
  "carefully",
  "now",
  "can",
  "should",
]);

interface Hit {
  meaning: Meaning;
  words: string;
  /** Where it starts among the words. */
  at: number;
}

/** Every phrase of `book` in the words, longest first, none overlapping. */
function hits(
  book: Book,
  words: readonly Token[],
  inStep: boolean,
  rest?: (token: Token) => Meaning | undefined,
): Hit[] {
  const out: Hit[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const token = words[i];
    if (!token.raw) continue;
    const found = (book.get(token.word) ?? []).find(({ words: phrase }) =>
      phrase.every((word, n) => words[i + n]?.word === word),
    );
    if (!found) {
      const meaning = rest?.(token);
      if (meaning) out.push({ meaning, words: token.text, at: i });
      continue;
    }
    const end = i + found.words.length;
    if (inStep && found.words.length === 1 && ONLY_IN_LINES.has(token.word)) {
      continue;
    }
    if (
      inStep &&
      found.words.length === 1 &&
      token.raw === token.word &&
      (ONLY_VERBS.has(token.word) ||
        (VERBS.has(token.word) && BEFORE_VERB.has(words[i - 1]?.raw ?? "")))
    ) {
      continue;
    }
    out.push({
      at: i,
      meaning: found.meaning,
      words: words
        .slice(i, end)
        .map(({ text }) => text)
        .join(" "),
    });
    i = end - 1;
  }
  return out;
}

/** A word nobody listed: one with a listed one inside it, or a letter away. */
function unlisted({ inside, long, own, seen }: KindBook, inStep: boolean) {
  const read = ({ raw, word }: Token, slips: boolean): Meaning | undefined => {
    if (own.has(word) || ORDINARY.has(word) || raw.length < 5) return undefined;
    const stem = inside.find((each) => raw.includes(each));
    if (stem) return { level: "check", why: `has “${stem}” in it` };
    if (!slips || KNOWN.has(word)) return undefined;
    const near = long.find((each) => editsBetween(word, each, 1) === 1);
    return near && word.length >= 6
      ? { level: "check", why: `may be a misspelling of “${near}”` }
      : undefined;
  };
  return (token: Token): Meaning | undefined => {
    /* Steps hold too many ordinary words to guess at slips: "thicken". */
    if (inStep) return read(token, false);
    if (!seen.has(token.raw)) seen.set(token.raw, read(token, true));
    return seen.get(token.raw);
  };
}

// --- reading ----------------------------------------------------------------------

type Found = Pick<AvoidFinding, "level" | "words" | "why">;

/** What one piece of text says of one kind. */
function readText(key: AvoidKey, text: string, inStep: boolean): Found[] {
  const kindBook = BOOKS.get(key)!;
  const words = tokens(text);
  const found = hits(kindBook.book, words, inStep, unlisted(kindBook, inStep));
  const out = found.flatMap(({ meaning, words: said, at }, index): Found[] => {
    if (meaning.level !== "named" && meaning.level !== "check") return [];
    /* "gluten-free flour", "vegan butter": the packet decides. */
    const mark = found
      .slice(0, index)
      .findLast((each) => each.meaning.level === "free");
    if (mark && words.slice(mark.at, at).every(({ raw }) => raw)) {
      const claim = mark.words.toLowerCase();
      return [
        {
          level: "check",
          words: `${claim} ${said}`,
          why: `called ${claim}: read its label`,
        },
      ];
    }
    return [
      {
        level: meaning.level,
        words: said,
        ...(meaning.why ? { why: meaning.why } : {}),
      },
    ];
  });
  if (inStep || out.length > 0) return dedupe(out);
  /* Nothing said of it: a food with a label of its own is still one to check. */
  for (const { meaning, words: said } of hits(LABELS, words, false)) {
    const label = meaning.why && LABEL_FOODS[Number(meaning.why)];
    if (label && label.keys.includes(key) && !ownKind(key, words)) {
      out.push({ level: "check", words: said, why: label.why });
      break;
    }
  }
  /* Nor is a brand nobody listed a food it can read: "Annie's shapes". */
  const brand = out.length === 0 && !ownKind(key, words) && BRAND.exec(text);
  if (brand) {
    out.push({
      level: "check",
      words: brand[0].trim(),
      why: "a brand this list doesn't know: read its label",
    });
  }
  return out;
}

/** "Annie's", "Oikos®": a name with a capital and an 's, or a trade mark. */
const BRAND =
  /[\p{L}\p{N}'’&-]+\s?[®™]|(?<![\p{L}'’])(?!Cook['’]s)\p{Lu}[\p{L}&]*['’]s(?![\p{L}'’])/u;

/** A line whose own words rule the kind out by name ("vegetable stock"). */
function ownKind(key: AvoidKey, words: readonly Token[]): boolean {
  return (
    (key === "meat" || key === "pork" || key === "alcohol") &&
    hits(BOOKS.get(key)!.book, words, false).some(
      ({ meaning }) => meaning.level === "not",
    )
  );
}

function dedupe(found: Found[]): Found[] {
  const seen = new Set<string>();
  return found.filter(({ words }) => {
    const key = fold(words);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const LINK = /\]\(\/recipe\/([^)\s?#]+)/g;

/** What one ingredient line says of one kind. */
function readLine(
  key: AvoidKey,
  raw: string,
  { linked }: AvoidOptions,
  visited: ReadonlySet<string>,
): Found[] {
  const found = readText(key, raw, false);
  const out = eitherSide(key, raw, found);
  for (const [, slug] of raw.matchAll(LINK)) {
    if (visited.has(slug)) continue;
    const recipe = linked?.(slug);
    if (!recipe) {
      if (out.length === 0) {
        out.push({
          level: "check",
          words: stripMarkup(raw).replace(/\s+/g, " ").trim(),
          why: "made from another recipe: look there too",
        });
      }
      continue;
    }
    const inner = readKind(
      key,
      recipe,
      { linked },
      new Set([...visited, slug]),
    ).findings;
    for (const { level, words, why } of inner) {
      out.push({
        level,
        words: `${words}, in ${recipe.name}`,
        ...(why ? { why } : {}),
      });
    }
  }
  return dedupe(out);
}

/** "butter or oil": named on one side only is one to check. */
function eitherSide(key: AvoidKey, raw: string, found: Found[]): Found[] {
  if (!found.some(({ level }) => level === "named")) return found;
  const read = readOrLine(raw);
  if (!read) return found;
  const sides = read.sides.map(({ text }) =>
    readText(key, text, false).some(({ level }) => level === "named"),
  );
  if (sides.every(Boolean)) return found;
  return found.map((each) =>
    each.level === "named"
      ? { ...each, level: "check", why: `the line says ${read.label}` }
      : each,
  );
}

/** Every step's text, in order, whatever group it is in. */
function stepTexts(entries: readonly InstructionEntry[] | undefined): string[] {
  return (entries ?? []).flatMap((entry) =>
    "instructions" in entry
      ? (entry.instructions ?? []).map(({ name, text }) =>
          [name, text].filter(Boolean).join(". "),
        )
      : [
          [entry.name, (entry as { text?: string }).text]
            .filter(Boolean)
            .join(". "),
        ],
  );
}

function readKind(
  key: AvoidKey,
  recipe: Partial<
    Pick<Recipe, "name" | "ingredients" | "instructions" | "drink">
  >,
  options: AvoidOptions,
  visited: ReadonlySet<string>,
): AvoidReading {
  const findings: AvoidFinding[] = [];
  const add = (found: Found[], where: AvoidWhere, text?: string) =>
    findings.push(
      ...found.map((each) => ({
        ...each,
        where,
        ...(text === undefined ? {} : { text }),
      })),
    );
  const readable = (raw: string) =>
    stripMarkup(raw).replace(/\s+/g, " ").trim();

  const headings: Array<[string, number]> = [];
  (recipe.ingredients ?? []).forEach(({ ingredient, type }, line) => {
    const raw = ingredient ?? "";
    if (type === "heading") headings.push([raw, line]);
    else add(readLine(key, raw, options, visited), { line }, readable(raw));
  });
  const garnish = recipe.drink?.garnish;
  if (garnish) {
    add(readText(key, garnish, false), { part: "garnish" }, readable(garnish));
  }

  /*
   * The lines are the list; a step, a heading or the name that names it when no
   * line does is one to check: "butter the pan", "Peanut noodles". So is a word
   * that may hold it, when the lines say nothing of it at all.
   */
  const lines = findings[0]?.level ?? "nothing-found";
  if (!findings.some(({ level }) => level === "named")) {
    const seen = new Set<string>();
    const elsewhere = (raw: string, step: boolean): Found[] =>
      readText(key, raw, step).flatMap(({ level, words, why }): Found[] => {
        if (level === "check" && lines !== "nothing-found") return [];
        if (seen.has(fold(words))) return [];
        seen.add(fold(words));
        return [
          {
            level: "check",
            words,
            why:
              level === "named" || !why
                ? "no ingredient line names it"
                : `${why}, and no ingredient line names it`,
          },
        ];
      });
    for (const [raw, line] of headings) {
      add(elsewhere(raw, true), { line }, readable(raw));
    }
    if (recipe.name) {
      add(elsewhere(recipe.name, true), { part: "name" }, recipe.name);
    }
    stepTexts(recipe.instructions).forEach((text, step) =>
      add(elsewhere(text, true), { step }),
    );
  }

  findings.sort(
    (a, b) => Number(a.level === "check") - Number(b.level === "check"),
  );
  return { key, level: findings[0]?.level ?? "nothing-found", findings };
}

/**
 * The recipe against each thing avoided. Hand it the recipe as it will be
 * cooked (`recipeOnPath`): every option it still holds is read.
 */
export function readAvoid(
  recipe: Partial<
    Pick<Recipe, "name" | "ingredients" | "instructions" | "drink">
  >,
  keys: readonly AvoidKey[],
  options: AvoidOptions = {},
): AvoidReading[] {
  SPLIT.clear();
  const read = keys.map((key) => readKind(key, recipe, options, new Set()));
  SPLIT.clear();
  return read;
}

/** "milk", "wheat or gluten". */
export function avoidLabel(key: AvoidKey): string {
  return BOOKS.get(key)!.kind.label;
}

/**
 * An answer in one line, never more than was read: "Names milk: heavy cream,
 * butter", "Check for tree nuts: pesto (usually made with nuts)", "Found no
 * words for sesame". Shown with `AVOID_CAVEAT`.
 */
export function avoidLine({ key, level, findings }: AvoidReading): string {
  const label = avoidLabel(key);
  if (level === "nothing-found") return `Found no words for ${label}`;
  const shown = findings.filter((finding) => finding.level === level);
  const list = shown.map(({ words, why }) =>
    level === "check" && why ? `${words} (${why})` : words,
  );
  const seen = [...new Set(list)];
  const more = seen.length - 3;
  const said =
    more > 0
      ? `${seen.slice(0, 3).join(", ")} and ${more} more`
      : seen.join(", ");
  return level === "named"
    ? `Names ${label}: ${said}`
    : `Check for ${label}: ${said}`;
}
