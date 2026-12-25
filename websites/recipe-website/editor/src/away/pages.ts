/*
 * 72a: the pages `/away` draws by itself while the editor is out of reach:
 * `sw-routes.js`'s `isAwayPage`, read into what to draw. The unit test holds
 * the two to each other.
 */

export type AwayPage =
  | { kind: "home" }
  | { kind: "outbox" }
  | { kind: "recipes" }
  | { kind: "plans" }
  | { kind: "features" }
  | { kind: "tags" }
  | { kind: "holidays" }
  | { kind: "drinks" }
  | { kind: "recipe"; slug: string }
  | { kind: "plan"; slug: string }
  | { kind: "tag"; slug: string }
  | { kind: "holiday"; slug: string }
  | { kind: "feature"; slug: string };

const LISTS: Record<string, AwayPage["kind"]> = {
  recipes: "recipes",
  groups: "plans",
  "featured-recipes": "features",
};
const ITEMS: Record<string, "recipe" | "plan" | "tag" | "holiday" | "feature"> =
  {
    recipe: "recipe",
    group: "plan",
    tags: "tag",
    holidays: "holiday",
    "featured-recipe": "feature",
  };

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function awayPageOf(pathname: string): AwayPage | undefined {
  if (pathname === "/") return { kind: "home" };
  const [, first, second, ...rest] = pathname.replace(/\/$/, "").split("/");
  if (rest.length > 0) return undefined;
  if (second === undefined) {
    if (
      first === "tags" ||
      first === "holidays" ||
      first === "drinks" ||
      first === "outbox"
    ) {
      return { kind: first };
    }
  }
  if (Object.hasOwn(LISTS, first)) {
    return second === undefined || /^\d+$/.test(second)
      ? ({ kind: LISTS[first] } as AwayPage)
      : undefined;
  }
  if (second && second !== "new" && Object.hasOwn(ITEMS, first)) {
    return { kind: ITEMS[first], slug: decoded(second) };
  }
  return undefined;
}

/**
 * Where a plain click on a link goes without a page load: a page drawn here,
 * except the home page (its kept copy is fuller) and the recipes whose kept
 * page is newer than the library (`newer`). Everything else loads in full,
 * and the worker answers with what it has.
 */
export function drawsHere(pathname: string, newer: readonly string[]): boolean {
  const page = awayPageOf(pathname);
  if (!page || page.kind === "home") return false;
  return page.kind !== "recipe" || !newer.includes(page.slug);
}
