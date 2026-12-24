// The list as text for elsewhere: one item per line for another list app, and
// headings and bullets to share.

import { describe, expect, it } from "vitest";

import {
  DEFAULT_SHOPPING_SETTINGS,
  type ShoppingFeatures,
  type ShoppingItem,
  type ShoppingSettings,
} from "recipe-website-common/util/shoppingTypes";
import {
  buildShoppingView,
  viewForStore,
} from "recipe-website-common/util/shoppingView";
import {
  exportShoppingText,
  shoppingExportCount,
  shoppingRowLine,
} from "recipe-website-common/util/shoppingExport";

let next = 0;
function item(text: string, extra: Partial<ShoppingItem> = {}): ShoppingItem {
  next += 1;
  return { id: `01k${String(next).padStart(8, "0")}`, text, ...extra };
}

function settings(
  features: Partial<ShoppingFeatures> = {},
  rest: Partial<ShoppingSettings> = {},
): ShoppingSettings {
  return {
    ...DEFAULT_SHOPPING_SETTINGS,
    ...rest,
    features: { ...DEFAULT_SHOPPING_SETTINGS.features, ...features },
  };
}

const basket = () => [
  item("2 carrots"),
  item("1 onion"),
  item("3 eggs"),
  item("1 cup flour"),
  item("1 cup milk", { checked: true }),
];

describe("exportShoppingText", () => {
  it("gives another app one item per line and nothing else", () => {
    const view = buildShoppingView(basket(), settings());
    expect(exportShoppingText(view, { format: "lines", title: "Party" })).toBe(
      "2 carrots\n1 onion\n3 eggs\n1 cup flour",
    );
  });

  it("shares a title, aisle headings and bullets", () => {
    const view = buildShoppingView(basket(), settings());
    expect(
      exportShoppingText(view, { format: "share", title: "Shopping list" }),
    ).toBe(
      [
        "Shopping list",
        "",
        "Produce:",
        "- 2 carrots",
        "- 1 onion",
        "",
        "Dairy & eggs:",
        "- 3 eggs",
        "",
        "Pantry:",
        "- 1 cup flour",
      ].join("\n"),
    );
  });

  it("is a plain bulleted list with aisles off", () => {
    const view = buildShoppingView(basket(), settings({ aisles: false }));
    expect(exportShoppingText(view, { format: "share" })).toBe(
      "- 2 carrots\n- 1 onion\n- 3 eggs\n- 1 cup flour",
    );
  });

  it("heads each store when sharing, and only then; one store alone too", () => {
    const view = buildShoppingView(
      basket(),
      settings({ stores: true, aisles: false }),
    );
    const names = view.stores
      .filter((list) => list.count > 0)
      .map((list) => list.store!.name.toUpperCase());
    expect(names.length).toBeGreaterThan(0);
    const shared = exportShoppingText(view, { format: "share" });
    const lines = exportShoppingText(view, { format: "lines" });
    for (const name of names) {
      expect(shared).toContain(`${name}\n\n- `);
      expect(lines).not.toContain(name);
    }
    expect(lines.split("\n")).toHaveLength(4);

    const store = view.stores.find((list) => list.count > 0)!;
    const one = viewForStore(view, store.store!.id);
    expect(
      exportShoppingText(one, { format: "lines" }).split("\n"),
    ).toHaveLength(store.count);
  });

  it("leaves out what is probably on hand unless asked", () => {
    const view = buildShoppingView(
      [item("1 tsp kosher salt"), item("3 eggs")],
      settings({ onHand: true, aisles: false }),
    );
    expect(exportShoppingText(view, { format: "lines" })).toBe("3 eggs");
    expect(exportShoppingText(view, { format: "lines", onHand: true })).toBe(
      "3 eggs\n1 tsp kosher salt",
    );
    expect(exportShoppingText(view, { format: "share", onHand: true })).toBe(
      "- 3 eggs\n\nProbably at home already:\n- 1 tsp kosher salt",
    );
    expect(shoppingExportCount(view)).toBe(1);
    expect(shoppingExportCount(view, { onHand: true })).toBe(2);
  });

  it("shows what is left of a partly ticked row", () => {
    const view = buildShoppingView(
      [item("2 eggs", { checked: true }), item("3 eggs")],
      settings(),
    );
    expect(exportShoppingText(view, { format: "lines" })).toBe("3 eggs");
  });

  it("is empty when nothing is left to buy, title or not", () => {
    for (const items of [[], [item("2 eggs", { checked: true })]]) {
      const view = buildShoppingView(items, settings());
      expect(exportShoppingText(view, { format: "lines" })).toBe("");
      expect(
        exportShoppingText(view, { format: "share", title: "Shopping list" }),
      ).toBe("");
    }
  });

  it("keeps an OR: line in brackets on its item's own line", () => {
    const recipe = { recipe: "blossoms", recipeName: "Blossoms" };
    const view = buildShoppingView(
      [
        item("1/2 cup granulated sugar", { ...recipe, line: 0 }),
        item("OR: 1/4 cup green sanding sugar", { ...recipe, line: 1 }),
      ],
      settings({ aisles: false }),
    );
    expect(exportShoppingText(view, { format: "lines" })).toBe(
      "½ cup granulated sugar (or 1/4 cup green sanding sugar)",
    );
  });

  it("drops the estimate mark for an app, and keeps it for a person", () => {
    const view = buildShoppingView([item("2 cups flour")], settings());
    const row = view.stores[0].sections[0].rows[0];
    row.label = "≈ 2 cups flour";
    expect(exportShoppingText(view, { format: "lines" })).toBe("2 cups flour");
    expect(exportShoppingText(view, { format: "share" })).toContain(
      "- ≈ 2 cups flour",
    );
  });
});

describe("shoppingRowLine", () => {
  const only = (items: ShoppingItem[]) =>
    buildShoppingView(items, settings({ aisles: false })).stores[0].sections[0]
      .rows[0];

  it("is the line as written when that is the only amount there is", () => {
    expect(shoppingRowLine(only([item("sugar (1 tbsp per serving)")]))).toBe(
      "sugar (1 tbsp per serving)",
    );
  });

  it("puts unread lines in brackets after an amount that was read", () => {
    expect(
      shoppingRowLine(
        only([item("1 cup sugar"), item("sugar (1 tbsp per serving)")]),
      ),
    ).toBe("1 cup granulated sugar (sugar (1 tbsp per serving))");
  });

  it("says a line is optional, once", () => {
    expect(
      shoppingRowLine(only([item("1 cup walnuts", { optional: true })])),
    ).toBe("1 cup walnuts (optional)");
  });

  it("puts a note on the same line", () => {
    const row = only([item("2 cups flour")]);
    row.notes = ["or make\nfrom wheat"];
    expect(shoppingRowLine(row)).toBe("2 cups flour (or make from wheat)");
  });
});
