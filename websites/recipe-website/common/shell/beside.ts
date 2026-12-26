/**
 * Two pages side by side (70g's first pair: a meal plan and a recipe),
 * framework-free and pure. The page in front is the window's own, as ever: the
 * address bar, Back and the tab are its. The one beside it is an address kept
 * with it (`Step.beside`, `pages.ts`), drawn by `AppShell/Beside.tsx`.
 *
 * Each side keeps its kind: with a plan in front every recipe opens beside it,
 * and with a recipe in front every plan does (`docs/side-by-side.md`).
 */

export type PairKind = "plan" | "recipe";

/** Open, with nothing picked for it yet. */
export const NOTHING_YET = "";

/** What a page is of the pair; null for every other page. */
export function pairKind(address: string): PairKind | null {
  const [, base, slug, ...rest] = address.split(/[?#]/)[0].split("/");
  if (!slug || slug === "new" || rest.some(Boolean)) return null;
  return base === "group" ? "plan" : base === "recipe" ? "recipe" : null;
}

/** An address that can be beside `front`: the pair's other half. */
export function goesBeside(front: string, address: string): boolean {
  const kind = pairKind(front);
  const other = pairKind(address);
  return kind !== null && other !== null && kind !== other;
}

/**
 * What is beside the page in front once that has moved from `from` to `to`:
 * the same, while the two are still a pair. A recipe opened in front while one
 * is beside a plan has that plan beside it, and the other way round. Any other
 * page has nothing beside it, and Back finds the two as they were.
 */
export function besideAfter(
  beside: string | undefined,
  from: string,
  to: string,
): string | undefined {
  if (beside === undefined || pairKind(to) === null) return undefined;
  if (goesBeside(to, beside)) return beside;
  return goesBeside(to, from) ? from : NOTHING_YET;
}

/** A stored one, or undefined when it is none. */
export function readBeside(value: unknown, front: string): string | undefined {
  if (typeof value !== "string" || pairKind(front) === null) return undefined;
  if (value === NOTHING_YET) return value;
  return value.startsWith("/") && goesBeside(front, value) ? value : undefined;
}
