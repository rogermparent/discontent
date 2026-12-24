// What a list says to buy, line to finished row: dozens, and packages with a
// size (or a can's form) on them.
import { describe, expect, it } from "vitest";

import {
  DEFAULT_SHOPPING_SETTINGS,
  type ShoppingItem,
} from "recipe-website-common/util/shoppingTypes";
import {
  buildShoppingView,
  formatShoppingText,
  type ShoppingRow,
} from "recipe-website-common/util/shoppingView";

function build(lines: (string | [string, string])[]): ShoppingRow[] {
  const items: ShoppingItem[] = lines.map((line, index) => ({
    id: `01j${String(index).padStart(8, "0")}`,
    text: typeof line === "string" ? line : line[0],
    ...(typeof line === "string" ? {} : { scale: line[1] }),
  }));
  const view = buildShoppingView(
    items,
    DEFAULT_SHOPPING_SETTINGS,
    [],
    undefined,
  );
  return view.stores.flatMap((list) =>
    list.sections.flatMap((section) => section.rows),
  );
}
const labels = (lines: (string | [string, string])[]) =>
  build(lines).map((row) => row.label);

describe("a dozen", () => {
  it("is twelve of them, and adds to a plain count", () => {
    expect(labels(["1 dozen eggs"])).toEqual(["12 eggs"]);
    expect(labels(["1 dozen eggs", "3 large eggs"])).toEqual(["15 eggs"]);
    expect(labels(["2 dozen oysters"])).toEqual(["24 oysters"]);
    expect(labels(["half dozen eggs"])).toEqual(["6 eggs"]);
    expect(labels(["1/2 dozen eggs"])).toEqual(["6 eggs"]);
    expect(labels(["eggs, 1 dozen"])).toEqual(["12 eggs"]);
  });
});

describe("cans and packages", () => {
  it("keep their size, and a can's form", () => {
    expect(labels(["1 (28 oz) can crushed tomatoes"])).toEqual([
      "1 can (28 oz) crushed tomatoes",
    ]);
    expect(labels(["1 (15 ounce) can black beans"])).toEqual([
      "1 can (15 oz) black beans",
    ]);
    expect(labels(["1 can black beans"])).toEqual(["1 can black beans"]);
  });

  it("add only to the same thing to buy, still one row to tick", () => {
    const rows = build([
      "1 (28 oz) can crushed tomatoes",
      "1 (14.5 oz) can diced tomatoes",
      "1 (28-ounce) can whole peeled tomatoes",
      ["1 (28 oz) can crushed tomatoes", "2"],
    ]);
    expect(rows.map((row) => row.label)).toEqual([
      "3 cans (28 oz) crushed + 1 can (14.5 oz) diced + 1 can (28 oz) whole tomatoes",
    ]);
    /* The name a merge, a tick and a saved rule go by is what it was. */
    expect(rows[0].nameKey).toBe("canned tomato");
    expect(rows[0].ids).toHaveLength(4);
    expect(
      labels([
        "1 (16 oz) package cream cheese",
        "1 (3 oz) package cream cheese",
      ]),
    ).toEqual(["1 package (16 oz) + 1 package (3 oz) cream cheese"]);
  });

  it("take labels a hair apart as one can, and buy the larger", () => {
    expect(
      labels(["1 (15 oz) can black beans", "2 (15.5 oz) cans black beans"]),
    ).toEqual(["3 cans (15.5 oz) black beans"]);
    expect(
      labels(["1 (400g) can black beans", "1 (15 oz) can black beans"]),
    ).toEqual(["2 cans (15 oz) black beans"]);
  });

  it("copy the size out with the list", () => {
    const view = buildShoppingView(
      [{ id: "01j1", text: "1 (28 oz) can crushed tomatoes" }],
      DEFAULT_SHOPPING_SETTINGS,
      [],
      undefined,
    );
    expect(formatShoppingText(view)).toContain(
      "1 can (28 oz) crushed tomatoes",
    );
  });
});
