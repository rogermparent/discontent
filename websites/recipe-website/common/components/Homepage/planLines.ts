/** Pictures in a plan's strip: a "Then" card, a dated plan's. */
export const STRIP_LINES = 6;
/** Recipes Next up shows of its plan: two rows of six on a computer. */
export const LEAD_LINES = 12;
/** Of those, how many a phone shows before "Show … more"... */
export const LEAD_LINES_PHONE = 6;
/** ...unless the rest are this few: a button that hides a row or two is no gain. */
export const LEAD_LINES_SLACK = 2;

/**
 * A plan's lines, each recipe once: a whole-day plan has a row for its
 * leftovers too, and a plan can cook one recipe as two batches.
 */
export function distinctLines<T extends { href: string }>(
  lines: readonly T[],
): T[] {
  const seen = new Set<string>();
  return lines.filter(({ href }) => {
    const [path] = href.split("?");
    if (seen.has(path)) return false;
    seen.add(path);
    return true;
  });
}
