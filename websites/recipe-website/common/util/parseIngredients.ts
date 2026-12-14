import type { Ingredient } from "../controller/types";
import { detectHeading } from "./detectHeading";

/** A number as the scaling markup takes it: `2`, `1/2`, `1 1/2`, `2 and 1/2`, `0.5`. */
export const AMOUNT_NUMBER_SOURCE =
  "[0-9]+(?:\\/[0-9]+|(?: and)? [0-9]+\\/[0-9]+|\\.[0-9]+)?(?![0-9]*(?:\\.[0-9]+)? *%)";

/**
 * What follows a number that is a size, a temperature or a time, not an
 * amount (scale tags): "2 inch pieces", "a 9-inch pan", "350°F", "for 2 hours".
 * Doubling the recipe never doubles these.
 */
const NOT_AN_AMOUNT_AFTER =
  /^\s*-?\s*(?:inch(?:es)?\b|in\.|"|”|''|cm\b|centimet|mm\b|millimet|[°º]|degrees?\b|deg\b|F\b|minutes?\b|mins?\b|hours?\b|hrs?\b|seconds?\b|secs?\b|days?\b|weeks?\b|months?\b|years?\b|brand\b|for-[0-9])/i;

/**
 * "cut into 8 wedges" (or "8 to 10"), "No. 10 can", "#10", "see note 1",
 * "$0.94", "1-for-1": a count, a label or a price, not an amount.
 */
const NOT_AN_AMOUNT_BEFORE = new RegExp(
  `(?:\\binto\\s+(?:${"[0-9]+(?:\\/[0-9]+|\\.[0-9]+)?"}\\s*(?:-|–|—|to|or)\\s*)?|\\bNo\\.?\\s*|#\\s*|\\bnotes?\\s+(?:[0-9]+\\s*,\\s*)*|[$£€]\\s*|-for-)$`,
  "i",
);

/** A range's connector and the number after it: "2 to 3 weeks", "3-4 inch". */
const RANGE_TO_NEXT = new RegExp(
  `^(\\s*(?:-|–|—|\\bto\\b|\\bor\\b)\\s*)(${"[0-9]+(?:\\/[0-9]+|(?: and)? [0-9]+\\/[0-9]+|\\.[0-9]+)?"})`,
  "i",
);

/**
 * "1 10oz. can", "2 14.5 oz cans": a second number right after a bare count,
 * with a weight and a container after it, is the container's size.
 */
const COUNT_BEFORE_SIZE = /(?:^|\s)[0-9]+(?:\/[0-9]+)?\s+$/;
const SIZE_THEN_CONTAINER =
  /^\s*-?\s*(?:oz\.?|ounces?|lbs?\.?|pounds?|g\b|grams?|kg\b|ml\b|fl\.?\s*oz\.?)\s*(?:[a-z]+\s+)?(?:cans?|jars?|packages?|pkgs?\.?|bags?|box(?:es)?|bottles?|cartons?|containers?|tins?|envelopes?|packets?|blocks?|sticks?|bars?|tubs?|pouch(?:es)?)\b/i;

/**
 * "21/25 shrimp" (a count per pound, the larger second) and "80/20 beef" (a
 * lean-to-fat split that adds to 100): a grade, not a fraction to scale.
 */
function isGrade(match: string): boolean {
  const grade = /^([0-9]{2,})\/([0-9]{2,})$/.exec(match);
  if (!grade) return false;
  const [high, low] = [Number(grade[1]), Number(grade[2])];
  return low > high || high + low === 100;
}

/**
 * Whether the number at `index` of `text` is an amount that scales (scale tags:
 * the automatic tags; a person or the AI can set any number either way).
 * Not: a size, temperature or time ("2 inch", "350°F", "10 minutes", a
 * "9x13" pan); a
 * count after "into" or a "No."/"#" label; a hyphenated adjective
 * ("15-ounce can", "7-layer") unless it is the line's first number ("1-pound
 * pork loin" is the amount).
 */
export function readsAsAmount(
  text: string,
  index: number,
  match: string,
  firstNumber: boolean,
): boolean {
  const after = text.slice(index + match.length);
  if (NOT_AN_AMOUNT_AFTER.test(after)) return false;
  if (NOT_AN_AMOUNT_BEFORE.test(text.slice(0, index))) return false;
  /* "10x12", "9 × 13": a pan's or a sheet's dimensions. */
  if (/^\s*[x×]\s*\d/i.test(after)) return false;
  if (/\d\s*[x×]\s*$/i.test(text.slice(0, index))) return false;
  if (/^-[A-Za-z]/.test(after) && !firstNumber) return false;
  if (isGrade(match)) return false;
  const before = text.slice(0, index);
  if (COUNT_BEFORE_SIZE.test(before) && SIZE_THEN_CONTAINER.test(after)) {
    return false;
  }
  /* "92°F/33C": the Celsius twin of a temperature. */
  if (/^C\b/.test(after) && /F\s*\/\s*$/.test(before)) return false;
  /* A range's low end goes with its high end: "2 to 3 weeks", "3-4 inch". */
  const range = RANGE_TO_NEXT.exec(after);
  if (range) {
    const next = index + match.length + range[1].length;
    if (!readsAsAmount(text, next, range[2], false)) {
      /* Unless the high end is only out for being hyphenated: "2-3 cloves". */
      const nextAfter = text.slice(next + range[2].length);
      if (
        !/^-[A-Za-z]/.test(nextAfter) ||
        NOT_AN_AMOUNT_AFTER.test(nextAfter)
      ) {
        return false;
      }
    }
  }
  return true;
}

/*
 * Every number that reads as an amount (`readsAsAmount`) wrapped in the
 * `Multiplyable` tag. `seen` says whether a number came earlier in the line
 * (another segment), for the hyphen rule.
 */
function addMultipliersToNumbers(input: string, seen: { any: boolean }) {
  return input.replace(
    new RegExp(AMOUNT_NUMBER_SOURCE, "g"),
    (match, offset: number) => {
      const first = !seen.any;
      seen.any = true;
      if (!readsAsAmount(input, offset, match, first)) return match;
      const normalizedMatch = match.replace(" and", "");
      return `<Multiplyable baseNumber="${normalizedMatch}" />`;
    },
  );
}

/**
 * "1 (14 oz) can", "2 (8-ounce) packages": a bracket right after a bare count
 * and before a container is the container's size, not an amount (scale tags).
 */
const COUNT_BEFORE_BRACKET = new RegExp(
  `(?:^|\\s)${AMOUNT_NUMBER_SOURCE}\\s*\\($`,
);
const CONTAINER_AFTER_BRACKET =
  /^\)\s*(?:[a-z]+\s+)?(?:cans?|jars?|packages?|pkgs?\.?|bags?|box(?:es)?|bottles?|cartons?|containers?|tins?|envelopes?|packets?|blocks?|sticks?|bars?|loa(?:f|ves)|tubs?|heads?|bunch(?:es)?|pouch(?:es)?|sleeves?)\b/i;

const perServingRegex = /[ 0-9\(](per|each|ea\.)([ \)]|$)/;

/**
 * "1/4 tsp each salt and pepper", "1 each red and green pepper": a line that
 * opens with an amount shared out by "each" — the amount scales, where a
 * later "each" ("4 thighs, 6 oz each") is per item and leaves the line alone.
 */
const SHARED_EACH = new RegExp(
  `^\\s*${AMOUNT_NUMBER_SOURCE}(?:\\s*[A-Za-z.]+)?\\s+(each)\\b`,
  "i",
);

// This function separates ingredients from the contents of the first level of parentheses
function addMultipliersToIngredient(
  input: string,
  seen: { any: boolean } = { any: false },
  top = true,
): string {
  /* What the per-serving test reads: a shared-out "each" masked (SHARED_EACH). */
  const shared = top ? SHARED_EACH.exec(input) : null;
  const probe = shared
    ? input.slice(0, shared[0].length - 4) +
      "    " +
      input.slice(shared[0].length)
    : input;
  let start = 0;
  let parenStart = 0;
  let parenEnd = 0;
  let level = 0;
  const segments: string[] = [];

  // Iterate over each character to find parentheses
  for (let i = 0; i < input.length; i++) {
    const character = input[i];
    if (character === "(") {
      if (level === 0) {
        parenStart = i + 1;
      }
      level += 1;
    }
    if (character === ")") {
      if (level === 1) {
        parenEnd = i;
        const initialSegment = input.slice(start, parenStart);
        const parenSegment = input.slice(parenStart, parenEnd);

        // If any segment outside of the parentheses implies it is a per-serving number, we can return the whole input early
        if (probe.slice(start, parenStart).match(perServingRegex)) {
          return input;
        }

        start = parenEnd;
        parenStart = parenEnd;
        segments.push(initialSegment);
        segments.push(parenSegment);
      }
      if (level > 0) {
        level -= 1;
      }
    }
  }

  const finalSegment = input.slice(start);

  // The final segment is outside of parentheses, so return unmodified input if it contains a per-serving indicator
  if (probe.slice(start).match(perServingRegex)) {
    return input;
  }

  // From here on, we know we're adding multipliers on this level
  segments.push(finalSegment);

  // Transform segments before combining and returning
  // Even indexes are outside of parentheses and should simply have multipliers added to numbers
  // Odd indexes are parentheses contents, which are handled recursively
  return segments
    .map((segment, i) => {
      if (i % 2 === 0) return addMultipliersToNumbers(segment, seen);
      if (
        COUNT_BEFORE_BRACKET.test(segments[i - 1]) &&
        CONTAINER_AFTER_BRACKET.test(segments[i + 1] ?? "")
      ) {
        if (new RegExp(AMOUNT_NUMBER_SOURCE).test(segment)) seen.any = true;
        return segment;
      }
      return addMultipliersToIngredient(segment, seen, false);
    })
    .join("");
}

/**
 * A pasted line's cleanup, before any markup goes in: leading bullets gone,
 * unicode fractions spaced off their whole number and decomposed to `1/2`,
 * runs of spaces collapsed.
 *
 * Exported for `ingredientNames` (25c), which reads the same lines for their
 * names and has to see them the way the form stored them.
 */
export function normalizeIngredientText(inputLine: string): string {
  return inputLine
    .replace(/^[ \t\r\n\f*\-•▪]*/, "")
    .trim()
    .replaceAll(
      /[^ ]([\u00BC-\u00BE\u2150-\u215E\u2189]|[\u215F][0-9]+)/g,
      ([firstChar, ...rest]) => `${firstChar} ${rest.join("")}`,
    )
    .normalize("NFKD")
    .replaceAll("⁄", "/")
    .replaceAll(/ +/g, " ");
}

export function createIngredient(inputLine: string): Ingredient | undefined {
  const trimmedInputLine = normalizeIngredientText(inputLine);

  if (trimmedInputLine) {
    const isHeading = detectHeading(trimmedInputLine);

    /*
     * A markdown link's target is not an amount: `](/recipe/7-layer-dip)`
     * would otherwise become `](/recipe/<Multiplyable baseNumber="7" />-…)`
     * (epic 36, T49). Each target is held aside while the numbers are marked,
     * then put back.
     */
    const targets: string[] = [];
    const held = trimmedInputLine.replace(/\]\([^)\s]*\)/g, (target) => {
      targets.push(target);
      /* No digits in the placeholder: they would be marked too. */
      return `]\u0000${"x".repeat(targets.length)}\u0000`;
    });
    const multiplyableIngredient = addMultipliersToIngredient(held).replace(
      /\]\u0000(x+)\u0000/g,
      (_, mark: string) => targets[mark.length - 1],
    );

    return {
      /*
       * 50e: stored composed (NFC). `normalizeIngredientText` decomposes
       * (NFKD, for the fractions), which left "purée" as `e` + a combining
       * accent in every imported and typed line. The readers decompose
       * again themselves (`readableLine`), so only what is stored changes.
       */
      ingredient: multiplyableIngredient.normalize("NFC"),
      ...(isHeading && { type: "heading" }),
    };
  }
}

export function createIngredients(input: string) {
  return input
    .split(/\n+/)
    .map(createIngredient)
    .filter(Boolean) as Ingredient[];
}
