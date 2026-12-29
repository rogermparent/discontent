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

/** Left sides that wait for the right one's noun: "chicken or beef stock". */
const WAITS_FOR_STOCK = new Set(
  "chicken beef vegetable turkey veal pork ham lamb fish seafood mushroom".split(
    " ",
  ),
);
const WAITS_FOR_NOUN = new Set(
  "semi-sweet semisweet bittersweet brown dry instant ground nonfat low-fat".split(
    " ",
  ),
);

/** Left sides that are a whole food: "lard or vegetable oil" is no lard oil. */
const WHOLE = new Set(
  "lard oil butter chives cornstarch lemonade shallot shallots".split(" "),
);

/** "dried dried cranberries": a word or a few said twice running. */
const SAID_TWICE = /(?<![\p{L}'’-])((?:[\p{L}][\p{L}'’-]*\s+){1,3})\1/giu;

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

function tidy(text: string): string {
  return stripMarkup(text).replace(/\s+/g, " ").trim();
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

  const stored = [leftSide, ...rightSides].map(tidy);
  /* What each side says. The slugs stay those of `stored`: a plan row keeps
   * them, so putting a side's words right never loses a pick. */
  const lastLeft = leftWords[leftWords.length - 1];
  const noun = firstRight[firstRight.length - 1];
  let said = leftSide;
  /* "half and half or milk": the name is all three words. */
  const half =
    leftText.toLowerCase() === "half"
      ? /\bhalf\s+(?:and|&|n)\s+$/i.exec(prefix)
      : null;
  const front = half ? prefix.slice(0, half.index) : prefix;
  if (half) said = half[0] + leftText;
  else if (WHOLE.has(leftText.toLowerCase())) said = leftText;
  else if (
    leftSide === leftText &&
    firstRight.length >= 2 &&
    (WAITS_FOR_NOUN.has(lastLeft) ||
      (/^(?:stock|broth)$/i.test(noun) && WAITS_FOR_STOCK.has(lastLeft)))
  ) {
    said = `${leftText} ${noun}`;
  }
  const sides = [said, ...rightSides].map((side, i) => ({
    slug: choiceSlug(stored[i]),
    label: tidy(side.replace(SAID_TWICE, "$1")),
    text: (front + side).replace(SAID_TWICE, "$1") + suffix,
  }));
  const slugs = new Set(sides.map((side) => side.slug));
  if (slugs.size !== sides.length || slugs.has("")) return undefined;
  if (modifierOnly(stored)) return undefined;
  const key = choiceSlug(tidy(`${leftText} or ${rights.join(" or ")}`));
  if (!key) return undefined;
  const label = tidy(`${half ? said : leftText} or ${rights.join(" or ")}`);
  return { key, label, sides };
}

/** An "or" with an amount of its own after it: "or 1/2 cup maple sugar". */
const OWN_AMOUNT = /^(?:about\s+)?(?:<Multiplyable|\d(?!\d*\s*%)|[½¼¾⅓⅔⅛⅜⅝⅞])/i;

/** What an aside says that is no food to use instead. */
const NOT_A_FOOD =
  /[,;:+]|\.\s| - |\b(?:each|mix|mixture|blend|combination|if|see|notes?|you|enough|as needed|amount|sub|plus|choice|alternative|substitute|other|make|brush|boil|temp|good quality|half (?!and|n|&))\b/i;

/** A single word that says which kind, its food left to the line's own. */
const KIND_ALONE = /^(?:green|red|yellow|white|black|brown|pink|orange)$/i;

/** A side that is all measure: "2 scant cups", "1 standard package". */
const ALL_MEASURE =
  /^(?:scant\s+)?(?:cups?|cans?|disks?|sm|med|lrg)$|\b(?:package|recipe|batch)$|^each\b/i;

/** The food a side names, its amount and its remarks off. */
function foodLabel(text: string): string {
  let rest = tidy(readableLine(text));
  for (let before = ""; before !== rest;) {
    before = rest;
    rest = rest
      .replace(/^(?:about|optional:|of|an?|my)\s+/i, "")
      .replace(/^[\d\s/.,½¼¾⅓⅔⅛⅜⅝⅞–—-]+/, "")
      .replace(/^\([^()]*\)\s*/, "")
      .replace(UNIT_RE, "");
  }
  return rest
    .replace(/\s*(?:[,;(]| - ).*$/, "")
    .replace(/[*†‡\\]+$/, "")
    .trim();
}

/** Two texts, each a whole line with its amount, as a variation. */
function ownAmounts(left: string, right: string): LineRead | undefined {
  const texts = [left, right].map((text) => text.trim().replace(/,$/, ""));
  const labels = texts.map(foodLabel);
  for (const label of labels) {
    /* "1 tablespoon fresh or 1 teaspoon dried", "3 cups or 2 cans". */
    const words = label.toLowerCase().split(/\s+/);
    if (nameOf(label) === "" || words.every(isModifier)) return undefined;
    if (/\bor\b|\d/i.test(label) || ALL_MEASURE.test(label)) return undefined;
  }
  /* "light brown sugar, dark brown sugar, or 3 tbsp honey" is a list; a
   * remark after a comma says what is done: "rinsed and drained". */
  const after = /,(.*)$/.exec(texts[0].replace(/\([^()]*\)/g, ""));
  if (after && !/ed\b/.test(after[1])) return undefined;
  /* A brand of salt alone: the noun is after the other one. */
  if (/^diamond crystal$/i.test(labels[0])) return undefined;
  const slugs = labels.map(choiceSlug);
  if (slugs[0] === slugs[1] || slugs.includes("")) return undefined;
  const label = labels.join(" or ");
  return {
    key: choiceSlug(label),
    label,
    sides: labels.map((each, i) => ({
      slug: slugs[i],
      label: each,
      text: texts[i],
    })),
  };
}

/** "(or vodka)", "((or vodka))", "(, or vodka)", and what is around it. */
const ASIDE =
  /^((?:[^()]|\((?!\(?\s*,?\s*or\s)[^()]*\))*?)\s*(?:\(\(\s*,?\s*or\s+([^()]*?)\s*\)\)|\(\s*,?\s*or\s+([^()]*?)\s*\))([^)]*)$/i;

/** "1 oz gin (or vodka), chilled": the other food in the first one's place. */
function sameAmount(
  line: string,
  other: string,
  after: string,
): LineRead | undefined {
  if (/[\d<>[\]/]/.test(other) || /[,;[\]]/.test(line)) return undefined;
  const food = foodLabel(line);
  const at = line.lastIndexOf(food);
  if (at < 0 || !/^\p{L}/u.test(food) || nameOf(food) === "") return undefined;
  if (ALL_MEASURE.test(food)) return undefined;
  const parts = other.split(/\s+or\s+/i);
  /* "black beans (or pinto or cannellini beans)": pinto beans. */
  const head = food.split(/\s+/).pop()!;
  const endsSo = (text: string) =>
    text.toLowerCase().endsWith(head.toLowerCase());
  const lends = parts.length > 1 && endsSo(parts[parts.length - 1]);
  const labels = [food];
  for (const part of parts) {
    const words = part.toLowerCase().split(/\s+/);
    if (words.every((word) => word === "&" || isModifier(word))) {
      return undefined;
    }
    if (nameOf(part) === "" || /ed$/.test(words[words.length - 1])) {
      return undefined;
    }
    if (lends && !endsSo(part)) labels.push(`${part} ${head}`);
    /* "ham bouillon (or chicken)", "pink peppercorns (or green)". */
    else if (KIND_ALONE.test(part) || WAITS_FOR_STOCK.has(part.toLowerCase())) {
      return undefined;
    } else labels.push(tidy(part));
  }
  const slugs = labels.map(choiceSlug);
  if (new Set(slugs).size !== slugs.length || slugs.includes("")) {
    return undefined;
  }
  if (modifierOnly(labels)) return undefined;
  const label = labels.join(" or ");
  return {
    key: choiceSlug(label),
    label,
    sides: labels.map((each, i) => ({
      slug: slugs[i],
      label: each,
      /* A remark between the two is the first food's: "(bone in)". */
      text: (i === 0 ? line : line.slice(0, at) + each) + after,
    })),
  };
}

/**
 * Every way a line offers something else, for a page that lets the cook pick
 * a side of each. What `readOrLine` reads is read the same, keys and all;
 * then the two ways it leaves as written, which is what plan rows, their
 * stored picks and shopping go by:
 *
 * - an aside, "1 oz gin (or vodka)": the same amount of the other;
 * - an amount each, "1/4 cup honey or 1/2 cup maple sugar": each side is its
 *   own whole line.
 *
 * "100g or 1/2 cup sugar" is one food measured twice, and never a choice.
 */
export function readAnyOrLine(raw: string): LineRead | undefined {
  const plain = readOrLine(raw);
  if (plain) return plain;
  if (!raw || !/\bor\b/i.test(raw)) return undefined;
  const readable = readableLine(raw).trim();
  if (!readable || detectHeading(readable)) return undefined;
  if (stripOrLabel(readable) !== null) return undefined;

  const aside = ASIDE.exec(raw);
  if (aside) {
    const line = aside[1];
    const after = aside[4];
    if (/\bor\b/i.test(readableLine(line + after))) return undefined;
    /* "for some color", "for vegan": why, not what. */
    const other = (aside[2] ?? aside[3]).replace(/\s+for\s.*$/i, "");
    if (NOT_A_SIDE.test(other) || NOT_A_FOOD.test(other)) return undefined;
    if (OWN_AMOUNT.test(other)) return ownAmounts(line + after, other);
    return sameAmount(line, other, after);
  }

  const top = topLevel(raw);
  const ors = [...raw.matchAll(/\s+or\s+/gi)].filter(
    (or) => top[or.index] && top[or.index + or[0].length - 1],
  );
  if (ors.length !== 1) return undefined;
  const left = raw.slice(0, ors[0].index);
  const right = raw.slice(ors[0].index + ors[0][0].length);
  if (!OWN_AMOUNT.test(right)) return undefined;
  /* "onions, from 1 large or 2 small onions": the remark's own "or". */
  const remark = /[,;]([^,;]*)$/.exec(left.replace(/,\s*$/, ""));
  if (remark && /\d/.test(remark[1])) return undefined;
  return ownAmounts(left, right);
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
 * `choice` sets) get a `-2`. `read` is how a line is read: `readAnyOrLine`
 * takes in more of them.
 */
export function readLineChoices(
  ingredients: readonly Ingredient[] | undefined,
  taken: ReadonlySet<string> = new Set(),
  read: (raw: string) => LineRead | undefined = readOrLine,
): LineChoice[] {
  const out: LineChoice[] = [];
  const byKey = new Map<string, LineChoice>();
  const used = new Set(taken);
  (ingredients ?? []).forEach((ingredient, line) => {
    if (ingredient.type === "heading") return;
    const found = read(ingredient.ingredient ?? "");
    if (!found) return;
    const same = byKey.get(found.key);
    if (
      same &&
      same.sides.length === found.sides.length &&
      same.sides.every((side, i) => side.slug === found.sides[i].slug)
    ) {
      same.lines.push({ line, texts: found.sides.map((side) => side.text) });
      return;
    }
    let key = found.key;
    for (let n = 2; used.has(key); n++) key = `${found.key}-${n}`;
    used.add(key);
    const choice: LineChoice = {
      key,
      label: found.label,
      sides: found.sides.map(({ slug, label }) => ({ slug, label })),
      lines: [{ line, texts: found.sides.map((side) => side.text) }],
    };
    if (!same) byKey.set(found.key, choice);
    out.push(choice);
  });
  return out;
}
