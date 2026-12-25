/**
 * "Less salt next time" read as changes to the recipe: what each wish of a
 * Made it note asks for, the lines it is about, and what each would say
 * instead. Read in code, with no model: the cook sees the line before and
 * after, and can type over the after.
 *
 * It proposes and never decides. A wish it can't place on a line is kept, with
 * the reason, for the edit page. Amounts are the stored recipe's, whatever
 * scale the page shows.
 *
 * Pure; the page's server side runs it, and `changeLine.ts` applies a change.
 */
import Fraction from "fraction.js";
import type { Instruction, Recipe } from "../controller/types";
import { lineWords, type LinePlace } from "./changeLine";
import { fold } from "./fold";
import { NUMBER, UNIT_PATTERN, UNIT_RE } from "./ingredientGrammar";
import {
  DERIVED_FORMS,
  parseIngredientLine,
  queryName,
  toName,
  type IngredientName,
} from "./ingredientNames";
import { lineNumbers, type LineNumber } from "./scalingMarks";
import { stepNumbers } from "./stepNumbers";
import { durationWords, findStepTimes, type StepTime } from "./timeText";
import { storedNumber } from "./writtenNumbers";

/** One way the line could read, as plain words. */
export interface NoteOption {
  /** Its new amount, "3/4 tsp"; a change with one way has none. */
  label: string;
  text: string;
}

/** One line a wish is about. */
export interface NoteEdit {
  place: LinePlace;
  /** A step's number on the page. */
  step?: number;
  /** The stored text: a save names the line by it. */
  was: string;
  /** The same as a person reads it. */
  plain: string;
  options: NoteOption[];
  /** The option it opens on. */
  start: number;
  /** Surely this line; one of several it might be starts unticked. */
  sure: boolean;
}

export interface NoteWish {
  /** The wish, in the note's own words. */
  said: string;
  edits: NoteEdit[];
  /** Why nothing is offered, or what else to look at. */
  aside?: string;
  /** Its lines are in an earlier wish's changes. */
  covered?: true;
}

/* ------------------------------------------------------------------ */
/* Amounts                                                             */
/* ------------------------------------------------------------------ */

const SMALL_VOLUME = /^(?:tsp|teaspoon|t|tbsp|tbs|tbl|tablespoon)$/i;
const MEASURED =
  /^(?:cup|c|fl\s*oz|fluid\s*ounce|oz|ounce|lb|pound|quart|qt|pint|pt|gallon|gal|stick|inch|part|l|liter|litre|kg|kilogram)$/i;
const FINE = /^(?:g|gram|gramme|ml|milliliter|millilitre)$/i;

const quarters = [0, 1 / 4, 1 / 2, 3 / 4, 1];
const thirds = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];
const eighths = [1 / 8, ...quarters.slice(1)];

/** The nearest measure a kitchen has for `value` of `unit`. */
function kitchenAmount(
  value: number,
  written: string,
  decimal: boolean,
): number {
  const unit = written.replace(/\.$/, "").replace(/^(.{2,})s$/i, "$1");
  if (FINE.test(unit) || (decimal && !MEASURED.test(unit))) {
    const step = value >= 20 ? 5 : value >= 5 ? 1 : 0.5;
    return Math.max(step, Math.round(value / step) * step);
  }
  if (decimal) return Math.max(0.1, Math.round(value * 10) / 10);
  const small = SMALL_VOLUME.test(unit);
  if (small || MEASURED.test(unit)) {
    const whole = Math.floor(value);
    const marks =
      whole === 0
        ? small
          ? eighths
          : thirds.slice(1)
        : small
          ? quarters
          : thirds;
    const rest = value - whole;
    return (
      whole +
      marks.reduce((best, mark) =>
        Math.abs(mark - rest) < Math.abs(best - rest) ? mark : best,
      )
    );
  }
  /* Counted: whole ones, or half of a single one. */
  return value < 0.75 ? 0.5 : Math.round(value);
}

function amountText(value: number, decimal: boolean): string {
  return decimal
    ? String(Number(value.toFixed(2)))
    : new Fraction(value).simplify(0.001).toFraction(true);
}

function numberOf(text: string): number | undefined {
  try {
    const value = new Fraction(storedNumber(text)).valueOf();
    return value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The unit a number is of, as written; "" for a count. `3 to 4 cloves`: both. */
function unitAfter(plain: string, end: number): string {
  const rest = plain
    .slice(end)
    .replace(
      new RegExp(String.raw`^\s*(?:-|–|—|to\b|or\b)\s*${NUMBER}`, "i"),
      "",
    )
    .trimStart();
  return (UNIT_RE.exec(rest)?.[0] ?? "").trim();
}

const isRange = (between: string) => /^\s*(?:-|–|—|to|or)\s*$/i.test(between);

const SIZE = String.raw`\s*(?:(?:extra[- ])?(?:large|small|medium|big|packed|heaping|scant)\s+)?`;
const COUNTED = new RegExp(
  `^(${SIZE})(cup|tablespoon|teaspoon|ounce|pound|quart|pint|stick|clove|slice|can|sprig|stalk|head|piece|package|egg)s?\\b`,
  "i",
);
const COUNTED_ES = new RegExp(`^(${SIZE})(dash|pinch|bunch)(?:es)?\\b`, "i");

/** "cups" after a 1 is "cup", "egg" after a 2 "eggs". */
function agreed(after: string, value: number): string {
  return after
    .replace(COUNTED, value > 1 ? "$1$2s" : "$1$2")
    .replace(COUNTED_ES, value > 1 ? "$1$2es" : "$1$2");
}

interface NewNumber {
  number: LineNumber;
  value: number;
  text: string;
}

/** `plain` with each number in `changed` written anew. */
function rewritten(plain: string, changed: readonly NewNumber[]): string {
  let out = "";
  let last = 0;
  const upTo = (i: number, end?: number) => {
    const text = plain.slice(last, end);
    return i > 0 ? agreed(text, changed[i - 1].value) : text;
  };
  changed.forEach(({ number, text }, i) => {
    const between = upTo(i, number.start);
    /* "2 to 3 cloves" cut to 2 and 2 is just 2. */
    if (i > 0 && isRange(between) && changed[i - 1].text === text) {
      last = number.end;
      return;
    }
    out += between + text;
    last = number.end;
  });
  return out + upTo(changed.length);
}

/** The line with every amount that scales times `factor`; undefined for none. */
function timesAmounts(stored: string, factor: number): NoteOption | undefined {
  const { plain, numbers } = lineNumbers(stored);
  const changed = numbers.flatMap((number) => {
    const value = number.scales ? numberOf(number.text) : undefined;
    if (value === undefined) return [];
    const decimal = /\.\d/.test(number.text);
    const unit = unitAfter(plain, number.end);
    let next = kitchenAmount(value * factor, unit, decimal);
    /* One egg less or one more, where a quarter of two is nothing. */
    if (next === value && !unit && Number.isInteger(value)) {
      next = factor < 1 ? (value > 1 ? value - 1 : 0.5) : value + 1;
    }
    return [{ number, value: next, text: amountText(next, decimal), unit }];
  });
  const text = rewritten(plain, changed);
  if (text === plain) return undefined;
  /* The first amount it opens with, a range whole: "1-2", "3/4 tsp". */
  const end = changed.findIndex(
    ({ number }, i) =>
      !changed[i + 1] ||
      !isRange(plain.slice(number.end, changed[i + 1].number.start)),
  );
  const first = changed.slice(0, end + 1);
  const amount =
    first.length > 1 && first[0].text !== first[end].text
      ? `${first[0].text} to ${first[end].text}`
      : first[0].text;
  const { unit, value } = first[end];
  return { label: `${amount} ${agreed(unit, value)}`.trim(), text };
}

/** How much less, or more, is offered, the least of it first. */
const LESS = [3 / 4, 2 / 3, 1 / 2];
const MORE = [5 / 4, 3 / 2, 2];

/* ------------------------------------------------------------------ */
/* What a wish says                                                    */
/* ------------------------------------------------------------------ */

type Ask =
  | { kind: "amount"; food: string; where?: string; factor: number }
  | { kind: "exact"; food: string; where?: string; amount: string }
  | { kind: "time"; verb: string; seconds: number }
  | { kind: "heat"; degrees: number; unit?: "F" | "C"; by: boolean };

const TASTES: Record<string, string> = {
  salty: "salt",
  sweet: "sugar",
  sugary: "sugar",
  garlicky: "garlic",
  peppery: "pepper",
  buttery: "butter",
  oily: "oil",
  vinegary: "vinegar",
  lemony: "lemon",
  limey: "lime",
  gingery: "ginger",
  cinnamony: "cinnamon",
  oniony: "onion",
};

const BIT = String.raw`(?:(?:a|just)\s+)?(?:little|bit|touch|tad|pinch|smidge|smidgen|lot|slightly|even|way|much|far)(?:\s+bit)?(?:\s+of)?`;
const LOT = /\b(?:lot|way|much|far)\b/i;

/** "Next time", "maybe", "it needs": words around a wish that ask nothing. */
function bare(clause: string): string {
  let text = clause.trim().replace(/[.!\s]+$/, "");
  const lead =
    /^(?:(?:for\s+)?next\s+time|and|but|then|also|maybe|perhaps|probably|definitely|please|try|use|add|do|go|with|i(?:['’]d|\s+would)|it(?:['’]s)?|this|was|were|is|came\s+out|tasted|(?:it\s+)?(?:could\s+|would\s+|really\s+)?(?:needs?|needed|use[ds]?|wants?|wanted)|should\s+(?:have|be)|just|only)\b[\s,:]*/i;
  while (lead.test(text)) text = text.replace(lead, "");
  return text
    .replace(/[\s,]*\b(?:the\s+)?next\s+time$/i, "")
    .replace(/[\s,]*\b(?:please|too|though|I\s+think)$/i, "")
    .trim();
}

/** "salt in the glaze" is the salt, and where. */
function foodOf(text: string): { food: string; where?: string } | undefined {
  const split =
    /^(.+?)\s+(?:in|on|for|to|into)\s+(?:the\s+|top\s+of\s+the\s+)?(.+)$/i.exec(
      text,
    );
  const food = (split?.[1] ?? text)
    .replace(/^(?:of\s+)?(?:the\s+)?/i, "")
    .trim();
  if (!food || !/[a-z]/i.test(food)) return undefined;
  /* A food is a few words; more is a sentence this can't read. */
  if (food.split(/\s+/).length > 4) return undefined;
  return { food, ...(split ? { where: split[2].trim() } : {}) };
}

const COOKING = String.raw`bak(?:e|ed|ing)|roast(?:ed|ing)?|cook(?:ed|ing)?|simmer(?:ed|ing)?|boil(?:ed|ing)?|fry|fried|frying|grill(?:ed|ing)?|broil(?:ed|ing)?|steam(?:ed|ing)?|chill(?:ed|ing)?|rest(?:ed|ing)?|ris(?:e|en|ing)|proof(?:ed|ing)?|marinat(?:e|ed|ing)|knead(?:ed|ing)?|soak(?:ed|ing)?`;
const LONGER = String.raw`(?<more>more|longer|extra|over)`;
const SHORTER = String.raw`(?<less>less|fewer|shorter|under)`;
const TIME_RE = new RegExp(
  String.raw`^(?:(?<verb>${COOKING})\b)?\s*(?:it|them|this)?\s*(?:for|about|an?\s+(?=extra|other))?\s*(?:another|an?|(?<before>more|extra|additional))?\s*(?<count>\d+)\s*(?:(?<between>more|extra|additional|fewer|less)\s+)?(?<unit>min(?:ute)?s?|hours?|hrs?)\s*(?:${LONGER}|${SHORTER})?(?:\s+(?:in|on)\s+(?:the\s+)?(?<place>oven|stove|fridge|refrigerator|grill))?$`,
  "i",
);
const HEAT_TO_RE =
  /^(?:(?:bak(?:e|ed|ing)|roast(?:ed|ing)?|cook(?:ed|ing)?)\s+)?(?:it\s+)?(?:(?:lower|raise|turn|set|drop|heat)\s+(?:the\s+)?(?:oven|heat|temp(?:erature)?)?\s*(?:down|up)?\s*)?(?:oven\s+)?(?:at|to)\s+(\d{3})\s*(?:°|º|degrees?)?\s*([FC])?\b(?:\s+(?:oven|instead))?$/i;
const HEAT_BY_RE =
  /^(?:(?:bake|roast|cook|oven|heat)\s+)?(?:it\s+)?(\d{2})\s*(?:°|º|degrees?)?\s*([FC])?\s*(?:°\s*)?(cooler|lower|less|down|hotter|higher|more|up)$/i;

/** What one clause asks, or nothing this can place. */
function readAsk(clause: string): Ask | undefined {
  const text = bare(clause);
  if (!text) return undefined;

  const heatTo = HEAT_TO_RE.exec(text);
  if (heatTo) {
    return {
      kind: "heat",
      degrees: Number(heatTo[1]),
      by: false,
      ...(heatTo[2] ? { unit: heatTo[2].toUpperCase() as "F" | "C" } : {}),
    };
  }
  const heatBy = HEAT_BY_RE.exec(text);
  if (heatBy && /°|º|degree|[FC]\b|oven|heat/i.test(text)) {
    const down = /cooler|lower|less|down/i.test(heatBy[3]);
    return {
      kind: "heat",
      degrees: Number(heatBy[1]) * (down ? -1 : 1),
      by: true,
      ...(heatBy[2] ? { unit: heatBy[2].toUpperCase() as "F" | "C" } : {}),
    };
  }

  const time = TIME_RE.exec(text)?.groups;
  if (time) {
    const fewer = time.less ?? /less|fewer/i.exec(time.between ?? "")?.[0];
    const more =
      time.more ??
      time.before ??
      /more|extra|additional/i.exec(time.between ?? "")?.[0] ??
      /\banother\b/i.exec(text)?.[0];
    if (!fewer === !more) return undefined;
    const unit = /^h/i.test(time.unit) ? 3600 : 60;
    return {
      kind: "time",
      verb: time.verb ?? time.place ?? "",
      seconds: Number(time.count) * unit * (fewer ? -1 : 1),
    };
  }

  const enough = /^(?:not|isn['’]t|wasn['’]t)\s+(\w+)\s+enough$/i.exec(
    text,
  )?.[1];
  const taste = (
    enough ??
    new RegExp(`^(?:${BIT}\\s+)?too\\s+(\\w+)$`, "i").exec(text)?.[1] ??
    ""
  ).toLowerCase();
  if (Object.hasOwn(TASTES, taste)) {
    return {
      kind: "amount",
      food: TASTES[taste],
      factor: enough ? 1.25 : 0.75,
    };
  }

  const amount = (words: string, factor: number): Ask | undefined => {
    const food = foodOf(words);
    return food && { kind: "amount", ...food, factor };
  };
  const half = /^(?:half|halve)\s+(.+)$/i.exec(text);
  if (half) return amount(half[1], 1 / 2);
  const twice = /^(?:double|twice)\s+(.+)$/i.exec(text);
  if (twice) return amount(twice[1], 2);
  const cut =
    /^(?:cut|reduce|decrease|lower|ease\s+up|go\s+easy|go\s+easier)\s+(?:(?:back|down)\s+)?(?:on\s+)?(.+?)(?:\s+(?:by|in)\s+(?:a\s+)?(half|third|quarter))?$/i.exec(
      text,
    );
  if (cut) {
    const by = cut[2]?.toLowerCase();
    return amount(
      cut[1],
      by === "half" ? 1 / 2 : by === "third" ? 2 / 3 : 3 / 4,
    );
  }
  const raise = /^(?:increase|up|bump\s+up)\s+(.+)$/i.exec(text);
  if (raise) return amount(raise[1], 5 / 4);
  const much =
    /^(too\s+much|too\s+many|too\s+little|too\s+few|not\s+enough)\s+(.+)$/i.exec(
      text,
    );
  if (much) return amount(much[2], /much|many/i.test(much[1]) ? 3 / 4 : 5 / 4);
  const than = new RegExp(
    `^(${BIT}\\s+)?(less|fewer|more|extra)\\s+(.+)$`,
    "i",
  ).exec(text);
  if (than) {
    const lot = LOT.test(than[1] ?? "");
    const fewer = /less|fewer/i.test(than[2]);
    return amount(than[3], fewer ? (lot ? 1 / 2 : 3 / 4) : lot ? 3 / 2 : 5 / 4);
  }
  /* "1/2 tsp salt", "1 cup sugar is plenty". */
  const exact = new RegExp(
    String.raw`^(${NUMBER}\s*(?:(?:${UNIT_PATTERN})(?:e?s)?\.?(?=\s))?)\s*(?:of\s+)?(.+?)(?:\s+(?:is|was|would\s+be)\s+(?:enough|plenty|fine|better|right))?$`,
    "i",
  ).exec(text);
  if (exact) {
    const food = foodOf(exact[2]);
    return food && { kind: "exact", ...food, amount: exact[1].trim() };
  }
  return undefined;
}

/** A note cut into its wishes, each as written. */
export function noteWishes(note: string): string[] {
  return note
    .split(
      /\n+|;|(?<=[a-z)!?])[.!?]+(?=\s|$)|,\s*(?=\D)|\s+(?:and|but)\s+(?=(?:a\s+(?:little|bit|touch|tad|lot)|much|way|less|more|fewer|half|double|twice|bake|cook|roast|simmer|too|not|cut|reduce|use|add|try|extra|no|skip|\d))/i,
    )
    .map((each) =>
      each.replace(/^[\s\-•*]+(?:(?:and|but)\s+)?|^(?:and|but)\s+/i, "").trim(),
    )
    .filter((each) => /[a-z]/i.test(each) && !/^next\s+time$/i.test(each));
}

/* ------------------------------------------------------------------ */
/* The lines it is about                                               */
/* ------------------------------------------------------------------ */

/** `food`, whatever kind or part of it: salt is kosher salt, not celery salt. */
function names(line: IngredientName, food: IngredientName): boolean {
  const { words } = line;
  let end = words.length;
  while (
    end > food.words.length &&
    DERIVED_FORMS.has(words[end - 1]) &&
    !DERIVED_FORMS.has(food.words.at(-1) ?? "")
  ) {
    end -= 1;
  }
  const from = end - food.words.length;
  return from >= 0 && food.words.every((word, i) => words[from + i] === word);
}

const same = (a: IngredientName, b: IngredientName) =>
  a.words.join(" ") === b.words.join(" ");

interface Line {
  index: number;
  stored: string;
  /** The heading it is under. */
  section: string;
  names: IngredientName[];
}

function linesOf(recipe: Pick<Recipe, "ingredients">): Line[] {
  let section = "";
  return (recipe.ingredients ?? []).flatMap(({ ingredient, type }, index) => {
    if (type === "heading") {
      section = ingredient;
      return [];
    }
    return [
      {
        index,
        stored: ingredient,
        section,
        names: parseIngredientLine(ingredient).flatMap(
          ({ alternatives }) => alternatives,
        ),
      },
    ];
  });
}

const wordsIn = (text: string) =>
  fold(text)
    .match(/[a-z]{3,}/g)
    ?.filter((word) => word !== "the") ?? [];

/** The lines that are `food`. */
function foodLines(
  all: readonly Line[],
  { food, where }: { food: string; where?: string },
): Line[] {
  const wanted = toName(food);
  if (wanted.words.length === 0) return [];
  const found = all.filter((line) =>
    line.names.some((name) => names(name, wanted)),
  );
  if (!where) return found;
  const said = wordsIn(where);
  const there = found.filter(({ section }) =>
    wordsIn(section).some((word) => said.includes(word)),
  );
  return there.length > 0 ? there : found;
}

/**
 * The one line of several a food surely means: bare "pepper" is the black
 * pepper, not the cayenne. Two that fit as well are left to the cook.
 */
function surely(found: readonly Line[], food: string): Line | undefined {
  if (found.length < 2) return found[0];
  const said = [toName(food), queryName(food)];
  const exact = found.filter((line) =>
    line.names.some((name) => said.some((each) => same(name, each))),
  );
  return exact.length === 1 ? exact[0] : undefined;
}

interface Step {
  place: Extract<LinePlace, { part: "step" }>;
  number: number;
  /** As stored. */
  text: string;
  /** As an earlier wish of the note leaves it. */
  now?: string;
}

function stepsOf(recipe: Pick<Recipe, "instructions">): Step[] {
  const instructions = recipe.instructions ?? [];
  const numbers = stepNumbers(instructions);
  return instructions.flatMap((entry, i) => {
    const steps: readonly Instruction[] =
      "instructions" in entry ? (entry.instructions ?? []) : [entry];
    return steps.map((step, j) => ({
      place: { part: "step" as const, entry: i, step: j },
      number: numbers[i][j],
      text: step.text,
    }));
  });
}

/* ------------------------------------------------------------------ */
/* Times and heat                                                      */
/* ------------------------------------------------------------------ */

const OVEN = /\b(?:bak(?:e[sd]?|ing)|roast(?:s|ed|ing)?|oven)\b/i;
const VERBS: [RegExp, RegExp][] = [
  [/^(?:bak|roast|oven)/i, OVEN],
  [/^(?:fridge|refrig|chill)/i, /\b(?:chill|refrigerat|fridge)\w*/i],
  [
    /^(?:ris|proof)/i,
    /\b(?:ris(?:e[sn]?|ing)|proof(?:s|ed|ing)?|double[ds]?)\b/i,
  ],
  [/^(?:stove|simmer)/i, /\b(?:simmer|cook|stove)\w*/i],
  [/^fr[iy]/i, /\bfr(?:y|ie[sd]|ying)\b/i],
  [
    /^cook/i,
    /\b(?:cook|bak(?:e|ing)|roast|oven|simmer|boil|saut|sear|grill|fr(?:y|ies))\w*/i,
  ],
];

function verbIn(verb: string): RegExp {
  const known = VERBS.find(([said]) => said.test(verb));
  if (known) return known[1];
  const stem = verb.toLowerCase().replace(/(?:ed|ing|e)$/, "");
  return stem ? new RegExp(String.raw`\b${stem}\w*`, "i") : OVEN;
}

/** Where each sentence of a step starts and ends. */
function sentences(text: string): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  for (const stop of text.matchAll(/[.!?](?=\s|$)|\n+/g)) {
    out.push([from, stop.index + stop[0].length]);
    from = stop.index + stop[0].length;
  }
  if (from < text.length) out.push([from, text.length]);
  return out;
}

/** "45 to 50 minutes" five longer; as words where it isn't plain minutes. */
function movedTime(time: StepTime, by: number): string | undefined {
  if (time.seconds + by < 60) return undefined;
  if (
    by % 60 === 0 &&
    /^\d+(?:\s*(?:-|–|—|to|or)\s*\d+)?[\s-]*min(?:ute)?s?$/i.test(time.text)
  ) {
    return time.text.replace(/\d+/g, (count) =>
      String(Number(count) + by / 60),
    );
  }
  const low = durationWords(time.seconds + by);
  return time.maxSeconds
    ? `${low} to ${durationWords(time.maxSeconds + by)}`
    : low;
}

function timeEdits(
  steps: readonly Step[],
  { verb, seconds }: Extract<Ask, { kind: "time" }>,
): NoteEdit[] {
  const wanted = verbIn(verb);
  const edits = steps.flatMap((step) => {
    const plain = step.now ?? lineWords(step.text);
    const found = sentences(plain).flatMap(([from, to]) => {
      const sentence = plain.slice(from, to);
      if (!wanted.test(sentence)) return [];
      return findStepTimes(sentence).map((time) => ({ time, from }));
    });
    /* The step's longest is the cooking; the others turn it or cool it. */
    const main = found.reduce<(typeof found)[number] | undefined>(
      (best, each) =>
        best && best.time.seconds >= each.time.seconds ? best : each,
      undefined,
    );
    const moved = main && movedTime(main.time, seconds);
    if (!main || !moved) return [];
    const start = main.from + main.time.start;
    return [
      stepEdit(
        step,
        plain.slice(0, start) + moved + plain.slice(main.from + main.time.end),
      ),
    ];
  });
  return edits.length === 1 ? [{ ...edits[0], sure: true }] : edits;
}

function stepEdit(step: Step, text: string): NoteEdit {
  return {
    place: step.place,
    step: step.number,
    was: step.text,
    plain: lineWords(step.text),
    options: [{ label: "", text }],
    start: 0,
    sure: false,
  };
}

const HEAT_RE =
  /\b(\d{3})(\s*(?:°|º|degrees?\b)?\s*)(?:(F|C)(?:ahrenheit|elsius)?\b)?/g;
const toC = (f: number) => Math.round(((f - 32) * 5) / 9 / 5) * 5;
const toF = (c: number) => Math.round(((c * 9) / 5 + 32) / 5) * 5;

/** Every oven temperature in a step, in degrees F. */
function heatsIn(plain: string) {
  return sentences(plain).flatMap(([from, to]) => {
    const sentence = plain.slice(from, to);
    if (!/\b(?:oven|bak(?:e|ing)|roast|preheat)/i.test(sentence)) return [];
    if (/\b(?:internal|thermometer|oil)\b/i.test(sentence)) return [];
    return [...sentence.matchAll(HEAT_RE)].flatMap((match) => {
      const [, digits, mark, letter] = match;
      if (!letter && !/°|º|degree/i.test(mark)) return [];
      const degrees = Number(digits);
      const unit = letter ?? (degrees >= 290 ? "F" : "C");
      const f = unit === "F" ? degrees : toF(degrees);
      if (f < 200 || f > 550) return [];
      const start = from + match.index;
      return [{ start, end: start + digits.length, f, unit }];
    });
  });
}

function heatEdits(
  steps: readonly Step[],
  { degrees, unit, by }: Extract<Ask, { kind: "heat" }>,
): NoteEdit[] {
  const read = steps.flatMap((step) => {
    const plain = step.now ?? lineWords(step.text);
    const heats = heatsIn(plain);
    return heats.length > 0 ? [{ step, plain, heats }] : [];
  });
  const main = read[0]?.heats[0];
  if (!main) return [];
  const said = unit ?? (by || degrees >= 290 ? main.unit : "C");
  const target = by
    ? main.f + (said === "C" ? (degrees * 9) / 5 : degrees)
    : said === "C"
      ? toF(degrees)
      : degrees;
  if (target < 200 || target > 550) return [];
  /* The oven's one heat, wherever the steps say it; a second heat stays. */
  const edits = read.flatMap(({ step, plain, heats }) => {
    let out = "";
    let last = 0;
    for (const { start, end, f, unit: written } of heats) {
      if (Math.abs(f - main.f) > 5) continue;
      out += plain.slice(last, start);
      out +=
        written === "F"
          ? Math.round(target)
          : !by && said === "C"
            ? degrees
            : toC(target);
      last = end;
    }
    const text = out + plain.slice(last);
    return text === plain ? [] : [{ ...stepEdit(step, text), sure: true }];
  });
  return edits;
}

/* ------------------------------------------------------------------ */

/** Steps that say an amount of the food themselves: "add 1 tsp of the salt". */
function stepsSaying(steps: readonly Step[], food: string): number[] {
  const last = toName(food).words.at(-1);
  if (!last) return [];
  const amount = new RegExp(
    String.raw`${NUMBER}\s*(?:${UNIT_PATTERN})(?:e?s)?\.?\s+(?:of\s+)?(?:the\s+)?(?:\w+\s+){0,2}?${last}s?\b`,
    "i",
  );
  return steps
    .filter(({ text }) => amount.test(lineWords(text)))
    .map(({ number }) => number);
}

const listed = (numbers: readonly number[]) =>
  numbers.length < 2
    ? numbers.join("")
    : `${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`;

/** What a line opens with, for "1/2 tsp" to stand in its place. */
const LEAD_AMOUNT = new RegExp(
  String.raw`^${NUMBER}(?:\s*(?:-|–|to|or)\s*${NUMBER})?(?:\s*(?:${UNIT_PATTERN})(?:e?s)?\.?(?=\s))?`,
  "i",
);

/** The line opening with `amount` instead of its own. */
function opening(plain: string, amount: string): string {
  const read = lineNumbers(amount).numbers.at(-1);
  const value = read ? (numberOf(read.text) ?? 1) : 1;
  const text = plain.replace(LEAD_AMOUNT, amount);
  return read && text !== plain
    ? text.slice(0, read.end) + agreed(text.slice(read.end), value)
    : text;
}

const CANT_TELL = "I can’t tell which line this changes.";

function readWish(
  said: string,
  lines: readonly Line[],
  steps: readonly Step[],
): NoteWish {
  const ask = readAsk(said);
  if (!ask) return { said, edits: [], aside: CANT_TELL };
  if (ask.kind === "time" || ask.kind === "heat") {
    const edits =
      ask.kind === "time" ? timeEdits(steps, ask) : heatEdits(steps, ask);
    return edits.length > 0
      ? { said, edits }
      : {
          said,
          edits,
          aside:
            ask.kind === "time"
              ? "No step says a time this could change."
              : "No step says the oven’s temperature.",
        };
  }
  const found = foodLines(lines, ask);
  if (found.length === 0) {
    return {
      said,
      edits: [],
      aside: `The recipe has no line for ${ask.food}.`,
    };
  }
  const offers = found.flatMap((line) => {
    const plain = lineWords(line.stored);
    const options =
      ask.kind === "exact"
        ? [{ label: "", text: opening(plain, ask.amount) }].filter(
            ({ text }) => text !== plain,
          )
        : (ask.factor < 1 ? LESS : MORE)
            .flatMap((factor) => timesAmounts(line.stored, factor) ?? [])
            .filter(
              ({ text }, i, all) =>
                all.findIndex((each) => each.text === text) === i,
            );
    if (options.length === 0) return [];
    const asked =
      ask.kind === "amount"
        ? timesAmounts(line.stored, ask.factor)?.text
        : undefined;
    return [{ line, plain, options, asked }];
  });
  const sure = surely(
    offers.map(({ line }) => line),
    ask.food,
  );
  const edits = offers.map(({ line, plain, options, asked }): NoteEdit => ({
    place: { part: "ingredient", index: line.index },
    was: line.stored,
    plain,
    options,
    start: Math.max(
      0,
      options.findIndex(({ text }) => text === asked),
    ),
    sure: line === sure,
  }));
  if (edits.length === 0) {
    return {
      said,
      edits,
      aside: `“${lineWords(found[0].stored)}” has no amount to change.`,
    };
  }
  const saying = stepsSaying(steps, ask.food);
  return {
    said,
    edits,
    ...(saying.length > 0
      ? {
          aside: `Step${saying.length > 1 ? "s" : ""} ${listed(saying)} ${saying.length > 1 ? "say" : "says"} an amount of it too. That stays as it is.`,
        }
      : {}),
  };
}

const at = ({ part, ...place }: LinePlace) =>
  [part, ...Object.values(place)].join(":");

/**
 * What a note asks of the recipe, wish by wish. Two wishes about one line are
 * one change of it: "at 375, five minutes less" is read into the same step.
 */
export function readNoteChanges(
  note: string,
  recipe: Pick<Recipe, "ingredients" | "instructions">,
): NoteWish[] {
  const lines = linesOf(recipe);
  const steps = stepsOf(recipe);
  const taken = new Map<string, NoteEdit>();
  return noteWishes(note).map((said) => {
    const wish = readWish(said, lines, steps);
    const edits = wish.edits.filter((edit) => {
      const before = taken.get(at(edit.place));
      if (!before) {
        taken.set(at(edit.place), edit);
        const step = steps.find(({ place }) => at(place) === at(edit.place));
        /* The next wish reads the step as this one leaves it. */
        if (step) step.now = edit.options[0].text;
        return true;
      }
      if (edit.place.part === "step") {
        before.options = edit.options;
        before.sure ||= edit.sure;
        steps.find(({ place }) => at(place) === at(edit.place))!.now =
          edit.options[0].text;
      }
      return false;
    });
    return edits.length < wish.edits.length
      ? {
          said,
          edits,
          ...(edits.length === 0
            ? { aside: "It’s in the change above.", covered: true as const }
            : wish.aside
              ? { aside: wish.aside }
              : {}),
        }
      : wish;
  });
}
