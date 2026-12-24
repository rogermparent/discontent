/**
 * Which numbers in a line scale: the `<Multiplyable baseNumber="2" />`
 * markup read as a list of numbers, each on or off, and written back.
 *
 * The automatic tags (`createIngredient`) apply by default, but no rule can
 * read every line, so a person (the ingredient rows' "Which numbers scale")
 * and the AI ("Edit with AI", which reads and writes the same markup) can set any number
 * either way — and those choices stick: an edited line carries each number's
 * setting over from the line it was (`carryScaling`), and only a number that
 * is new gets the automatic reading.
 *
 * Pure and browser-safe.
 */
import { AMOUNT_NUMBER_SOURCE, createIngredient } from "./parseIngredients";
import { joinSplitNumbers, storedNumber } from "./writtenNumbers";

/** The stored markup for one scaling number. */
export const MULTIPLYABLE_RE = /<Multiplyable\s+baseNumber="([^"]*)"\s*\/>/g;

const MULTIPLYABLE_ANY_RE = /<Multiplyable\b/;

/** One number in a line, where it sits in the line's plain text. */
export interface LineNumber {
  /** Its offsets in the plain text (`LineNumbers.plain`). */
  start: number;
  end: number;
  /** As the plain text has it: "2", "1 1/2". */
  text: string;
  /** Tagged: it scales with the recipe. */
  scales: boolean;
}

/** A line read for its numbers: the text without markup, and each number. */
export interface LineNumbers {
  plain: string;
  numbers: LineNumber[];
}

/** A markdown link's target, `](/recipe/7-layer-dip)`: never a number. */
const LINK_TARGET_RE = /\]\([^)\s]*\)/g;

/** The numbers of a run of plain text, link targets left out. */
function plainNumbers(text: string, offset: number): LineNumber[] {
  const out: LineNumber[] = [];
  const skipped: [number, number][] = [];
  for (const target of text.matchAll(LINK_TARGET_RE)) {
    const at = target.index ?? 0;
    skipped.push([at, at + target[0].length]);
  }
  for (const match of text.matchAll(new RegExp(AMOUNT_NUMBER_SOURCE, "g"))) {
    const at = match.index ?? 0;
    if (skipped.some(([from, to]) => at >= from && at < to)) continue;
    out.push({
      start: offset + at,
      end: offset + at + match[0].length,
      text: match[0],
      scales: false,
    });
  }
  return out;
}

/**
 * A stored line (or yield, or step) as its plain text and its numbers, each
 * tagged or not. A tag's number reads as its `baseNumber`.
 */
export function lineNumbers(stored: string): LineNumbers {
  const text = joinSplitNumbers(stored ?? "");
  let plain = "";
  const numbers: LineNumber[] = [];
  let last = 0;
  for (const match of text.matchAll(MULTIPLYABLE_RE)) {
    const at = match.index ?? 0;
    const before = text.slice(last, at);
    numbers.push(...plainNumbers(before, plain.length));
    plain += before;
    numbers.push({
      start: plain.length,
      end: plain.length + match[1].length,
      text: match[1],
      scales: true,
    });
    plain += match[1];
    last = at + match[0].length;
  }
  const tail = text.slice(last);
  numbers.push(...plainNumbers(tail, plain.length));
  plain += tail;
  return { plain, numbers };
}

/** The markup for a number that scales ("2 and 1/2", "2-1/2" stored as "2 1/2"). */
function tag(text: string): string {
  return `<Multiplyable baseNumber="${storedNumber(text)}" />`;
}

/** A line written back: its plain text with each scaling number tagged. */
export function renderNumbers(read: LineNumbers): string {
  let out = "";
  let last = 0;
  for (const number of [...read.numbers].sort((a, b) => a.start - b.start)) {
    out += read.plain.slice(last, number.start);
    out += number.scales ? tag(number.text) : number.text;
    last = number.end;
  }
  return out + read.plain.slice(last);
}

/** The line with its `index`-th number set to scale or not. */
export function setScaling(
  stored: string,
  index: number,
  scales: boolean,
): string {
  const read = lineNumbers(stored);
  if (!read.numbers[index] || read.numbers[index].scales === scales) {
    return stored;
  }
  return renderNumbers({
    plain: read.plain,
    numbers: read.numbers.map((number, at) =>
      at === index ? { ...number, scales } : number,
    ),
  });
}

/**
 * Pairs of indexes (old, new) for the numbers of two versions of a line: the
 * longest run of equal numbers in order, then, between two pairs, numbers
 * left over on both sides one for one when they are as many ("2 lb" typed as
 * "3 lb" is the same number changed).
 */
function pairNumbers(
  was: readonly string[],
  now: readonly string[],
): [number, number][] {
  const n = was.length;
  const m = now.length;
  const lengths: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lengths[i][j] =
        was[i] === now[j]
          ? lengths[i + 1][j + 1] + 1
          : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const equal: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (was[i] === now[j]) {
      equal.push([i, j]);
      i += 1;
      j += 1;
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  const pairs: [number, number][] = [];
  let fromI = 0;
  let fromJ = 0;
  for (const [a, b] of [...equal, [n, m] as [number, number]]) {
    if (a - fromI === b - fromJ) {
      for (let k = 0; k < a - fromI; k += 1) pairs.push([fromI + k, fromJ + k]);
    }
    if (a < n) pairs.push([a, b]);
    fromI = a + 1;
    fromJ = b + 1;
  }
  return pairs;
}

/**
 * `next` (a line as newly marked, the automatic tags on) with each number
 * that was in `before` set as it was there: a hand-set or AI-set tag, on or
 * off, survives an edit of the line. A number new to the line keeps its
 * automatic reading.
 */
export function carryScaling(before: string, next: string): string {
  const was = lineNumbers(before);
  if (!was.numbers.length) return next;
  const now = lineNumbers(next);
  if (!now.numbers.length) return next;
  const numbers = now.numbers.map((number) => ({ ...number }));
  for (const [a, b] of pairNumbers(
    was.numbers.map((number) => storedNumber(number.text)),
    now.numbers.map((number) => storedNumber(number.text)),
  )) {
    numbers[b].scales = was.numbers[a].scales;
  }
  return renderNumbers({ plain: now.plain, numbers });
}

/* ------------------------------------------------------------------ */
/* The markup as the AI reads and writes it                            */
/* ------------------------------------------------------------------ */

/**
 * A text as the AI reads it: the stored markup itself, every scaling
 * number as `<Multiplyable baseNumber="2" />` and every other number bare,
 * so the AI sees one explicit form in every field.
 */
export function taggedText(stored: string): string {
  return renderNumbers(lineNumbers(normalizeTags(stored)));
}

/** A tag as a model may write it: quotes, braces, a closing tag, spacing. */
const LOOSE_TAG_RE =
  /<\s*Multiplyable\b([^>]*?)(\/?)\s*>(?:([^<]*)<\/\s*Multiplyable\s*>)?/gi;
const BASE_NUMBER_RE =
  /\bbaseNumber\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*["']?([^"'}]*)["']?\s*\}|([^\s/>]+))/i;
const WHOLE_NUMBER_RE = new RegExp(`^(?:${AMOUNT_NUMBER_SOURCE})$`);

/**
 * A text the AI wrote with its tags in the stored form. A tag written
 * loosely (`baseNumber=2`, `baseNumber={2}`, `<Multiplyable …></Multiplyable>`)
 * is written as stored; a tag whose `baseNumber` is no number is dropped,
 * its number (if any) left bare. Nothing else is read as a tag.
 */
export function normalizeTags(text: string): string {
  return (text ?? "").replace(
    LOOSE_TAG_RE,
    (_whole, attributes: string, selfClosing: string, body?: string) => {
      const found = BASE_NUMBER_RE.exec(attributes);
      const value = (
        found ? (found[1] ?? found[2] ?? found[3] ?? found[4] ?? "") : ""
      ).trim();
      if (value && WHOLE_NUMBER_RE.test(value)) return tag(value);
      const inner = (selfClosing ? "" : (body ?? "")).trim();
      return value || inner;
    },
  );
}

/** Whether the AI wrote any tag at all. */
export function hasTags(text: string): boolean {
  return /<\s*Multiplyable\b/i.test(text ?? "");
}

/** A text as a person reads it: the tags off, their numbers kept. */
export function plainOfTagged(text: string): string {
  return lineNumbers(normalizeTags(text)).plain;
}

/* ------------------------------------------------------------------ */
/* Which line an edited one was                                        */
/* ------------------------------------------------------------------ */

/** A line's words, numbers and markup aside. */
function wordsOf(text: string): Set<string> {
  return new Set(
    lineNumbers(normalizeTags(text))
      .plain.toLowerCase()
      .split(/[^a-zÀ-ɏ]+/)
      .filter((word) => word.length > 1),
  );
}

/**
 * The index of the text among `candidates` an edited `text` most likely
 * was: the one sharing the most words with it, at least half of them
 * (`skip` says which are taken). -1 when none comes close.
 */
export function mostLike(
  text: string,
  candidates: readonly string[],
  skip: (index: number) => boolean = () => false,
): number {
  const words = wordsOf(text);
  if (!words.size) return -1;
  let best = -1;
  let bestScore = 0.5;
  candidates.forEach((candidate, index) => {
    if (skip(index)) return;
    const theirs = wordsOf(candidate);
    if (!theirs.size) return;
    let shared = 0;
    for (const word of words) if (theirs.has(word)) shared += 1;
    const score = shared / (words.size + theirs.size - shared);
    if (score >= bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return best;
}

/**
 * A request about which numbers scale ("make the yield multiplyable", "fix
 * the scaling tags", "stop the 9 from doubling"): the AI's tags are then
 * the answer on every line it writes, none included.
 */
export const SCALING_REQUEST_RE =
  /scal|multipl|doubl|halv|\btag(?:s|ged|ging)?\b.*\b(number|amount|yield|ingredient|line|step)|\b(number|amount|yield|ingredient|line|step)s?\b.*\btag/i;

/**
 * A text the AI wrote back (a yield, a step) as stored markup. When the
 * request was about scaling (`explicit`) its tags are the answer. In any
 * other request the scaling stays as it was: a text that reads as one before
 * keeps that one whole, and an edited one keeps the scaling of the text it
 * most likely was (`carryScaling`), a number new to it as the AI tagged it.
 */
export function scaledFromModel(
  written: string,
  before: readonly string[],
  explicit: boolean,
): string {
  const text = normalizeTags(written);
  if (explicit) return text;
  const plain = lineNumbers(text).plain.trim();
  const same = before.find((one) => lineNumbers(one).plain.trim() === plain);
  if (same !== undefined) return same;
  const was = mostLike(text, before);
  return was >= 0 ? carryScaling(before[was], text) : text;
}

/* ------------------------------------------------------------------ */
/* Lines worth a look                                                  */
/* ------------------------------------------------------------------ */

/**
 * A number with the word or two after it, as a person names it: "2 lb",
 * "2 inch", "350°F".
 */
export function numberInContext(plain: string, number: LineNumber): string {
  const after = /^[\s-]*[^\s,;()]*/.exec(plain.slice(number.end))?.[0] ?? "";
  return `${number.text}${after}`.trim();
}

/** A stored line whose tags read wrong, for a look (`scalingDoubts`). */
export interface ScalingDoubt {
  field: "ingredients" | "recipeYield";
  /** The line's place in the list (0-based); 0 for the yield. */
  index: number;
  /** The line as stored, its tags in the stored form. */
  line: string;
  /** What reads wrong, in a person's words. */
  why: string;
  /** The line as the automatic tags read it now, where that is the fix. */
  proposed?: string;
}

/**
 * Scale tags: stored lines whose tags read wrong — a size, temperature or time that
 * scales ("cut into 2 inch pieces" with the 2 tagged), or a yield with a number and none of
 * it scaling. And two the automatic tags once got wrong: one number stored as
 * two ("1-1/2", "1,000"), and an "each" line with nothing scaling. Read only: a person, or the AI ("Fix which numbers scale"),
 * decides; a tag set on purpose may be listed and is left as it is.
 */
export function scalingDoubts(recipe: {
  ingredients?: readonly { ingredient: string; type?: string }[];
  recipeYield?: string;
}): ScalingDoubt[] {
  const out: ScalingDoubt[] = [];
  (recipe.ingredients ?? []).forEach((line, index) => {
    if (line.type === "heading") return;
    const text = line.ingredient ?? "";
    /* The page reads these as one number already (`joinSplitNumbers`). */
    if (joinSplitNumbers(text) !== text) {
      out.push({
        field: "ingredients",
        index,
        line: text,
        why: "one number is stored as two; the page reads them as one",
        proposed: joinSplitNumbers(text),
      });
      return;
    }
    /*
     * "8 thighs, each cut in half": a line with an "each" was once left with
     * nothing scaling at all.
     */
    const marked =
      /(?<![a-z])(?:each|ea\.)/i.test(text) && !MULTIPLYABLE_ANY_RE.test(text)
        ? createIngredient(text)?.ingredient
        : undefined;
    if (marked && MULTIPLYABLE_ANY_RE.test(marked)) {
      out.push({
        field: "ingredients",
        index,
        line: text,
        why: "says “each” and nothing in it scales, not even how many",
        proposed: marked,
      });
      return;
    }
    const stored = lineNumbers(line.ingredient ?? "");
    if (!stored.numbers.some((number) => number.scales)) return;
    const auto = createIngredient(stored.plain);
    if (!auto) return;
    const read = lineNumbers(auto.ingredient);
    if (read.numbers.length !== stored.numbers.length) return;
    const sizes = stored.numbers.filter(
      (number, at) => number.scales && !read.numbers[at].scales,
    );
    if (!sizes.length) return;
    out.push({
      field: "ingredients",
      index,
      line: taggedText(line.ingredient),
      why: `scales ${sizes
        .map((number) => `“${numberInContext(stored.plain, number)}”`)
        .join(
          ", ",
        )}, which reads as a size, a temperature, a time or a count, not an amount`,
    });
  });
  const yieldRead = lineNumbers(recipe.recipeYield ?? "");
  if (
    yieldRead.numbers.length &&
    !yieldRead.numbers.some((number) => number.scales)
  ) {
    out.push({
      field: "recipeYield",
      index: 0,
      line: taggedText(recipe.recipeYield ?? ""),
      why: "the yield has a number and none of it scales",
    });
  }
  return out;
}
