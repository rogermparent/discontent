/**
 * "Plain names mean" (59a, Roger's a01: "These choices are good but make
 * sure it's configurable"): what an ingredient line means when it names a
 * food without saying which kind — "butter", "milk", "ground beef" — and
 * the kinds a person may choose instead in Settings › Conversions ›
 * Nutrition.
 *
 * - **Built in** (58a): butter is salted, milk whole, ground beef 80/20,
 *   cream heavy, a bell pepper red, chocolate semisweet, a chicken breast
 *   skinless, an egg large. 59a adds yogurt, Greek yogurt, sour cream and
 *   cream cheese (whole / full fat), ground turkey (93/7) and a chicken
 *   thigh (skinless).
 * - **A person's choice** is stored in the nutrition bank file's
 *   `defaults` (`{"butter": "unsalted"}`), only where it differs from the
 *   built-in one, and laid over the seed by `nutritionTableOf`.
 * - **A food option** swaps what 100 g of the plain name holds for another
 *   SR Legacy row (`fdcId`). What one piece weighs and a cup's weight stay
 *   the plain name's own (two chicken breasts weigh the same with or
 *   without their skin counted), unless the plain name has none.
 * - **A size option** (eggs) changes the size a count without one means
 *   (58a Da7's `usual`).
 * - **A line that names its kind** ("2% milk", "85/15 ground beef",
 *   "skin-on chicken breasts") is that kind whatever the default:
 *   `gramsKeyOf` folds those words away ("2% milk" keys as `milk`), so the
 *   option's `words` are read off the line itself. A line naming two kinds
 *   ("whole or 2% milk") is the default.
 *
 * Plain data, no seed: the Settings page and its client component may
 * import it.
 */

export interface PlainNameOption {
  /** Stored in `defaults`: "unsalted", "2%", "85/15". */
  id: string;
  /** As Settings shows it: "Unsalted", "2%", "85/15 (85% lean)". */
  label: string;
  /** The SR Legacy row it means (a food option). */
  fdcId?: number;
  /** The size a count without one means (a size option). */
  size?: string;
  /** A line naming this kind, read off the line's text (lower case, folded). */
  words?: RegExp;
}

export interface PlainName {
  /** The plain name, and its key in `defaults`: "butter". */
  id: string;
  /** As Settings shows it: "Butter". */
  label: string;
  /** The bank keys that are the plain name and follow the choice. */
  keys: readonly string[];
  /** Keys with their own row that a line's words can still move ("lean ground turkey" named 85%). */
  wordKeys?: readonly string[];
  /** The built-in option's id (58a's pick). */
  builtIn: string;
  options: readonly PlainNameOption[];
}

const FAT_FREE = /\bfat[- ]?free\b|\bnon[- ]?fat\b/;
const SKIN_ON = /\bskin[- ]on\b|\bwith (?:the )?skin\b/;
const SKINLESS = /\bskinless\b|\bskin[- ]off\b/;

/** `80/20`, `80% lean`, `80 / 20`: the lean share first. */
const lean = (lean: number, fat: number) =>
  new RegExp(`\\b${lean}\\s*(?:/\\s*${fat}\\b|%)`);

export const PLAIN_NAMES: readonly PlainName[] = [
  {
    id: "butter",
    label: "Butter",
    keys: ["butter"],
    builtIn: "salted",
    options: [
      {
        id: "salted",
        label: "Salted",
        fdcId: 173410,
        words: /(?<!un)\bsalted\b/,
      },
      {
        id: "unsalted",
        label: "Unsalted",
        fdcId: 173430,
        words: /\bunsalted\b|\bwithout salt\b/,
      },
    ],
  },
  {
    id: "milk",
    label: "Milk",
    keys: ["milk", "milk preferred"],
    builtIn: "whole",
    options: [
      { id: "whole", label: "Whole", fdcId: 171265, words: /\bwhole\b/ },
      {
        id: "2%",
        label: "2%",
        fdcId: 171267,
        words: /(?<![\d.])2\s?%|\b2 percent\b|\breduced[- ]fat\b/,
      },
      {
        id: "1%",
        label: "1%",
        fdcId: 170872,
        words: /(?<![\d.])1\s?%|\b1 percent\b|\blow[- ]?fat\b/,
      },
      {
        id: "skim",
        label: "Skim",
        fdcId: 171269,
        words: /\bskim(?:med)?\b|\bfat[- ]?free\b|\bnon[- ]?fat\b/,
      },
    ],
  },
  {
    id: "ground beef",
    label: "Ground beef",
    keys: ["ground beef"],
    builtIn: "80/20",
    options: [
      { id: "80/20", label: "80/20", fdcId: 174036, words: lean(80, 20) },
      { id: "85/15", label: "85/15", fdcId: 171796, words: lean(85, 15) },
      { id: "90/10", label: "90/10", fdcId: 174030, words: lean(90, 10) },
      { id: "93/7", label: "93/7", fdcId: 173110, words: lean(93, 7) },
    ],
  },
  {
    id: "cream",
    label: "Cream",
    keys: ["cream"],
    builtIn: "heavy",
    options: [
      { id: "heavy", label: "Heavy", fdcId: 170859 },
      { id: "light", label: "Light", fdcId: 170857 },
      { id: "half-and-half", label: "Half-and-half", fdcId: 171255 },
    ],
  },
  {
    id: "bell pepper",
    label: "Bell pepper",
    keys: ["bell pepper", "chopped bell pepper"],
    builtIn: "red",
    options: [
      { id: "red", label: "Red", fdcId: 170108, words: /\bred\b/ },
      { id: "green", label: "Green", fdcId: 170427, words: /\bgreen\b/ },
      {
        id: "yellow",
        label: "Yellow",
        fdcId: 169383,
        words: /\byellow\b|\borange\b/,
      },
    ],
  },
  {
    id: "chocolate",
    label: "Chocolate",
    keys: [
      "chocolate",
      "chopped chocolate",
      "chocolate chip",
      "mini chocolate chip",
      "chocolate chunk",
    ],
    builtIn: "semisweet",
    options: [
      {
        id: "semisweet",
        label: "Semisweet",
        fdcId: 167976,
        words: /\bsemi[- ]?sweet\b/,
      },
      {
        id: "bittersweet",
        label: "Bittersweet (60–69% cacao)",
        fdcId: 170272,
        words: /\bbitter[- ]?sweet\b/,
      },
      { id: "milk", label: "Milk", fdcId: 167587, words: /\bmilk\b/ },
      {
        id: "dark",
        label: "Dark (70–85% cacao)",
        fdcId: 170273,
        words: /\bdark\b/,
      },
    ],
  },
  {
    id: "chicken breast",
    label: "Chicken breast",
    keys: ["chicken breast", "chicken breast half"],
    builtIn: "skinless",
    options: [
      { id: "skinless", label: "Skinless", fdcId: 171077, words: SKINLESS },
      { id: "with skin", label: "With skin", fdcId: 171474, words: SKIN_ON },
    ],
  },
  {
    id: "chicken thigh",
    label: "Chicken thigh",
    keys: ["chicken thigh"],
    builtIn: "skinless",
    options: [
      { id: "skinless", label: "Skinless", fdcId: 173627, words: SKINLESS },
      { id: "with skin", label: "With skin", fdcId: 172385, words: SKIN_ON },
    ],
  },
  {
    id: "egg",
    label: "Eggs (a count with no size)",
    keys: ["egg", "egg wash", "egg yolk", "egg white"],
    builtIn: "large",
    options: [
      { id: "large", label: "Large", size: "large" },
      { id: "medium", label: "Medium", size: "medium" },
      { id: "extra large", label: "Extra-large", size: "extra large" },
    ],
  },
  {
    id: "yogurt",
    label: "Yogurt",
    keys: ["yogurt"],
    builtIn: "whole",
    options: [
      {
        id: "whole",
        label: "Whole milk",
        fdcId: 171284,
        words: /\bwhole[- ]milk\b|\bfull[- ]fat\b/,
      },
      {
        id: "low fat",
        label: "Low fat",
        fdcId: 170886,
        words: /\blow[- ]?fat\b/,
      },
      {
        id: "nonfat",
        label: "Nonfat",
        fdcId: 170887,
        words: /\bnon[- ]?fat\b|\bfat[- ]?free\b|\bskim\b/,
      },
    ],
  },
  {
    id: "greek yogurt",
    label: "Greek yogurt",
    keys: ["greek yogurt"],
    builtIn: "whole",
    options: [
      {
        id: "whole",
        label: "Whole milk",
        fdcId: 171304,
        words: /\bwhole[- ]milk\b|\bfull[- ]fat\b/,
      },
      {
        id: "low fat",
        label: "Low fat",
        fdcId: 170903,
        words: /\blow[- ]?fat\b/,
      },
      {
        id: "nonfat",
        label: "Nonfat",
        fdcId: 170894,
        words: /\bnon[- ]?fat\b|\bfat[- ]?free\b|\bskim\b/,
      },
    ],
  },
  {
    id: "sour cream",
    label: "Sour cream",
    keys: ["sour cream"],
    builtIn: "regular",
    options: [
      {
        id: "regular",
        label: "Regular",
        fdcId: 171257,
        words: /\bfull[- ]fat\b/,
      },
      {
        id: "light",
        label: "Light",
        fdcId: 173443,
        words: /\blight\b|\blow[- ]?fat\b|\breduced[- ]fat\b/,
      },
      { id: "fat free", label: "Fat free", fdcId: 173444, words: FAT_FREE },
    ],
  },
  {
    id: "cream cheese",
    label: "Cream cheese",
    keys: ["cream cheese"],
    builtIn: "regular",
    options: [
      {
        id: "regular",
        label: "Regular",
        fdcId: 173418,
        words: /\bfull[- ]fat\b/,
      },
      {
        id: "low fat",
        label: "Low fat",
        fdcId: 169079,
        words: /\blow[- ]?fat\b|\blight\b|\breduced[- ]fat\b/,
      },
      { id: "fat free", label: "Fat free", fdcId: 172207, words: FAT_FREE },
    ],
  },
  {
    id: "ground turkey",
    label: "Ground turkey",
    keys: ["ground turkey"],
    wordKeys: ["lean ground turkey"],
    builtIn: "93/7",
    options: [
      { id: "93/7", label: "93/7", fdcId: 172850, words: lean(93, 7) },
      { id: "85/15", label: "85/15", fdcId: 174493, words: lean(85, 15) },
      {
        id: "fat free",
        label: "Fat free (99%)",
        fdcId: 172847,
        words: /\bfat[- ]?free\b|(?<![\d.])99\s?%/,
      },
    ],
  },
];

/** A person's choices: plain name → option id. Only the ones that differ from the built-in. */
export type NutritionDefaults = Readonly<Record<string, string>>;

const BY_ID = new Map(PLAIN_NAMES.map((name) => [name.id, name]));
const BY_KEY = new Map<string, PlainName>();
const BY_WORD_KEY = new Map<string, PlainName>();
for (const name of PLAIN_NAMES) {
  for (const key of name.keys) BY_KEY.set(key, name);
  for (const key of name.wordKeys ?? []) BY_WORD_KEY.set(key, name);
}

export function plainNameById(id: string): PlainName | undefined {
  return BY_ID.get(id);
}

/** The plain name a bank key is (it follows the choice), if any. */
export function plainNameOfKey(key: string): PlainName | undefined {
  return BY_KEY.get(key);
}

/** The plain name whose kinds a line keyed so may name: its keys and its word keys. */
export function plainNameForWords(key: string): PlainName | undefined {
  return BY_KEY.get(key) ?? BY_WORD_KEY.get(key);
}

export function plainOptionOf(
  name: PlainName,
  id: string | undefined,
): PlainNameOption | undefined {
  return id === undefined
    ? undefined
    : name.options.find((option) => option.id === id);
}

/** The option a person's choices make a plain name mean: theirs, else the built-in. */
export function chosenOption(
  name: PlainName,
  defaults: NutritionDefaults = {},
): { option: PlainNameOption; yours: boolean } {
  const own = Object.hasOwn(defaults, name.id)
    ? plainOptionOf(name, defaults[name.id])
    : undefined;
  if (own && own.id !== name.builtIn) return { option: own, yours: true };
  return { option: plainOptionOf(name, name.builtIn)!, yours: false };
}

/**
 * The one kind a line names, read off its text: none when it names none,
 * or more than one ("whole or 2% milk" is the default).
 */
export function namedOption(
  name: PlainName,
  text: string,
): PlainNameOption | undefined {
  const plain = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    /* A stored line's numbers are markup (`stripMarkup`'s first step). */
    .replace(/<Multiplyable\s+baseNumber="([^"]*)"\s*\/>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .toLowerCase();
  const named = name.options.filter((option) => option.words?.test(plain));
  return named.length === 1 ? named[0] : undefined;
}

/**
 * A stored `defaults` value, checked: the good choices (a known plain name
 * and one of its options; a built-in choice is dropped, as it says
 * nothing) and how many were bad.
 */
export function readNutritionDefaults(raw: unknown): {
  defaults: Record<string, string>;
  bad: number;
} {
  const defaults: Record<string, string> = {};
  if (raw === undefined) return { defaults, bad: 0 };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { defaults, bad: 1 };
  }
  let bad = 0;
  for (const [id, value] of Object.entries(raw)) {
    const name = plainNameById(id);
    const option =
      name && typeof value === "string"
        ? plainOptionOf(name, value)
        : undefined;
    if (!name || !option) {
      bad++;
      continue;
    }
    if (option.id !== name.builtIn) defaults[name.id] = option.id;
  }
  return { defaults, bad };
}
