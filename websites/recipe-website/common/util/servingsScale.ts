/**
 * Servings → a plan item's `scale` (68s, Roger's f03: "one rule,
 * shared"). The curator's plans (51b's `servingsScale`, moved here from
 * `editor/controller/agent/intents/text.ts`) and the export's Suggestions
 * (67b's `peopleScale`, gone) scale by this one rule:
 *
 * - **About one** — within 10% of the yield — is as written (`undefined`).
 * - **Under one**, the nearest of 1/8, 1/6, 1/4, 1/3, 1/2, 2/3, 3/4 (the
 *   fractions the group page and a recipe's `?scale=` read).
 * - **From one**, the nearest quarter ("1.25", "1.5", "2"), at most 10.
 * - **Pieces are made whole** (67b's floor): a yield read as counted pieces
 *   or a whole item ("36 cookies", "one 9-inch pie": `readsAsPieces`) is
 *   never scaled under one — a batch of cookies is made whole.
 *
 * `undefined` too when either number is missing or not sane. Pure, and
 * safe in the browser.
 */

/** The scales under one a plan writes, as the group page reads them. */
export const SMALL_SCALES: readonly [number, string][] = [
  [1 / 8, "1/8"],
  [1 / 6, "1/6"],
  [1 / 4, "1/4"],
  [1 / 3, "1/3"],
  [1 / 2, "1/2"],
  [2 / 3, "2/3"],
  [3 / 4, "3/4"],
];

/** The largest scale the rule writes. */
export const SERVINGS_SCALE_MAX = 10;

/**
 * A group item's `scale` for `servings` of a recipe that yields
 * `yieldServings` (see above). `pieces`: the yield was read as pieces or a
 * whole item (`readsAsPieces(yieldReading(…))`), so it is never under one.
 */
export function servingsScale(
  servings: number | undefined,
  yieldServings: number | undefined,
  { pieces = false }: { pieces?: boolean } = {},
): string | undefined {
  if (
    servings === undefined ||
    yieldServings === undefined ||
    !Number.isFinite(servings) ||
    !Number.isFinite(yieldServings) ||
    !(servings > 0) ||
    !(yieldServings > 0)
  ) {
    return undefined;
  }
  const ratio = servings / yieldServings;
  if (Math.abs(ratio - 1) <= 0.1) return undefined;
  if (ratio < 1) {
    if (pieces) return undefined;
    let best = SMALL_SCALES[0];
    for (const candidate of SMALL_SCALES) {
      if (Math.abs(candidate[0] - ratio) < Math.abs(best[0] - ratio)) {
        best = candidate;
      }
    }
    return best[1];
  }
  const quarter = Math.min(SERVINGS_SCALE_MAX, Math.round(ratio * 4) / 4);
  return quarter === 1 ? undefined : String(quarter);
}
