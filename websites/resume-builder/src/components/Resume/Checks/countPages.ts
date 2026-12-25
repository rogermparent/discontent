/** US Letter with half-inch margins, in CSS pixels: `@page` in globals.css. */
export const PAGE_WIDTH = 7.5 * 96;
export const PAGE_HEIGHT = 10 * 96;

/** A stretch of the resume the printer keeps on one page. */
export interface KeptBlock {
  top: number;
  bottom: number;
}

/**
 * How many pages the resume prints on. `height` and the blocks are measured
 * with nothing between pages; a block that would cross into the next page
 * moves there whole, and everything after it moves as far. One longer than a
 * page starts on a fresh page and runs on.
 */
export function countPages(
  height: number,
  blocks: KeptBlock[],
  pageHeight = PAGE_HEIGHT,
): number {
  let moved = 0;
  for (const { top, bottom } of blocks) {
    const start = top + moved;
    const pageEnd = (Math.floor(start / pageHeight) + 1) * pageHeight;
    const atPageTop = start % pageHeight === 0;
    if (bottom + moved > pageEnd && !atPageTop) moved += pageEnd - start;
  }
  return Math.max(1, Math.ceil((height + moved) / pageHeight));
}
