/*
 * An ingredient's amount, scaled. Fractions stay fractions: half of 1 1/4 cups
 * is 5/8 cup, never 0.625. The unit after it agrees: "1 cup", "2 cups".
 */

const AMOUNT = /^(?:(\d{1,4})\s+)?(\d{1,4})(?:\/(\d{1,4}))?(?=\s|$)/;

/** Units, and what a recipe makes, that take an "s" past one. */
const COUNTED =
  /^(cup|teaspoon|tablespoon|ounce|pound|gram|stick|clove|can|jar|cookie|egg|serving|piece)s?(?=\s|,|$)/i;

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** The leading amount and the rest, or no amount ("Salt, to taste"). */
export function scaleIngredient(
  line: string,
  [top, bottom]: readonly [number, number],
): { amount?: string; rest: string } {
  const match = AMOUNT.exec(line);
  if (!match) return { rest: line };
  const [text, whole, first, under] = match;
  // "2 14 oz cans": two whole numbers are a count and a size, not one amount.
  if (whole && !under) {
    return scaled(Number(whole) * top, bottom, line.slice(whole.length));
  }
  const denominator = under ? Number(under) : 1;
  if (denominator === 0) return { rest: line };
  const numerator = Number(whole ?? 0) * denominator + Number(first);
  return scaled(numerator * top, denominator * bottom, line.slice(text.length));
}

function scaled(numerator: number, denominator: number, rest: string) {
  return {
    amount: format(numerator, denominator),
    rest: rest
      .trim()
      .replace(COUNTED, (_, unit) =>
        numerator > denominator ? `${unit}s` : unit,
      ),
  };
}

function format(numerator: number, denominator: number): string {
  const divisor = gcd(numerator, denominator) || 1;
  const n = numerator / divisor;
  const d = denominator / divisor;
  if (d === 1) return String(n);
  const whole = Math.floor(n / d);
  return whole > 0 ? `${whole} ${n % d}/${d}` : `${n}/${d}`;
}
