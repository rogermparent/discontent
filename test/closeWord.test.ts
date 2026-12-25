import { describe, expect, it } from "vitest";
import {
  bookWords,
  closestWord,
  editsBetween,
} from "../websites/recipe-website/common/util/closeWord";
import { correctQuery } from "../websites/recipe-website/common/components/SearchForm/correction";
import { rewriteFreeText } from "../websites/recipe-website/common/components/SearchForm/queryLanguage";

/* A search that finds nothing tries the book's closest word. */

const words = (...list: string[]) =>
  new Map(list.map((word) => [word, 1] as const));

const BOOK = words(
  ..."gnocchi chicken broccoli zucchini cinnamon worcestershire parmesan mozzarella jalapeno avocado salad tacos cheese lemon garlic bread steak sage quinoa potato tomato basil custard macaroni strawberry turmeric fresno blended".split(
    " ",
  ),
);

describe("editsBetween", () => {
  it("counts a swap of neighbours as one, and stops at the limit", () => {
    expect(editsBetween("gnocchi", "gnocchi", 2)).toBe(0);
    expect(editsBetween("gnochi", "gnocchi", 2)).toBe(1);
    expect(editsBetween("chikcen", "chicken", 2)).toBe(1);
    expect(editsBetween("cinammon", "cinnamon", 2)).toBe(2);
    expect(editsBetween("walrus", "gnocchi", 2)).toBe(3);
    expect(editsBetween("a", "abcdef", 2)).toBe(3);
  });
});

describe("closestWord", () => {
  it.each([
    ["gnochi", "gnocchi"],
    ["ngocchi", "gnocchi"],
    ["chiken", "chicken"],
    ["brocoli", "broccoli"],
    ["zuchini", "zucchini"],
    ["cinammon", "cinnamon"],
    ["worchestershire", "worcestershire"],
    ["parmesean", "parmesan"],
    ["mozarela", "mozzarella"],
    ["jalepeno", "jalapeno"],
    ["avacado", "avocado"],
    ["strawbery", "strawberry"],
    ["tumeric", "turmeric"],
    ["lemons", "lemon"],
    ["parmasann", "parmesan"],
  ])("%s is %s", (typed, meant) => {
    expect(closestWord(typed, BOOK)).toBe(meant);
  });

  it("reads a swap in a short word, and no more", () => {
    expect(closestWord("salda", BOOK)).toBe("salad");
    expect(closestWord("tacso", BOOK)).toBe("tacos");
    expect(closestWord("chese", BOOK)).toBe("cheese");
    expect(closestWord("lemmon", BOOK)).toBe("lemon");
    expect(closestWord("garlc", BOOK)).toBe("garlic");
    /* Foods of their own, one letter from another. */
    expect(closestWord("sake", BOOK)).toBeUndefined();
    expect(closestWord("break", BOOK)).toBeUndefined();
    expect(closestWord("tac", BOOK)).toBeUndefined();
  });

  it("leaves another word alone", () => {
    for (const other of ["quince", "mustard", "fresco", "walrus", "papaya"]) {
      expect(closestWord(other, BOOK), other).toBeUndefined();
    }
  });

  it("takes the nearest, then the one that finds more recipes", () => {
    const book = new Map([
      ["tomato", 1],
      ["tomatoes", 9],
      ["marmalade", 1],
      ["marinade", 3],
    ]);
    expect(closestWord("tomatos", book)).toBe("tomato");
    expect(closestWord("marinadde", book)).toBe("marinade");
    const even = new Map([
      ["cranberry", 1],
      ["cranberrys", 1],
      ["cranbarry", 5],
    ]);
    expect(closestWord("cranbbrry", even)).toBe("cranbarry");
  });
});

describe("bookWords", () => {
  it("reads names, tags and ingredients, folded, once a recipe", () => {
    const counts = bookWords([
      {
        name: "Crème Brûlée",
        tags: ["french-desserts"],
        ingredients: ["2 cups cream", "1/2 cup cream cheese"],
      },
      { name: "Cream Puffs" },
    ]);
    expect(counts.get("creme")).toBe(1);
    expect(counts.get("cream")).toBe(2);
    expect(counts.get("desserts")).toBe(1);
    expect(counts.has("2")).toBe(false);
  });
});

describe("rewriteFreeText", () => {
  it("changes free text alone, where it stands", () => {
    const up = (word: string) => word.toUpperCase();
    expect(rewriteFreeText("a tag:b -c d", up)).toBe("A tag:b -c D");
    expect(rewriteFreeText('"a b" (tag:c OR d)', up)).toBe(
      '"A B" (tag:c OR D)',
    );
    expect(
      rewriteFreeText("a b tag:c", (w) => (w === "a" ? undefined : w)),
    ).toBe("b tag:c");
  });
});

describe("correctQuery", () => {
  it("keeps the filters, and leaves out a word close to nothing", () => {
    expect(correctQuery("gnochi", BOOK)).toEqual({
      query: "gnocchi",
      text: "gnocchi",
    });
    expect(correctQuery("Gnochi zzzz tag:dinner time:<30", BOOK)).toEqual({
      query: "gnocchi tag:dinner time:<30",
      text: "gnocchi",
    });
    expect(correctQuery('"chiken brocoli"', BOOK)?.text).toBe(
      "chicken broccoli",
    );
    expect(correctQuery("jalepeño’s", BOOK)?.text).toBe("jalapeno’s");
  });

  it("is nothing when no word is close, or only a filter has the typo", () => {
    expect(correctQuery("quince", BOOK)).toBeUndefined();
    expect(correctQuery("tag:gnochi -chiken", BOOK)).toBeUndefined();
    expect(correctQuery("", BOOK)).toBeUndefined();
  });
});
