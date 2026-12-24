// A party's drinks on the shopping list: what is poured stays in liquid
// measures, whatever the scale, and says how many bottles to buy.
import { describe, expect, it } from "vitest";

import {
  mergedAmountInUnit,
  proposalForKeys,
} from "recipe-website-common/util/shoppingConsolidate";
import {
  formatAmount,
  parseAmount,
} from "recipe-website-common/util/ingredientAmount";
import {
  bottlesFor,
  liquidKind,
  pouredAmount,
} from "recipe-website-common/util/liquids";
import type {
  ShoppingLayer,
  ShoppingLayerOp,
} from "recipe-website-common/util/shoppingLayers";
import {
  amountInUnit,
  mergeIdOf,
  type ShoppingMerge,
} from "recipe-website-common/util/shoppingMerges";
import {
  DEFAULT_SHOPPING_SETTINGS,
  type ShoppingItem,
  type ShoppingSettings,
} from "recipe-website-common/util/shoppingTypes";
import {
  buildShoppingView,
  formatShoppingText,
  shoppingNameOf,
  type ShoppingCompose,
  type ShoppingRow,
} from "recipe-website-common/util/shoppingView";

/** A line as written, or with the scale it was added at. */
type Line = string | [string, string];

const itemsOf = (lines: Line[]): ShoppingItem[] =>
  lines.map((line, index) => ({
    id: `01k${String(index).padStart(8, "0")}`,
    text: typeof line === "string" ? line : line[0],
    ...(typeof line === "string" ? {} : { scale: line[1] }),
  }));

function build(
  lines: Line[] | ShoppingItem[],
  {
    settings = DEFAULT_SHOPPING_SETTINGS,
    compose,
  }: { settings?: ShoppingSettings; compose?: ShoppingCompose } = {},
): ShoppingRow[] {
  const items =
    typeof lines[0] === "object" && "id" in lines[0]
      ? (lines as ShoppingItem[])
      : itemsOf(lines as Line[]);
  const view = buildShoppingView(items, settings, [], [], [], compose);
  return [
    ...view.stores.flatMap((list) =>
      list.sections.flatMap((section) => section.rows),
    ),
    ...view.checked,
  ];
}

/** Each row with what it says under it: "48 fl oz gin (2 bottles, …)". */
const read = (...lines: Line[]) =>
  build(lines).map((row) =>
    row.notes ? `${row.label} (${row.notes.join("; ")})` : row.label,
  );

const party = (...lines: string[]) =>
  read(...lines.map((line): Line => [line, "12"]));

describe("drinks for twelve", () => {
  it("lists spirits in fluid ounces and bottles, never pounds", () => {
    expect(party("2 oz gin")).toEqual(["24 fl oz gin (1 bottle, 750 ml)"]);
    expect(party("2 oz gin", "1 oz gin", "1 oz gin")).toEqual([
      "48 fl oz gin (2 bottles, 750 ml each)",
    ]);
    expect(party("3 oz champagne")).toEqual([
      "36 fl oz champagne (2 bottles, 750 ml each)",
    ]);
    expect(party("3/4 oz sweet vermouth")).toEqual([
      "9 fl oz sweet vermouth (1 bottle, 750 ml)",
    ]);
  });

  it("lists juice, syrup, cream and mixers in fluid ounces", () => {
    expect(
      party(
        "1 1/2 oz fresh lime juice",
        "3/4 oz simple syrup",
        "2 oz heavy cream",
        "4 oz ginger beer",
      ).sort(),
    ).toEqual([
      "18 fl oz lime juice",
      "24 fl oz heavy cream",
      "48 fl oz ginger beer",
      "9 fl oz simple syrup",
    ]);
  });

  it("leaves what is weighed in pounds and ounces", () => {
    expect(read("8 oz cream cheese")).toEqual(["8 oz cream cheese"]);
    expect(
      party(
        "2 oz cream cheese",
        "2 oz dark chocolate",
        "2 oz sour cream",
        "2 oz rum raisin ice cream",
        "2 oz light corn syrup",
        "2 oz ground beef",
      ).every((line) => line.startsWith("1½ lb ")),
    ).toBe(true);
  });

  it("is the same in the copied text", () => {
    const view = buildShoppingView(
      itemsOf([["2 oz gin", "24"]]),
      DEFAULT_SHOPPING_SETTINGS,
    );
    expect(formatShoppingText(view)).toBe(
      "Other:\n48 fl oz gin\n  · 2 bottles, 750 ml each",
    );
  });
});

describe("adding up", () => {
  it("writes ounces and cups together as most of it was written", () => {
    expect(read(["2 oz gin", "12"], "1/4 cup gin")).toEqual([
      "26 fl oz gin (2 bottles, 750 ml each)",
    ]);
    expect(read("1 cup milk", "4 oz milk")).toEqual(["1½ cups milk"]);
    expect(read("2 tbsp lemon juice", "2 tbsp lemon juice")).toEqual([
      "¼ cup lemon juice",
    ]);
  });

  it("reads oz and fl oz of one liquid alike", () => {
    expect(read("2 oz gin", "2 fl oz gin")).toEqual(["4 fl oz gin"]);
    expect(read("1 cup plus 2 oz milk")).toEqual(["1¼ cups milk"]);
  });

  it("counts US and metric, and bottles already asked for, together", () => {
    expect(read("60 ml gin", ["2 oz gin", "12"])).toEqual([
      "60 ml + 24 fl oz gin (2 bottles, 750 ml each)",
    ]);
    expect(read("1 bottle prosecco", ["1 oz prosecco", "12"])).toEqual([
      "1 bottle + 12 fl oz prosecco (2 bottles in all, 750 ml each)",
    ]);
    expect(read("2 bottles prosecco")).toEqual(["2 bottles prosecco"]);
  });

  it("says what is left of a partly ticked row", () => {
    const items = itemsOf([
      ["2 oz gin", "12"],
      ["1 oz gin", "24"],
    ]);
    const [row] = build([items[0], { ...items[1], checked: true }]);
    expect(row.quantity).toBe("48 fl oz");
    expect(row.label).toBe("24 fl oz gin");
    expect(row.notes).toEqual(["1 bottle, 750 ml"]);
  });
});

describe("bottles", () => {
  const bottles = (text: string) =>
    bottlesFor(
      pouredAmount(parseAmount(text), shoppingNameOf(text).key) ?? {
        parts: [],
      },
    );

  it("rounds up, and takes a label's 25.4 oz as one", () => {
    expect(bottles("25.4 oz gin")).toBe("1 bottle, 750 ml");
    expect(bottles("750 ml gin")).toBe("1 bottle, 750 ml");
    expect(bottles("26 oz gin")).toBe("2 bottles, 750 ml each");
    expect(bottles("1.5 l gin")).toBe("2 bottles, 750 ml each");
  });

  it("says nothing for a drink or a splash", () => {
    expect(bottles("4 oz gin")).toBeUndefined();
    expect(bottles("2 tbsp bourbon")).toBeUndefined();
    expect(bottles("1 cup dry white wine")).toBe("1 bottle, 750 ml");
  });

  it("says nothing it can't be sure of", () => {
    /* A big bottle, a line that won't read, and no-alcohol gin. */
    expect(read("1 bottle (1.5 l) prosecco", "8 oz prosecco")).toEqual([
      "1 bottle (1.5 l) + 8 fl oz prosecco",
    ]);
    expect(build(["12 oz gin", "gin (1 oz per guest)"])[0].notes).toBe(
      undefined,
    );
    expect(party("2 oz non-alcoholic gin")).toEqual([
      "24 fl oz non-alcoholic gin",
    ]);
  });

  it("goes with the amounts switch", () => {
    const [row] = build(["24 oz gin"], {
      settings: {
        ...DEFAULT_SHOPPING_SETTINGS,
        features: { ...DEFAULT_SHOPPING_SETTINGS.features, quantities: false },
      },
    });
    expect(row.label).toBe("gin");
    expect(row.notes).toBeUndefined();
  });
});

describe("a person's changes to the list", () => {
  const items = itemsOf([["2 oz gin", "12"]]);
  const changed = (...ops: ShoppingLayerOp[]) => {
    const layer: ShoppingLayer = {
      id: "01l00000000",
      on: true,
      by: { kind: "person" },
      ops,
    };
    return build(items, { compose: { layers: [layer] } })[0];
  };
  const ids = items.map((item) => item.id);

  it("adds more to it in ounces", () => {
    const row = changed({ op: "amount", ids, add: "4 oz" });
    expect(row.label).toBe("28 fl oz gin");
    expect(row.notes).toEqual(["2 bottles, 750 ml each"]);
  });

  it("goes by their own amount, and keeps their note after the bottles", () => {
    const row = changed(
      { op: "amount", ids, amount: "60 oz" },
      { op: "note", ids, text: "the good one" },
    );
    expect(row.label).toBe("60 oz gin");
    expect(row.notes).toEqual(["3 bottles, 750 ml each", "the good one"]);
    expect(changed({ op: "amount", ids, amount: "1 handle" }).notes).toBe(
      undefined,
    );
  });

  it("converts to ounces and to millilitres with no weight on file", () => {
    expect(changed({ op: "amount", ids, unit: "oz" }).label).toBe(
      "24 fl oz gin",
    );
    expect(changed({ op: "amount", ids, unit: "ml" }).label).toBe("710 ml gin");
    const amount = pouredAmount(parseAmount("24 oz gin"), "gin")!;
    expect(amountInUnit(amount, "lb")).toMatchObject({
      ok: false,
      why: "density",
    });
  });

  it("merges two names in the same measures", () => {
    const two = itemsOf([
      ["2 oz gin", "12"],
      ["1 oz London dry gin", "12"],
    ]);
    const keys = ["gin", "london dry gin"];
    const proposal = proposalForKeys(two, DEFAULT_SHOPPING_SETTINGS, [], keys, {
      name: "gin",
      reason: "Both are gin",
    });
    expect(proposal?.rows.map((row) => row.amountText)).toEqual([
      "24 fl oz",
      "12 fl oz",
    ]);
    expect(proposal?.line).toBe("36 fl oz gin");
    expect(mergedAmountInUnit(two, keys, "oz")).toMatchObject({
      ok: true,
      text: "36 fl oz",
    });

    const decision = {
      id: mergeIdOf(keys),
      keys,
      status: "merged" as const,
      decidedAt: "",
    };
    const rows = (merge: ShoppingMerge) =>
      buildShoppingView(two, DEFAULT_SHOPPING_SETTINGS, [], [], [merge])
        .stores[0].sections[0].rows;
    expect(rows(decision)[0].notes).toEqual(["2 bottles, 750 ml each"]);
    /* The person's own amount for the merged row. */
    const [own] = rows({
      ...decision,
      amount: { text: "20 oz", ids: two.map((item) => item.id) },
    });
    expect(own.label.startsWith("20 oz ")).toBe(true);
    expect(own.notes).toEqual(["1 bottle, 750 ml"]);
  });
});

describe("liquidKind", () => {
  const kinds = (texts: string[]) =>
    texts.map((text) => [text, liquidKind(shoppingNameOf(text).key)]);

  it("knows what comes in a 750 ml bottle", () => {
    const texts = [
      "2 oz London dry gin (Beefeater)",
      "2 oz rye",
      "2 oz rye whiskey",
      "2 oz tequila blanco",
      "2 oz cachaça",
      "1 oz crème de cacao",
      "1 oz green Chartreuse",
      "1 oz Lillet Blanc",
      "1 oz St-Germain",
      "1 oz Bailey's Irish Cream",
      "1 oz Kahlúa",
      "1 oz Fernet-Branca",
      "1 oz orange curaçao",
      "1 oz vermouth rosso",
      "1 oz ruby port",
      "4 oz brut champagne or prosecco",
      "1 cup dry red wine",
      "1 oz Luxardo maraschino liqueur",
      "1 oz Pimm's No. 1",
    ];
    expect(kinds(texts)).toEqual(texts.map((text) => [text, "bottle"]));
  });

  it("knows what else is poured", () => {
    const texts = [
      "4 oz club soda",
      "4 oz tonic",
      "12 oz beer",
      "4 oz ginger ale",
      "1 oz juice of a lemon",
      "8 oz whole milk",
      "4 oz half and half",
      "1 oz cream",
      "32 oz chicken broth",
      "4 oz red wine vinegar",
      "1 oz rice wine",
      "1 oz honey syrup",
      "1 oz grenadine",
      "1 oz espresso",
    ];
    expect(kinds(texts)).toEqual(texts.map((text) => [text, "liquid"]));
  });

  it("leaves everything else alone", () => {
    const texts = [
      "8 oz cream cheese",
      "8 oz sour cream",
      "8 oz whipped cream",
      "8 oz ice cream",
      "8 oz milk chocolate",
      "14 oz sweetened condensed milk",
      "4 oz corn syrup",
      "4 oz honey",
      "4 oz baking soda",
      "8 oz rye flour",
      "8 oz dark rye",
      "12 oz coffee",
      "2 oz maraschino cherries",
      "2 oz ginger",
      "8 oz port salut cheese",
      "8 oz watermelon",
      "8 oz gingersnaps",
      "4 oz wine jelly",
      "1 lb beer brats",
      "5 oz tuna in water",
      "8 oz whole milk mozzarella",
    ];
    expect(kinds(texts)).toEqual(texts.map((text) => [text, undefined]));
  });

  it("changes no amount it has no reason to", () => {
    const flour = parseAmount("8 oz flour");
    expect(pouredAmount(flour, "all purpose flour")).toBe(flour);
    const cups = parseAmount("2 cups milk");
    expect(pouredAmount(cups, "milk")).toBe(cups);
    expect(pouredAmount(null, "gin")).toBeNull();
    expect(formatAmount(parseAmount("16 oz gin")!)).toBe("1 lb");
  });
});
