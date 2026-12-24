// Scale tags: which numbers scale — the automatic tags (`createIngredient`), a
// number set by hand (`setScaling`), and a setting that survives an edit of
// the line (`carryScaling`, the rows' `remarkLine`, Edit as text's
// `linesFromText`), and the markup as the AI reads and writes it.
import { describe, expect, it } from "vitest";

import { createIngredient } from "../websites/recipe-website/common/util/parseIngredients";
import {
  carryScaling,
  lineNumbers,
  mostLike,
  normalizeTags,
  scaledFromModel,
  scalingDoubts,
  setScaling,
  taggedText,
} from "../websites/recipe-website/common/util/scalingMarks";
import {
  linesFromText,
  remarkLine,
} from "../websites/recipe-website/common/components/Form/Ingredients/ingredientRows";
import { joinSplitNumbers } from "../websites/recipe-website/common/util/writtenNumbers";
import { correctionsOf } from "../websites/recipe-website/editor/cli/commands/scalingCheck";

const tag = (n: string) => `<Multiplyable baseNumber="${n}" />`;
/* For short expectations only: a scaling number shown as `{2}`. */
const shown = (stored: string) => {
  const read = lineNumbers(stored);
  let out = "";
  let last = 0;
  for (const number of read.numbers) {
    out += read.plain.slice(last, number.start);
    out += number.scales ? `{${number.text}}` : number.text;
    last = number.end;
  }
  return out + read.plain.slice(last);
};
const auto = (line: string) => shown(createIngredient(line)!.ingredient);

describe("the automatic tags (createIngredient)", () => {
  it("scales the amount, not a size: 2 lb pork cut into 2 inch pieces", () => {
    expect(auto("2 lb pork cut into 2 inch pieces")).toBe(
      "{2} lb pork cut into 2 inch pieces",
    );
    expect(auto("2 lb pork, cut into 2-inch cubes")).toBe(
      "{2} lb pork, cut into 2-inch cubes",
    );
    expect(auto('1 1/2 lb steak, cut into 1" strips')).toBe(
      '{1 1/2} lb steak, cut into 1" strips',
    );
    expect(auto("1 (9-inch) pie crust")).toBe("{1} (9-inch) pie crust");
    expect(auto("1 sheet puff pastry, rolled to a 10x12 cm rectangle")).toBe(
      "{1} sheet puff pastry, rolled to a 10x12 cm rectangle",
    );
  });

  it("leaves a can's size, a temperature, a time and a piece count alone", () => {
    expect(auto("1 (14 oz) can diced tomatoes")).toBe(
      "{1} (14 oz) can diced tomatoes",
    );
    expect(auto("2 (8-ounce) packages cream cheese, softened")).toBe(
      "{2} (8-ounce) packages cream cheese, softened",
    );
    expect(auto("2 15-ounce cans black beans")).toBe(
      "{2} 15-ounce cans black beans",
    );
    expect(auto("1 cup butter, at 65°F")).toBe("{1} cup butter, at 65°F");
    expect(auto("1 cup beans, soaked for 8 hours")).toBe(
      "{1} cup beans, soaked for 8 hours",
    );
    expect(auto("1 lemon, cut into 8 wedges")).toBe(
      "{1} lemon, cut into 8 wedges",
    );
    expect(auto("1 #10 can tomatoes")).toBe("{1} #10 can tomatoes");
  });

  it("still scales the other amounts in a line", () => {
    expect(auto("2 cups (250 g) flour")).toBe("{2} cups ({250} g) flour");
    expect(auto("Juice of 2 limes")).toBe("Juice of {2} limes");
    expect(auto("1 cup plus 2 tbsp sugar")).toBe("{1} cup plus {2} tbsp sugar");
    expect(auto("2-3 cloves garlic")).toBe("{2}-{3} cloves garlic");
    expect(auto("1-pound pork tenderloin")).toBe("{1}-pound pork tenderloin");
    expect(auto("1 large egg (about 50 g)")).toBe(
      "{1} large egg (about {50} g)",
    );
    /* Per serving and percentages, as before. */
    expect(auto("2 tbsp oil per serving")).toBe("2 tbsp oil per serving");
    expect(auto("1 lb 85% lean ground beef")).toBe(
      "{1} lb 85% lean ground beef",
    );
  });
});

describe("the automatic tags: the 1,324-line review's misses", () => {
  it("leaves a size grade, a container's size and a range's low end alone", () => {
    expect(auto("1 10oz. can tomatoes")).toBe("{1} 10oz. can tomatoes");
    expect(auto("2 14.5 oz cans diced tomatoes")).toBe(
      "{2} 14.5 oz cans diced tomatoes",
    );
    expect(auto("1 lb 21/25 shrimp, peeled")).toBe(
      "{1} lb 21/25 shrimp, peeled",
    );
    expect(auto("2 lb 80/20 ground beef")).toBe("{2} lb 80/20 ground beef");
    /* A fraction that is neither still scales, however it is written. */
    expect(auto("20/10 cup flour")).toBe("{20/10} cup flour");
    expect(auto("1 3-4 inch piece ginger")).toBe("{1} 3-4 inch piece ginger");
    expect(auto("1 cup cheddar, aged 2 to 3 weeks")).toBe(
      "{1} cup cheddar, aged 2 to 3 weeks",
    );
    expect(auto("1 lemon, cut into 8 to 10 wedges")).toBe(
      "{1} lemon, cut into 8 to 10 wedges",
    );
  });

  it("leaves a label, a brand, a price and a Celsius twin alone", () => {
    expect(auto("1 cup 1-for-1 gluten-free flour")).toBe(
      "{1} cup 1-for-1 gluten-free flour",
    );
    expect(auto("1 cup milk (note 1)")).toBe("{1} cup milk (note 1)");
    expect(auto("1 bag 365 brand frozen peas")).toBe(
      "{1} bag 365 brand frozen peas",
    );
    expect(auto("1 lb pasta ($0.94)")).toBe("{1} lb pasta ($0.94)");
    expect(auto("1 cup water, warm (92°F/33C)")).toBe(
      "{1} cup water, warm (92°F/33C)",
    );
  });

  it("still scales a range of amounts and an amount shared out by each", () => {
    expect(auto("1-2 15-ounce cans black beans")).toBe(
      "{1}-{2} 15-ounce cans black beans",
    );
    expect(auto("2 or 3 eggs")).toBe("{2} or {3} eggs");
    expect(auto("1/4 tsp each salt and pepper")).toBe(
      "{1/4} tsp each salt and pepper",
    );
    expect(auto("1 cup each of flour and sugar")).toBe(
      "{1} cup each of flour and sugar",
    );
  });

  it("scales how many, never the size of each", () => {
    for (const [line, marked] of [
      ["4 chicken thighs, 6 oz each", "{4} chicken thighs, 6 oz each"],
      [
        "4 to 6 thighs, 6 to 8 oz each, trimmed",
        "{4} to {6} thighs, 6 to 8 oz each, trimmed",
      ],
      ["4 thighs about 6 oz each", "{4} thighs about 6 oz each"],
      [
        "2 (6 oz each) breasts, 1 cup stock",
        "{2} (6 oz each) breasts, {1} cup stock",
      ],
      [
        "8 chicken thighs, each cut in half",
        "{8} chicken thighs, each cut in half",
      ],
      [
        "1 red and 2 green peppers, each diced",
        "{1} red and {2} green peppers, each diced",
      ],
      ["Salt and pepper, 1/4 tsp each", "Salt and pepper, {1/4} tsp each"],
      ["2 peaches", "{2} peaches"],
      /* One serving's, whatever the recipe makes. */
      ["100 g pasta per person", "100 g pasta per person"],
    ]) {
      expect(auto(line), line).toBe(marked);
    }
  });

  it("reads 1-1/2 and 1,000 as one number, and a range as two", () => {
    for (const [line, marked] of [
      ["1-1/2 cups flour", "{1 1/2} cups flour"],
      ["1-½ cups flour", "{1 1/2} cups flour"],
      ["1-1/2 to 2 cups stock", "{1 1/2} to {2} cups stock"],
      ["1,000 g flour", "{1000} g flour"],
      ["1,250.5 g flour", "{1250.5} g flour"],
      ["1-2 cups stock", "{1}-{2} cups stock"],
      ["1/4-1/2 cup sugar", "{1/4}-{1/2} cup sugar"],
      ["1 1/2-2 cups stock", "{1 1/2}-{2} cups stock"],
      ["2 lb beef, in 1-1/2-inch cubes", "{2} lb beef, in 1-1/2-inch cubes"],
      ["1 to 1-1/2 inch piece ginger", "1 to 1-1/2 inch piece ginger"],
      ["2 cups 1-1/2% milk", "{2} cups 1-1/2% milk"],
    ]) {
      expect(auto(line), line).toBe(marked);
    }
  });
});

describe("a number set by hand (lineNumbers, setScaling)", () => {
  const PORK = `${tag("2")} lb pork, cut into ${tag("2")} inch pieces`;

  it("reads each number, tagged or not, in the plain text", () => {
    expect(lineNumbers(PORK)).toEqual({
      plain: "2 lb pork, cut into 2 inch pieces",
      numbers: [
        { start: 0, end: 1, text: "2", scales: true },
        { start: 20, end: 21, text: "2", scales: true },
      ],
    });
    /* A link target is never a number. */
    expect(
      lineNumbers("1 cup [7-layer dip](/recipe/7-layer-dip)").numbers.map(
        (one) => one.text,
      ),
    ).toEqual(["1", "7"]);
  });

  it("turns one number off or on, and nothing else", () => {
    const fixed = setScaling(PORK, 1, false);
    expect(fixed).toBe(`${tag("2")} lb pork, cut into 2 inch pieces`);
    expect(setScaling(fixed, 1, true)).toBe(PORK);
    expect(setScaling(fixed, 0, true)).toBe(fixed);
    expect(setScaling("Bake 9 minutes", 0, true)).toBe(
      `Bake ${tag("9")} minutes`,
    );
  });
});

describe("a setting that survives an edit (carryScaling, remarkLine, linesFromText)", () => {
  it("keeps each number's setting; a new number gets the automatic one", () => {
    /* By hand: the 8 pieces scale (the person wants twice the pieces). */
    const stored = `${tag("1")} chicken, cut into ${tag("8")} pieces`;
    expect(remarkLine(stored, "1 whole chicken, cut into 8 pieces")).toBe(
      `${tag("1")} whole chicken, cut into ${tag("8")} pieces`,
    );
    /* By hand: the 2 cups do not scale. */
    const unscaled = "2 cups stock, for thinning";
    expect(remarkLine(unscaled, "2 cups chicken stock, for thinning")).toBe(
      "2 cups chicken stock, for thinning",
    );
    /* A number typed over keeps its place's setting. */
    expect(
      remarkLine(
        `${tag("2")} lb pork, cut into 2 inch pieces`,
        "3 lb pork, cut into 1 inch pieces",
      ),
    ).toBe(`${tag("3")} lb pork, cut into 1 inch pieces`);
    /* A number added is read as new. */
    expect(
      carryScaling(
        "2 cups stock",
        `${tag("2")} cups stock plus ${tag("1")} cup water`,
      ),
    ).toBe(`2 cups stock plus ${tag("1")} cup water`);
  });

  it("Edit as text: an edited line keeps the scaling of the line it was", () => {
    const lines = [
      { ingredient: "2 cups stock, for thinning" },
      { ingredient: `${tag("1")} tsp salt` },
    ];
    expect(
      linesFromText(
        "2 cups chicken stock, for thinning\n1 tsp salt\n3 eggs",
        lines,
      ),
    ).toEqual([
      { ingredient: "2 cups chicken stock, for thinning" },
      lines[1],
      { ingredient: `${tag("3")} eggs` },
    ]);
  });

  it("pairs an edited text with the one it most likely was", () => {
    expect(
      mostLike("2 cups chicken stock", ["1 tsp salt", "2 cups stock"]),
    ).toBe(1);
    expect(mostLike("3 eggs", ["1 tsp salt", "2 cups stock"])).toBe(-1);
  });
});

describe("the markup as the AI reads and writes it", () => {
  it("shows the stored tags and takes them back in the stored form", () => {
    const stored = `Makes ${tag("24")} cookies, 3 inches wide`;
    expect(taggedText(stored)).toBe(stored);
    expect(normalizeTags(stored)).toBe(stored);
    /* Loosely written tags come back as stored. */
    expect(normalizeTags("Makes <Multiplyable baseNumber=24/> cookies")).toBe(
      `Makes ${tag("24")} cookies`,
    );
    expect(normalizeTags("<Multiplyable baseNumber={1 1/2} /> cups")).toBe(
      `${tag("1 1/2")} cups`,
    );
    expect(
      normalizeTags("<Multiplyable baseNumber='2'></Multiplyable> lb pork"),
    ).toBe(`${tag("2")} lb pork`);
    /* A tag on no number is dropped, its text kept; braces are only text. */
    expect(normalizeTags('<Multiplyable baseNumber="a few" /> eggs')).toBe(
      "a few eggs",
    );
    expect(normalizeTags("{2} eggs")).toBe("{2} eggs");
  });

  it("takes the model's tags on a scaling request, else keeps what was", () => {
    expect(scaledFromModel(`Serves ${tag("6")}`, ["Serves 6"], true)).toBe(
      `Serves ${tag("6")}`,
    );
    /* About scaling: no tags means none scale. */
    expect(scaledFromModel("Serves 6", [`Serves ${tag("6")}`], true)).toBe(
      "Serves 6",
    );
    /* Another request: the old setting stays, tags dropped or added. */
    expect(
      scaledFromModel("Serves 6 generously", [`Serves ${tag("6")}`], false),
    ).toBe(`Serves ${tag("6")} generously`);
    expect(scaledFromModel(`Serves ${tag("6")}`, ["Serves 6"], false)).toBe(
      "Serves 6",
    );
  });
});

describe("stored lines worth a look (scalingDoubts)", () => {
  it("lists a size that scales and a yield that does not, nothing else", () => {
    expect(
      scalingDoubts({
        recipeYield: "Serves 6",
        ingredients: [
          { ingredient: "For the pork:", type: "heading" },
          {
            ingredient: `${tag("2")} lb pork, cut into ${tag("2")} inch pieces`,
          },
          { ingredient: `${tag("1")} tsp salt` },
          /* Untagged by hand: left alone. */
          { ingredient: "2 cups stock, for thinning" },
        ],
      }),
    ).toEqual([
      {
        field: "ingredients",
        index: 1,
        line: `${tag("2")} lb pork, cut into ${tag("2")} inch pieces`,
        why: "scales “2 inch”, which reads as a size, a temperature, a time or a count, not an amount",
      },
      {
        field: "recipeYield",
        index: 0,
        line: "Serves 6",
        why: "the yield has a number and none of it scales",
      },
    ]);
    expect(
      scalingDoubts({ recipeYield: `Serves ${tag("6")}`, ingredients: [] }),
    ).toEqual([]);
  });

  it("proposes the fix for a number stored as two, and an each line", () => {
    const ingredients = [
      { ingredient: `${tag("1")}-${tag("1/2")} cups flour` },
      { ingredient: "8 thighs, each cut in half" },
      { ingredient: `${tag("1")}-${tag("2")} cups stock` },
      { ingredient: "100 g pasta per person" },
    ];
    const result = {
      scanned: 1,
      recipes: [
        { slug: "pie", name: "Pie", doubts: scalingDoubts({ ingredients }) },
      ],
    };
    expect(correctionsOf(result)).toEqual({
      recipes: [
        {
          slug: "pie",
          name: "Pie",
          changes: [
            {
              field: "ingredients",
              index: 0,
              now: ingredients[0].ingredient,
              proposed: `${tag("1 1/2")} cups flour`,
            },
            {
              field: "ingredients",
              index: 1,
              now: ingredients[1].ingredient,
              proposed: `${tag("8")} thighs, each cut in half`,
            },
          ],
        },
      ],
    });
  });
});

describe("a number stored as two (joinSplitNumbers)", () => {
  it("joins a hyphened mixed number and a thousand, never a range", () => {
    expect(joinSplitNumbers(`${tag("1")}-${tag("1/2")} cups flour`)).toBe(
      `${tag("1 1/2")} cups flour`,
    );
    expect(joinSplitNumbers(`${tag("1")},${tag("000")} g flour`)).toBe(
      `${tag("1000")} g flour`,
    );
    for (const range of [
      `${tag("1")}-${tag("2")} cups`,
      `${tag("1/4")}-${tag("1/2")} cup`,
      `${tag("1")} to ${tag("1/2")} cup`,
      `${tag("1")}, ${tag("200")} g`,
      "1-1/2 cups",
    ]) {
      expect(joinSplitNumbers(range)).toBe(range);
    }
  });

  it("keeps the number scaling when its line is edited", () => {
    const stored = `${tag("1")}-${tag("1/2")} cups flour`;
    expect(shown(stored)).toBe("{1 1/2} cups flour");
    expect(shown(remarkLine(stored, "1-1/2 cups bread flour"))).toBe(
      "{1 1/2} cups bread flour",
    );
  });
});
