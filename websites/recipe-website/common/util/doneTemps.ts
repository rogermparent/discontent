/**
 * How hot the USDA says meat, poultry and fish should be inside, on the step
 * that cooks them.
 *
 * Two parts. `USDA_TEMPS` is the table, copied from the USDA's own chart
 * (`DONE_SOURCE`). `doneWhen` finds the step each raw piece finishes cooking
 * in and what the recipe itself says there.
 *
 * **The recipe's own number is never replaced.** Where it is lower than the
 * USDA's, both are given with whose is whose (`page.lower`); where it is as
 * high, nothing is added, since the step already says it. The words are always
 * "USDA says": this quotes a chart, it doesn't judge a dish.
 *
 * **It says nothing rather than guess.** No note for:
 *
 * - food that isn't a raw piece: stock, canned, smoked, cooked or rotisserie
 *   meat, ham, sausages;
 * - pieces too small for a thermometer (strips, cubes, crumbled mince);
 * - cuts cooked until they fall apart, which are far past the number;
 * - sous vide, where time counts as much as heat;
 * - shellfish, game and bison: the chart gives no number for them;
 * - a dish whose steps don't say which one cooks it.
 *
 * **Ground is hotter than whole, and unsure is the hotter one.** Mince, burgers
 * and patties are ground meat wherever the line says so ("pork, ground"), and
 * so is a cut that a step grinds or shapes into patties.
 *
 * Pure. The recipe page runs it on the server and passes the result down.
 */
import type { Ingredient, InstructionEntry } from "../controller/types";
import { detectHeading } from "./detectHeading";
import { sentences } from "./headsUp";
import { readableLine } from "./ingredientNames";
import { NOT_RAW_RE, STORAGE_RE, TIP_RE } from "./prepSteps";
import { findStepTimes } from "./timeText";

/**
 * "USDA Recommended Safe Minimum Internal Temperatures", page 22 of the
 * USDA's "Food Safety: A Need-to-Know Guide for Those at Risk", slightly
 * revised March 2025. Read 25 December 2026, and the same in its "Kitchen
 * Companion" (page 19), which gives the Celsius.
 */
export const DONE_SOURCE = {
  name: "USDA temperature chart",
  href: "https://www.fsis.usda.gov/sites/default/files/media_file/2021-04/at-risk-booklet.pdf",
} as const;

export type DoneKind = "poultry" | "ground" | "cut" | "fish";

export interface DoneTemp {
  /** Degrees inside, by a food thermometer. */
  f: number;
  c: number;
  /** Minutes to rest once off the heat: part of the USDA's number. */
  rest?: number;
}

export const USDA_TEMPS: Readonly<Record<DoneKind, DoneTemp>> = {
  /* "Turkey, chicken & duck (whole, pieces, and ground)" */
  poultry: { f: 165, c: 74 },
  /* "Ground meats (beef, pork, veal, lamb)" */
  ground: { f: 160, c: 71 },
  /* "Beef, pork, veal & lamb steaks, roasts, and chops" */
  cut: { f: 145, c: 63, rest: 3 },
  /* "Fish" */
  fish: { f: 145, c: 63 },
};

/** One piece of meat or fish, on the step it finishes cooking in. */
export interface DoneWhen {
  /** As its line names it: "chicken thighs", "flank steak". */
  food: string;
  kind: DoneKind;
  temp: DoneTemp;
  /** The recipe's own temperature for it. */
  page?: {
    /** "130°F", "125–130°F". */
    text: string;
    /** It is under the USDA's. */
    lower: boolean;
  };
}

/** Entry → step → what it finishes cooking, as `stepUses` is laid out. */
export type StepDoneWhen = DoneWhen[][][];

// --- the raw pieces a recipe buys ------------------------------------------------

const CUT_NOUNS = String.raw`breasts?|thighs?|wings?|drumsticks?|legs?|quarters?|shanks?|shoulder|butt|loin|tenderloins?|chops?|cutlets?|fillets?|filets?|steaks?|roast|chuck|brisket|mince|tenders?|rack|patties`;
const BIRD = String.raw`chickens?|turkey|duck|goose|(?:cornish\s+(?:game\s+)?)?hens?`;
const RED = String.raw`beef|pork|lamb|veal`;
const FISH = String.raw`salmon|cod|haddock|halibut|tilapia|trout|snapper|swordfish|catfish|flounder|sole|grouper|pollock|sea\s+bass|mahi[- ]mahi|tuna\s+steaks?|(?:white\s+)?fish`;
const STEAK = String.raw`(?:(?:flank|skirt|sirloin|strip|hanger|flat\s+iron|rib[- ]?eye|t-bone|porterhouse)\s+)steaks?|rib[- ]?eyes?|filets?\s+mignon|steaks?`;

const FOODS: ReadonlyArray<[DoneKind, RegExp]> = [
  [
    "poultry",
    new RegExp(
      String.raw`\b(?:(?:ground|minced|whole)\s+)?(?:${BIRD})(?:\s+(?:${CUT_NOUNS}))*`,
      "i",
    ),
  ],
  [
    "ground",
    new RegExp(
      String.raw`\b(?:(?:ground|minced)\s+(?:${RED}|chuck|sirloin|round)|(?:${RED})\s+mince)\b`,
      "i",
    ),
  ],
  [
    "cut",
    new RegExp(
      String.raw`\b(?:${STEAK}|(?:${RED})(?:\s+(?:${CUT_NOUNS}|rib))*)`,
      "i",
    ),
  ],
  [
    "fish",
    new RegExp(
      String.raw`\b(?:${FISH})(?:\s+(?:fillets?|filets?|steaks?))?`,
      "i",
    ),
  ],
];

/** Named for a meat and made of something else, an egg, or bought made up. */
const NOT_MEAT_RE =
  /\b(?:cauliflower|cabbage|eggplant|tofu|tempeh|seitan|jackfruit|chorizo|bratwursts?|brats?|kielbasa|salami|links|impossible|beyond|imitation|eggs?|stuffed|fries|lettuce|rinds?|demi|nuggets?|fingers|sticks|dumplings?|ravioli|tortellini|potstickers?|gyoza|wontons?|crackers?)\b/i;
/** Cut too small to put a thermometer in. */
const SMALL_RE =
  /\b(?:strips|chopped|dice[ds]?|cube[ds]?|chunks|sliced|slices|thinly|shaved|bite[- ]?sized?|stir[- ]?fry|stew(?:ing)?|crumbled|julienned?|minute)\b/i;
/** A cup of chicken is cooked chicken, or bits of it. */
const CUPS_RE = /\b(?:tsps?|tbsps?|teaspoons?|tablespoons?|cups?)\b/i;

const SEASONING = String.raw`pepper(?:corns?)?|cumin|coriander|cinnamon|cloves?|allspice|nutmeg|mace|ginger|cardamom|fennel|mustard|turmeric|paprika|cayenne|sumac|anise|spices?|seasonings?|salt|sage|thyme|rosemary|oregano|herbs?|garlic|onions?|shallots?|scallions?|parsley|cilantro|chives?|chil(?:i|ies|es?)|anchov(?:y|ies)|capers?`;
/** Mince, said anywhere in a line; not the pepper's "freshly ground". */
const GROUND_RE = new RegExp(
  String.raw`\b(?:(?:ground|minced)(?!\s+(?:(?:white|black|pink)\s+and\s+)?(?:(?!(?:with|and|or|for)\b)[\w-]+\s+){0,2}(?:${SEASONING})\b)|mince(?:meat)?|keema)\b`,
  "i",
);
/** Things only mince makes, as a line sells them. */
const PATTY_RE =
  /\b(?:(?:ham)?burgers?(?:\s+patt(?:y|ies))?|patt(?:y|ies)|sliders?|meatballs?|meatloa(?:f|ves)|koftas?|kofte|salisbury)\b/i;
/** Cubes on a stick, unless the line says ground. */
const SKEWER_RE = /\b(?:kebabs?|kabobs?|skewers?)\b/i;

interface Piece {
  food: string;
  kind: DoneKind;
}

/** The raw piece one ingredient line buys, or nothing. */
export function readRawPiece(line: string): Piece | undefined {
  const text = readableLine(line).replace(/\s+/g, " ").trim();
  if (detectHeading(text)) return undefined;
  const core = text
    .replace(/\([^)]*\)?/g, " ")
    .replace(/\b(?:bone[- ]?in|skin[- ]?on|boneless|skinless)\b\s*,?/gi, " ")
    .replace(/\s+/g, " ")
    .split(/[,;]/)[0];
  if (NOT_RAW_RE.test(core) || NOT_MEAT_RE.test(core) || CUPS_RE.test(core)) {
    return undefined;
  }
  /* "diced", "cooked and shredded" may stand after the comma. */
  if (SMALL_RE.test(text) || /\b(?:pre-?)?cooked\b/i.test(text)) {
    return undefined;
  }
  /* "Chicken or pork": the one the USDA wants hotter. */
  const found = FOODS.flatMap(([kind, pattern]) => {
    const match = pattern.exec(core);
    return match
      ? [{ kind, food: match[0].toLowerCase().replace(/\s+/g, " ") }]
      : [];
  });
  /* "Ground beef" is also `beef`, a cut: the mince wins. */
  const piece = found.sort(
    (a, b) => USDA_TEMPS[b.kind].f - USDA_TEMPS[a.kind].f,
  )[0];
  if (!piece || piece.kind === "fish") return piece;
  /* The whole line, comma and brackets too: "pork shoulder, ground". */
  if (GROUND_RE.test(text)) return asGround(piece);
  const patty = PATTY_RE.exec(text)?.[0].toLowerCase();
  if (patty) {
    return {
      kind: groundKind(piece.kind),
      food: PATTY_RE.test(piece.food)
        ? piece.food
        : /^steaks?$/.test(piece.food)
          ? `${patty} ${piece.food}`
          : `${piece.food} ${patty}`,
    };
  }
  return piece.kind === "cut" && SKEWER_RE.test(text) ? undefined : piece;
}

const groundKind = (kind: DoneKind): DoneKind =>
  kind === "cut" ? "ground" : kind;

/** The piece as mince: "pork" is "ground pork". */
function asGround({ kind, food }: Piece): Piece {
  return {
    kind: groundKind(kind),
    food:
      GROUND_RE.test(food) || PATTY_RE.test(food)
        ? food
        : `ground ${food.replace(/^whole\s+/, "")}`,
  };
}

/** The recipe's raw pieces, each food once. */
function rawPieces(ingredients: readonly Ingredient[]): Piece[] {
  const out: Piece[] = [];
  for (const { ingredient, type } of ingredients) {
    const piece =
      type === "heading" ? undefined : readRawPiece(ingredient ?? "");
    if (piece && !out.some(({ food }) => food === piece.food)) out.push(piece);
  }
  return out;
}

// --- the recipe's own temperature --------------------------------------------------

const DEGREES_RE =
  /(\d{2,3})(?:\s*(?:°|º|˚|degrees?)?\s*[FC]?\s*(?:-|–|—|to)\s*(\d{2,3}))?\s*(?:(?:°|º|˚|degrees?)\s*(F|C|fahrenheit|celsius)?|(F|C))(?![a-z])/gi;
/** Heat that is the oil's, a liquid's or the oven's, not the food's. An oven
 * hot enough to cook in is past any number read here. */
const OTHER_HEAT_RE =
  /\b(?:oil|water|milk|yeast|candy|caramel|syrup|leftovers?|reheat\w*)\b|\d\s*(?:°|degrees?)?\s*[FC]?\s+(?:oven|smoker|grill)\b/i;
const INSIDE_RE =
  /\b(?:internal|thermometer|thickest|cent(?:er|re)|probe|inside|registers?|reads?|reach\w*)\b/i;
/** It goes on cooking off the heat: the last number is where it ends up. */
const CARRY_RE =
  /\b(?:ris(?:e[sn]?|ing)|climbs?|carry[- ]?over|continues?\s+to\s+cook|come\s+up)\b/i;

interface Heat {
  text: string;
  low: number;
  high: number;
  unit: "F" | "C";
}

/** The food's own temperatures in a sentence; Fahrenheit where both stand. */
function insideHeats(sentence: string, inside = false): Heat[] {
  if (!inside && !INSIDE_RE.test(sentence)) return [];
  /* By clause: "roast in a 425°F oven until the center reads 145°F". */
  const heats = [...sentence.matchAll(DEGREES_RE)].flatMap((match): Heat[] => {
    const [, first, second, long, short] = match;
    const low = Number(first);
    const high = Number(second ?? first);
    const said = (long ?? short)?.[0].toUpperCase() as "F" | "C" | undefined;
    const unit = said ?? (low >= 110 ? "F" : "C");
    const [least, most] = unit === "F" ? [110, 212] : [43, 100];
    if (low < least || high > most || high < low) return [];
    const text = `${low === high ? low : `${low}–${high}`}°${unit}`;
    return [{ text, low, high, unit }];
  });
  if (heats.length === 0) return [];
  if (
    OTHER_HEAT_RE.test(sentence) &&
    !/\b(?:internal|thickest|cent(?:er|re)|inside)\b/i.test(sentence)
  ) {
    return [];
  }
  const inF = heats.filter(({ unit }) => unit === "F");
  return inF.length > 0 ? inF : heats;
}

/** What the step's own temperatures come to, against the USDA's. */
function ownTemp(
  text: string,
  /** The step after it, where "it will rise to 145°F" may stand. */
  next: string,
  temp: DoneTemp,
): DoneWhen["page"] | undefined {
  const read = [...sentences(text), ...sentences(next)];
  const carried = read
    .filter((sentence) => CARRY_RE.test(sentence))
    .flatMap((sentence) => insideHeats(sentence, true).slice(-1));
  const said =
    carried.length > 0
      ? carried
      : sentences(text).flatMap((sentence) => insideHeats(sentence));
  if (said.length === 0) return undefined;
  /* The lowest it calls done: "130°F for medium rare, 145°F for medium". */
  const lowest = said.reduce((a, b) =>
    (b.unit === "F" ? b.low : b.low * 1.8 + 32) <
    (a.unit === "F" ? a.low : a.low * 1.8 + 32)
      ? b
      : a,
  );
  return {
    text: lowest.text,
    lower: lowest.low < (lowest.unit === "F" ? temp.f : temp.c),
  };
}

// --- the step that cooks it ----------------------------------------------------------

/** What a step may call the meat when a recipe has only one. */
const ANY_PIECE = String.raw`meat|birds?|breasts?|thighs?|wings|drumsticks?|cutlets?|fillets?|filets?|steaks?|chops?|tenderloins?|loin|(?:the|your)\s+roast|fish|burgers?|patt(?:y|ies)|meatballs?|meatloa(?:f|ves)|loaf|kofta|kebabs?|skewers?`;
/** Mince shaped into something with a middle. */
const SHAPED = String.raw`burgers?|patt(?:y|ies)|meatballs?|meatloa(?:f|ves)|loaf|koftas?|kebabs?`;
const SHAPED_RE = new RegExp(String.raw`\b(?:${SHAPED})\b`, "i");

const HEAT_VERB = String.raw`bak(?:e|ing)|roast(?:ing)?|grill(?:ing)?|broil(?:ing)?|simmer(?:ing)?|brais(?:e|ing)|smok(?:e|ing)|(?:air[- ]?|pan[- ]?|deep[- ]?)?fry(?:ing)?|cook(?:ing)?|sear(?:ing)?|saut[eé](?:ing)?|poach(?:ing)?|steam(?:ing)?|brown(?:ing)?`;
const HEAT_RE = new RegExp(
  String.raw`(?<![-\w])(?:${HEAT_VERB})(?!\w|\s+(?:sheets?|pans?|dish(?:es)?|racks?|trays?|spray|soda|powder|stone|time|juices?|liquid))([^.;,]*)`,
  "gi",
);
const DONE_RE =
  /\b(?:cooked\s+(?:all\s+the\s+way\s+)?through|no\s+longer\s+pink|juices\s+run\s+clear|flak(?:e[sd]?|y)\b|cooked\s+to\s+your|(?:desired|preferred)\s+(?:doneness|temperature)|(?:is|are|until)\s+(?:fully\s+)?(?:done|cooked)\b)/i;
/** Something else on the stove: "simmer the sauce", "let the rice cook". */
const OTHER_FOOD_RE =
  /\b(?:sauce|gravy|glaze|rice|pasta|noodles|potatoes|onions?|garlic|shallots?|mushrooms?|peppers|carrots|vegetables|veggies|marinade|stock|broth|beans|lentils|bread|buns?|tortillas|crust|nuts|spices|roux|flour|bacon|eggs?|greens|spinach|asparagus|broccoli|corn|wine|cream)\b/i;
const TENDER_RE =
  /\bfall\w*[- ](?:apart|off)|\bshred\w*|\bpulls?\s+apart|\bpulled\b|\bfork[- ]tender|\bslow[- ]?cook\w*|\bcrock[- ]?pot|\bpressure|\binstant\s+pot/i;
const LONG_COOK_SECONDS = 90 * 60;
const CUT_SMALL_RE =
  /\b(?:cut|cutting|slic(?:e|ing)|dic(?:e|ing)|cub(?:e|ing)|chop(?:ping)?)\b[^.;]*\b(?:strips|cubes?|chunks|bite[- ]?sized?|thin|thinly|(?:½|¼|¾|1\/2|3\/4|1|one)[- ]inch|slices)\b/i;

/** What a heating verb is put to: the words up to where, how long or until. */
function objectOf(after: string): string {
  return after
    .split(
      /\b(?:until|till|for|at|in|on|over|with|to|about|around|another|an?\s+additional|\d+)\b|[(\d]/i,
    )[0]
    .replace(
      /\b(?:the|your|a|an|this|it|them|all|everything|uncovered|covered|again|mixture|dish|casserole|pan|skillet|gently|undisturbed|both|sides?|each|side|per|and)\b/gi,
      " ",
    )
    .trim();
}

const GRIND_RE =
  /\b(?:grind(?:ing)?|minc(?:e|ing)|puls(?:e|ing)|process(?:ing)?)\b([^.;,]*)/gi;
const GRINDER_RE =
  /\b(?:(?:meat|food)\s+grinder|through\s+(?:a|the|your)\s+(?:[\w-]+\s+)?grinder)\b/i;
const SHAPE_RE = new RegExp(
  String.raw`\b(?:form|shap|divid|roll|press|mak|pat)(?:e|t?ing)?\b([^.;,]*?)\b(?:in)?to\b[^.;]*\b(?:burgers?|patt(?:y|ies)|meatballs?|meatloa(?:f|ves)|koftas?)\b`,
  "gi",
);

/** The steps grind a cut, or shape it as only mince can be shaped. */
function groundInSteps(whole: string, name: RegExp, shared: boolean): boolean {
  const isIt = (object: string) =>
    name.test(object) || /\bmeat\b/i.test(object);
  return sentences(whole).some(
    (sentence) =>
      (GRINDER_RE.test(sentence) && isIt(sentence)) ||
      [...sentence.matchAll(GRIND_RE)].some(([, after]) =>
        isIt(objectOf(after)),
      ) ||
      [...sentence.matchAll(SHAPE_RE)].some(([, after]) => {
        const object = objectOf(after);
        return isIt(object) || (!object && !shared);
      }),
  );
}

interface FlatStep {
  entry: number;
  step: number;
  text: string;
}

/** How surely a step finishes cooking the piece: 0 for not at all. */
function cooksIt(
  text: string,
  mention: RegExp,
  /** Another raw piece is in the recipe: only its own name will do. */
  shared: boolean,
): number {
  let best = 0;
  const named = mention.test(text);
  for (const sentence of sentences(text)) {
    if (STORAGE_RE.test(sentence) || TIP_RE.test(sentence)) continue;
    const here = mention.test(sentence);
    if (shared ? here || (named && !best) : true) {
      if (insideHeats(sentence).length > 0 && (here || !shared || named)) {
        best = Math.max(best, 3);
        continue;
      }
    }
    if (shared && !named) continue;
    if (DONE_RE.test(sentence) && (here || !OTHER_FOOD_RE.test(sentence))) {
      best = Math.max(best, 2);
      continue;
    }
    for (const match of sentence.matchAll(HEAT_RE)) {
      const before = sentence.slice(0, match.index);
      if (/\b(?:pre-?heat|from|before|after|while)\b[^,]*$/i.test(before)) {
        continue;
      }
      const object = objectOf(match[1] ?? "");
      const subject = /\b(?:let|allow)\b(.*)$/i.exec(before)?.[1] ?? "";
      if (mention.test(object) || mention.test(subject)) {
        best = Math.max(best, 1);
      } else if (
        !object &&
        !OTHER_FOOD_RE.test(subject) &&
        (here || !shared) &&
        (findStepTimes(sentence).length > 0 || /\buntil\b/i.test(sentence))
      ) {
        best = Math.max(best, 1);
      }
    }
  }
  return best;
}

/**
 * Where each raw piece finishes cooking, and the USDA's number for it. Empty
 * lists everywhere for a recipe with none.
 */
export function doneWhen(
  ingredients: readonly Ingredient[] = [],
  instructions: readonly InstructionEntry[] = [],
): StepDoneWhen {
  const steps: FlatStep[] = [];
  const out: StepDoneWhen = instructions.map((item, entry) => {
    const inside = "instructions" in item ? (item.instructions ?? []) : [item];
    const title = "instructions" in item ? item.name : undefined;
    return inside.map(({ name, text }, step) => {
      const words = [step === 0 ? title : undefined, name, text ?? ""];
      steps.push({ entry, step, text: words.filter(Boolean).join(". ") });
      return [];
    });
  });
  const pieces = rawPieces(ingredients);
  const whole = steps.map(({ text }) => text).join("\n");
  const shared = pieces.length > 1;
  for (const bought of pieces) {
    const name = new RegExp(
      String.raw`\b(?:${bought.food.replace(/s$/, "").split(" ").join("|")})(?:e?s)?\b`,
      "i",
    );
    const { food, kind } =
      bought.kind === "cut" && groundInSteps(whole, name, shared)
        ? asGround(bought)
        : bought;
    const mince = GROUND_RE.test(food) || PATTY_RE.test(food);
    /* Mince needs a middle: bought as patties, or shaped in a step. */
    if (mince && !SHAPED_RE.test(whole) && !PATTY_RE.test(food)) continue;
    const temp = USDA_TEMPS[kind];
    const words = food
      .split(" ")
      .filter((word) => !/^(?:ground|minced|whole|white|sea)$/.test(word))
      .map((word) => word.replace(/s$/, ""));
    /* Beside another piece, only its own name; "breast" could be either's. */
    const own = shared ? words.slice(0, 1) : words;
    const shaped = mince ? String.raw`|${SHAPED}` : "";
    const mention = new RegExp(
      String.raw`\b(?:(?:${own.join("|")})(?:e?s)?${shared ? shaped : `|${ANY_PIECE}`})\b`,
      "i",
    );
    const first = steps.findIndex(({ text }) => mention.test(text));
    if (first < 0 && shared) continue;
    const from = Math.max(first, 0);
    let best = 0;
    let at = -1;
    steps.forEach(({ text }, index) => {
      if (index < from) return;
      const score = cooksIt(text, mention, shared);
      /* Never named: only a temperature says a step is about it. */
      if (score >= Math.max(best, first < 0 ? 3 : 1)) {
        best = score;
        at = index;
      }
    });
    if (at < 0) continue;
    const text = steps[at].text;
    if (/\bsous[- ]?vide\b/i.test(whole)) continue;
    if (
      steps
        .slice(0, at)
        .some((earlier) =>
          sentences(earlier.text).some(
            (sentence) => mention.test(sentence) && CUT_SMALL_RE.test(sentence),
          ),
        )
    ) {
      continue;
    }
    const page = ownTemp(text, steps[at + 1]?.text ?? "", temp);
    if (kind === "cut" && !page) {
      const rest = steps.slice(from).map((step) => step.text);
      if (rest.some((words) => TENDER_RE.test(words))) continue;
      if (
        /\b(?:simmer|brais|cover|low)\w*/i.test(text) &&
        findStepTimes(text).some(({ seconds }) => seconds >= LONG_COOK_SECONDS)
      ) {
        continue;
      }
    }
    if (page && !page.lower) {
      /* The step says it already; the rest is part of the USDA's number. */
      const rests = steps
        .slice(at)
        .some(({ text: later }) => /\brest(?:s|ing)?\b/i.test(later));
      const wellPast = page.text.endsWith("C") ? 71 : 160;
      const past =
        temp.rest === undefined || Number.parseInt(page.text) >= wellPast;
      if (past || rests) continue;
    }
    const { entry, step } = steps[at];
    /* "Ground pork and ground beef": one meatball, one note. */
    const beside = out[entry][step].find(
      (done) => done.kind === kind && done.page?.text === page?.text,
    );
    if (beside) beside.food = `${beside.food} and ${food}`;
    else out[entry][step].push({ food, kind, temp, ...(page ? { page } : {}) });
  }
  return out;
}

const restWords = ({ rest }: DoneTemp) =>
  rest ? `, then ${rest} minutes’ rest` : "";

/**
 * The note as one sentence: "USDA says 165°F inside for chicken thighs."
 * Always the USDA's word, beside the recipe's own where they differ.
 */
export function doneWords({ food, temp, page }: DoneWhen): string {
  const celsius = page?.text.endsWith("C") ?? false;
  const degrees = celsius ? `${temp.c}°C` : `${temp.f}°F`;
  if (page?.lower) {
    return `This recipe says ${page.text} for the ${food}. USDA says ${degrees} inside${restWords(temp)}.`;
  }
  return `USDA says ${degrees} inside for ${food}${restWords(temp)}.`;
}
