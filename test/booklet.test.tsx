import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  bookletSize,
  buildBooklet,
  type BookletReads,
  type BookletSize,
} from "recipe-website-common/util/booklet";
import { BookletPages } from "recipe-website-common/components/Booklet";
import type { Group, Recipe } from "recipe-website-common/controller/types";

const n = (value: string) => `<Multiplyable baseNumber="${value}" />`;
const lines = (...texts: string[]) =>
  texts.map((ingredient) => ({ ingredient }));

const RECIPES: Record<string, Recipe> = {
  pie: {
    name: "Apple Pie",
    date: 0,
    description: "Imported from https://example.com\n\nA **tall** one.",
    image: "pie.jpg",
    prepTime: 20,
    cookTime: 60,
    recipeYield: `${n("8")} servings`,
    ingredients: [
      { ingredient: "For the filling:", type: "heading" },
      { ingredient: `${n("1 1/2")} lb apples` },
      { ingredient: `${n("1")} [pie crust](/recipe/crust)` },
    ],
    instructions: [
      { text: "Slice the apples." },
      {
        name: "Bake",
        instructions: [{ text: `Dot with ${n("2")} tbsp butter and bake.` }],
      },
    ],
    notes: ["Keeps two days.\n\nReheat gently."],
    source: { url: "https://www.example.com/pie", name: "Example" },
  },
  crust: {
    name: "Pie Crust",
    date: 0,
    ingredients: lines(`${n("2")} cups flour`, "[butter](/recipe/gone)"),
    instructions: [{ text: "Mix." }],
  },
  linzer: {
    name: "Linzer Cookies",
    date: 0,
    ingredients: lines(`${n("1")} cup almonds or pistachios`),
    instructions: [{ text: "Grind them." }],
  },
  loaf: {
    name: "One Dough",
    date: 0,
    recipeYield: "1 loaf",
    ingredients: lines("flour"),
    instructions: [
      { text: "Knead." },
      {
        name: "Loaf",
        choice: "Then make",
        instructions: [{ text: "Bake it whole." }],
      },
      {
        name: "Bagels",
        choice: "Then make",
        recipeYield: "8 bagels",
        cookTime: 20,
        instructions: [{ text: "Boil, then bake." }],
      },
    ],
  },
  negroni: {
    name: "Negroni",
    date: 0,
    drink: {
      method: "stir",
      glass: "rocks",
      ice: "big cube",
      garnish: "orange",
    },
    ingredients: lines(`${n("1")} oz gin`),
  },
  daiquiri: { name: "Daiquiri", date: 0, tags: ["drink"] },
};

const GROUPS: Record<string, Group> = {
  party: { name: "Party", date: 0, kind: "collection", items: [] },
  drinks: {
    name: "Drinks",
    date: 0,
    kind: "collection",
    items: [
      { recipe: "negroni", scale: "4" },
      { recipe: "daiquiri" },
      { recipe: "negroni" },
    ],
  },
};

const reads: BookletReads = {
  group: async (slug) => GROUPS[slug] ?? null,
  recipe: async (slug) => RECIPES[slug] ?? null,
};

function book(items: Group["items"], size?: BookletSize, rest = {}) {
  const group = { ...GROUPS.party, items, ...rest };
  return buildBooklet(
    group,
    "party",
    {
      ...reads,
      group: async (slug) => (slug === "party" ? group : reads.group(slug)),
    },
    size,
  );
}

describe("the booklet", () => {
  it("reads a dish as plain words at the plan's amounts", async () => {
    const { recipes } = await book([
      { recipe: "pie", label: "Dessert", scale: "2" },
    ]);
    expect(recipes[0]).toEqual({
      number: 1,
      slug: "pie",
      name: "Apple Pie",
      label: "Dessert",
      about: "A tall one.",
      image: "pie.jpg",
      drink: false,
      facts: [
        "Makes 16 servings",
        "Prep 20 min",
        "Cook 1 hr",
        "Total 1 hr 20 min",
      ],
      scaled: "Amounts are for 2× the recipe.",
      ingredients: [
        { text: "For the filling", heading: true },
        { text: "3 lb apples" },
        { text: "2 pie crust" },
      ],
      steps: [
        { text: "Slice the apples.", number: 1 },
        { text: "Bake" },
        { text: "Dot with 4 tbsp butter and bake.", number: 2 },
      ],
      notes: ["Keeps two days.\nReheat gently."],
      source: "Example",
    });
  });

  it("brings the recipes a line links to, once, and says what is gone", async () => {
    const { recipes, missing } = await book([
      { recipe: "pie" },
      { recipe: "nowhere" },
      { group: "no-plan" },
    ]);
    expect(
      recipes.map(({ number, name, label }) => [number, name, label]),
    ).toEqual([
      [1, "Apple Pie", undefined],
      [2, "Pie Crust", "For Apple Pie"],
    ]);
    expect(missing).toEqual(["no-plan", "nowhere", "gone"]);
    /* On the plan already: in its own place, not again at the end. */
    const both = await book([{ recipe: "crust" }, { recipe: "pie" }]);
    expect(both.recipes.map(({ name }) => name)).toEqual([
      "Pie Crust",
      "Apple Pie",
    ]);
  });

  it("says the same dish once, and two ways of it twice", async () => {
    const { recipes } = await book([
      { recipe: "linzer", label: "Mon" },
      {
        recipe: "linzer",
        variation: { picks: { "almonds-or-pistachios": "pistachios" } },
      },
      { recipe: "linzer", label: "Thu" },
    ]);
    expect(
      recipes.map(({ label, variation, ingredients }) => [
        label,
        variation,
        ingredients[0].text,
      ]),
    ).toEqual([
      ["Mon and Thu", undefined, "1 cup almonds or pistachios"],
      [undefined, "pistachios", "1 cup pistachios"],
    ]);
  });

  it("keeps to the option the plan picked", async () => {
    const { recipes } = await book([
      { recipe: "loaf", variation: { picks: { "then-make": "bagels" } } },
      { recipe: "loaf" },
    ]);
    expect(recipes[0].facts).toEqual(["Makes 8 bagels", "Cook 20 min"]);
    expect(recipes[0].steps.map(({ text }) => text)).toEqual([
      "Knead.",
      "Bagels",
      "Boil, then bake.",
    ]);
    expect(recipes[1].steps.at(-1)).toEqual({
      text: "Bake it whole.",
      number: 2,
    });
  });

  it("leaves leftovers out", async () => {
    const { recipes } = await book([
      { recipe: "pie", day: 1, cook: "c1" },
      { recipe: "pie", day: 2, from: "c1" },
    ]);
    expect(recipes.filter(({ slug }) => slug === "pie")).toHaveLength(1);
  });

  it("puts two drinks on a sheet, a dish on its own, a card on each", async () => {
    const items: Group["items"] = [
      { recipe: "linzer" },
      { group: "drinks" },
      { recipe: "loaf" },
    ];
    const letter = await book(items);
    expect(letter.recipes[1].facts).toEqual([
      "Makes 4 drinks",
      "Stirred",
      "rocks",
      "Ice: big cube",
      "Garnish: orange",
    ]);
    expect(letter.recipes[1].ingredients).toEqual([{ text: "4 oz gin" }]);
    /* It counts drinks, so it says no "4×" besides. */
    expect(letter.recipes[1].scaled).toBeUndefined();
    expect(letter.sheets).toEqual([[0], [1, 2], [3], [4]]);
    expect((await book(items, "card")).sheets).toHaveLength(5);
  });

  it("takes any size it doesn't know for a letter", () => {
    expect([undefined, "a4", "half"].map(bookletSize)).toEqual([
      "letter",
      "letter",
      "half",
    ]);
  });
});

describe("its pages", () => {
  const show = async (items: Group["items"], size: BookletSize = "letter") =>
    render(
      <BookletPages
        booklet={await book(items, size, { description: "For Mom." })}
        size={size}
        href="/group/party"
        photo={({ image, name }) => image && <span>{`photo of ${name}`}</span>}
      />,
    );

  it("are a cover, the contents by number, then the recipes", async () => {
    const { container } = await show([{ recipe: "pie", label: "Dessert" }]);
    expect(container.querySelectorAll(".booklet-sheet")).toHaveLength(4);
    expect(container.querySelector("style")?.textContent).toContain(
      "size: 8.5in 11in",
    );
    expect(screen.getByText("For Mom.")).toBeInTheDocument();
    const contents = within(
      container.querySelector<HTMLElement>(".booklet-contents")!,
    ).getAllByRole("listitem");
    expect(contents.map((item) => item.textContent)).toEqual([
      "1Apple Pie · Dessert",
      "2Pie Crust · For Apple Pie",
    ]);
    expect(screen.getByText("photo of Apple Pie")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("gone");
  });

  it("are the cards alone, for cards", async () => {
    const { container } = await show([{ recipe: "pie" }], "card");
    expect(container.querySelectorAll(".booklet-sheet")).toHaveLength(2);
    expect(container.querySelector("style")?.textContent).toContain(
      "size: 4in 6in",
    );
    expect(screen.getByRole("link", { name: "4×6 card" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.queryByText("photo of Apple Pie")).toBeNull();
  });

  it("print from the button", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    await show([{ recipe: "linzer" }]);
    screen.getByRole("button", { name: "Print or save as PDF" }).click();
    expect(print).toHaveBeenCalledOnce();
  });

  it("say so when there is nothing to print", async () => {
    await show([]);
    expect(screen.getByText(/no recipe on it/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByTestId("booklet")).toBeNull();
  });
});
