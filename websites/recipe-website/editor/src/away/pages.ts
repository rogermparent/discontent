import { parseYear } from "recipe-website-common/components/YearReview/shared";
import { drawsHere } from "recipe-website-common/components/LibraryPages/pages";

/*
 * The pages the editor draws by itself while it is out of reach (72a): those
 * both apps draw (`LibraryPages/pages.ts`), and the ones made from every
 * recipe, which the public site has of its own, and those made from what only
 * the owner sees. `isAwayPage` in
 * `public/sw-routes.js` is the worker's word for the same, and a test holds
 * the two to each other.
 */

export type BookPage =
  | { kind: "make" }
  | { kind: "in-season" }
  | { kind: "compare" }
  /** `/year`, which opens the year it comes to, or `/year/<year>`. */
  | { kind: "year"; year?: number }
  | { kind: "round" }
  | { kind: "party" }
  /* The owner's own (`mine.ts`). */
  | { kind: "leftovers" }
  | { kind: "made" }
  | { kind: "books" }
  | { kind: "book"; id: string };

const PAGES: Record<string, BookPage> = {
  "/make": { kind: "make" },
  "/in-season": { kind: "in-season" },
  "/compare": { kind: "compare" },
  "/year": { kind: "year" },
  "/drinks/round": { kind: "round" },
  "/drinks/party": { kind: "party" },
  "/leftovers": { kind: "leftovers" },
  "/made": { kind: "made" },
  "/books": { kind: "books" },
};

export function bookPageOf(pathname: string): BookPage | undefined {
  const path = pathname.replace(/\/$/, "");
  if (Object.hasOwn(PAGES, path)) return PAGES[path];
  const id = /^\/books\/([0-9a-z]{26})$/.exec(path)?.[1];
  if (id) return { kind: "book", id };
  const year = path.startsWith("/year/")
    ? parseYear(path.slice("/year/".length))
    : undefined;
  return year === undefined ? undefined : { kind: "year", year };
}

/** Where a plain click goes without a page load (`drawsHere`). */
export const editorDrawsHere = (
  pathname: string,
  newer: readonly string[],
): boolean => bookPageOf(pathname) !== undefined || drawsHere(pathname, newer);
