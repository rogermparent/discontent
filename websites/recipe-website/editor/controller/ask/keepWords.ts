/**
 * Ask keeps its words (62c): the code backstop behind the prompt's rule.
 *
 * The real-model check (qwen) answered "christmas cookies with molasses"
 * with `/tags/christmas`: grounded, and the cookies and the molasses gone.
 * `keepQuestionWords` reads the question's content words against what an
 * answer's query already says — its words, its field values, each positive
 * tag's names (slug, label, aliases) and its ancestors' — and puts back
 * what it dropped:
 *
 * 1. A tag the words name more narrowly takes its place (`tag:christmas` →
 *    `tag:christmas-cookies`) — a term below it, or one whose name holds
 *    its name — when some recipe carries it (Dc1).
 * 2. A left-over word that names a term with a record (`drinks`, `quick`)
 *    becomes `tag:<slug>`; "cocktail" names the drink root (Dc2).
 * 3. On a tag page's answer, every other left-over word goes back as free
 *    text, as typed (Dc2). On a search answer, only a known ingredient goes
 *    back, as `ingredient:<word>`, and any other word stays out (Dc6).
 *
 * Nothing added may empty the page: each addition is checked against the
 * corpus (`matching`: every free word required when the answer passes that
 * way, else any one, as the search's `suggest` reads them), and a word that
 * would is left out (`missed`, Dc3; the label names it for a tag page's
 * answer). A question with a negation ("without nuts", "gluten-free", not
 * "no-bake") is left as the model answered it: putting its words back as
 * wanted would say the opposite (Dc4).
 *
 * `repairOr` is the other half (Dc5): the query language ORs only filter
 * terms — a bare word in an OR is dropped from it and becomes required free
 * text — so a bare word beside an OR that is a tag becomes `tag:<slug>`, and
 * one that is a recipe slug is dropped with its OR.
 *
 * Pure: the vocabulary is handed in, as `answer.ts`'s.
 */
import {
  fieldMatches,
  filterTerms,
  fold,
  matchesFilter,
  parseQuery,
} from "recipe-website-common/components/SearchForm/queryLanguage";
import type { AskVocabulary } from "./answer";

/**
 * Words that carry no subject: question words, the request's own words,
 * the kinds' generic nouns. "Drinks" is not here — it names the drink root.
 */
export const ASK_STOPWORDS: ReadonlySet<string> = new Set(
  (
    "a an the and or of for to in on at by from with into onto using use up " +
    "i me my we our us you your it its this that these those some any all " +
    "what which who how where when why do does did can could should would " +
    "will shall is are was be been am have has had get got give make made " +
    "making show find list want need like love try good great best nice new " +
    "please recipe recipes dish dishes idea ideas something anything things " +
    "thing one ones kind kinds type types sort food foods meal meals " +
    "minute minutes min mins hour hours under less than more about around " +
    "really very just also maybe there here them they then so as if"
  ).split(" "),
);

/** Dropped words tried at most per Ask, in the question's order. */
export const ASK_KEEP_WORDS = 8;

/** Words that turn what follows around: the backstop leaves the answer be. */
const NEGATIONS: ReadonlySet<string> = new Set([
  "without",
  "no",
  "not",
  "nothing",
  "except",
  "excluding",
  "minus",
  "free",
  "isnt",
  "dont",
  "doesnt",
]);

/** Words that name a kind's root under another name. */
const ROOT_WORDS: Readonly<Record<string, string>> = {
  cocktail: "drink",
  beverage: "drink",
};

/**
 * A word's plural-blind stem: "cookies" and "cookie" are one, "dishes" is
 * "dish", "molasses" stays itself on both sides. Only ever compared with
 * another stem, so it need not be a word.
 */
export function wordStem(word: string): string {
  let stem = word;
  if (stem.length > 3) {
    if (/(?:ss|x|z|ch|sh)es$/.test(stem)) stem = stem.slice(0, -2);
    else if (/oes$/.test(stem)) stem = stem.slice(0, -2);
    else if (/[^su]s$/.test(stem)) stem = stem.slice(0, -1);
  }
  if (stem.length > 3 && stem.endsWith("ie")) stem = `${stem.slice(0, -2)}y`;
  return stem;
}

/** Folded words, apostrophes and a possessive "'s" dropped, hyphens split. */
function rawWords(text: string): string[] {
  return fold(text)
    .replace(/['’]s\b/g, "")
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

interface Word {
  word: string;
  stem: string;
}

/** The question's content words, in order, once each (by stem). */
export function contentWords(question: string): Word[] {
  const seen = new Set<string>();
  const out: Word[] = [];
  for (const word of rawWords(question)) {
    /* A negation word that got this far is half a compound ("no-bake"). */
    if (ASK_STOPWORDS.has(word) || NEGATIONS.has(word) || /^\d+$/.test(word))
      continue;
    const stem = wordStem(word);
    if (seen.has(stem)) continue;
    seen.add(stem);
    out.push({ word, stem });
  }
  return out;
}

/**
 * "without nuts", "sugar free", "gluten-free", "not spicy" — but not a
 * compound that only starts with one: "no-bake", "free-range".
 */
export function hasNegation(question: string): boolean {
  return fold(question)
    .split(/\s+/)
    .some((token) => {
      const parts = rawWords(token);
      if (parts.length === 0) return false;
      /* A hyphenated compound negates only as "<x>-free". */
      if (parts.length > 1 && /\p{L}-\p{L}/u.test(token)) {
        return parts[parts.length - 1] === "free";
      }
      return parts.some((part) => NEGATIONS.has(part));
    });
}

/** A name's content stems: "Mac and Cheese" is mac, cheese. */
function nameStems(name: string): string[] {
  return rawWords(name)
    .filter((word) => !ASK_STOPWORDS.has(word) && !NEGATIONS.has(word))
    .map(wordStem);
}

/** Each of a term's names (slug, label, aliases) as its stems. */
function termNames(vocabulary: AskVocabulary, slug: string): string[][] {
  const term = vocabulary.model.terms.get(slug);
  const names = [slug, term?.label ?? "", ...(term?.aliases ?? [])];
  return names.map(nameStems).filter((stems) => stems.length > 0);
}

/** Every stem `slug` and its ancestors are called by. */
function lineStems(vocabulary: AskVocabulary, slug: string): string[] {
  return vocabulary.model
    .ancestors(slug)
    .flatMap((up) => termNames(vocabulary, up).flat());
}

// --- atoms ------------------------------------------------------------------

interface Atom {
  text: string;
  /** Paren depth the atom sits at; a paren is its own atom. */
  depth: number;
}

/**
 * The query's atoms, as the search's tokenizer splits them: whitespace and
 * parens split, a quote suspends both; each paren is an atom of its own.
 */
function scanAtoms(raw: string): Atom[] {
  const atoms: Atom[] = [];
  let depth = 0;
  let i = 0;
  while (i < raw.length) {
    const char = raw[i];
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (char === "(" || char === ")") {
      if (char === ")") depth = Math.max(0, depth - 1);
      atoms.push({ text: char, depth });
      if (char === "(") depth += 1;
      i += 1;
      continue;
    }
    const start = i;
    while (i < raw.length) {
      const c = raw[i];
      if (c === '"') {
        i += 1;
        while (i < raw.length && raw[i] !== '"') i += 1;
        if (i < raw.length) i += 1;
        continue;
      }
      if (/[\s()]/.test(c)) break;
      i += 1;
    }
    atoms.push({ text: raw.slice(start, i), depth });
  }
  return atoms;
}

const isOr = (atom: Atom | undefined) => atom?.text.toUpperCase() === "OR";
const isOperator = (text: string) =>
  ["AND", "OR", "NOT"].includes(text.toUpperCase());

/** A bare positive word: no field, no negation, no quote, not an operator. */
function isBareWord(text: string): boolean {
  return (
    text !== "(" && text !== ")" && !/^-|[":]/.test(text) && !isOperator(text)
  );
}

/** Atoms back into a query: one space between, none inside a paren. */
function joinAtoms(atoms: string[]): string {
  return atoms.join(" ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
}

/** Drop an OR with nothing to join, and an empty pair of parens. */
function tidyAtoms(atoms: string[]): string[] {
  let list = atoms;
  for (;;) {
    const next = list.filter((text, index) => {
      if (text.toUpperCase() === "OR") {
        const before = list[index - 1];
        const after = list[index + 1];
        return !(
          before === undefined ||
          before === "(" ||
          before.toUpperCase() === "OR" ||
          after === undefined ||
          after === ")"
        );
      }
      if (text === "(" && list[index + 1] === ")") return false;
      if (text === ")" && list[index - 1] === "(") return false;
      return true;
    });
    if (next.length === list.length) return next;
    list = next;
  }
}

export interface RepairedOr {
  q: string;
  /** What changed, for the log: `mezcal-margarita (a recipe) dropped`. */
  changes: string[];
}

/**
 * A bare word beside an OR is no alternative (the search ORs filter terms
 * only): a tag's name becomes `tag:<slug>`, a recipe's slug is dropped with
 * its OR (Dc5 — opening that recipe would discard the rest of the answer).
 * Any other bare word is left as the model wrote it.
 */
export function repairOr(q: string, vocabulary: AskVocabulary): RepairedOr {
  const atoms = scanAtoms(q);
  if (!atoms.some(isOr)) return { q, changes: [] };
  const recipeSlugs = new Set(vocabulary.recipes.map((recipe) => recipe.slug));
  const out: Array<string | undefined> = atoms.map((atom) => atom.text);
  const changes: string[] = [];
  atoms.forEach((atom, index) => {
    if (!isBareWord(atom.text)) return;
    const prev = atoms[index - 1];
    const next = atoms[index + 1];
    if (!isOr(prev) && !isOr(next)) return;
    const slug = vocabulary.model.resolve(atom.text);
    if (slug) {
      out[index] = `tag:${slug}`;
      changes.push(`${atom.text} → tag:${slug}`);
      return;
    }
    if (recipeSlugs.has(fold(atom.text))) {
      out[index] = undefined;
      changes.push(`${atom.text} (a recipe) dropped`);
    }
  });
  if (changes.length === 0) return { q, changes };
  const kept = tidyAtoms(out.filter((text): text is string => !!text));
  return { q: joinAtoms(kept), changes };
}

// --- the corpus check ----------------------------------------------------------

/** `fieldMatches`' words: folded, split at anything not a letter or digit. */
function hayWords(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * The corpus as the check reads it, folded once per Ask (the 62c review: a
 * fold of every line per word cost ~46 ms a word on the real corpus).
 */
interface CheckCorpus {
  /** Each recipe's distinct words: name, description, tags, ingredients. */
  words: ReadonlyArray<readonly string[]>;
  /** Every distinct word of an ingredient line. */
  ingredientWords: readonly string[];
  /** The recipes a free word meets (a word start, `fieldMatches`' rule). */
  hits(word: string): ReadonlySet<number>;
}

function checkCorpus(vocabulary: AskVocabulary): CheckCorpus {
  const ingredientWords = new Set<string>();
  const words = vocabulary.recipes.map((recipe) => {
    const own = new Set<string>();
    for (const field of [
      recipe.name,
      recipe.description ?? "",
      ...(recipe.tags ?? []),
    ]) {
      for (const word of hayWords(field)) own.add(word);
    }
    for (const line of recipe.ingredients ?? []) {
      for (const word of hayWords(line)) {
        own.add(word);
        ingredientWords.add(word);
      }
    }
    return [...own];
  });
  const cache = new Map<string, Set<number>>();
  return {
    words,
    ingredientWords: [...ingredientWords],
    hits(word) {
      let found = cache.get(word);
      if (!found) {
        found = new Set<number>();
        words.forEach((own, index) => {
          if (own.some((each) => each.startsWith(word))) found?.add(index);
        });
        cache.set(word, found);
      }
      return found;
    },
  };
}

/**
 * The recipes (by index) that answer `q`, from `pool` when given. Strict:
 * every free word required. Lenient: any one of them, as the search's
 * `suggest` does (`searchIndex.ts`) — the reading a query whose free words
 * don't all meet one recipe is checked by, so a check is never skipped.
 */
function matching(
  q: string,
  vocabulary: AskVocabulary,
  corpus: CheckCorpus,
  strict: boolean,
  pool?: readonly number[],
): number[] {
  const { text, filter } = parseQuery(q);
  const words = hayWords(text).map((word) => corpus.hits(word));
  const indexes = pool ?? vocabulary.recipes.map((_, index) => index);
  return indexes.filter((index) => {
    if (words.length > 0) {
      const meets = (hits: ReadonlySet<number>) => hits.has(index);
      if (strict ? !words.every(meets) : !words.some(meets)) return false;
    }
    return matchesFilter(
      vocabulary.recipes[index],
      filter,
      vocabulary.resolver,
    );
  });
}

/** Every term some recipe carries, with its ancestors. */
function usedTerms(vocabulary: AskVocabulary): Set<string> {
  const used = new Set<string>();
  for (const recipe of vocabulary.recipes) {
    for (const tag of recipe.tags ?? []) {
      const slug = vocabulary.model.resolve(tag);
      if (!slug || used.has(slug)) continue;
      for (const up of vocabulary.model.ancestors(slug)) used.add(up);
    }
  }
  return used;
}

/** The positive `tag:` terms of `q`, resolved. */
function positiveTags(q: string, vocabulary: AskVocabulary): string[] {
  const slugs: string[] = [];
  for (const term of filterTerms(parseQuery(q).filter)) {
    const { node } = term;
    if (term.negated || node.type !== "text" || node.field !== "tag") continue;
    const slug = vocabulary.model.resolve(node.value);
    if (slug && !slugs.includes(slug)) slugs.push(slug);
  }
  return slugs;
}

/** What `q` already says, as stems: its words and its terms' lines. */
function coveredStems(q: string, vocabulary: AskVocabulary): Set<string> {
  const covered = new Set(rawWords(q).map(wordStem));
  for (const slug of positiveTags(q, vocabulary)) {
    for (const stem of lineStems(vocabulary, slug)) covered.add(stem);
  }
  for (const term of filterTerms(parseQuery(q).filter)) {
    const { node } = term;
    if (node.type !== "text" || node.field !== "group") continue;
    for (const group of vocabulary.groups) {
      if (
        fold(group.slug) === node.value ||
        fieldMatches(group.name, node.value)
      )
        for (const word of rawWords(group.name)) covered.add(wordStem(word));
    }
  }
  return covered;
}

/** `q` with `tag:<from>` (any spelling, positive) written as `tag:<to>`. */
function retag(
  q: string,
  from: string,
  to: string,
  vocabulary: AskVocabulary,
): string {
  const atoms = scanAtoms(q).map((atom) => {
    const match = /^tag:(.+)$/i.exec(atom.text);
    if (!match) return atom.text;
    const value = match[1].replace(/"/g, "");
    return vocabulary.model.resolve(value) === from ? `tag:${to}` : atom.text;
  });
  return joinAtoms(atoms);
}

/** `q` and one more atom, ANDed with the whole of it. */
function withAtom(q: string, atom: string): string {
  if (!q) return atom;
  const topOr = scanAtoms(q).some((each) => each.depth === 0 && isOr(each));
  return topOr ? `(${q}) ${atom}` : `${q} ${atom}`;
}

export interface KeptWords {
  /** The query with the question's words put back (`q` when none were). */
  q: string;
  /** The question's words the answer had dropped and could not get back. */
  missed: string[];
  /** Whether `q` changed. */
  changed: boolean;
}

export interface KeepOptions {
  /**
   * Put back a word no term or ingredient places as free text: a tag page's
   * answer only (the qwen failure). A search answer gets only `tag:` and
   * `ingredient:` terms back — a context word ("weeknight") required as
   * free text could shrink a good answer to a sliver (Dc6).
   */
  freeWords: boolean;
}

/**
 * `q` (an answer's query, or `tag:<slug>` for a tag page) with the
 * question's dropped words put back — see the module comment.
 */
export function keepQuestionWords(
  q: string,
  question: string,
  vocabulary: AskVocabulary,
  { freeWords }: KeepOptions,
): KeptWords {
  const unchanged: KeptWords = { q, missed: [], changed: false };
  if (hasNegation(question)) return unchanged;
  const words = contentWords(question);
  const questionStems = new Set(words.map((word) => word.stem));
  let covered = coveredStems(q, vocabulary);
  /* At most `ASK_KEEP_WORDS` words are tried (a 300-character question). */
  let leftover = words
    .filter((word) => !covered.has(word.stem))
    .slice(0, ASK_KEEP_WORDS);
  if (leftover.length === 0) return unchanged;

  let used: Set<string> | undefined;
  const isUsed = (slug: string) => {
    if (!used) used = usedTerms(vocabulary);
    return used.has(slug);
  };
  /* Every addition must leave a recipe (Dc3). Strictly — every free word
     required — when the answer as it stands passes that way; else as the
     search reads free words, any one of them (the 62c review: a check is
     never skipped). A strict append only narrows, so it is checked against
     the recipes that still answer. */
  const corpus = checkCorpus(vocabulary);
  let pool = matching(q, vocabulary, corpus, true);
  const strict = pool.length > 0;
  const keeps = (next: string, append: boolean): boolean => {
    const found = matching(
      next,
      vocabulary,
      corpus,
      strict,
      strict && append ? pool : undefined,
    );
    if (found.length === 0) return false;
    if (strict) pool = found;
    return true;
  };
  let current = q;
  const refresh = () => {
    covered = coveredStems(current, vocabulary);
    leftover = leftover.filter((word) => !covered.has(word.stem));
  };

  /* 1. A tag the words name more narrowly (Dc1). */
  for (const slug of positiveTags(current, vocabulary)) {
    if (leftover.length === 0) break;
    const leftStems = new Set(leftover.map((word) => word.stem));
    const ownNames = termNames(vocabulary, slug);
    /* A term with a record first: only it opens /search on its card
       (`subjectOf`); then most dropped words placed, then deepest. */
    let best:
      | { slug: string; record: boolean; places: number; depth: number }
      | undefined;
    for (const candidate of vocabulary.model.terms.keys()) {
      if (candidate === slug) continue;
      const names = termNames(vocabulary, candidate).filter((stems) =>
        stems.every((stem) => questionStems.has(stem)),
      );
      const places = Math.max(
        0,
        ...names.map(
          (stems) => stems.filter((stem) => leftStems.has(stem)).length,
        ),
      );
      if (places === 0) continue;
      const below = vocabulary.model.ancestors(candidate).includes(slug);
      const holdsName = names.some((stems) =>
        ownNames.some((own) => own.every((stem) => stems.includes(stem))),
      );
      if (!below && !holdsName) continue;
      if (!isUsed(candidate)) continue;
      const depth = vocabulary.model.ancestors(candidate).length;
      const record = !!vocabulary.model.terms.get(candidate)?.record;
      const better =
        !best ||
        (record !== best.record
          ? record
          : places !== best.places
            ? places > best.places
            : depth > best.depth);
      if (better) best = { slug: candidate, record, places, depth };
    }
    if (!best) continue;
    const next = retag(current, slug, best.slug, vocabulary);
    if (!keeps(next, false)) continue;
    current = next;
    refresh();
  }

  /* 2. Left-over words that name a term with a record (Dc2). */
  const placed = new Set(
    positiveTags(current, vocabulary).flatMap((slug) =>
      vocabulary.model.ancestors(slug),
    ),
  );
  const named: Array<{ slug: string; stems: string[] }> = [];
  for (const [slug, term] of vocabulary.model.terms) {
    if (!term.record || placed.has(slug)) continue;
    for (const stems of termNames(vocabulary, slug))
      named.push({ slug, stems });
  }
  for (const [word, root] of Object.entries(ROOT_WORDS)) {
    if (vocabulary.model.terms.has(root) && !placed.has(root)) {
      named.push({ slug: root, stems: [wordStem(word)] });
    }
  }
  named.sort((a, b) => b.stems.length - a.stems.length);
  for (const { slug, stems } of named) {
    const leftStems = new Set(leftover.map((word) => word.stem));
    if (!stems.every((stem) => leftStems.has(stem))) continue;
    if (placed.has(slug) || !isUsed(slug)) continue;
    const next = withAtom(current, `tag:${slug}`);
    if (!keeps(next, true)) continue;
    current = next;
    for (const up of vocabulary.model.ancestors(slug)) placed.add(up);
    leftover = leftover.filter((word) => !stems.includes(word.stem));
    refresh();
  }

  /* 3. The rest: on a tag page as free words, as typed (Dc2); on a search
     only a known ingredient, as `ingredient:` (Dc6). None may empty the
     page (Dc3). */
  const missed: string[] = [];
  for (const { word } of leftover) {
    const atom = freeWords ? word : ingredientAtom(word, corpus);
    const next = atom ? withAtom(current, atom) : undefined;
    if (next && keeps(next, true)) current = next;
    else missed.push(word);
  }
  return { q: current, missed, changed: current !== q };
}

/**
 * `ingredient:<word>` when some recipe's ingredient line has the word (as
 * typed, else without a plural "s") at a word start, `fieldMatches`' rule,
 * in the spelling that line matches.
 */
function ingredientAtom(word: string, corpus: CheckCorpus): string | undefined {
  const spellings = [word];
  if (word.length > 3 && /[^su]s$/.test(word))
    spellings.push(word.slice(0, -1));
  for (const spelling of spellings) {
    if (corpus.ingredientWords.some((each) => each.startsWith(spelling)))
      return `ingredient:${spelling}`;
  }
  return undefined;
}
