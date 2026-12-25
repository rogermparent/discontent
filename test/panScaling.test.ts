import { describe, expect, it } from "vitest";
import {
  COMMON_PANS,
  fitPan,
  readPan,
  recipePans,
} from "recipe-website-common/util/pans";
import {
  amountText,
  fitHave,
  haveUnits,
  typedAmount,
  unitText,
  type HaveLine,
} from "recipe-website-common/util/haveScale";
import { scaleHelpOf } from "recipe-website-common/util/scaleHelp";
import { formatScale } from "recipe-website-common/util/scale";

const M = (number: string) => `<Multiplyable baseNumber="${number}" />`;
const common = (chip: string) =>
  COMMON_PANS.find((each) => each.chip === chip)!.pan;
const read = (steps: string | string[], recipeYield?: string) => {
  const { pan, candidates } = recipePans([steps].flat(), recipeYield);
  return pan?.label ?? candidates.map(({ label }) => label);
};

describe("the pan a recipe is for", () => {
  it.each([
    ["Grease a 9x13-inch baking pan.", "9 × 13"],
    ["Use a 13 by 9 by 2-inch baking dish.", "9 × 13"],
    ["Use a 9- by 13-inch pan.", "9 × 13"],
    ['Grease a 9" x 5" loaf pan.', "9 × 5 loaf"],
    ["Pour into an 8 1/2-by-4 1/2-inch loaf pan.", "8½ × 4½ loaf"],
    ["Pour into an 8½ x 4½-inch loaf pan.", "8½ × 4½ loaf"],
    ["Line an 8-inch (20cm) square baking pan.", "8 × 8"],
    ["Butter two 9-inch round cake pans.", "Two 9 inch rounds"],
    ["Grease and flour 2 (8-inch) round cake pans.", "Two 8 inch rounds"],
    ["Divide among 2 greased 8x4-inch loaf pans.", "Two 8 × 4 loaves"],
    ["Press into a 9-inch springform pan.", "9 inch springform"],
    ["Grease a 23cm round tin.", "23 cm round"],
    ["Line a 12-cup muffin tin with liners.", "12 muffins"],
    ["Spray two 12-cup muffin tins.", "24 muffins"],
    ["Spray a 24-cup mini muffin pan.", "24 mini muffins"],
    ["Grease a 10-inch Bundt pan.", "12 cup Bundt"],
    ["Prepare a 9-inch deep-dish pie plate.", "9 inch pie"],
  ])("%s", (step, label) => {
    expect(read(step)).toBe(label);
  });

  it("doesn't take another size for a pan's", () => {
    expect(read("Roll to a 9x13-inch rectangle and cut in 2-inch squares.")) //
      .toEqual([]);
    expect(read("Simmer in a medium saucepan, 3 inches deep.")).toEqual([]);
    expect(read("Line two 13x18-inch baking sheets.")).toEqual([]);
    expect(read("Put 8 in a round cake pan.")).toEqual([]);
    expect(read("Butter a 9 in. round cake pan.")).toBe("9 inch round");
    expect(read("Divide 2 apples into an 8x8 pan.")).toBe("8 × 8");
    expect(
      read("Roll into a 12x16-inch rectangle, then bake in a 9x13 pan."),
    ).toBe("9 × 13");
  });

  it("falls back on the yield, which also counts the muffins", () => {
    expect(read([], "One 9-inch pie")).toBe("9 inch pie");
    expect(read([], "1 9x13-inch pan")).toBe("9 × 13");
    expect(read("Line a muffin tin with liners.", "18 muffins")).toBe(
      "18 muffins",
    );
    expect(read([], "12 English muffins")).toEqual([]);
    expect(read([], "2 loaves")).toEqual([]);
    expect(read([], "8 servings")).toEqual([]);
  });

  it.each([
    ["2 dozen cupcakes", "24 muffins"],
    ["1 dozen muffins", "12 muffins"],
    ["A dozen muffins", "12 muffins"],
    ["About one dozen muffins", "12 muffins"],
    ["1 1/2 dozen cupcakes", "18 muffins"],
    ["1½ dozen muffins", "18 muffins"],
    ["Half a dozen jumbo muffins", "6 jumbo muffins"],
    ["½ dozen muffins", "6 muffins"],
    ["1/2 dozen muffins", "6 muffins"],
    ["2 to 3 dozen mini muffins", "24 mini muffins"],
  ])("counts the dozens in %j", (recipeYield, label) => {
    expect(read([], recipeYield)).toBe(label);
    expect(read("Line a muffin tin with liners.", recipeYield)).toBe(label);
  });

  it("asks rather than guess between two, or how many", () => {
    expect(read(["Grease a 9-inch pie dish.", "Pour into an 8x8 pan."])) //
      .toEqual(["9 inch pie", "8 × 8"]);
    expect(read("Divide the batter among the 9-inch round cake pans.")) //
      .toEqual(["Two 9 inch rounds", "Three 9 inch rounds"]);
  });

  it("knows one pan named twice, a stand-in, and a skillet on the side", () => {
    expect(
      read([
        "Grease two 9-inch round cake pans.",
        "Fill each 9-inch cake pan.",
      ]),
    ).toBe("Two 9 inch rounds");
    expect(read("Bake in a 9x13 pan or two 9-inch round pans.")).toBe("9 × 13");
    expect(
      read(["Brown it in a 12-inch skillet.", "Bake in a 9x13-inch dish."]),
    ).toBe("9 × 13");
  });
});

describe("a pan as typed", () => {
  it.each([
    ["11 x 7", "7 × 11"],
    ["11×7", "7 × 11"],
    ["10 round", "10 inch round"],
    ["10", "10 inch round"],
    ["8½ x 4½ loaf", "8½ × 4½ loaf"],
    ["two 8 inch rounds", "Two 8 inch rounds"],
    ["24 mini muffins", "24 mini muffins"],
    ["20 x 30 cm", "20 × 30 cm"],
    ["10 cup bundt", "10 cup Bundt"],
    ["2 dozen muffins", "24 muffins"],
  ])("%s", (typed, label) => {
    expect(readPan(typed)?.label).toBe(label);
  });

  it.each(["", "abc", "2", "9 x", "100 x 100"])("not %j", (typed) => {
    expect(readPan(typed)).toBeUndefined();
  });
});

describe("the scale for a pan", () => {
  it.each([
    ["9 inch round", "9 × 13", "1¾×"],
    ["8 × 8", "9 × 13", "1¾×"],
    ["9 × 13", "8 × 8", "½×"],
    ["9 × 9", "8 × 8", "¾×"],
    /* The kitchen's usual swaps, all one batch. */
    ["8 × 8", "9 inch round", "1×"],
    ["8 × 8", "Loaf", "1×"],
    ["Loaf", "12 muffins", "1×"],
    ["9 × 13", "Bundt", "1×"],
  ])("%s to %s is %s", (theirs, yours, scale) => {
    expect(formatScale(fitPan(common(theirs), common(yours)).scale)).toBe(
      scale,
    );
  });

  it("takes two rounds for one 9 × 13", () => {
    const fit = fitPan(readPan("two 9 inch rounds")!, common("9 × 13"));
    expect(formatScale(fit.scale)).toBe("1×");
  });

  it("says how it sits", () => {
    const nine = common("9 inch round");
    expect(fitPan(nine, common("9 × 13"), "The batter").sits).toBe(
      "The batter sits about as deep as the recipe’s.",
    );
    expect(fitPan(nine, readPan("10 round")!).sits).toMatch(/as deep as/);
    /* Room for 1.15 of it, and the nearest scale is 1¼. */
    expect(fitPan(readPan("8 x 8")!, readPan("8 x 8.8")!).sits).toMatch(
      /as deep/,
    );
    /* 0.42 of it: a half is the nearest, and a third would be thin. */
    expect(fitPan(common("9 × 13"), readPan("8 x 6.5")!).sits).toMatch(
      /deeper/,
    );
    expect(fitPan(common("8 × 8"), common("Loaf")).sits).toMatch(/holds about/);
  });

  it("warns where the new pan is lower than the recipe's springform", () => {
    const spring = readPan("9 inch springform")!;
    expect(fitPan(spring, common("8 × 8")).lower).toBe(true);
    expect(fitPan(common("8 × 8"), common("9 × 13")).lower).toBe(false);
  });
});

describe("what I have", () => {
  const chicken: HaveLine = {
    line: 0,
    text: "2 lb chicken thighs",
    qty: 2,
    unit: "lb",
    kind: "weight",
  };
  const fit = (line: HaveLine, qty: number, unit = line.unit) => {
    const found = fitHave(line, qty, unit);
    return found && { ...found, scale: formatScale(found.scale) };
  };

  it("never asks for more than there is, but for a touch", () => {
    expect(fit(chicken, 1.5)).toMatchObject({
      scale: "¾×",
      uses: 1.5,
      left: 0,
    });
    expect(fit(chicken, 1.4)).toMatchObject({ scale: "⅔×" });
    expect(fit(chicken, 1.9)).toMatchObject({ scale: "⅞×" });
    expect(fit(chicken, 1.95)).toMatchObject({ scale: "1×", short: true });
    expect(fit(chicken, 5)).toMatchObject({ scale: "2½×", left: 0 });
    expect(fit(chicken, 0.1)).toBeUndefined();
  });

  it("reads another unit of the same kind", () => {
    expect(fit(chicken, 24, "oz")).toMatchObject({ scale: "¾×" });
    expect(fit(chicken, 700, "g")).toMatchObject({ scale: "¾×" });
    expect(haveUnits(chicken)).toEqual(["lb", "oz", "g", "kg"]);
    const eggs = { ...chicken, unit: "", kind: "count" as const };
    expect(haveUnits(eggs)).toEqual([""]);
  });

  it("weighs a measured line only when its grams are known", () => {
    const flour: HaveLine = {
      line: 0,
      text: "2 cups flour",
      qty: 2,
      unit: "cup",
      kind: "volume",
    };
    expect(haveUnits(flour)).not.toContain("g");
    expect(fit({ ...flour, grams: 240 }, 180, "g")).toMatchObject({
      scale: "¾×",
    });
    expect(fit(flour, 250, "ml")).toMatchObject({ scale: "½×" });
  });

  it("reads and says amounts as a cook does", () => {
    expect(typedAmount("1½")).toBe(1.5);
    expect(typedAmount("1 1/2")).toBe(1.5);
    expect(typedAmount("1,5")).toBe(1.5);
    expect(typedAmount("1,500")).toBe(1500);
    expect(typedAmount("x")).toBeUndefined();
    expect(typedAmount("-1")).toBeUndefined();
    expect(typedAmount("1/0")).toBeUndefined();
    expect(amountText(1.5)).toBe("1½");
    expect(amountText(340.2)).toBe("340");
    expect(amountText(0.35)).toBe("0.35");
    expect(unitText("cup", 2)).toBe("cups");
    expect(unitText("bunch", 2)).toBe("bunches");
    expect(unitText("lb", 2)).toBe("lb");
  });
});

describe("scaleHelpOf", () => {
  it("takes the lines the scaler changes, with one amount", () => {
    const help = scaleHelpOf(
      {
        ingredients: [
          { ingredient: "For the cake:", type: "heading" },
          { ingredient: `${M("2")} cups (${M("240")}g) flour` },
          { ingredient: `${M("1")} cup sugar` },
          { ingredient: `${M("4")} (6 oz) salmon fillets` },
          { ingredient: "Salt to taste" },
        ],
        instructions: [
          {
            name: "Cake",
            instructions: [
              { text: `Pour the batter into a ${M("9")}x13-inch pan.` },
            ],
          },
        ],
      },
      [null, null, 200, null, null],
    );
    expect(help?.pans.pan?.label).toBe("9 × 13");
    expect(help?.food).toBe("The batter");
    expect(help?.lines).toEqual([
      {
        line: 1,
        text: "2 cups (240g) flour",
        qty: 2,
        unit: "cup",
        kind: "volume",
        grams: 240,
      },
      {
        line: 2,
        text: "1 cup sugar",
        qty: 1,
        unit: "cup",
        kind: "volume",
        grams: 200,
      },
      {
        line: 3,
        text: "4 (6 oz) salmon fillets",
        qty: 24,
        unit: "oz",
        kind: "weight",
      },
    ]);
  });

  it("is nothing with no amount to scale", () => {
    expect(scaleHelpOf({})).toBeUndefined();
    expect(
      scaleHelpOf({
        ingredients: [{ ingredient: "Salt" }],
        instructions: [{ text: "Bake in a 9x13 pan." }],
      }),
    ).toBeUndefined();
  });
});
