/**
 * The Suggestions builder's shared core (68s, Roger's f05): what the
 * editor's `/curator` Build it panel (66e, `askComposer.ts`) and the
 * export's no-model Suggestions (67b, `suggestPicker.ts`,
 * `export/src/suggest/`) both offer — the four kinds of dinner, how many
 * and for how many people, and a wish's words and caps. One copy, so the
 * two can't drift (67b kept a copy and a test that compared them).
 *
 * The controls they draw are `components/SuggestControls`.
 *
 * Pure, and safe in the browser.
 */

/**
 * The kinds offered for a week or whole days: phrasings 63f's
 * `readPlanKind` reads and its tests pin (`curatorPlanKinds.test.ts`). A
 * count makes a must (a quota), a weight ("lots of") a nice-to-have.
 */
export const SUGGEST_KINDS = [
  "fish twice",
  "a bean or lentil dinner",
  "a couple of meatless nights",
  "lots of greens",
] as const;

/** Each choice's bounds and starting count. */
export const COUNT_BOUNDS = {
  /* The curator's `askedCount` reads up to 10. */
  dishes: { min: 1, max: 10, start: 3 },
  /* A week's dinners. */
  week: { min: 1, max: 7, start: 5 },
  /* The curator's `NUMBER_RE` reads 1–14 days (whole days: the curator only). */
  days: { min: 1, max: 14, start: 5 },
} as const;

/** People, as My days bounds them (`MY_DAYS_PEOPLE_MAX`). */
export const PEOPLE_BOUNDS = { min: 1, max: 12 } as const;

/** A wish: its words, and whether every pick meets it (else it is weighed). */
export interface SuggestWish {
  text: string;
  must: boolean;
}

/** A wish list's cap in the builder (66b's Db6). */
export const BUILD_WISHES_MAX = 8;

/** A wish's words' cap (`wishWords`). */
export const BUILD_WISH_TEXT_MAX = 60;

/**
 * Words a wish may not carry: the ask's own punctuation and joins — but a
 * number's comma or point stays ("2,000 kcal", "1.5 cups").
 */
export const WISH_JUNK = /(?<!\d)[,.]|[,.](?!\d)|[;:!?\n]+/g;

/** A wish's words, tidy: one line, no clause breaks, ≤ 60 characters. */
export function wishWords(text: string): string {
  return text
    .replace(WISH_JUNK, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BUILD_WISH_TEXT_MAX);
}
