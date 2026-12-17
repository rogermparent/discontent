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
 * a link's target), never by an offset: an amount edited, a remark added
 * or the line moved keep it; the words rewritten make it stale, and a
 * stale fill reads as written (and the edit form says so).
 *
 * Light: no `ingredientNames`, so the browser can run it.
 */
import slugify from "@sindresorhus/slugify";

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
}

/** Fill key → the value a plan row gives it. */
export type Fills = Record<string, string>;

/** The longest value a fill takes (a link carries it). */
export const FILL_VALUE_MAX = 60;
/** The most fills one link or row carries. */
export const FILL_COUNT_MAX = 8;

/** A fill's name as a key: "Jam flavour" → `jam-flavour`. */
export function fillKey(name: string): string {
  return slugify(name ?? "");
}

/** Characters inside a tag or a link's `(target)`: never a fill's place. */
function inMarkup(text: string): boolean[] {
  const out: boolean[] = [];
  let tag = false;
  let target = false;
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (!tag && !target && character === "<") tag = true;
    if (!tag && !target && character === "(" && text[i - 1] === "]") {
      target = true;
    }
    out.push(tag || target);
    if (tag && character === ">") tag = false;
    if (target && character === ")") target = false;
  }
  return out;
}

const LETTER = /[\p{L}\p{N}]/u;

/**
 * Where `words` first stand in `text` as words of their own — not inside
 * another word, a tag or a link's target — or -1.
 */
export function findWords(text: string, words: string): number {
  const wanted = words.trim();
  if (!wanted) return -1;
  const markup = inMarkup(text);
  for (
    let at = text.indexOf(wanted);
    at >= 0;
    at = text.indexOf(wanted, at + 1)
  ) {
    const end = at + wanted.length;
    if (markup.slice(at, end).some(Boolean)) continue;
    if (at > 0 && LETTER.test(text[at - 1]) && LETTER.test(wanted[0])) {
      continue;
    }
    if (
      end < text.length &&
      LETTER.test(text[end]) &&
      LETTER.test(wanted[wanted.length - 1])
    ) {
      continue;
    }
    return at;
  }
  return -1;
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
      out.push({
        key,
        name: fill.name.trim(),
        default: fill.words.trim(),
        lines: [{ line, words: fill.words.trim(), text: ingredient }],
      });
    }
  });
  return out;
}

/** A value as a fill takes it: one line, trimmed, capped; "" for none. */
export function cleanFillValue(value: string): string {
  return value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[<>[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, FILL_VALUE_MAX);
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
 * `text` with each filled blank's words put in place of its default
 * (first place, as `findWords` finds it). Markup elsewhere is untouched.
 */
export function applyLineFills(
  text: string,
  line: number,
  defs: readonly FillDef[],
  fills: Fills,
): string {
  let out = text;
  for (const def of defs) {
    const value = fills[def.key];
    if (!value) continue;
    for (const each of def.lines) {
      if (each.line !== line) continue;
      const at = findWords(out, each.words);
      if (at < 0) continue;
      out = out.slice(0, at) + value + out.slice(at + each.words.length);
    }
  }
  return out;
}

/**
 * A step's text with the filled values in, only where a fill's default
 * stands word for word ("spread the raspberry jam" → "spread the apricot
 * jam"); "the jam" alone is left as written (Dk2-2).
 */
export function applyStepFills(
  text: string,
  defs: readonly FillDef[],
  fills: Fills,
): string {
  let out = text;
  for (const def of defs) {
    const value = fills[def.key];
    if (!value) continue;
    let from = 0;
    for (;;) {
      const at = findWords(out.slice(from), def.default);
      if (at < 0) break;
      const start = from + at;
      out = out.slice(0, start) + value + out.slice(start + def.default.length);
      from = start + value.length;
    }
  }
  return out;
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
