/**
 * 65k2: a recipe's fill-ins — a named blank in an ingredient line with a
 * default, which a plan row fills in: the jam in "1/2 cup seedless
 * raspberry jam" is the blank `jam`, default "raspberry", and Roger's
 * "pistachio + apricot" batch fills it with "apricot".
 *
 * **Storage (Dk2-1).** On the line itself, beside its text:
 * `Ingredient.fills: [{name: "jam", words: "raspberry"}]`. The text stays
 * exactly as written, so every reader that knows nothing of fill-ins — the
 * export, search, the index, Make, a shopping list without a plan — reads
 * the default, which is the line as written. A fill finds its place by
 * its words, at word boundaries and outside markup (`<Multiplyable … />`,
 * a link — its words and its target), never by an offset: an amount edited, a remark added
 * or the line moved keep it; the words rewritten make it stale, and a
 * stale fill reads as written (and the edit form says so).
 *
 * Light: no `ingredientNames`, so the browser can run it.
 */
import { slugKey } from "@discontent/cms/util/slugKey";

/** One fill-in on a stored line. */
export interface IngredientFill {
  /** "jam", as typed. Its key is its slug (`fillKey`). */
  name: string;
  /** The default, as the line has it: "raspberry". */
  words: string;
}

/** A fill-in as the recipe offers it: one name, wherever its lines are. */
export interface FillDef {
  key: string;
  /** The name as first typed: "Jam". */
  name: string;
  /** The default (its first line's words). */
  default: string;
  /** The lines it is on, with that line's words and stored text. */
  lines: Array<{ line: number; words: string; text: string }>;
  /**
   * The line's own head noun after the words ("jam" in "seedless raspberry
   * jam"): a step is filled only where the default stands before it. None
   * when the words are the whole name ("2/3 cup almonds").
   */
  head?: string;
  /**
   * Words that make the default another ingredient elsewhere in the recipe
   * ("extract" for "almond extract"): never filled in a step.
   */
  blocked?: string[];
}

/** Fill key → the value a plan row gives it. */
export type Fills = Record<string, string>;

/** The longest value a fill takes (a link carries it), and the longest words. */
export const FILL_VALUE_MAX = 60;
/** The longest fill-in name. */
export const FILL_NAME_MAX = 40;
/** The most fills one link or row carries, and one line has. */
export const FILL_COUNT_MAX = 8;

/**
 * A fill's name as a key: "Jam flavour" → `jam-flavour`. Plan rows store
 * it, so it is the frozen `slugKey` (dependency wave 2e).
 */
export function fillKey(name: string): string {
  return slugKey(name ?? "");
}

/**
 * Which characters are markup, never a fill's place: a tag
 * (`<Multiplyable … />`) and a whole link, its text as well as its target
 * — a fill can't change what a link says it links to.
 */
function markupMask(text: string): { tag: boolean[]; link: boolean[] } {
  const tag = new Array<boolean>(text.length).fill(false);
  const link = new Array<boolean>(text.length).fill(false);
  for (const match of text.matchAll(/<[^>]*>/g)) {
    tag.fill(true, match.index, match.index + match[0].length);
  }
  for (const match of text.matchAll(/\[[^\]]*\]\([^)]*\)/g)) {
    link.fill(true, match.index, match.index + match[0].length);
  }
  return { tag, link };
}

const LETTER = /[\p{L}\p{N}]/u;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A word's simple singular and plural forms ("raspberry" / "raspberries",
 * "almond" / "almonds", "tomato" / "tomatoes"), lower case.
 */
export function wordForms(word: string): string[] {
  const lower = word.toLowerCase();
  const forms = new Set([lower]);
  if (!/^\p{L}{3,}$/u.test(lower)) return [lower];
  if (lower.endsWith("ies")) forms.add(`${lower.slice(0, -3)}y`);
  else if (/[^aeiou]y$/.test(lower)) forms.add(`${lower.slice(0, -1)}ies`);
  if (lower.endsWith("es")) {
    forms.add(lower.slice(0, -2));
    forms.add(lower.slice(0, -1));
  } else if (lower.endsWith("s") && !lower.endsWith("ss")) {
    forms.add(lower.slice(0, -1));
  } else if (!lower.endsWith("s")) {
    forms.add(`${lower}s`);
    forms.add(`${lower}es`);
  }
  return [...forms].sort((a, b) => b.length - a.length);
}

interface Span {
  start: number;
  end: number;
}

/**
 * Every place `words` stand in `text` as words of their own — not inside
 * another word, a tag or a link. `fold`: any case, and the last word in
 * its simple singular or plural form.
 */
function spansOf(text: string, words: string, fold: boolean): Span[] {
  const parts = words.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];
  const last = parts.length - 1;
  const pattern = parts
    .map((part, at) =>
      fold && at === last
        ? `(?:${wordForms(part).map(escapeRegExp).join("|")})`
        : escapeRegExp(part),
    )
    .join("\\s+");
  const { tag, link } = markupMask(text);
  const out: Span[] = [];
  for (const match of text.matchAll(new RegExp(pattern, fold ? "giu" : "gu"))) {
    const start = match.index;
    const end = start + match[0].length;
    if (tag.slice(start, end).some(Boolean)) continue;
    if (link.slice(start, end).some(Boolean)) continue;
    if (start > 0 && LETTER.test(text[start - 1])) continue;
    if (end < text.length && LETTER.test(text[end])) continue;
    out.push({ start, end });
  }
  return out;
}

/**
 * Where `words` first stand in `text` as words of their own — exactly as
 * typed, not inside another word, a tag or a link — or -1.
 */
export function findWords(text: string, words: string): number {
  return spansOf(text, words, false)[0]?.start ?? -1;
}

/**
 * Why `words` can't be a fill-in on `text`, in a short sentence, or
 * undefined when they can.
 */
export function fillWordsProblem(
  text: string,
  words: string,
): string | undefined {
  const wanted = words.trim();
  if (!wanted) return "Give the words the blank stands for.";
  if (wanted.length > FILL_VALUE_MAX) {
    return `A fill-in's words are at most ${FILL_VALUE_MAX} characters.`;
  }
  if (findWords(text, wanted) >= 0) return undefined;
  const { tag, link } = markupMask(text);
  for (
    let at = text.indexOf(wanted);
    at >= 0;
    at = text.indexOf(wanted, at + 1)
  ) {
    const end = at + wanted.length;
    if (link.slice(at, end).some(Boolean)) {
      return `“${wanted}” is a link's words here, and a fill-in can't change a link.`;
    }
    if (tag.slice(at, end).some(Boolean)) {
      return `“${wanted}” is inside the line's markup (an amount that scales).`;
    }
  }
  return `“${wanted}” isn't in this line as words of their own.`;
}

/** Words after a fill's words that end its name rather than head it. */
const NOT_HEAD = new Set([
  "or",
  "and",
  "for",
  "to",
  "plus",
  "with",
  "from",
  "at",
  "in",
  "as",
  "such",
  "of",
  "if",
  "about",
  "divided",
  "optional",
]);

/**
 * Words that, after a whole-name default, make it another ingredient:
 * "almond extract", "pistachio paste" — never filled in a step.
 */
const FORMS_ANOTHER = new Set([
  "extract",
  "flour",
  "meal",
  "butter",
  "milk",
  "oil",
  "paste",
  "liqueur",
  "syrup",
  "cream",
  "sauce",
  "powder",
  "juice",
  "zest",
  "essence",
  "emulsion",
  "jam",
  "jelly",
  "preserves",
  "vinegar",
  "water",
  "sugar",
  "cheese",
  "bread",
  "flavoring",
  "flavouring",
]);

function nextWord(text: string, from: number): string | undefined {
  const match = /^\s+(\p{L}[\p{L}'’-]*)/u.exec(text.slice(from));
  return match?.[1].toLowerCase();
}

/** The line's head noun after its fill's words, when they aren't the whole name. */
function headAfter(text: string, words: string): string | undefined {
  const span = spansOf(text, words, false)[0];
  if (!span) return undefined;
  const word = nextWord(text, span.end);
  if (!word || NOT_HEAD.has(word) || /ed$/.test(word)) return undefined;
  return word;
}

/** The recipe's fill-ins, by key, in line order; a fill whose words are gone is none. */
export function readFills(
  ingredients: ReadonlyArray<{ ingredient: string; fills?: IngredientFill[] }>,
): FillDef[] {
  const out: FillDef[] = [];
  ingredients.forEach(({ ingredient, fills }, line) => {
    for (const fill of fills ?? []) {
      const key = fillKey(fill.name);
      if (!key || findWords(ingredient ?? "", fill.words) < 0) continue;
      const known = out.find((each) => each.key === key);
      if (known) {
        known.lines.push({ line, words: fill.words.trim(), text: ingredient });
        continue;
      }
      const head = headAfter(ingredient, fill.words);
      out.push({
        key,
        name: fill.name.trim(),
        default: fill.words.trim(),
        lines: [{ line, words: fill.words.trim(), text: ingredient }],
        ...(head ? { head } : {}),
      });
    }
  });
  /* What follows each default in the other lines: "almond extract". */
  for (const def of out) {
    const own = new Set(def.lines.map((each) => each.line));
    const blocked = new Set<string>();
    ingredients.forEach(({ ingredient }, line) => {
      if (own.has(line) || typeof ingredient !== "string") return;
      for (const span of spansOf(ingredient, def.default, true)) {
        const word = nextWord(ingredient, span.end);
        if (word) blocked.add(word);
      }
    });
    if (blocked.size > 0) def.blocked = [...blocked];
  }
  return out;
}

/* ------------------------------------------------------------------------ */
/* A line's own fill-ins, as a form or a seat sends them                     */
/* ------------------------------------------------------------------------ */

/**
 * A line's fill-ins as sent — a form's JSON, a seat's array — kept when
 * they are well formed, within the caps, and their words stand in the line;
 * the rest are `dropped` (a heading keeps none).
 */
export function cleanLineFills(
  raw: unknown,
  ingredient: string,
  heading = false,
): { kept: IngredientFill[]; dropped: IngredientFill[] } {
  const kept: IngredientFill[] = [];
  const dropped: IngredientFill[] = [];
  if (!Array.isArray(raw)) return { kept, dropped };
  for (const each of raw) {
    if (
      !each ||
      typeof each !== "object" ||
      typeof (each as IngredientFill).name !== "string" ||
      typeof (each as IngredientFill).words !== "string"
    ) {
      continue;
    }
    const fill = {
      name: (each as IngredientFill).name.trim(),
      words: (each as IngredientFill).words.trim(),
    };
    if (!fill.name || !fill.words) continue;
    if (
      heading ||
      fill.name.length > FILL_NAME_MAX ||
      fill.words.length > FILL_VALUE_MAX ||
      kept.length >= FILL_COUNT_MAX ||
      kept.some((other) => fillKey(other.name) === fillKey(fill.name)) ||
      findWords(ingredient, fill.words) < 0
    ) {
      dropped.push(fill);
      continue;
    }
    kept.push(fill);
  }
  return { kept, dropped };
}

/**
 * `next` with the fill-ins of the line it was (`from`) whose words still
 * stand in it — an edited line keeps its blank while the blank's words
 * are there. `keepStale` keeps the others too (the edit form shows them
 * stale, and Save drops them). A line that has its own `fills` keeps them.
 */
export function carryFills<
  T extends { ingredient: string; type?: string; fills?: IngredientFill[] },
>(next: T, from?: { fills?: IngredientFill[] }, keepStale = false): T {
  if (next.fills !== undefined || !from?.fills?.length) return next;
  if (next.type === "heading") return next;
  const fills = keepStale
    ? from.fills
    : from.fills.filter((fill) => findWords(next.ingredient, fill.words) >= 0);
  return fills.length > 0 ? { ...next, fills } : next;
}

/** A line's fields for a patch: its text, heading and tie, and its fill-ins. */
export function ingredientPatchLine(line: {
  ingredient: string;
  type?: string;
  choice?: string;
  fills?: IngredientFill[];
}): {
  ingredient: string;
  type?: "heading";
  choice?: string;
  fills?: IngredientFill[];
} {
  return {
    ingredient: line.ingredient,
    ...(line.type === "heading" ? { type: "heading" as const } : {}),
    ...(line.type === "heading" && line.choice ? { choice: line.choice } : {}),
    ...(line.type !== "heading" && line.fills?.length
      ? { fills: line.fills }
      : {}),
  };
}

/* ------------------------------------------------------------------------ */
/* Filling in                                                               */
/* ------------------------------------------------------------------------ */

/**
 * A value as a fill takes it: one line, trimmed, capped; "" for none — and
 * for a link: a jam's name has no `://` (or `www.`).
 */
export function cleanFillValue(value: string): string {
  const clean = value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[<>[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, FILL_VALUE_MAX);
  return /:\/\/|\bwww\./i.test(clean) ? "" : clean;
}

/** Only the fills `defs` has, each value cleaned; empty values dropped. */
export function knownFills(defs: readonly FillDef[], fills?: Fills): Fills {
  const out: Fills = {};
  for (const def of defs) {
    const value = cleanFillValue(fills?.[def.key] ?? "");
    if (value && value !== def.default) out[def.key] = value;
  }
  return out;
}

/**
 * A value as it goes into a line or a step's markdown: every character
 * markdown reads as markup backslashed, so "**apricot**" or "# fig" stays
 * those words, and a leading list or heading mark is a character.
 */
export function escapeFillMarkdown(value: string): string {
  return value
    .replace(/[\\`*_~[\](){}<>!#|]/g, "\\$&")
    .replace(/^([-+=])/, "\\$1")
    .replace(/^(\d+)([.)])/, "$1\\$2");
}

/** `value` capitalised as `matched` is: "Raspberry" → "Apricot". */
function caseLike(matched: string, value: string): string {
  if (
    matched.length > 1 &&
    matched === matched.toUpperCase() &&
    /\p{Lu}/u.test(matched)
  ) {
    return value.toUpperCase();
  }
  const first = matched[0];
  if (first && first !== first.toLowerCase()) {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }
  return value;
}

/** `text` with each edit made, in one pass over the original; overlaps skipped. */
function spliceAll(
  text: string,
  edits: Array<Span & { value: string }>,
): string {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  let out = "";
  let at = 0;
  for (const edit of sorted) {
    if (edit.start < at) continue;
    out += text.slice(at, edit.start) + edit.value;
    at = edit.end;
  }
  return out + text.slice(at);
}

/** The fill edit for a matched span: the value, capitalised and escaped. */
function editFor(text: string, span: Span, value: string) {
  return {
    ...span,
    value: escapeFillMarkdown(
      caseLike(text.slice(span.start, span.end), value),
    ),
  };
}

/**
 * `text` with each filled blank's words put in place of its default —
 * every place on the line, any case, all fills in one pass (a value is
 * never filled again). Markup is untouched.
 */
export function applyLineFills(
  text: string,
  line: number,
  defs: readonly FillDef[],
  fills: Fills,
): string {
  const edits: Array<Span & { value: string }> = [];
  for (const def of defs) {
    const value = fills[def.key];
    if (!value) continue;
    for (const each of def.lines) {
      if (each.line !== line) continue;
      for (const span of spansOf(text, each.words, true)) {
        edits.push(editFor(text, span, value));
      }
    }
  }
  return edits.length > 0 ? spliceAll(text, edits) : text;
}

/**
 * A step's text with the filled values in, only where it names the line's
 * ingredient (Dk2-2): the default before the line's head noun ("spread the
 * raspberry jam" → "apricot jam"), or a whole-name default ("almonds")
 * that isn't part of another ingredient ("almond extract" stays). "The
 * jam" alone is left as written. Any case, simple plurals, every place,
 * all fills in one pass.
 */
export function applyStepFills(
  text: string,
  defs: readonly FillDef[],
  fills: Fills,
): string {
  const edits: Array<Span & { value: string }> = [];
  for (const def of defs) {
    const value = fills[def.key];
    if (!value) continue;
    const heads = def.head ? wordForms(def.head) : undefined;
    for (const span of spansOf(text, def.default, true)) {
      const word = nextWord(text, span.end);
      if (heads) {
        if (!word || !heads.includes(word)) continue;
      } else if (
        word &&
        (FORMS_ANOTHER.has(word) || def.blocked?.includes(word))
      ) {
        continue;
      }
      edits.push(editFor(text, span, value));
    }
  }
  return edits.length > 0 ? spliceAll(text, edits) : text;
}

/* ------------------------------------------------------------------------ */
/* The `?fill=` parameter                                                   */
/* ------------------------------------------------------------------------ */

/** The query parameter a plan row's link fills a blank with: `?fill=jam:apricot`. */
export const FILL_PARAM = "fill";

/** `?fill=jam:apricot` values (one per fill) read against the recipe's. */
export function parseFillParams(
  values: readonly string[],
  defs: readonly FillDef[],
): Fills {
  const fills: Fills = {};
  for (const raw of values.slice(0, FILL_COUNT_MAX)) {
    const colon = raw.indexOf(":");
    if (colon <= 0) continue;
    fills[raw.slice(0, colon).trim().toLowerCase()] = raw.slice(colon + 1);
  }
  return knownFills(defs, fills);
}

/** The `fill` values for `fills`: `jam:apricot`, capped. */
export function formatFillParams(fills: Fills | undefined): string[] {
  return Object.entries(fills ?? {})
    .map(([key, value]) => [key, cleanFillValue(value)] as const)
    .filter(([key, value]) => key && value)
    .slice(0, FILL_COUNT_MAX)
    .map(([key, value]) => `${key}:${value}`);
}
