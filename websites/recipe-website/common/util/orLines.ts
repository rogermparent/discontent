/**
 * 65k: an ingredient line's "X or Y" as a variation a plan row can pick —
 * "2/3 cup (65g) almonds or pistachios*" is one batch of almonds or one
 * of pistachios.
 *
 * The line is read twice. `parseIngredientLine` (the reader Make, the
 * shopping list and 43n's alternatives share) says whether it names two
 * things or more — "almonds or pistachios" has two alternatives, "1 cup
 * or more flour" and an `OR:` line (38d) do not count here. Then the
 * stored text, markup and all, is cut where the parser's alternatives
 * sit, so each side reads as the line would have been written with that
 * side alone: the amount before it, its remark after it, and its
 * `<Multiplyable>` tags untouched — "2/3 cup (65g) pistachios*".
 *
 * **Identity.** A line's variation is keyed by the words of its choice,
 * slugged: `almonds-or-pistachios`. That survives an amount edit, a
 * remark, a line moved or another added; it stops matching when the
 * choice itself is rewritten, which is when a stored pick ought to stop
 * meaning anything (the reader then shows the line as written and says
 * so). Lines with the same choice — a nut in the dough and on top — are
 * one variation, picked together.
 *
 * Server-side, like `readChoices`: it goes through `ingredientNames`.
 */
import type { Ingredient } from "../controller/types";
import { detectHeading } from "./detectHeading";
import { UNIT_RE } from "./ingredientGrammar";
import {
  parseIngredientLine,
  readableLine,
  stripMarkup,
  stripOrLabel,
  toName,
} from "./ingredientNames";
import { choiceSlug, type LineChoice } from "./alternatives";

/** Words after " or " that make no second thing: "or more", "or to taste". */
const NOT_A_SIDE =
  /^(?:more|less|so|to|as|until|till|other|another|any|else|your|my|the|a|an|its|their|until|longer|overnight|use|substitute|sub|swap|omit|skip|leave|none|both|either|equivalent|similar|whatever)\b/i;

/**
 * Words that say how a food comes, not which food (65k review): sides
 * that differ only in these — "light or dark brown sugar", "sweetened or
 * unsweetened coconut", "cooked or canned chickpeas" — are one food, no
 * variation. A left side's leading ones are lent to a bare right side:
 * "ground beef or turkey" → "ground turkey".
 */
const MODIFIERS = new Set([
  "light",
  "dark",
  "ground",
  "whole",
  "fresh",
  "frozen",
  "raw",
  "hot",
  "mild",
  "sweet",
  "spicy",
  "large",
  "small",
  "medium",
  "regular",
  "plain",
  "lean",
  "extra-lean",
  "low-fat",
  "nonfat",
  "non-fat",
  "fat-free",
  "full-fat",
  "reduced-fat",
  "low-sodium",
  "fine",
  "coarse",
  "kosher",
  "instant",
  "quick",
  "old-fashioned",
  "boneless",
  "skinless",
  "bone-in",
  "homemade",
  "store-bought",
  "ripe",
  "firm",
  "extra-firm",
  "soft",
  "silken",
  "seedless",
  "organic",
]);

/** A word that says how a food comes: the list, or a participle ("canned"). */
function isModifier(word: string): boolean {
  const folded = word.toLowerCase();
  return MODIFIERS.has(folded) || /^[a-z]{3,}ed$/.test(folded);
}

/** Marks a line ends on that belong to the whole line: "pistachios*". */
const TRAILING_MARKS = /[*†‡]+\s*$/;

/** Which characters of `text` sit at the top level: no tag, link or bracket. */
function topLevel(text: string): boolean[] {
  const top: boolean[] = [];
  let tag = false;
  let parens = 0;
  let brackets = 0;
  for (const character of text) {
    if (tag) {
      top.push(false);
      if (character === ">") tag = false;
      continue;
    }
    if (character === "<") {
      tag = true;
      top.push(false);
      continue;
    }
    if (character === "(") parens += 1;
    if (character === "[") brackets += 1;
    top.push(parens === 0 && brackets === 0);
    if (character === ")" && parens > 0) parens -= 1;
    if (character === "]" && brackets > 0) brackets -= 1;
  }
  return top;
}

/** A word the left side may take: letters, hyphens and apostrophes only. */
const WORD = /^[\p{L}][\p{L}'’-]*$/u;

function nameOf(text: string): string {
  return toName(readableLine(text)).words.join(" ");
}

/** One line's variation, before lines with the same choice are joined. */
interface LineRead {
  key: string;
  label: string;
  sides: Array<{ slug: string; label: string; text: string }>;
}

/**
 * The line's "X or Y", or `undefined` when it has none a cook would pick
 * between. Exported for its tests.
 */
export function readOrLine(raw: string): LineRead | undefined {
  if (!raw || !/\bor\b/i.test(raw)) return undefined;
  const readable = readableLine(raw).replace(/\*+/g, "").trim();
  if (!readable || detectHeading(readable)) return undefined;
  if (stripOrLabel(readable) !== null) return undefined;
  const requirements = parseIngredientLine(raw);
  if (
    requirements.length !== 1 ||
    requirements[0].orPrevious ||
    requirements[0].alternatives.length < 2
  ) {
    return undefined;
  }

  const top = topLevel(raw);
  /* The first top-level " or ". */
  const orRe = /\s+or\s+/gi;
  let or: RegExpExecArray | null = null;
  for (let match = orRe.exec(raw); match; match = orRe.exec(raw)) {
    if (top[match.index] && top[match.index + match[0].length - 1]) {
      or = match;
      break;
    }
  }
  if (!or) return undefined;
  const orStart = or.index;
  const orEnd = or.index + or[0].length;
  /* The choice ends at the first top-level ",", ";" or "(" after the "or". */
  let end = raw.length;
  for (let i = orEnd; i < raw.length; i++) {
    if (top[i] && /[,;(]/.test(raw[i])) {
      end = i;
      break;
    }
  }
  /* Nor before it: "1 can beans, drained, or 2 cups cooked" is no choice. */
  for (let i = 0; i < orStart; i++) {
    if (top[i] && /[,;]/.test(raw[i])) return undefined;
  }

  let right = raw.slice(orEnd, end);
  /* A further "(or hazelnuts)" is the line's own aside: neither side's. */
  let suffix = raw.slice(end).replace(/\s*\(\s*or\s+[^()]*\)/i, "");
  const marks = TRAILING_MARKS.exec(right);
  if (marks) {
    right = right.slice(0, marks.index);
    suffix = marks[0].trimEnd() + suffix;
  }
  const trailingSpace = /\s+$/.exec(right);
  if (trailingSpace) {
    suffix = trailingSpace[0] + suffix;
    right = right.slice(0, trailingSpace.index);
  }
  const rights = right
    .split(/\s+or\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (rights.length === 0) return undefined;
  for (const part of rights) {
    if (/[\d<>[\]()]/.test(part)) return undefined;
    if (NOT_A_SIDE.test(part) || UNIT_RE.test(part)) return undefined;
    if (nameOf(part) === "") return undefined;
  }

  /* The left side: the word before the "or", and each word before it that
   * changes the name it makes ("olive oil", not "packed light"). */
  const before = raw.slice(0, orStart);
  const tokens = before.split(/(\s+)/);
  let take = 0;
  let leftText = "";
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i];
    if (/^\s*$/.test(token)) continue;
    if (!WORD.test(token) || UNIT_RE.test(token)) break;
    const candidate = token + (leftText ? " " + leftText : "");
    if (take > 0 && nameOf(candidate) === nameOf(leftText)) break;
    leftText = candidate;
    take += 1;
  }
  if (!leftText || nameOf(leftText) === "") return undefined;
  const prefix = before.slice(0, before.length - leftText.length);

  /* "lemon or lime juice": the left side lends the right one's tail
   * when the parser did (`inheritTails`). */
  let leftSide = leftText;
  const firstRight = rights[0].split(/\s+/);
  const parsedFirst = requirements[0].alternatives[0].words.join(" ");
  const tail = firstRight.slice(1).join(" ");
  const leftWords = leftText.toLowerCase().split(/\s+/);
  if (
    firstRight.length >= 2 &&
    nameOf(tail) !== "" &&
    (parsedFirst + " ").endsWith(nameOf(tail) + " ") &&
    leftWords[leftWords.length - 1] !==
      firstRight[firstRight.length - 1].toLowerCase()
  ) {
    /* "mozzarella or provolone cheese" → "mozzarella cheese". */
    leftSide = `${leftText} ${tail}`;
  }
  /* "ground beef or turkey" → "ground turkey": the left side's leading
   * modifiers, lent to a right side of one word. */
  const leftTokens = leftText.split(/\s+/);
  /* Only when the left side is modifiers and one food ("seedless
   * raspberry jam or preserves" lends nothing). */
  const lent = leftTokens.slice(0, -1).every(isModifier)
    ? leftTokens.slice(0, -1)
    : [];
  const rightSides = rights.map((part) =>
    lent.length > 0 && part.split(/\s+/).length === 1
      ? `${lent.join(" ")} ${part}`
      : part,
  );

  const sideTexts = [leftSide, ...rightSides];
  const sides = sideTexts.map((side) => {
    const label = stripMarkup(side).replace(/\s+/g, " ").trim();
    return { slug: choiceSlug(label), label, text: prefix + side + suffix };
  });
  const slugs = new Set(sides.map((side) => side.slug));
  if (slugs.size !== sides.length || slugs.has("")) return undefined;
  if (modifierOnly(sides.map((side) => side.label))) return undefined;
  const label = stripMarkup(`${leftText} or ${rights.join(" or ")}`)
    .replace(/\s+/g, " ")
    .trim();
  const key = choiceSlug(label);
  if (!key) return undefined;
  return { key, label, sides };
}

/**
 * Sides that name one food and differ only in how it comes (65k review):
 * the same last word, and every word not on every side a modifier.
 */
function modifierOnly(labels: readonly string[]): boolean {
  const words = labels.map((label) => label.toLowerCase().split(/\s+/));
  const head = words[0][words[0].length - 1];
  if (words.some((each) => each.length < 2 || each[each.length - 1] !== head)) {
    return false;
  }
  const differing = words.flatMap((each) =>
    each.filter((word) => !words.every((other) => other.includes(word))),
  );
  return differing.length > 0 && differing.every(isModifier);
}

/**
 * Every "X or Y" line of a recipe as a variation (65k), in line order;
 * lines with the same choice are one. Keys already taken (the recipe's
 * `choice` sets) get a `-2`.
 */
export function readLineChoices(
  ingredients: readonly Ingredient[] | undefined,
  taken: ReadonlySet<string> = new Set(),
): LineChoice[] {
  const out: LineChoice[] = [];
  const byKey = new Map<string, LineChoice>();
  const used = new Set(taken);
  (ingredients ?? []).forEach((ingredient, line) => {
    if (ingredient.type === "heading") return;
    const read = readOrLine(ingredient.ingredient ?? "");
    if (!read) return;
    const same = byKey.get(read.key);
    if (
      same &&
      same.sides.length === read.sides.length &&
      same.sides.every((side, i) => side.slug === read.sides[i].slug)
    ) {
      same.lines.push({ line, texts: read.sides.map((side) => side.text) });
      return;
    }
    let key = read.key;
    for (let n = 2; used.has(key); n++) key = `${read.key}-${n}`;
    used.add(key);
    const choice: LineChoice = {
      key,
      label: read.label,
      sides: read.sides.map(({ slug, label }) => ({ slug, label })),
      lines: [{ line, texts: read.sides.map((side) => side.text) }],
    };
    if (!same) byKey.set(read.key, choice);
    out.push(choice);
  });
  return out;
}
