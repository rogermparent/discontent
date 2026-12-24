import type { Recipe } from "../controller/types";
import { detectHeading } from "./detectHeading";
import {
  joinMixedNumbers,
  MODIFIER,
  QUANTITY_RE,
  UNIT_ALT_RE,
  UNIT_OF_RE,
  UNIT_OR_RE,
  UNIT_RE,
} from "./ingredientGrammar";
import { parseIngredientList, stripMarkup } from "./ingredientNames";
import { normalizeIngredientText } from "./parseIngredients";
import { recipeOnPath } from "./readChoices";

/**
 * What is in a drink, as a menu prints it: "Gin, Campari, sweet vermouth".
 *
 * Not `requirementLabel`: its names are for matching (folded, singular,
 * describing words dropped), so a menu made of them says "angostura bitter"
 * and "anejo tequila". This keeps the line's own words and takes away what a
 * guest has no use for: the amount, the brand and remarks in brackets, what
 * comes after a comma, and the garnish, ice and water. What is a garnish or a
 * staple is still the matcher's call, so the two never disagree.
 */

/** Said before a name and no part of it: "fresh lime juice". */
const LEADING_WORDS =
  /^(?:(?:freshly|fresh|room[\s-]temperature|cold(?! brew)|chilled|hot(?! (?:sauce|chocolate|pepper|honey))|warm|good[\s-]quality|quality|high[\s-]quality|your favou?rite|favou?rite|store[\s-]bought|homemade|squeezed|pressed|brewed|strained|(?:finely |roughly |coarsely |thinly |lightly )?(?:crushed|grated|chopped|sliced|muddled|cubed|cut|peeled|pitted)|(?:thin |quarter-size )?slices(?: of)?|segments(?: of)?|packed|firmly packed|pinch(?: of)?|very|unsweetened|optional|additional|extra|more)\b[\s,:-]*)+/i;

/** How it goes in, written without a comma: "club soda to top". */
const TRAILING_WORDS =
  /\s+(?:to (?:top|taste|fill|finish|rinse|serve|cover|float)|for (?:topping|the rim|rimming|rinsing|serving|muddling|garnish\w*)|(?:or |as |if )(?:needed|desired)|or (?:more|less)|or to taste|plus (?:more|extra)|(?:at )?room temperature|divided|optional|cut (?:in|into)|(?:peeled|sliced|chopped|crushed|muddled|quartered|halved) and)\b.*$/i;

/**
 * Generic things a line opens with a capital only because it opens with them
 * ("Club soda, to top"), so a list can say "gin, lemon juice, club soda" and
 * still say "Campari".
 */
const COMMON_FIRST_WORDS =
  /^(?:absinthe|apple|beer|black|champagne|cinnamon|club|coconut|coffee|cola|cranberry|cream|dry|egg|ginger|grapefruit|heavy|honey|lemon|lemonade|lime|maple|milk|mint|nutmeg|orange|pineapple|salt|seltzer|simple|soda|sparkling|sugar|sweet|sweetened|tonic|vanilla|whipped|whole)\b/i;

/** And the plain word such a name ends in: "Simple Syrup", "Lemon Juice". */
const COMMON_LATER_WORDS =
  /(?<=\s)(?:beer|bitters|cider|cream|extract|juice|milk|soda|sticks?|sugar|syrup|vermouth|water|whites?|wine|yolks?|zest)\b/gi;

const AMOUNT_WORDS = new RegExp(
  String.raw`^(?:(?:juice|zest) (?:of|from)\s+)?(?:${MODIFIER}\s+)?`,
  "i",
);

/** Cut one after another off the front, after a quantity. */
const AFTER_QUANTITY = [UNIT_RE, UNIT_ALT_RE, UNIT_OR_RE, /^of\s+/i];
const ANY_TIME = [
  /* "One 12-ounce can evaporated milk", "2 4-inch cinnamon sticks". */
  /^-?\s*(?:ounce|oz|inch|gram|g|ml)\b\s*(?:(?:cans?|bottles?|pieces?|cones?)\b(?: of\b)?)?\s*/i,
  /^(?:pieces?|cones?) (?:of )?/i,
  /^% /,
  /^(?:[+/&,–—-]|plus|to|or)\s+(?=[\d.])/i,
];

/**
 * What is left of `text` once its amount is off, however many pieces it comes
 * in. Matched against the text without its accents, since to `\b` the "a" of
 * "añejo" is a word of its own, an article to cut.
 */
function withoutAmount(text: string): string {
  let rest = text;
  let bare = rest.normalize("NFD").replace(/\p{M}+/gu, "");
  /* One letter in, one out, or its accents stay and are matched as they are. */
  if (bare.length !== rest.length) bare = rest;
  const cut = (pattern: RegExp): boolean => {
    const found = pattern.exec(bare);
    if (!found?.[0] || found.index !== 0) return false;
    rest = rest.slice(found[0].length);
    bare = bare.slice(found[0].length);
    return true;
  };
  cut(/^(?:top(?:ped)?(?: off)? with|splash of|float of)\s+/i);
  for (let guard = 0; guard < 4; guard++) {
    const before = rest;
    if (cut(QUANTITY_RE)) AFTER_QUANTITY.forEach(cut);
    else cut(UNIT_OF_RE);
    ANY_TIME.forEach(cut);
    if (rest === before) break;
  }
  return rest;
}

/** One line's name for a menu, or "" when nothing is left of it. */
export function menuIngredientName(line: string): string {
  let text = joinMixedNumbers(normalizeIngredientText(stripMarkup(line)))
    .normalize("NFC")
    .replace(/[*_`\\]+/g, "")
    .replace(/^\s*or\s*:\s*/i, "")
    .replace(/^\s*(?:optional|to top|topping|garnish)\s*:\s*/i, "")
    /* Innermost first, so nested brackets go too. */
    .replace(/\([^()]*\)/g, " ")
    .replace(/\([^()]*\)/g, " ")
    .replace(/\([^)]*$/, " ")
    .replace(/\s+/g, " ")
    .trim();
  const juice = /^(?:the )?(juice|zest) (?:of|from)\s+/i.exec(text);
  text = withoutAmount(text.replace(AMOUNT_WORDS, ""));
  text = text
    .replace(/\s*[,;:].*$/, "")
    .replace(/\s+[–—-]\s+.*$/, "")
    .replace(TRAILING_WORDS, "")
    /* "orgeat syrup or 1/2 oz simple syrup": each side loses its amount. */
    .replace(/\band\/or\b/gi, "or")
    .split(/\s+(?=or\s)/i)
    .map((part) =>
      part.replace(
        /^(or\s+)?(.*)$/i,
        (_, or: string | undefined, name: string) =>
          `${or ?? ""}${withoutAmount(name).replace(LEADING_WORDS, "")}`,
      ),
    )
    .join(" ")
    .trim()
    .replace(/^or\s+/i, "")
    .replace(/\s+(?:or|and)$/i, "")
    .replace(/\s+/g, " ")
    .replace(/[\s.,;:/+-]+$/, "")
    .trim();
  /* "Juice of 1 lime" is lime juice. */
  if (juice && text && !/\bjuice\b/i.test(text)) {
    text = `${text.replace(/s$/i, "")} ${juice[1].toLowerCase()}`;
  }
  if (!/\p{L}/u.test(text)) return "";
  return COMMON_FIRST_WORDS.test(text)
    ? text[0].toLocaleLowerCase("en") +
        text
          .slice(1)
          .replace(COMMON_LATER_WORDS, (word) => word.toLocaleLowerCase("en"))
    : text;
}

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * A drink's name as a guest reads it: "Negroni" for "Negroni (Imbibe)", whose
 * brackets say where the recipe is from. Brackets that say anything else stay:
 * "Sangria (non-alcoholic)".
 */
export function menuDrinkName({
  name,
  source,
}: Pick<Recipe, "name" | "source">): string {
  const end = /^(.*\S)\s*\(([^()]*)\)\s*$/.exec(name);
  if (!end || !source) return name;
  const said = letters(end[2]);
  let site = "";
  try {
    site = letters(
      new URL(source.url).hostname.replace(/^www\./, "").split(".")[0],
    );
  } catch {
    /* No address to go by: the source's name alone, then. */
  }
  const from =
    said !== "" &&
    (said === letters(source.name ?? "") ||
      (site.length > 3 && (said.includes(site) || site.includes(said))));
  return from ? end[1] : name;
}

const sameName = (name: string) => name.toLocaleLowerCase("en");

/**
 * A drink's lines as it is served, headings left out: `kept` is false for a
 * garnish, ice, water or anything optional.
 */
export function menuLines(
  recipe: Pick<Recipe, "ingredients" | "instructions">,
): { text: string; kept: boolean }[] {
  /* A recipe with alternatives is served its default way. */
  const lines = recipeOnPath(recipe).ingredients ?? [];
  const texts = lines.map((line) => line.ingredient);
  const headings = lines.flatMap((line, index) =>
    line.type === "heading" ? [index] : [],
  );
  const kept = new Set<number>();
  for (const { line, optional, staple } of parseIngredientList(
    texts,
    headings,
  )) {
    if (!optional && !staple) kept.add(line);
  }
  return texts.flatMap((text, index) =>
    headings.includes(index) || detectHeading(text)
      ? []
      : [{ text, kept: kept.has(index) }],
  );
}

export function menuIngredients(
  recipe: Pick<Recipe, "ingredients" | "instructions">,
): string[] {
  const names = new Map<string, string>();
  for (const { text, kept } of menuLines(recipe)) {
    const name = kept ? menuIngredientName(text) : "";
    if (name && !names.has(sameName(name))) names.set(sameName(name), name);
  }
  return [...names.values()];
}
