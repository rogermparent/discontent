/**
 * A step as it is read aloud in the cook view (`docs/cook-aloud.md`): the words
 * on the screen, at the scale on the screen, in a form a voice says right.
 * "1½ c." and "350°F" are written for the eye.
 *
 * Pure, and small enough for the browser.
 */
import { plain } from "./recipeAsText";
import type { AmountView } from "./scaledAmount";
import { joinSplitNumbers } from "./writtenNumbers";

const FRACTIONS: Record<string, string> = {
  "1/2": "a half",
  "1/3": "a third",
  "2/3": "two thirds",
  "1/4": "a quarter",
  "3/4": "three quarters",
  "1/8": "an eighth",
  "3/8": "three eighths",
  "5/8": "five eighths",
  "7/8": "seven eighths",
  "1/6": "a sixth",
};
const GLYPHS: Record<string, string> = {
  "½": "1/2",
  "⅓": "1/3",
  "⅔": "2/3",
  "¼": "1/4",
  "¾": "3/4",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
  "⅙": "1/6",
};

/** What a short unit stands for, said for one and for more. */
const UNITS: [RegExp, string, string][] = [
  [/(?:tablespoons?|tbsps?|tbs)/i, "tablespoon", "tablespoons"],
  [/(?:teaspoons?|tsps?)/i, "teaspoon", "teaspoons"],
  [/(?:Tb|T)/, "tablespoon", "tablespoons"],
  [/t/, "teaspoon", "teaspoons"],
  [/(?:fl\.? ?oz)/i, "fluid ounce", "fluid ounces"],
  [/oz/i, "ounce", "ounces"],
  [/lbs?/i, "pound", "pounds"],
  [/kgs?/i, "kilogram", "kilograms"],
  [/(?:gr?|gms?)/i, "gram", "grams"],
  [/ml/i, "milliliter", "milliliters"],
  [/(?:l)/i, "liter", "liters"],
  [/cm/i, "centimeter", "centimeters"],
  [/mm/i, "millimeter", "millimeters"],
  [/(?:hrs?)/i, "hour", "hours"],
  [/(?:mins?)/i, "minute", "minutes"],
  [/(?:secs?)/i, "second", "seconds"],
  [/(?:c)/i, "cup", "cups"],
  [/(?:qts?)/i, "quart", "quarts"],
  [/(?:pts?)/i, "pint", "pints"],
];

/** The end of an amount: a digit, or the last word of a fraction said. */
const AMOUNT_END = "(\\d|\\b(?:half|thirds?|quarters?|eighths?|sixth)\\b)";
const UNIT_RES = UNITS.map(
  ([unit, one, many]) =>
    [
      new RegExp(
        `${AMOUNT_END}[ -]?(?:${unit.source})(?![\\p{L}\\d])(\\.(?=\\s+(\\p{L})))?`,
        `gu${unit.flags}`,
      ),
      one,
      many,
    ] as const,
);

/** "1 cup", "a half cup", "2 cups": one, or a part of one, is singular. */
const isOne = (before: string) =>
  /(?:^|[^\d.,/])1$/.test(before) ||
  /(?<!\band )\b(?:a half|a third|two thirds|a quarter|three quarters|an eighth|three eighths|five eighths|seven eighths|a sixth)$/.test(
    before,
  );

/** Text for the eye as words for the ear. */
export function speakable(text: string): string {
  let said = text
    .replace(/https?:\/\/\S+/g, "")
    /* "9 × 13", "9x13-inch". */
    .replace(/(\d)\s*[×x]\s*(?=\d)/g, "$1 by ")
    .replace(/[½⅓⅔¼¾⅛⅜⅝⅞⅙]/g, (glyph, at: number, all: string) =>
      /\d/.test(all[at - 1] ?? "") ? ` ${GLYPHS[glyph]}` : GLYPHS[glyph],
    )
    /* "350°F (175°C)": one is enough in words, the first. */
    .replace(
      /(\d)\s*°\s*F\b\s*(?:\(\s*\d+\s*°?\s*C\s*\)|\/\s*\d+\s*°?\s*C\b)?/g,
      "$1 degrees",
    )
    .replace(/(\d)\s*°\s*C\b/g, "$1 degrees Celsius")
    .replace(/(\d)\s*°/g, "$1 degrees")
    /* "1-1/2" is one number, "1/4-1/2" and "25-30" are two. */
    .replace(/(?<![\d/.])(\d{1,2})-(?=\d\/\d(?!\d))/g, "$1 ")
    .replace(/(\d)\s*[–—-]\s*(?=\d)/g, "$1 to ")
    /* Never the word: "cut 4 in half". */
    .replace(/(\d)(?:-?in\.?|\s+in\.|\s?[″”"])(?![\p{L}\d])/gu, "$1 inch");
  said = said
    .replace(/(\d+)\s+(?:and\s+)?(\d\/\d)(?!\d)/g, (match, whole, part) =>
      FRACTIONS[part] ? `${whole} and ${FRACTIONS[part]}` : match,
    )
    .replace(/(?<![\d/])(\d\/\d)(?![\d/])/g, (part) => FRACTIONS[part] ?? part);
  for (const [unit, one, many] of UNIT_RES) {
    said = said.replace(
      unit,
      (_match, end: string, dot = "", next = "", at: number) => {
        const before = said.slice(0, at) + end;
        /* "2 tbsp. butter" goes on; "2 tbsp. Stir." is two sentences. */
        const stop = next === next.toLowerCase() ? "" : dot;
        return `${end} ${isOne(before) ? one : many}${stop}`;
      },
    );
  }
  return (
    said
      /* "a half cup of", as it is written, not "a half of cup". */
      .replace(/\s*\(([^()]*)\)/g, ", $1,")
      .replace(/&/g, " and ")
      .replace(/~\s*(?=\d)/g, "about ")
      .replace(/[*†‡•|]/g, " ")
      .replace(/\s+([,.;:!?])/g, "$1")
      .replace(/,(?=[,.;:!?])/g, "")
      .replace(/,\s*$/, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Sentences: a long text said in one piece stops part-way in some browsers. */
function sentences(text: string): string[] {
  return (
    text.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?](?=\S)[^.!?]*)*[.!?]*/g) ?? []
  )
    .map((each) => each.trim())
    .filter(Boolean);
}

export interface AloudStep {
  /** From 1. */
  number: number;
  of: number;
  name?: string;
  /** Markdown, as the step is stored. */
  text: string;
  /** The ingredient lines it uses, as stored. */
  lines: readonly string[];
}

/** What is said for a step, a piece at a time. */
export function stepAloud(
  { number, of, name, text, lines }: AloudStep,
  view: AmountView,
): string[] {
  const say = (markdown: string) =>
    speakable(plain(joinSplitNumbers(markdown), view).replace(/\n/g, " "));
  const uses = lines.map(say).filter(Boolean);
  return [
    number === of ? `Last step.` : `Step ${number} of ${of}.`,
    ...(name ? [`${say(name).replace(/[:.]$/, "")}.`] : []),
    ...sentences(say(text)),
    ...(uses.length > 0
      ? ["For this step:", ...uses.map((line) => `${line.replace(/\.$/, "")}.`)]
      : []),
  ];
}

type Voice = Pick<
  SpeechSynthesisVoice,
  "lang" | "localService" | "default" | "voiceURI"
>;

/**
 * The voice to read with: one that is on the device, so that no word of a recipe
 * is sent to a company to be spoken. In the page's language, the device's own
 * pick first; none, and there is no reading aloud.
 */
export function pickVoice<T extends Voice>(
  voices: readonly T[],
  language: string,
): T | undefined {
  const spoken = (lang: string) => lang.toLowerCase().split(/[-_]/)[0];
  const own = voices.filter(
    ({ localService, lang }) =>
      localService && spoken(lang) === spoken(language || "en"),
  );
  return own.find((voice) => voice.default) ?? own[0];
}
