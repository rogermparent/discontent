/**
 * Two ways recipes write one number that a plain number reader splits in two:
 * a mixed number with a hyphen ("1-1/2 cups", the usual spelling on US sites)
 * and a thousands comma ("1,000 g").
 *
 * Pure, with no imports: the recipe page loads it.
 */

/** `1-1/2` is one and a half. Two digits at most, so `2024-12/25` is no number. */
export const HYPHEN_MIXED_SOURCE = "[0-9]{1,2}-\\s?[0-9]+\\/[0-9]+";

/** `1,000`, `12,500`, `1,250.5`. */
export const THOUSANDS_SOURCE =
  "[0-9]{1,3}(?:,[0-9]{3})+(?![0-9])(?:\\.[0-9]+)?";

/**
 * A number as the scaling tag stores it, which `fraction.js` can read: "2 and
 * 1/2" and "2-1/2" are "2 1/2", "1,000" is "1000". Anything else as it is.
 */
export function storedNumber(text: string): string {
  return text
    .replace(" and ", " ")
    .replace(/^(\d{1,2})-\s?(\d+\/\d+)$/, "$1 $2")
    .replace(/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/, (match) =>
      match.replaceAll(",", ""),
    );
}

const TAG = (number: string) =>
  `<Multiplyable\\s+baseNumber="(${number})"\\s*\\/>`;
const SPLIT_MIXED_RE = new RegExp(
  `${TAG("\\d{1,2}")}-\\s?${TAG("\\d+\\/\\d+")}`,
  "g",
);
const SPLIT_THOUSANDS_RE = new RegExp(
  `${TAG("\\d{1,3}")},${TAG("\\d{3}")}(?:,${TAG("\\d{3}")})?`,
  "g",
);

/**
 * A stored line whose one number was tagged as two before this file existed —
 * `1-1/2` as a 1 and a 1/2, which doubled to "2-1" — with the two tags read as
 * the one number they are. A real range keeps both: only a whole number, a
 * hyphen and a bare fraction join, never "1-2" or "1/4-1/2". Applied wherever a
 * stored text is shown or read for its numbers; the file is not rewritten.
 */
export function joinSplitNumbers(stored: string): string {
  if (typeof stored !== "string" || !stored.includes("<Multiplyable")) {
    return stored;
  }
  return stored
    .replace(
      SPLIT_MIXED_RE,
      (_match, whole: string, part: string) =>
        `<Multiplyable baseNumber="${whole} ${part}" />`,
    )
    .replace(
      SPLIT_THOUSANDS_RE,
      (_match, ...groups: (string | undefined)[]) =>
        `<Multiplyable baseNumber="${groups
          .slice(0, 3)
          .map((group) => group ?? "")
          .join("")}" />`,
    );
}
