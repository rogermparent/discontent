/**
 * Baking pans: reading them out of a recipe or out of what someone types, and
 * how much of a recipe fits the one they have ("My pan" beside the scaler).
 *
 * A pan's `room` is the cake it bakes, in the cups a chart gives a flat pan:
 *
 * - **Flat pans** (round, square, rectangular, springform, pie) go by area, an
 *   eighth of a cup to the square inch, so the food sits as deep as the
 *   recipe's. That is the charts' own number: 8 × 8 is 8 cups, a 9 inch round
 *   is 8, 9 × 13 is 14.
 * - **Loaf pans** go by the chart's volume, since they are narrow and deep.
 * - **Muffin tins and Bundt pans** are filled about two thirds where a cake pan
 *   is filled half, so they count for a third more than their volume.
 *
 * Pure, and safe in the browser. `docs/pan-scaling.md` has the reasons.
 */
import Fraction from "fraction.js";

/** The volumes, and the advice that area keeps the depth. Read 24 December 2026. */
export const PAN_SOURCE = {
  name: "Joy of Baking, Pan Sizes",
  href: "https://www.joyofbaking.com/PanSizes.html",
} as const;

export type PanShape =
  | "round"
  | "square"
  | "rectangle"
  | "springform"
  | "pie"
  | "skillet"
  | "loaf"
  | "muffin"
  | "bundt";

export interface Pan {
  shape: PanShape;
  /** "9 inch round", "9 × 13", "12 muffins", "Two 9 inch rounds". */
  label: string;
  /** All of them together (see above). */
  room: number;
  /** One of them: its room, its label, and the label's plural. */
  each: number;
  one: string;
  many: string;
}

const panOf = (
  shape: PanShape,
  one: string,
  each: number,
  count = 1,
  many = `${one}s`,
): Pan => ({
  shape,
  label: several(count, one, many),
  room: each * count,
  each,
  one,
  many,
});

const CUPS_PER_SQUARE_INCH = 1 / 8;
/** Two thirds full where a cake pan is half full. */
const FULLER = 4 / 3;
const CM_PER_INCH = 2.54;

/** A muffin cup's volume in cups, by its size. */
const MUFFIN_CUP = { mini: 1 / 8, standard: 1 / 2, jumbo: 1 } as const;
type MuffinSize = keyof typeof MUFFIN_CUP;

const COUNT_WORDS = ["", "", "Two", "Three", "Four", "Five", "Six"];
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  six: 6,
  twelve: 12,
  eighteen: 18,
  "twenty-four": 24,
};

/** 8.5 as "8½". */
function sizeText(value: number): string {
  const whole = Math.floor(value);
  const rest = value - whole;
  const part = Math.abs(rest - 0.5) < 0.01 ? "½" : "";
  return part ? `${whole || ""}${part}` : String(Math.round(value * 10) / 10);
}

function several(count: number, one: string, many: string): string {
  return count === 1 ? one : `${COUNT_WORDS[count] ?? count} ${many}`;
}

type Unit = "inch" | "cm";
const inches = (value: number, unit: Unit) =>
  unit === "cm" ? value / CM_PER_INCH : value;

function roundPan(
  shape: "round" | "springform" | "pie" | "skillet",
  across: number,
  unit: Unit,
  count = 1,
): Pan {
  const radius = inches(across, unit) / 2;
  const size = `${sizeText(across)} ${unit}`;
  const one = {
    round: `${size} round`,
    springform: `${size} springform`,
    pie: `${size} pie`,
    skillet: `${size} skillet`,
  }[shape];
  return panOf(
    shape,
    one,
    Math.PI * radius * radius * CUPS_PER_SQUARE_INCH,
    count,
  );
}

function flatPan(a: number, b: number, unit: Unit, count = 1): Pan {
  const [short, long] = [a, b].sort((x, y) => x - y);
  const cm = unit === "cm" ? " cm" : "";
  const label = `${sizeText(short)} × ${sizeText(long)}${cm}`;
  return panOf(
    short === long ? "square" : "rectangle",
    label,
    inches(a, unit) * inches(b, unit) * CUPS_PER_SQUARE_INCH,
    count,
    `${label} pans`,
  );
}

/** The chart's three (8 × 4 is 4 cups, 8½ × 4½ is 6, 9 × 5 is 8), and between. */
function loafPan(a: number, b: number, unit: Unit, count = 1): Pan {
  const [short, long] = [a, b].sort((x, y) => x - y);
  const area = inches(a, unit) * inches(b, unit);
  const cm = unit === "cm" ? " cm" : "";
  const one = `${sizeText(long)} × ${sizeText(short)}${cm} loaf`;
  return panOf(
    "loaf",
    one,
    area < 32 ? area / 8 : 4 + ((area - 32) * 4) / 13,
    count,
    one.replace(/loaf$/, "loaves"),
  );
}

function muffinTin(cups: number, size: MuffinSize = "standard"): Pan {
  return panOf(
    "muffin",
    `${cups} ${size === "standard" ? "" : `${size} `}muffins`,
    cups * MUFFIN_CUP[size] * FULLER,
  );
}

function bundtPan(cups: number, count = 1): Pan {
  return panOf("bundt", `${sizeText(cups)} cup Bundt`, cups * FULLER, count);
}

/** What people have, the drawing's four first. */
export const COMMON_PANS: readonly { chip: string; pan: Pan }[] = [
  { chip: "8 × 8", pan: flatPan(8, 8, "inch") },
  { chip: "9 × 13", pan: flatPan(9, 13, "inch") },
  { chip: "Loaf", pan: loafPan(9, 5, "inch") },
  { chip: "12 muffins", pan: muffinTin(12) },
  { chip: "8 inch round", pan: roundPan("round", 8, "inch") },
  { chip: "9 inch round", pan: roundPan("round", 9, "inch") },
  { chip: "9 × 9", pan: flatPan(9, 9, "inch") },
  { chip: "Bundt", pan: bundtPan(12) },
];

// --- reading ---------------------------------------------------------------

const GLYPHS: Readonly<Record<string, string>> = {
  "½": ".5",
  "¼": ".25",
  "¾": ".75",
};

/** "2 dozen", "2 to 3 dozen", "a dozen", "half a dozen", "1/2 dozen". */
const DOZENS =
  /(?<![\w./])(\d+(?:\.\d+)?|1\/2|half(?: an?)?|an?|one|two|three|four|six)(?: ?(?:-|to) ?(\d+(?:\.\d+)?))?[ -]dozen\b/g;

const dozensOf = (word: string): number =>
  word === "1/2" || word.startsWith("half")
    ? 0.5
    : (NUMBER_WORDS[word] ?? Number(word));

/**
 * Sizes and counts in one spelling: "8 1/2-by-4½-inch" is "8.5 x 4.5 inch",
 * and "2 dozen" is "24".
 */
function plainSizes(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/(\d)?\s*([½¼¾])/g, (_all, digit = "", glyph: string) =>
        digit ? digit + GLYPHS[glyph] : `0${GLYPHS[glyph]}`,
      )
      .replace(/(\d+)[\s-]+1\/2\b/g, "$1.5")
      .replace(/(\d+)[\s-]+1\/4\b/g, "$1.25")
      .replace(/(\d+)[\s-]+3\/4\b/g, "$1.75")
      .replace(/(\d)\s*(?:"|”|″|'')/g, "$1 inch ")
      /* "8 in a round pan" is eight of something. */
      .replace(
        /(\d)[\s-]*(?:inch(?:es)?|in\.?(?!\s+(?:an?|the|each|one|two|your|another|this|it|\d)\b))(?![a-z])/g,
        "$1 inch ",
      )
      .replace(/(\d)[\s-]*(?:cm|centi(?:meter|metre)s?)\b/g, "$1 cm ")
      .replace(
        /[\s-]*(?:×|(?<=[\d\s-]|inch|cm)x(?=[\s\d])|\bby\b)[\s-]*/g,
        " x ",
      )
      .replace(/[–—]/g, "-")
      .replace(/\s+/g, " ")
      .replace(DOZENS, (_all, low: string, high?: string) =>
        [low, high]
          .filter((each) => each !== undefined)
          .map((each) => Math.round(dozensOf(each) * 12))
          .join(" to "),
      )
  );
}

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const UNIT = String.raw`(?: (inch|cm))?`;
/** "2 ", "two (", "two greased " before a size. */
const COUNT = String.raw`(?:\b(\d|one|two|three|four|six)[ (]+(?:(?:and|[a-z]+ed|lightly|well|generously|round|square|deep|metal|glass|disposable|foil|identical|separate|non-?stick)[ ,(]+){0,4})?`;
/** 9 x 13 inch, 9 inch x 13 inch x 2 inch. */
const SIDES = `${NUM}${UNIT} x ${NUM}${UNIT}(?: x \\d+(?:\\.\\d+)?${UNIT})?`;
const ACROSS = `${NUM} (inch|cm)`;

/** Words that end what is said about the size: it wasn't a pan's. */
const NOT_A_PAN =
  /\b(?:and|in|into|onto|to|on|over|with|from|of|circles?|rounds|rectangles?|squares|logs?|pieces?|strips?|cubes?|slices?|disks?|discs?|thick|apart|border|rope|baking sheets?|cookie sheets?|sauce ?pans?|pots?|grill|roasting)\b/;
const PAN_WORD =
  /\b(?:cake ?pans?|pans?|dish(?:es)?|tins?|plates?|mou?lds?|skillets?|springforms?|bundts?|casseroles?)\b/;
/** A brackets' aside ("(23 cm)") between the size and the pan. */
const ASIDE = /\([^()]*\)/g;

/** What follows a size, up to its pan word; undefined when it is no pan's. */
function panWords(after: string): string | undefined {
  const near = after.replace(ASIDE, " ").split(/[.,;:]/)[0];
  const at = PAN_WORD.exec(near);
  if (!at || at.index > 60) return undefined;
  const words = near.slice(0, at.index + at[0].length);
  return NOT_A_PAN.test(words) ? undefined : words;
}

const countOf = (word: string | undefined) =>
  word ? (NUMBER_WORDS[word] ?? Number(word)) : 1;

const unitOf = (...units: (string | undefined)[]): Unit =>
  units.includes("cm") ? "cm" : "inch";

/** A pan by its measures and the words with them. */
function sizedPan(
  words: string,
  [a, b]: [number, number?],
  unit: Unit,
  count: number,
): Pan | undefined {
  const longest = inches(Math.max(a, b ?? 0), unit);
  if (!(count > 0) || longest < 4 || longest > 30) return undefined;
  if (inches(Math.min(a, b ?? a), unit) < 2) return undefined;
  if (b !== undefined) {
    return /\bloa(?:f|ves)\b/.test(words)
      ? loafPan(a, b, unit, count)
      : flatPan(a, b, unit, count);
  }
  if (/\bbundt|\btube\b|\bfluted\b/.test(words)) {
    /* The chart's 9 inch is 9 cups and its 10 inch 12. */
    return bundtPan(longest < 9.5 ? 9 : 12, count);
  }
  if (/\bloa(?:f|ves)\b/.test(words)) return loafPan(a, a * 0.55, unit, count);
  if (/\bskillets?\b|\bfrying\b|\bcast[- ]iron\b/.test(words)) {
    return roundPan("skillet", a, unit, count);
  }
  if (/\bspringforms?\b/.test(words)) {
    return roundPan("springform", a, unit, count);
  }
  if (/\b(?:pies?|tarts?|quiches?)\b/.test(words)) {
    return roundPan("pie", a, unit, count);
  }
  if (/\bsquare\b/.test(words) && !/\bround\b.*\bsquare\b/.test(words)) {
    return flatPan(a, a, unit, count);
  }
  /* "A 9 inch pan" alone could be either. */
  return /\b(?:round|cakes?|plates?)\b/.test(words)
    ? roundPan("round", a, unit, count)
    : undefined;
}

const MUFFIN_TIN =
  /\b(?:(\d+|a|an|one|two|three|four|six|twelve|eighteen|twenty-four)[ -]+)?(?:(\d+|six|twelve|twenty-four)[ -]+(?:cups?|holes?|wells?|count)[ -]+)?((?:(?:regular|standard|mini(?:ature)?|jumbo|large|nonstick|non-stick|metal|paper|size|sized|of|the)[ -]+)*)(?:muffin|cupcake)[ -]+(tins?|pans?|trays?|cups?|liners?|wells?|papers?)\b/g;

function muffinSize(words: string): MuffinSize {
  return /\bmini/.test(words)
    ? "mini"
    : /\bjumbo/.test(words)
      ? "jumbo"
      : "standard";
}

interface Found {
  pan: Pan;
  at: number;
  end: number;
  /** "The 9 inch cake pans": more than one, it doesn't say how many. */
  many?: boolean;
  /** A muffin tin whose cups weren't counted. */
  uncounted?: MuffinSize;
}

/** Every pan a text names, in order. */
function pansIn(text: string): Found[] {
  const plain = plainSizes(text);
  const found: Found[] = [];
  const add = (
    pan: Pan | undefined,
    at: number,
    length: number,
    many = false,
  ) => {
    if (pan && !found.some((each) => at < each.end && at + length > each.at)) {
      found.push({ pan, at, end: at + length, ...(many ? { many } : {}) });
    }
  };
  const manyOf = (count: string | undefined, words: string) =>
    !count && /(?:pans|tins|dishes|plates|springforms|mou?lds)$/.test(words);
  for (const match of plain.matchAll(new RegExp(COUNT + SIDES, "g"))) {
    const words = panWords(plain.slice(match.index + match[0].length));
    if (!words) continue;
    add(
      sizedPan(
        words,
        [Number(match[2]), Number(match[4])],
        unitOf(match[3], match[5], match[6]),
        countOf(match[1]),
      ),
      match.index,
      match[0].length + words.length,
      manyOf(match[1], words),
    );
  }
  for (const match of plain.matchAll(new RegExp(COUNT + ACROSS, "g"))) {
    const words = panWords(plain.slice(match.index + match[0].length));
    if (!words) continue;
    /* "a springform pan (9 inch)" is rare; "round 9 inch pan" isn't. */
    const before = plain.slice(Math.max(0, match.index - 14), match.index);
    const lead = /\b(round|square|springform)\W*$/.exec(before)?.[1] ?? "";
    add(
      sizedPan(
        `${lead} ${words}`,
        [Number(match[2])],
        unitOf(match[3]),
        countOf(match[1]),
      ),
      match.index,
      match[0].length + words.length,
      manyOf(match[1], words),
    );
  }
  for (const match of plain.matchAll(
    /\b(\d+(?:\.\d+)?)(?: ?(?:-|to) ?(\d+))?[ -]cup (?:[a-z]+ ){0,2}bundt/g,
  )) {
    const cups = Number(match[2] ?? match[1]);
    if (cups >= 3 && cups <= 20) {
      add(bundtPan(cups), match.index, match[0].length);
    }
  }
  for (const match of plain.matchAll(MUFFIN_TIN)) {
    const [all, first, cups, words, noun] = match;
    const size = muffinSize(words);
    /* "12 muffin cups" counts cups; "2 muffin tins" counts tins. */
    const lead = first ? countOf(first) : 1;
    const isCup = /^(?:cup|liner|well|paper)/.test(noun);
    const holes = cups
      ? lead * countOf(cups)
      : lead >= 6
        ? lead
        : !isCup && lead > 1
          ? lead * 12
          : undefined;
    const before = found.length;
    if (holes !== undefined && holes > 60) continue;
    add(
      muffinTin(holes ?? (size === "mini" ? 24 : 12), size),
      match.index,
      all.length,
    );
    if (holes === undefined && found.length > before) {
      found[found.length - 1].uncounted = size;
    }
  }
  if (!found.some(({ pan }) => pan.shape === "loaf")) {
    const loaf = /\b(two |2 )?loaf (?:pans?|tins?)\b/.exec(plain);
    if (loaf) {
      add(loafPan(9, 5, "inch", loaf[1] ? 2 : 1), loaf.index, loaf[0].length);
    }
  }
  if (!found.some(({ pan }) => pan.shape === "bundt")) {
    const bundt = /\bbundt (?:cake )?(?:pan|tin)\b/.exec(plain);
    if (bundt) add(bundtPan(12), bundt.index, bundt[0].length);
  }
  if (!found.some(({ pan }) => pan.shape === "pie")) {
    const pie = /\bpie (?:pan|plate|dish|tin)\b/.exec(plain);
    if (pie) add(roundPan("pie", 9, "inch"), pie.index, pie[0].length);
  }
  return found.sort((a, b) => a.at - b.at);
}

/** "12 muffins", "18 cupcakes", "24 mini muffins": what a yield counts. */
const MUFFIN_YIELD =
  /\b(\d+|twelve|eighteen|twenty-four)(?:\s*(?:-|to)\s*\d+)?\s+(?:(?!english)[a-z-]+\s+){0,3}?(?:muffins|cupcakes)\b/;
/** "One 9 inch pie", "1 9 inch round cake", "2 8 inch layers". */
const YIELD_NOUN =
  /\b(?:pies?|tarts?|quiches?|cakes?|cheesecakes?|loaf|loaves|layers?|pans?)\b/;

function yieldPan(text: string): Pan | undefined {
  const plain = plainSizes(text);
  const muffins = MUFFIN_YIELD.exec(plain);
  if (muffins && !/english muffin/.test(plain)) {
    const cups = countOf(muffins[1]);
    return cups > 0 && cups <= 60
      ? muffinTin(cups, muffinSize(muffins[0]))
      : undefined;
  }
  const named = pansIn(text)[0];
  if (named) return named.pan;
  const sized = new RegExp(
    `${COUNT}(?:${SIDES}|${ACROSS})\\)? ?([^,.;]*)`,
  ).exec(plain);
  const noun = sized && YIELD_NOUN.exec(sized[9] ?? "");
  if (!sized || !noun) return undefined;
  return sizedPan(
    sized[9],
    sized[2] ? [Number(sized[2]), Number(sized[4])] : [Number(sized[7])],
    unitOf(sized[3], sized[5], sized[6], sized[8]),
    countOf(sized[1]),
  );
}

/** Pans that hold the same to within a twentieth are one answer. */
const samePan = (a: Pan, b: Pan) =>
  a.shape === b.shape && Math.abs(a.room / b.room - 1) < 0.05;

/** "Two 9 inch rounds" and "the 9 inch pan" are the same tin. */
const sameTin = (a: Pan, b: Pan) =>
  a.shape === b.shape && Math.abs(a.each / b.each - 1) < 0.05;

const times = (pan: Pan, count: number): Pan => ({
  ...pan,
  label: several(count, pan.one, pan.many),
  room: pan.each * count,
});

export interface RecipePans {
  /** The recipe's pan, when it plainly names one. */
  pan?: Pan;
  /** When it names several, or could mean either: what it named. */
  candidates: Pan[];
}

/**
 * The pan a recipe is written for: from its steps, else its yield. A skillet
 * counts only where nothing else is named, since most recipes cook something
 * in one. Two different pans are not guessed between, unless the second is
 * offered in place of the first ("a 9x13 pan or two 9 inch rounds").
 */
export function recipePans(
  steps: readonly string[],
  recipeYield = "",
): RecipePans {
  /* `many`: more than one, and nothing has said how many yet. */
  const pans: { pan: Pan; many: boolean }[] = [];
  const offered = yieldPan(recipeYield);
  const add = (pan: Pan, many = false) => {
    const known = pans.find((each) => sameTin(each.pan, pan));
    if (!known) {
      pans.push({ pan, many });
    } else if (pan.room > known.pan.room * 1.05) {
      /* The most it uses: "two 9 inch pans", then "each 9 inch pan". */
      known.pan = pan;
      known.many = false;
    } else if (many && samePan(known.pan, pan) && pan.room === pan.each) {
      known.many = true;
    }
  };
  for (const step of steps) {
    const plain = plainSizes(step);
    let last: Found | undefined;
    for (const each of pansIn(step)) {
      const between = last ? plain.slice(last.end, each.at) : "";
      const instead = last !== undefined && /^\W*or\b/.test(between);
      last = each;
      if (instead) continue;
      if (each.uncounted && offered?.shape === "muffin") add(offered);
      else add(each.pan, each.many);
    }
  }
  const baking = pans.filter(({ pan }) => pan.shape !== "skillet");
  const read = baking.length > 0 ? baking : pans;
  if (read.length === 1 && read[0].many) {
    const [{ pan }] = read;
    return { candidates: [times(pan, 2), times(pan, 3)] };
  }
  const named = read.map(({ pan }) => pan);
  if (named.length === 1) return { pan: named[0], candidates: [] };
  if (named.length > 1) {
    /* A muffin recipe that also gives a loaf: the yield says which it is. */
    const meant = offered && named.find((each) => samePan(each, offered));
    return meant
      ? { pan: meant, candidates: [] }
      : { candidates: named.slice(0, 4) };
  }
  return offered ? { pan: offered, candidates: [] } : { candidates: [] };
}

/**
 * A pan as someone types it: "11 x 7", "10 round", "8½ x 4½ loaf", "two 8
 * inch rounds", "24 mini muffins". Sizes are inches unless it says cm.
 */
export function readPan(text: string): Pan | undefined {
  const plain = plainSizes(` ${text} `).trim();
  if (!plain) return undefined;
  const muffins =
    /^(\d+|six|twelve|eighteen|twenty-four)\b[ a-z-]*\b(?:muffin|cupcake)/.exec(
      plain,
    );
  if (muffins) {
    const cups = countOf(muffins[1]);
    return cups > 0 && cups <= 60
      ? muffinTin(cups, muffinSize(plain))
      : undefined;
  }
  const bundt = /^(\d+(?:\.\d+)?) ?-?cups?\b.*\b(?:bundt|tube)/.exec(plain);
  if (bundt) return bundtPan(Number(bundt[1]));
  const sides = new RegExp(`^${COUNT}${SIDES}(.*)$`).exec(plain);
  if (sides) {
    return sizedPan(
      sides[7] ?? "",
      [Number(sides[2]), Number(sides[4])],
      unitOf(sides[3], sides[5], sides[6], /\bcm\b/.exec(sides[7] ?? "")?.[0]),
      countOf(sides[1]),
    );
  }
  const across = new RegExp(`^${COUNT}(?:(\\D*?) )?${NUM}${UNIT}(.*)$`).exec(
    plain,
  );
  if (!across) return undefined;
  const words = `${across[2] ?? ""} ${across[5] ?? ""}`;
  return sizedPan(
    /[a-z]/.test(words) ? words.replace(/\brounds\b/, "round") : "round",
    [Number(across[3])],
    unitOf(across[4]),
    countOf(across[1]),
  );
}

// --- fitting ---------------------------------------------------------------

/** The scales offered: what a cook can halve, third or quarter. */
const SCALES = ["1/8", "1/6", "1/4", "1/3", "1/2", "2/3", "3/4", "1"].map(
  (each) => new Fraction(each),
);

/** An eighth out is near enough: a pan as big as that is the same pan. */
const NEAR = 1.12;

/** The nearest scale to a ratio: the ones above, then quarters, to 10. */
export function nearestScale(ratio: number): Fraction {
  if (ratio > NEAR) {
    return new Fraction(Math.min(40, Math.max(5, Math.round(ratio * 4))), 4);
  }
  return SCALES.reduce((best, each) =>
    Math.abs(Math.log(each.valueOf() / ratio)) <
    Math.abs(Math.log(best.valueOf() / ratio))
      ? each
      : best,
  );
}

const FLAT: readonly PanShape[] = [
  "round",
  "square",
  "rectangle",
  "springform",
  "pie",
  "skillet",
];
/** Two inches up at most; a springform is nearer three. */
const isLow = ({ shape }: Pan) =>
  shape === "round" ||
  shape === "square" ||
  shape === "rectangle" ||
  shape === "pie";

export interface PanFit {
  scale: Fraction;
  /** How it will sit in the pan, in a sentence. */
  sits: string;
  /** Its sides are lower than a springform's, which the recipe is for. */
  lower: boolean;
}

/** How much of the recipe to make for `yours`. */
export function fitPan(theirs: Pan, yours: Pan, food = "It"): PanFit {
  const ratio = yours.room / theirs.room;
  const scale = nearestScale(ratio);
  /* The scale is a round number, so it may be over or under the pan's share. */
  const over = scale.valueOf() / ratio;
  const flat = FLAT.includes(theirs.shape) && FLAT.includes(yours.shape);
  const [deeper, shallower, same] = flat
    ? [
        `${food} sits a little deeper than the recipe’s.`,
        `${food} sits a little shallower than the recipe’s.`,
        `${food} sits about as deep as the recipe’s.`,
      ]
    : [
        "Your pan will be a little fuller than the recipe’s.",
        "Your pan will be a little less full than the recipe’s.",
        "Your pan holds about as much as the recipe’s.",
      ];
  return {
    scale,
    sits: over > NEAR ? deeper : over < 1 / NEAR ? shallower : same,
    lower: theirs.shape === "springform" && isLow(yours),
  };
}
