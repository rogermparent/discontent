/*
 * The widths the export makes of each photo, as `next.config.mjs`'s `images`
 * and what `scripts/trim-images.mjs` keeps in `out/image`.
 *
 * Next's defaults ask for eleven or so files a photo, and Cloudflare Pages
 * takes 20,000 files a site: at over 1,100 recipes the defaults alone come to
 * most of that. These five cover a card (a sixth to half of the window), a
 * phone's full width at 2x and 3x, and a desktop's. The editor keeps Next's
 * defaults; these are all among them, so the two share
 * `transformed-images/`.
 */
export const deviceSizes = [640, 1200, 1920];
export const imageSizes = [256, 384];

/**
 * Every photo has the widths up to this one. A wider file is made only of a
 * photo that is wider itself: of any other it would be this one again, and a
 * file Pages counts. An address made in the browser can't know how wide a
 * photo is, so it never asks for more (`LibraryPages/photos.tsx`).
 */
export const EVERY_PHOTO_WIDTH = 1200;

/** The widths another address may ask any photo for (`/library/about`). */
export const everyPhotoWidths = [...imageSizes, ...deviceSizes].filter(
  (width) => width <= EVERY_PHOTO_WIDTH,
);
