import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChoicesProvider } from "recipe-website-common/components/View/Choices";
import { FocusViewButton } from "recipe-website-common/components/View/FocusView";
import { Ingredients } from "recipe-website-common/components/View/Ingredients";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import { LineExtrasProvider } from "recipe-website-common/components/View/Swaps";
import { TimersProvider } from "recipe-website-common/components/View/Timers";
import { UnitProvider } from "recipe-website-common/components/View/Units";
import type {
  Ingredient,
  InstructionEntry,
  Recipe,
} from "recipe-website-common/controller/types";
import { appState } from "recipe-website-common/state/appState";
import {
  byPrepGroup,
  showGrams,
  swapsToday,
} from "recipe-website-common/state/kinds";
import {
  bowlRows,
  bowlUnit,
  weightText,
  type BowlLine,
  type LineWeight,
} from "recipe-website-common/util/bowlWeight";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import {
  bowlWeights,
  lineWeight,
} from "recipe-website-common/util/lineWeights";
import { readAnyOrLine } from "recipe-website-common/util/orLines";
import { readVariations } from "recipe-website-common/util/readChoices";
import { stepPrep, stepUses } from "recipe-website-common/util/stepIngredients";
import { viewGrams } from "recipe-website-common/util/suggestGrams";
import { swapsForLines } from "recipe-website-common/util/swaps";

/* A prep group's running weight (docs/prep-groups.md, "The running weight"). */

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/recipe/muffins",
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

const m = (n: string) => `<Multiplyable baseNumber="${n}" />`;
const TABLE = gramsTableOf([]);
const weigh = (line: string) => lineWeight(line, TABLE);

describe("what a line weighs", () => {
  it("is what the recipe gives, every part of it", () => {
    expect(weigh(`${m("2")} cups (${m("240")}g) flour`)).toEqual({
      name: "flour",
      grams: 240,
      from: "grams",
    });
    expect(weigh(`${m("8")} oz cream cheese, softened`)).toMatchObject({
      grams: 226.8,
      from: "ounces",
    });
    const more = `${m("1")} cup (${m("200")}g) plus ${m("2")} tablespoons`;
    expect(weigh(`${more} (${m("25")}g) sugar`).grams).toBe(225);
    expect(weigh(`${more} for the pan`).grams).toBe(200);
    /* Two spoons of it weigh something nobody said. */
    expect(weigh(`${more} sugar`).grams).toBeUndefined();
  });

  it("is Show grams' estimate where the recipe gives none, and says so", () => {
    const line = `${m("2")} teaspoons baking powder`;
    expect(weigh(line)).toEqual({
      name: "baking powder",
      grams: viewGrams([{ ingredient: line }], TABLE)[0],
      about: true,
      spoon: true,
    });
    /* Poured, though it says ounces. */
    expect(weigh(`${m("8")} ounces whole milk`)).toMatchObject({ about: true });
    expect(weigh(`${m("8")} ounces whole milk`).from).toBeUndefined();
  });

  it("is only about right for a range, a guess and a can", () => {
    for (const line of [
      `${m("200")}-${m("250")} g dark chocolate`,
      `about ${m("300")} g potatoes`,
      `${m("1")} (15-ounce) can pumpkin puree`,
    ]) {
      expect(weigh(line), line).toMatchObject({ about: true });
      expect(weigh(line).grams, line).toBeGreaterThan(0);
    }
  });

  it.each([
    ["Pinch of salt", "salt"],
    ["Salt, to taste", "salt"],
    [`${m("2")} large eggs`, "eggs"],
    [`${m("3")} cloves garlic, minced`, "garlic"],
    [`${m("1")} (15-ounce) can black beans, drained`, "black beans"],
  ])("is unknown, never nothing: %s", (line, name) => {
    expect(weigh(line)).toMatchObject({ name });
    expect(weigh(line)).not.toHaveProperty("grams");
  });

  it("follows the side picked of an X or Y line", () => {
    const line = `${m("1")} cup (${m("227")}g) butter or lard`;
    const both = `${m("1")} cup (${m("227")}g)`;
    const weights = bowlWeights(
      [{ ingredient: "Dough", type: "heading" }, { ingredient: line }],
      [{ lines: [{ line: 1, texts: [`${both} butter`, `${both} lard`] }] }],
      TABLE,
    );
    expect(Object.keys(weights)).toHaveLength(3);
    expect(weights[line]).toMatchObject({ grams: 227, about: true });
    expect(weights[`${both} lard`]).toEqual({
      name: "lard",
      grams: 227,
      from: "grams",
    });
  });
});

const line = (weight?: LineWeight, rest: Partial<BowlLine> = {}): BowlLine => ({
  weight,
  ...rest,
});
const flour = line({ name: "flour", grams: 240, from: "grams" });
const powder = line({
  name: "baking powder",
  grams: 8,
  about: true,
  spoon: true,
});
const eggs = line({ name: "eggs" });
const sugar = line({ name: "sugar", grams: 100, from: "grams" });
const at = (each: BowlLine, ticked: number) => ({ ...each, ticked });
const reads = (lines: BowlLine[], scale = 1) =>
  bowlRows(lines, { scale, unit: "g" }).map((row) => row.reads);

describe("the running weight", () => {
  it("adds up in the group's order, scaled", () => {
    expect(reads([flour, sugar])).toEqual([
      { text: "240 g", about: false },
      { text: "340 g", about: false },
    ]);
    expect(reads([flour, sugar], 1.5)[1]?.text).toBe("510 g");
  });

  it("is about right from the first estimate on, not before", () => {
    expect(reads([flour, powder, sugar]).map((each) => each?.about)).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("names what it leaves out, from there on", () => {
    const [, second, third] = bowlRows([flour, eggs, sugar], {
      scale: 1,
      unit: "g",
    });
    expect(second).toEqual({
      why: "no-weight",
      reads: { text: "240 g", about: false, without: "eggs" },
    });
    expect(third.reads).toEqual({
      text: "340 g",
      about: false,
      without: "eggs",
    });
    /* Nothing weighed yet: no number, not a nought. */
    expect(reads([eggs, flour])[0]).toBeUndefined();
    const salt = line({ name: "salt" });
    expect(reads([flour, eggs, salt])[2]?.without).toBe("eggs and salt");
    expect(reads([flour, eggs, salt, line()])[3]?.without).toBe("3 more");
  });

  it("leaves out a line that goes in several groups", () => {
    const [, part] = bowlRows([flour, { ...sugar, part: true }], {
      scale: 1,
      unit: "g",
    });
    expect(part).toEqual({
      why: "part",
      reads: { text: "240 g", about: false, without: "sugar" },
    });
  });

  it("goes on from what is in the bowl when a line is ticked out of turn", () => {
    const inTurn = reads([flour, powder, sugar]);
    expect(reads([at(flour, 0), powder, sugar])).toEqual(inTurn);
    const rows = bowlRows([flour, powder, at(sugar, 0)], {
      scale: 1,
      unit: "g",
    });
    expect(rows.map((row) => row.reads?.text)).toEqual([
      "340 g",
      "348 g",
      "100 g",
    ]);
    /* Paper has empty boxes, so it keeps the list's order. */
    expect(rows.map((row) => row.printed?.text)).toEqual([
      "240 g",
      "248 g",
      "348 g",
    ]);
    /* All in: as listed, whatever the order was. */
    expect(reads([at(flour, 2), at(powder, 0), at(sugar, 1)])).toEqual(inTurn);
  });

  it("says when a scale is the wrong tool, at the scale being cooked", () => {
    const lights = (scale: number) =>
      bowlRows([powder, line({ grams: 3, from: "grams" })], {
        scale,
        unit: "g",
      }).map((row) => row.adds?.light);
    expect(lights(0.5)).toEqual(["spoon", "scale"]);
    expect(lights(1)).toEqual([undefined, "scale"]);
    expect(lights(2)).toEqual([undefined, undefined]);
  });

  it("reads as a scale does", () => {
    expect(weightText(1248.4, "g")).toBe("1248 g");
    expect(weightText(4.5, "g")).toBe("4.5 g");
    expect(weightText(226.8, "oz")).toBe("8 oz");
    expect(weightText(453.6, "oz")).toBe("1 lb");
    expect(weightText(694.6, "oz")).toBe("1 lb 8.5 oz");
  });
});

describe("whether a group is weighed", () => {
  const oz = (grams: number) => line({ grams, from: "ounces" });
  const cups = (grams: number) => line({ grams, about: true });

  it("needs two weights to add up, one of them more than a scale's error", () => {
    const grams = { inGrams: true, scale: 1 };
    expect(bowlUnit([flour, powder], grams)).toBe("g");
    expect(bowlUnit([flour, eggs], grams)).toBeUndefined();
    expect(bowlUnit([cups(2), cups(1), cups(2.5)], grams)).toBeUndefined();
    expect(
      bowlUnit([cups(2), cups(1), cups(2.5)], { ...grams, scale: 4 }),
    ).toBe("g");
  });

  it("stays as written for a recipe in cups, and in ounces for one in those", () => {
    const written = { inGrams: false, scale: 1 };
    expect(bowlUnit([cups(200), cups(100)], written)).toBeUndefined();
    expect(bowlUnit([oz(226.8), cups(100)], written)).toBeUndefined();
    expect(bowlUnit([oz(226.8), oz(113.4), cups(100)], written)).toBe("oz");
  });
});

describe("on the page and in the cook view", () => {
  const GRAMS = [
    { ingredient: `${m("2")} cups (${m("240")}g) all-purpose flour` },
    { ingredient: `${m("2")} teaspoons baking powder` },
    { ingredient: `${m("1/2")} teaspoon salt` },
    { ingredient: `${m("1/2")} cup (${m("100")}g) sugar, divided` },
    { ingredient: `${m("1/2")} cup buttermilk` },
    { ingredient: `${m("2")} large eggs` },
    { ingredient: `${m("1/4")} cup vegetable oil` },
  ];
  const CUPS = GRAMS.map(({ ingredient }) => ({
    ingredient: ingredient.replace(/ \([^)]*\)/, ""),
  }));
  const STEPS: InstructionEntry[] = [
    {
      text: "Whisk the flour, baking powder, salt and half the sugar.",
      prep: [{ name: "Dry mix", note: "large bowl" }],
    },
    {
      text: "Beat the buttermilk, eggs and vegetable oil.",
      prep: [{ name: "Wet mix" }],
    },
    { text: "Scatter the rest of the sugar on top and bake." },
  ];

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    act(() => {
      appState().set(byPrepGroup, "", undefined);
      appState().set(showGrams, "", undefined);
      appState().set(swapsToday, "muffins", undefined);
    });
    cleanup();
  });

  function open(ingredients: Ingredient[], instructions = STEPS) {
    act(() => appState().set(byPrepGroup, "", true));
    const recipe = {
      name: "Muffins",
      date: 0,
      ingredients,
      instructions,
    } as Recipe;
    const uses = stepUses(ingredients, instructions);
    const choices = readVariations(recipe, readAnyOrLine);
    const prep = {
      instructions,
      uses,
      groups: stepPrep(ingredients, instructions, uses),
      weights: bowlWeights(ingredients, choices.lines ?? [], TABLE),
    };
    render(
      <MultiplierProvider slug="muffins">
        <UnitProvider lines={[]} drink={false}>
          <LineExtrasProvider
            slug="muffins"
            ingredients={ingredients}
            grams={viewGrams(ingredients, TABLE).map((each) => each ?? null)}
            swaps={swapsForLines(ingredients, [])}
          >
            <TimersProvider recipe="Muffins">
              <ChoicesProvider slug="muffins" choices={choices}>
                <FocusViewButton
                  name="Muffins"
                  slug="muffins"
                  ingredients={ingredients}
                  instructions={instructions}
                  uses={uses}
                  prep={prep}
                />
                <Ingredients
                  slug="muffins"
                  ingredients={ingredients}
                  prep={prep}
                />
              </ChoicesProvider>
            </TimersProvider>
          </LineExtrasProvider>
        </UnitProvider>
      </MultiplierProvider>,
    );
  }
  /** What a sighted reader sees under each line, on the screen. */
  const rows = (
    name: string,
    scope: Pick<typeof screen, "getByRole"> = screen,
  ) =>
    within(scope.getByRole("region", { name }))
      .queryAllByTestId("bowl-weight")
      .map((row) => {
        const seen = row.cloneNode(true) as HTMLElement;
        for (const hidden of seen.querySelectorAll(".sr-only, .hidden")) {
          hidden.remove();
        }
        return seen.textContent;
      });

  it("shows the amount and the scale's number under each line, scaled", () => {
    open(GRAMS);
    expect(screen.getAllByTestId("weigh-hint")).toHaveLength(1);
    const dry = [
      "Add 240 g240 g",
      "Add ≈ 8 g≈ 248 g",
      "Add ≈ 3 g · by spoon≈ 251 g",
      "Only some goes in, so not counted≈ 251 g+ sugar",
    ];
    expect(rows("Dry mix")).toEqual(dry);
    expect(rows("Wet mix")).toEqual([
      "Add ≈ 114 g≈ 114 g",
      "No weight, so not counted≈ 114 g+ eggs",
      "Add ≈ 50 g≈ 164 g+ eggs",
    ]);
    /* A step nobody grouped may use several bowls. */
    expect(rows("For step 3")).toEqual([]);
    expect(
      within(screen.getByRole("region", { name: "Dry mix" })).getAllByText(
        /The scale then reads about 251 g, plus sugar\./,
      ),
    ).toHaveLength(1);

    fireEvent.change(screen.getAllByRole("textbox")[0], {
      target: { value: "2" },
    });
    expect(rows("Dry mix")[1]).toBe("Add ≈ 16 g≈ 496 g");
    expect(rows("Dry mix")[2]).toBe("Add ≈ 6 g≈ 502 g");
  });

  it("is the same list in the cook view", () => {
    open(GRAMS);
    const page = rows("Dry mix");
    fireEvent.click(screen.getByRole("button", { name: "Cook view" }));
    const view = within(screen.getByRole("dialog"));
    fireEvent.click(view.getByRole("button", { name: "All steps" }));
    expect(rows("Dry mix", view)).toEqual(page);
    /* Ticked out of turn: the rest go on from what is in. */
    fireEvent.click(
      view.getByRole("checkbox", { name: /teaspoons baking powder/ }),
    );
    expect(rows("Dry mix", view).slice(0, 2)).toEqual([
      "Add 240 g≈ 248 g",
      "Add ≈ 8 g≈ 8 g",
    ]);
  });

  it("adds nothing to a recipe in cups until Show grams", () => {
    open(CUPS);
    expect(screen.queryByTestId("bowl-weight")).toBeNull();
    expect(screen.queryByTestId("weigh-hint")).toBeNull();
    act(() => appState().set(showGrams, "", true));
    expect(rows("Dry mix")[0]).toBe("Add ≈ 240 g≈ 240 g");
    /* The line's own estimate is that number: not said twice. */
    const dry = within(screen.getByRole("region", { name: "Dry mix" }));
    expect(dry.queryByTestId("grams-estimate")).toBeNull();
  });

  it("doesn't guess what a swap weighs", () => {
    open(GRAMS);
    const milk = swapsForLines(GRAMS, [])[4]!;
    act(() =>
      appState().set(swapsToday, "muffins", {
        [GRAMS[4].ingredient]: milk.swaps[0].id,
      }),
    );
    expect(rows("Wet mix")).toEqual([]);
  });
});
