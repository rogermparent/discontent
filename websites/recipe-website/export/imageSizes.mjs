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
