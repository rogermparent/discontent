/**
 * What a recipe needs started well before it is cooked: a thaw, a marinade,
 * a soak, a chill, a long rise, a freeze, icing that sets. The plan page and
 * the homepage put these on real days (`planCalendar.ts`).
 *
 * `planTimes.ts` reads a recipe's *first* chill, rest and so on for the
 * row's caption and the run sheet; this reads every long wait, because each
 * one is a day somebody has to remember. The rules are the same: only plain
 * statements in the steps count, and a wait the steps don't time is absent.
 *
 * **Thawing is the one thing worked out rather than read**, from the
 * ingredient lines, since recipes seldom say it:
 *
 * - raw meat, poultry and fish, always worded "if it's frozen";
 * - frozen dough and pastry whose line says it is used thawed.
 *
 * It is always in the fridge. A recipe that thaws on the counter, in water
 * or in the microwave is never repeated here, and the days come from the USDA
 * (`THAW_SOURCE`) unless the recipe gives its own time in the fridge.
 *
 * Pure, and safe in the browser.
 */
import type { InstructionEntry, Recipe } from "../controller/types";
import { sentences } from "./headsUp";
import { readableLine } from "./ingredientNames";
import { stepNumbers } from "./stepNumbers";

/**
 * Where the thawing days come from: the USDA's "Kitchen Companion: Your Safe
 * Food Handbook", "Thawing" and the turkey chart ("In the Refrigerator:
 * approximately 24 hours for every 4 to 5 lbs"). Read 24 December 2026.
 */
export const THAW_SOURCE = {
  name: "USDA Kitchen Companion",
  href: "https://www.fsis.usda.gov/sites/default/files/media_file/2020-12/Kitchen-Companion.pdf",
} as const;

/** The careful end of "24 hours for every 4 to 5 lbs". */
const THAW_LB_A_DAY = 4;
/** A whole turkey with no weight given: the chart's 12 to 16 lb, "3 to 4 days". */
const TURKEY_DAYS = 4;

export type PrepKind =
  "thaw" | "marinate" | "soak" | "chill" | "rest" | "freeze" | "set" | "ahead";

/** One thing to start early. */
export interface PrepStep {
  kind: PrepKind;
  /** The wait's low end, in minutes; absent for a bare "overnight". */
  min?: number;
  /** A range's high end, in minutes. */
  max?: number;
  /** "at least 4 hours". */
  atLeast?: true;
  /** "… or overnight", or overnight alone. */
  overnight?: true;
  /** It keeps this many days once started ("up to 3 days"). */
  keeps?: number;
  /** A thaw's food ("chicken thighs"); a set's ("icing"). */
  what?: string;
  /** A thaw's whole days in the fridge. */
  days?: number;
  /** Raw meat or fish that may have been bought fresh. */
  ifFrozen?: true;
  /** A thaw's days are the USDA's, not the recipe's. */
  usda?: true;
  /** A thaw's weight, where the line gives a big cut's, in pounds. */
  pounds?: number;
  /** The raw meat itself waits (a marinade, a rub): it is thawed first. */
  meat?: true;
  /** The recipe page's step number; absent for a line's thaw. */
  step?: number;
}

const HOUR = 60;
const DAY = 24 * HOUR;
/**
 * Shorter waits are part of cooking, not something to start early: two hours
 * in the fridge, four on the counter (a dough's rise, a cake cooling).
 */
const SHORTEST: Partial<Record<PrepKind, number>> = { rest: 4 * HOUR };
const SHORTEST_ELSE = 2 * HOUR;

// --- a wait's time ----------------------------------------------------------

const WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  ten: 10,
  twelve: 12,
};
const N = String.raw`(\d+(?:\.\d+)?|${Object.keys(WORDS).join("|")})`;
const UNIT = String.raw`(minutes?|mins?|hours?|hrs?|days?)`;
/** "4 hours", "4 to 24 hours", "30 minutes to 1 hour", "4 hours and up to 1 day". */
const WAIT_RE = new RegExp(
  String.raw`\b${N}(?:\s*-?\s*${UNIT})?(?:\s*(?:-|–|—|to|or)\s*${N})?\s*-?\s*${UNIT}\b`,
  "gi",
);

const FRACTIONS: Record<string, number> = {
  "½": 0.5,
  "¼": 0.25,
  "¾": 0.75,
  "⅓": 0.33,
  "⅔": 0.67,
};

/** "1 1/2", "1 and 1/2" and "1½" as 1.5, and another way's aside dropped
 * ("(or ferment 90 minutes at room temperature)"). */
function plainNumbers(text: string): string {
  return text
    .replace(/\(or\s+(?!overnight|up\b|at\b|\d)[^)]*\)/gi, " ")
    .replace(
      /(?:(\d+)(?:\s+and)?\s+)?\b(\d)\/(\d)\b/g,
      (_, whole: string | undefined, top: string, bottom: string) =>
        String(Number(whole ?? 0) + Number(top) / Number(bottom)),
    )
    .replace(
      /(\d+)?\s*([½¼¾⅓⅔])/g,
      (_, whole: string | undefined, part: string) =>
        ` ${Number(whole ?? 0) + FRACTIONS[part]}`,
    );
}

const number = (text: string) =>
  /^\d/.test(text) ? Number(text) : (WORDS[text.toLowerCase()] ?? NaN);
const unitMinutes = (unit: string) =>
  /^d/i.test(unit) ? DAY : /^h/i.test(unit) ? HOUR : 1;

interface Wait {
  min?: number;
  max?: number;
  atLeast?: true;
  overnight?: true;
  keeps?: number;
}

/** Just before a time: a limit, not a wait. */
const LIMIT_RE =
  /\b(?:up\s+to|(?:no|not)\s+(?:more|longer)\s+than|within|maximum(?:\s+of)?|every)\s*$/i;
const FLOOR_RE = /\b(?:at\s+least|(?:a\s+)?minimum(?:\s+of)?)\s*$/i;

/**
 * The wait a verb's words give: its first time that is not a limit ("up to
 * 3 days" is how long it keeps, or as long as it may), a floor said after it
 * ("24 hours (minimum 3 hours)"), and whether overnight does.
 */
export function readWait(written: string): Wait | undefined {
  const text = plainNumbers(written);
  const out: Wait = {};
  for (const match of text.matchAll(WAIT_RE)) {
    const [, low, lowUnit, high, unit] = match;
    const lead = text.slice(0, match.index);
    const size = unitMinutes(unit);
    const min = number(low) * (high && lowUnit ? unitMinutes(lowUnit) : size);
    const max = high === undefined ? undefined : number(high) * size;
    if (!(min > 0)) continue;
    if (LIMIT_RE.test(lead)) {
      const top = max ?? min;
      if (out.keeps === undefined && top >= DAY) {
        out.keeps = Math.floor(top / DAY);
      }
      continue;
    }
    if (out.min === undefined) {
      out.min = min;
      if (max !== undefined && max > min) out.max = max;
      if (FLOOR_RE.test(lead)) out.atLeast = true;
    } else if (FLOOR_RE.test(lead) && min < out.min) {
      /* "Marinate 24 hours (minimum 3 hours)": 3 hours is the need. */
      out.max = out.max ?? out.min;
      out.min = min;
      out.atLeast = true;
    }
  }
  const night = /\bovernight\b/i.exec(text);
  /* "even overnight if prepping ahead": only for whoever wants it. */
  if (
    night &&
    !/^\s*if\b/i.test(text.slice(night.index + 9)) &&
    /* "refrigerate up to overnight" alone names no wait. */
    (out.min !== undefined ||
      !/\bup\s+to\s*$/i.test(text.slice(0, night.index)))
  ) {
    out.overnight = true;
  }
  return out.min === undefined && !out.overnight ? undefined : out;
}

// --- the steps' waits ---------------------------------------------------------

/** Which verb makes a sentence which wait; the first that matches names it. */
const VERBS: Array<[PrepKind, RegExp]> = [
  ["marinate", /\bmarinat(?:e|es|ing)\b|\b(?:dry[- ]?)?brine\b(?!\s*,)/i],
  ["soak", /\bsoak\b/i],
  [
    "set",
    /\b(?:icing|glaze|frosting|chocolate)\b[^.!?]{0,40}?\b(?:set|sets|harden|hardens|firm up)\b/i,
  ],
  ["freeze", /\bfreeze\b(?!-dried)|\b(?:in|into)\s+the\s+freezer\b/i],
  [
    "chill",
    /\b(?:chill(?:ing)?|refrigerat(?:e|ing)|(?:be|been|is|are|get)\s+(?:chilled|refrigerated)|(?:in|into|to)\s+(?:the\s+|a\s+)?(?:fridge|refrigerator))\b/i,
  ],
  [
    "rest",
    /\b(?:(?:let|allow|leave|set)\b[^.!?]{0,50}?\b(?:rest|sit|stand|rise|proof|prove|ferment|cool|dry|aside)|(?:rest|ferment|proof|prove|rise|steep)\b(?=\s+(?:for|at|in|until|overnight|\d|covered|the|a)\b))/i,
  ],
];

/** Keeping what is already made, warming it again, or a thaw (`readThaws`). */
export const STORAGE_RE =
  /\b(?:leftovers?|stor(?:e[sd]?|ing|age)|reheat\w*|thaw\w*|defrost\w*|(?:baked|cooled)\s+(?:cookies|cake|bread)|will\s+(?:keep|last|stay)|stays?\s+(?:good|fresh)|keeps?\s+(?:well|fresh|in|for))\b/i;
/** A tip for somebody working ahead, not part of the recipe as written. */
export const TIP_RE =
  /\b(?:make[- ]ahead|do\s+ahead|ahead\s+of\s+time|optional(?:ly)?|may\s+take)\b|^\W*(?:if|or)\b/i;
/** Where a wait's own words end and something else's begin. */
const OTHER_RE = /;|\b(?:bake|needs?|icing|glaze)\b/i;
/** How far from its verb a wait may be said. */
const NEAR = 90;
/** Just before the verb: a condition, a choice, a habit, or a step done. */
const NOT_ASKED_RE =
  /\b(?:if|you\s+(?:can|could|may)|can|could|may|might|alternatively|i(?:\s+\w+)?|after|before|once|when|while|time\s+permitting|don[’']?t|do\s+not|never|no\s+need\s+to|instead\s+of|(?:has|have|had|were|was))\b[^,;:.]{0,40}$/i;
const DRINKWARE_RE =
  /^\s+(?:(?:a|an|the|your|two|\d+)\s+)?(?:\w+\s+)?(?:glass(?:es)?|coupes?|shakers?|mugs?|tins?)\b/i;

/** "the day before", "(Prepare 1 day in advance!)", "two days before you bake". */
const AHEAD_RE = new RegExp(
  String.raw`\bthe\s+(?:day|night|evening)\s+before\b|\b${N}(?:\s*(?:-|–|to)\s*${N})?\s+days?\s+(?:before\s+you|in\s+advance)\b`,
  "i",
);

/** The raw meats and fish a freezer holds. */
const MEAT = String.raw`chicken|turkey|beef|pork|lamb|veal|duck|goose|venison|bison|oxtails?|brisket|steaks?|salmon|cod|haddock|halibut|tilapia|trout|snapper|swordfish|catfish|shrimps?|prawns?|scallops|squid|calamari|fish`;
const MEAT_WORD_RE = new RegExp(
  String.raw`\b(?:${MEAT}|meat|marinade|rub)\b`,
  "i",
);

/** What a sentence asks to be started early, or nothing. */
function readSentence(
  sentence: string,
  stepText: string,
): PrepStep | undefined {
  if (STORAGE_RE.test(sentence) || TIP_RE.test(sentence)) return undefined;
  /* "Make the dough the night before because it needs to chill 2 hours". */
  const ahead = AHEAD_RE.exec(sentence);
  if (
    ahead &&
    !NOT_ASKED_RE.test(sentence.slice(0, ahead.index)) &&
    !/\bcan\s+be\b|^to\s+(?:prepare|make)\b/i.test(sentence)
  ) {
    const count = ahead[1] ? number(ahead[2] ?? ahead[1]) : 1;
    return { kind: "ahead", min: count * DAY };
  }
  let best: PrepStep | undefined;
  for (const [kind, verb] of VERBS) {
    const match = verb.exec(sentence);
    if (!match) continue;
    if (NOT_ASKED_RE.test(sentence.slice(0, match.index))) continue;
    const after = sentence.slice(match.index + match[0].length);
    if (kind === "chill" && DRINKWARE_RE.test(after)) continue;
    /* "Freeze for up to 3 months": keeping it, whatever else is said. */
    if (/\bmonths?\b/i.test(after)) continue;
    const wait =
      readWait(after.slice(0, NEAR).split(OTHER_RE)[0]) ??
      /* "the icing needs 24 hours to set": the time is inside. */
      (kind === "set" ? readWait(match[0]) : undefined);
    if (!wait) continue;
    /* A dough that keeps for days is one to mix ahead, even for an hour. */
    const shortest = wait.keeps ? HOUR : (SHORTEST[kind] ?? SHORTEST_ELSE);
    if (!wait.overnight && wait.min! < shortest) continue;
    const length = (each: Wait) => each.min ?? 8 * HOUR;
    if (best && length(best) >= length(wait)) continue;
    const { keeps, ...time } = wait;
    const meat =
      kind === "marinate" || (kind === "chill" && MEAT_WORD_RE.test(stepText));
    best = {
      kind,
      ...time,
      /* A marinade's "up to 24 hours" is a limit, not how long it keeps. */
      ...(keeps && !meat && (kind === "chill" || kind === "rest")
        ? { keeps }
        : {}),
      ...(kind === "set"
        ? {
            what: /icing|glaze|frosting|chocolate/i
              .exec(match[0])![0]
              .toLowerCase(),
          }
        : {}),
      ...(meat ? { meat: true as const } : {}),
    };
  }
  return best;
}

interface StepText {
  text: string;
  step: number;
}

function stepTexts(instructions: readonly InstructionEntry[] = []): StepText[] {
  const numbers = stepNumbers(instructions);
  return instructions.flatMap((entry, i) =>
    ("instructions" in entry ? (entry.instructions ?? []) : [entry]).map(
      (step, j) => ({ text: step.text ?? "", step: numbers[i][j] }),
    ),
  );
}

// --- thawing -------------------------------------------------------------------

/** Lines that name a meat and aren't a piece of raw one. */
export const NOT_RAW_RE =
  /\b(?:broth|stock|bouillon|boull?ion|base|sauce|seasoning|powder|gravy|drippings|fat|lard|tallow|skins?|bones?|cooked|cooled|leftovers?|rotisserie|smoked|cured|corned|canned|cans?|tins?|jars?|dried|salt|salted|deli|ham|bacon|jerky|roasted|shredded|flakes?|flavou?r\w*|vegan|vegetarian|plant[- ]based|meatless|mushrooms?|tomato(?:es)?|crumbs|dogs?|sausages?|liver|roe|paste|noodles?|mix|cleaning|serving)\b/i;
const MEAT_NAME_RE = new RegExp(
  String.raw`\b(?:(?:ground|minced|whole|stewing|stew)\s+)?(?:${MEAT})(?:\s+(?:breasts?|thighs?|wings?|drumsticks?|legs?|shanks?|shoulder|butt|belly|loin|tenderloins?|chops?|cutlets?|fillets?|filets?|steaks?|roast|chuck|short\s+ribs?|ribs?|brisket|mince|tenders?))*`,
  "i",
);
/** Cuts that come, and freeze, as one piece. */
const BIG_CUT_RE =
  /\b(?:turkey|goose|duck|whole|roast|shoulder|butt|brisket|leg|loin|racks?)\b/i;
const CUT_UP_RE =
  /\b(?:ground|minced?|cubed|cubes|sliced|chunks|cutlets?|chops?|thighs?|wings?|fillets?|filets?|pieces|strips|stew(?:ing)?|tenderloins?|legs)\b/i;
/** "boneless, skinless": how it comes, with a comma of its own. */
const BONE_AND_SKIN_RE =
  /\b(?:bone[- ]?in|skin[- ]?on|boneless|skinless)\b\s*,?/gi;
/** Dough and pastry sold frozen; a line's own "thawed" makes it a wait. */
const PASTRY_RE =
  /\b(?:puff pastry|phyllo(?:\s+dough)?|filo(?:\s+(?:dough|pastry))?|kataifi(?:\s+dough)?|(?:bread|pizza|empanada|pie)\s+dough|pie\s+crusts?|wonton\s+wrappers?|gyoza\s+wrappers?)\b/i;

/** The heaviest weight a line gives, in pounds: "12 to 14 lb" → 14. */
function poundsOf(line: string): number | undefined {
  let top: number | undefined;
  for (const [, low, high, unit] of line.matchAll(
    /(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*-?\s*(lbs?|pounds?|kgs?|kilos?(?:grams?)?)\b/gi,
  )) {
    const value = Number(high ?? low) * (/^k/i.test(unit) ? 2.2046 : 1);
    if (value > 0 && value <= 40) top = Math.max(top ?? 0, value);
  }
  return top === undefined ? undefined : Math.round(top * 10) / 10;
}

/** What one ingredient line needs thawed, or nothing. */
export function readThaw(line: string): PrepStep | undefined {
  const text = readableLine(line).replace(/\s+/g, " ").trim();
  /* A heading ("Beef:", "FRIED SHRIMP") has no amount to thaw. */
  if (!/\d/.test(text) || /^[^\d]*:\s*$/.test(text)) return undefined;
  const core = text
    .replace(/\([^)]*\)?/g, " ")
    .replace(BONE_AND_SKIN_RE, " ")
    .split(/[,;]/)[0];
  const pastry = PASTRY_RE.exec(text);
  if (pastry) {
    return /\bthawed\b/i.test(text)
      ? {
          kind: "thaw",
          what: pastry[0].toLowerCase(),
          days: 1,
          /* "homemade, or store-bought frozen & thawed". */
          ...(/\bhomemade\b/i.test(text) ? { ifFrozen: true as const } : {}),
        }
      : undefined;
  }
  if (NOT_RAW_RE.test(core)) return undefined;
  if (/\b(?:tsps?|tbsps?|teaspoons?|tablespoons?|cups?)\b/i.test(core)) {
    return undefined;
  }
  const meat = MEAT_NAME_RE.exec(core);
  if (!meat) return undefined;
  const what = meat[0].toLowerCase().replace(/\s+/g, " ");
  const pounds = poundsOf(text);
  const big = BIG_CUT_RE.test(core) && !CUT_UP_RE.test(core);
  const turkey = big && /\bturkey\b/i.test(core) && !/\bbreast\b/i.test(core);
  const days =
    big && pounds !== undefined
      ? Math.max(1, Math.ceil(pounds / THAW_LB_A_DAY))
      : turkey
        ? TURKEY_DAYS
        : 1;
  return {
    kind: "thaw",
    what,
    days,
    usda: true,
    ...(big && pounds !== undefined && days > 1 ? { pounds } : {}),
    /* "1 lb frozen shrimp, thawed": it says so, no "if". */
    ...(/\bfrozen\b/i.test(text) && !/\bor\s+frozen\b|\bif\b/i.test(text)
      ? {}
      : { ifFrozen: true as const }),
  };
}

/**
 * The recipe's own time in the fridge for a thaw, in days: "Thaw turkey in
 * the fridge 3-4 days" → 4, "thaw overnight in the fridge" → 1. Only when the
 * sentence says the fridge; a counter's or a sink's time is never used.
 */
function thawDaysOf(sentence: string): number | undefined {
  const verb = /\b(?:thaw|defrost)\b/i.exec(sentence);
  if (!verb || /\bfreeze\b/i.test(sentence)) return undefined;
  /* Up to the other way it offers: "…, or in cold water for 8 hours". */
  const clause = sentence.slice(verb.index).split(/,?\s+or\s+/i)[0];
  if (!/\b(?:fridge|refrigerator)\b/i.test(clause)) return undefined;
  const wait = readWait(clause);
  if (!wait) return undefined;
  const longest = wait.max ?? wait.min ?? 0;
  return Math.max(1, Math.ceil(longest / DAY));
}

/** Two thaws of the same food are one, the longer. */
function mergeThaws(thaws: PrepStep[]): PrepStep[] {
  const out: PrepStep[] = [];
  for (const thaw of thaws) {
    const at = out.findIndex(({ what }) => what === thaw.what);
    if (at < 0) out.push(thaw);
    else if ((thaw.days ?? 1) > (out[at].days ?? 1)) out[at] = thaw;
  }
  return out;
}

function readThaws(
  ingredients: Recipe["ingredients"],
  steps: readonly StepText[],
): PrepStep[] {
  const thaws = mergeThaws(
    (ingredients ?? []).flatMap((line) => {
      const thaw =
        line.type === "heading" ? undefined : readThaw(line.ingredient);
      return thaw ? [thaw] : [];
    }),
  );
  if (thaws.length === 0) return thaws;
  for (const { text, step } of steps) {
    for (const sentence of sentences(text)) {
      const days = thawDaysOf(sentence);
      if (days === undefined) continue;
      const lower = sentence.toLowerCase();
      const at = thaws.findIndex(({ what }) =>
        what!.split(" ").some((word) => lower.includes(word.replace(/s$/, ""))),
      );
      if (at < 0) continue;
      const { what, ifFrozen, pounds, usda } = thaws[at];
      /* The recipe's own time, unless the USDA's for that weight is longer. */
      if (usda && days < thaws[at].days!) continue;
      thaws[at] = {
        kind: "thaw",
        what,
        days,
        step,
        ...(ifFrozen ? { ifFrozen } : {}),
        ...(pounds !== undefined ? { pounds } : {}),
      };
    }
  }
  return thaws;
}

// --- the recipe ------------------------------------------------------------------

/**
 * Everything `recipe` needs started early: its thaws, then its steps' waits
 * in step order. Read on the path the plan's row cooks (`recipeOnPath`).
 */
export function readPrepSteps(
  recipe: Pick<Recipe, "ingredients" | "instructions">,
): PrepStep[] {
  const steps = stepTexts(recipe.instructions);
  const waits: PrepStep[] = [];
  const seen = new Set<string>();
  for (const { text, step } of steps) {
    let longest: PrepStep | undefined;
    for (const sentence of sentences(text)) {
      if (seen.has(sentence)) continue;
      const found = readSentence(sentence, text);
      if (!found) continue;
      seen.add(sentence);
      /* One a step: "chill 1 hour … then at least 4 more" is one wait. */
      if (!longest || (found.min ?? 480) > (longest.min ?? 480)) {
        longest = found;
      }
    }
    if (longest) waits.push({ ...longest, step });
  }
  return [...readThaws(recipe.ingredients, steps), ...waits];
}
