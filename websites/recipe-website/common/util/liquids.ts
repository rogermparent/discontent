/**
 * Which ingredients are poured, for the shopping list: a recipe's "2 oz gin"
 * is fluid ounces, and twelve of them are "24 fl oz gin", never "1½ lb".
 *
 * `parseAmount` reads a bare `oz` as a weight, which is right for "8 oz cream
 * cheese" and stays so. `pouredAmount` turns it into fluid ounces when the
 * line's **name** is a liquid's: the name decides, not the recipe being a
 * drink, since a drink can ask for an ounce of chocolate and a sauce for four
 * of wine. A name this doesn't know stays a weight, and so do the liquids
 * recipes weigh or sell by weight (honey, molasses, corn syrup, condensed
 * milk, oil, and coffee, which may be beans).
 *
 * `bottlesFor` says how many bottles that is, for what is sold in one size:
 * spirits, liqueurs, vermouth and other wine, at 750 ml. Beer, mixers, juice
 * and bitters come in too many sizes to guess.
 *
 * Pure, and safe in the browser.
 */
import {
  addAmounts,
  millilitres,
  type Amount,
  type AmountPart,
} from "./ingredientAmount";
import { nameKey, toName } from "./ingredientNames";

/** `bottle`: poured, and bought by the 750 ml bottle. */
export type LiquidKind = "bottle" | "liquid";

/** Read by the end of a name: `gin` is "London dry gin", not "gin jelly". */
const BOTTLED = [
  // spirits
  "gin",
  "vodka",
  "rum",
  "cachaca",
  "tequila",
  "mezcal",
  "whiskey",
  "whisky",
  "bourbon",
  "scotch",
  "brandy",
  "cognac",
  "armagnac",
  "calvados",
  "applejack",
  "pisco",
  "grappa",
  "aquavit",
  "absinthe",
  "pastis",
  "pernod",
  "everclear",
  // liqueurs, by kind and by the names recipes use
  "liqueur",
  "schnapps",
  "triple sec",
  "curacao",
  "amaretto",
  "amaro",
  "limoncello",
  "sambuca",
  "irish cream",
  "falernum",
  "campari",
  "aperol",
  "cynar",
  "suze",
  "averna",
  "montenegro",
  "nonino",
  "fernet",
  "cointreau",
  "grand marnier",
  "chartreuse",
  "benedictine",
  "drambuie",
  "galliano",
  "frangelico",
  "disaronno",
  "chambord",
  "midori",
  "malibu",
  "kahlua",
  "baileys",
  "st germain",
  "pimms",
  "luxardo",
  // wine, plain and fortified
  "wine",
  "champagne",
  "prosecco",
  "cava",
  "vermouth",
  "sherry",
  "port",
  "madeira",
  "marsala",
  "lillet",
  "dubonnet",
  "cocchi americano",
];

/** Poured, in no one size of bottle. Read by the end of a name too. */
const POURED = [
  // wine kept by the stove
  "rice wine",
  "shaoxing wine",
  "cooking wine",
  "cooking sherry",
  "sake",
  "mirin",
  // mixers
  "tonic water",
  "soda water",
  "soda",
  "seltzer",
  "water",
  "ginger beer",
  "ginger ale",
  "cola",
  "coke",
  "sprite",
  "beer",
  "ale",
  "lager",
  "stout",
  "cider",
  "kombucha",
  "lemonade",
  "limeade",
  "juice",
  "nectar",
  "sour mix",
  "margarita mix",
  "bloody mary mix",
  "cold brew",
  "espresso",
  "iced tea",
  "eggnog",
  "egg nog",
  // syrups and small bottles
  "syrup",
  "grenadine",
  "orgeat",
  "cordial",
  "bitters",
  // milk, cream and stock
  "milk",
  "buttermilk",
  "half and half",
  "heavy cream",
  "whipping cream",
  "light cream",
  "double cream",
  "single cream",
  "coconut cream",
  "cream of coconut",
  "broth",
  "stock",
  "vinegar",
];

/** These only as the whole name: "sour cream", "dark rye" are not poured. */
const WHOLE: [string, LiquidKind][] = [
  ["cream", "liquid"],
  ["agave", "liquid"],
  ["rye", "bottle"],
];

/** Ends like a liquid, and is weighed, spooned or sold by weight. */
const WEIGHED = [
  "corn syrup",
  "golden syrup",
  "glucose syrup",
  "condensed milk",
  "dry milk",
  "powdered milk",
  "milk powder",
  "malted milk",
  "baking soda",
];

/** What may follow the name: "Lillet Blanc", "Fernet-Branca", "absinthe rinse". */
const TRAILING = new Set(
  "blanc bianco blanco rouge rosso rose dry sweet branca reposado anejo rinse float no".split(
    " ",
  ),
);

/** After one of these a liquid is what the thing comes in: "tuna in water". */
const HOLDS = new Set(["in", "with", "and", "for", "from"]);

const keyOf = (name: string) => nameKey(toName(name));

const BY_TAIL = new Map<string, LiquidKind | null>([
  ...BOTTLED.map((name) => [keyOf(name), "bottle"] as const),
  ...POURED.map((name) => [keyOf(name), "liquid"] as const),
  ...WEIGHED.map((name) => [keyOf(name), null] as const),
]);
const BY_WHOLE = new Map(WHOLE.map(([name, kind]) => [keyOf(name), kind]));

/**
 * What a name key (`nameKey`: "london dry gin") is, when it is poured. The
 * longest known ending answers, so "corn syrup" is not a "syrup".
 */
export function liquidKind(key: string): LiquidKind | undefined {
  const na = key.endsWith("@na");
  const name = na ? key.slice(0, -"@na".length) : key;
  const words = name.split(" ");
  const kind = kindOfWords(words);
  /* No alcohol, no spirit's bottle: those come in every size. */
  return na && kind === "bottle" ? "liquid" : kind;
}

function kindOfWords(words: string[]): LiquidKind | undefined {
  const whole = BY_WHOLE.get(words.join(" "));
  if (whole) return whole;
  /* crème de cassis, de cacao, de violette. */
  if (words.length > 2 && words[0] === "creme" && words[1] === "de") {
    return "bottle";
  }
  for (let start = 0; start < words.length; start++) {
    const found = BY_TAIL.get(words.slice(start).join(" "));
    if (found === null) return undefined;
    if (found) {
      return words.slice(0, start).some((word) => HOLDS.has(word))
        ? undefined
        : found;
    }
  }
  return words.length > 1 && TRAILING.has(words[words.length - 1])
    ? kindOfWords(words.slice(0, -1))
    : undefined;
}

/**
 * A liquid's amount in liquid measures: its ounces are fluid, and the list
 * writes them as such (`AmountPart.ounces`). Anything else, and any other
 * unit, is as it was read.
 */
export function pouredAmount(amount: Amount, key: string): Amount;
export function pouredAmount(amount: Amount | null, key: string): Amount | null;
export function pouredAmount(
  amount: Amount | null,
  key: string,
): Amount | null {
  if (!amount || !liquidKind(key)) return amount;
  if (!amount.parts.some((part) => part.unit === "oz" || part.unit === "fl oz"))
    return amount;
  return addAmounts({
    parts: amount.parts.map((part): AmountPart =>
      part.unit === "oz" || part.unit === "fl oz"
        ? { ...part, unit: "fl oz", family: "us-volume", ounces: true }
        : part,
    ),
  });
}

// --- bottles ---------------------------------------------------------------

/** The size spirits, liqueurs, vermouth and wine are mostly sold in. */
export const BOTTLE_ML = 750;

/** Below this no bottle is named: a drink or two, or a splash for a sauce. */
const LEAST_ML = 5 * 29.5735;

/** Rounding on a label: 750 ml is written "25.4 oz". */
const SLACK = 0.01;

/**
 * How many bottles to buy for an amount of something sold by the bottle:
 * "1 bottle, 750 ml", "2 bottles, 750 ml each". Rounded up. Whole bottles the
 * recipes ask for count too, and it then says "in all". `undefined` when
 * the amount is small, is not all volumes and bottles, or is bottles only
 * (the line already says how many).
 */
export function bottlesFor(amount: Amount): string | undefined {
  let poured = 0;
  let whole = 0;
  for (const part of amount.parts) {
    const ml = millilitres(part);
    if (ml !== undefined) poured += ml;
    else if (part.unit === "bottle" && isStandard(part.size)) whole += part.qty;
    else return undefined;
  }
  if (poured < LEAST_ML) return undefined;
  const count = Math.ceil(whole + poured / BOTTLE_ML - SLACK);
  const bottles = count === 1 ? "1 bottle" : `${count} bottles`;
  return `${bottles}${whole > 0 ? " in all" : ""}, ${BOTTLE_ML} ml${count === 1 ? "" : " each"}`;
}

/** A bottle with no size on it, or one within a tenth of 750 ml. */
function isStandard(size: AmountPart | undefined): boolean {
  if (!size) return true;
  const ml = millilitres(
    size.unit === "oz" ? { ...size, unit: "fl oz", family: "us-volume" } : size,
  );
  return ml !== undefined && Math.abs(ml - BOTTLE_ML) <= BOTTLE_ML / 10;
}
