import { describe, expect, it } from "vitest";
import {
  isPageList,
  mergeBookLines,
  parseIndexText,
  tidyPages,
  type BookLine,
  type CookBook,
} from "../websites/recipe-website/common/util/bookIndex";
import {
  oneOf,
  pagesText,
  searchBooks,
} from "../websites/recipe-website/common/util/bookSearch";

/* Every index here is made up: no real book's. */

/** "Beans > black, soup @ 112", "?" first when it should be looked at. */
function shown(text: string): string[] {
  return parseIndexText(text).lines.map(
    ({ under, text: own, pages, check }) =>
      `${check ? "? " : ""}${under ? `${under} > ` : ""}${own} @ ${pages}`,
  );
}

describe("reading an index page", () => {
  it("reads entries, sub-entries, page lists and ranges", () => {
    expect(
      shown(`INDEX

B
Beans
  black, soup, 112
  white, stew, 98, 101
Braised short ribs, 214
Buns, 12–14
  cinnamon, 13
    iced, 14
Burnt sugar cake, 300-302`),
    ).toEqual([
      "Beans > black, soup @ 112",
      "Beans > white, stew @ 98, 101",
      "Braised short ribs @ 214",
      "Buns @ 12–14",
      "Buns > cinnamon @ 13",
      "Buns, cinnamon > iced @ 14",
      "Burnt sugar cake @ 300–302",
    ]);
  });

  it("nests by lower case when the indents are lost", () => {
    expect(
      shown("Beans\nblack, soup, 112\nwhite, stew, 98\nBeef stew, 60"),
    ).toEqual([
      "Beans > black, soup @ 112",
      "Beans > white, stew @ 98",
      "Beef stew @ 60",
    ]);
    /* Capitals throughout say nothing about what is under what. */
    expect(shown("Beans\nBlack Bean Soup, 112\nBeef Stew, 60")).toEqual([
      "Black Bean Soup @ 112",
      "Beef Stew @ 60",
    ]);
  });

  it("drops cross-references, letters and page numbers of the page itself", () => {
    expect(
      shown(`Aubergine. See Eggplant
Beans. See also Chickpeas
  black, 112
Chicken, 40, 52. See also Turkey
See also Stocks
C
345`),
    ).toEqual(["Beans > black @ 112", "Chicken @ 40, 52"]);
  });

  it("reads dot leaders, plain spaces and run-on sub-entries", () => {
    expect(shown("Lemon tart ........ 301\nLime pie . . . . 302")).toEqual([
      "Lemon tart @ 301",
      "Lime pie @ 302",
    ]);
    expect(shown("Lemon tart 301\nLime pie 302, 304")).toEqual([
      "Lemon tart @ 301",
      "Lime pie @ 302, 304",
    ]);
    expect(shown("Beans: black, soup, 112; white, 98; 101")).toEqual([
      "Beans > black, soup @ 112",
      "Beans > white @ 98, 101",
    ]);
    expect(shown("Apples, 12, 45; cake, 90")).toEqual([
      "Apples @ 12, 45",
      "Apples > cake @ 90",
    ]);
  });

  it("joins an entry printed over two lines", () => {
    expect(
      shown(`Short ribs, braised,
  214
Pork shoulder with
  apples and sage, 180
Pancakes, butter-
  milk, 22
Potato gratin
88
Chicken, roast, 45,
  46`),
    ).toEqual([
      "Short ribs, braised @ 214",
      "Pork shoulder with apples and sage @ 180",
      "Pancakes, buttermilk @ 22",
      "Potato gratin @ 88",
      "Chicken, roast @ 45, 46",
    ]);
  });

  it("takes a sub-entry that starts with a joining word for one", () => {
    expect(shown("Almonds\n  and orange cake, 210\n  toasted, 88")).toEqual([
      "Almonds > and orange cake @ 210",
      "Almonds > toasted @ 88",
    ]);
  });

  it("keeps numbers that belong to the name", () => {
    expect(
      shown("7-Up cake, 90\nEggs, 2 ways, 45\nChicken 65, 140\nPound cake, 9"),
    ).toEqual([
      "7-Up cake @ 90",
      "Eggs, 2 ways @ 45",
      "Chicken 65 @ 140",
      "Pound cake @ 9",
    ]);
  });

  it("marks what may be misread", () => {
    expect(
      shown("Roast d[?]ck, 77\nRice, 12\nRolls, 14\nRye bread 15"),
    ).toEqual([
      "? Roast d[?]ck @ 77",
      "Rice @ 12",
      "Rolls @ 14",
      "? Rye bread @ 15",
    ]);
  });

  it("keeps nothing of a recipe", () => {
    const recipe = parseIndexText(`Tomato soup
Serves 4
2 tablespoons olive oil
1 onion, chopped
800 g tinned tomatoes
Warm the oil in a pan and soften the onion for ten minutes.
Add the tomatoes and simmer, stirring now and then.
Heat the oven to 350
214`);
    expect(recipe.isIndex).toBe(false);
    expect(parseIndexText("").isIndex).toBe(false);
    /* A year is no page. */
    expect(parseIndexText("Copyright 2009").lines).toEqual([]);
  });

  it("takes a repeated line once", () => {
    expect(shown("Beans, 12\nBeans, 12\nBéans,  12")).toEqual(["Beans @ 12"]);
  });

  it("knows a page list", () => {
    expect(tidyPages(" 98,101 , 300 - 302.")).toBe("98, 101, 300–302");
    expect(tidyPages("pp. 12-14")).toBe("12–14");
    for (const good of ["214", "98, 101", "301–3", "12n"]) {
      expect(isPageList(good), good).toBe(true);
    }
    for (const bad of ["", "two", "0", "2009", "12; x"]) {
      expect(isPageList(bad), bad).toBe(false);
    }
  });
});

describe("adding lines to a book", () => {
  const line = (text: string, pages: string, under?: string): BookLine => ({
    text,
    pages,
    ...(under ? { under } : {}),
  });

  it("adds only new ones, in the book's order", () => {
    const { lines, added } = mergeBookLines(
      [line("Beef stew", "60"), line("black", "112", "Beans")],
      [line("BLACK", "112", "beans"), line("Beans", "10"), line("Apples", "2")],
    );
    expect(added).toBe(2);
    expect(lines.map(({ text }) => text)).toEqual([
      "Apples",
      "Beans",
      "black",
      "Beef stew",
    ]);
  });
});

describe("searching the shelf", () => {
  const books: CookBook[] = [
    {
      id: "a",
      title: "The Made-up Kitchen",
      author: "A. Nobody",
      lines: [
        { text: "braised, with stout", under: "Short ribs", pages: "214" },
        { text: "Short ribs, braised", pages: "216" },
        { text: "Peach pie", pages: "300" },
        { text: "Pea soup", pages: "20" },
        { text: "Crème brûlée", pages: "310, 312" },
      ],
    },
    {
      id: "b",
      title: "Another Invented Book",
      lines: [
        { text: "Pie, cherry", pages: "9" },
        { text: "Braised rib of beef", pages: "77" },
      ],
    },
  ];
  const found = (query: string) =>
    searchBooks(books, query).hits.map(
      ({ book, line }) => `${book.id}${line.pages}`,
    );

  it("finds a dish in any word order, the dish itself first", () => {
    expect(found("braised short ribs")).toEqual(["a216", "a214"]);
    expect(found("ribs, braised")).toEqual(["a216", "b77", "a214"]);
  });

  it("reads one and many alike, and accents", () => {
    expect(found("cherry pies")).toEqual(["b9"]);
    expect(found("creme brulee")).toEqual(["a310, 312"]);
    /* "peas" is not a peach. */
    expect(found("peas")).toEqual(["a20"]);
    expect(
      ["cherries", "tomatoes", "ribs", "asparagus", "swiss"].map(oneOf),
    ).toEqual(["cherry", "tomato", "rib", "asparagus", "swiss"]);
  });

  it("leaves small words out, and answers nothing with nothing", () => {
    expect(found("short ribs with the stout")).toEqual(["a214"]);
    expect(found("  ")).toEqual([]);
    expect(found("lasagne")).toEqual([]);
    expect(searchBooks(books, "pie", 1)).toMatchObject({
      hits: [{ line: { text: "Peach pie" } }],
      total: 2,
    });
  });

  it("says the pages as a person would", () => {
    expect([
      pagesText("214"),
      pagesText("98, 101"),
      pagesText("301–3"),
    ]).toEqual(["page 214", "pages 98, 101", "pages 301–3"]);
  });
});
