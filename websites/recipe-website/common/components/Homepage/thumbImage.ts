/*
 * Apart from `RecipeThumb`, whose photo is made on the server: a page drawn in
 * the browser (`/away`) asks for the same size.
 */

/**
 * The one image size the homepage's small squares use (42f): the season
 * strip (72 px), New this week (56 px), the plan and featured rows (40–44
 * px). One size, so the export transforms each photo once for all of them.
 *
 * No `sizes` (48e review): with one, Next lists every configured width in
 * the `srcset` (15 of them, ~2 KB an image, a transform each); without, it
 * is `1x` / `2x` — two — which is all a fixed square needs, and the
 * homepage now hands down a picture for every candidate the day may pick.
 */
export const THUMB_IMAGE = {
  width: 160,
  height: 160,
} as const;

/**
 * The larger square of 48e's course cards and the warm drink (about 190 px
 * on a laptop, 56–88 px on a phone), `1x` / `2x` as `THUMB_IMAGE` is.
 */
export const CARD_IMAGE = {
  width: 384,
  height: 384,
} as const;
