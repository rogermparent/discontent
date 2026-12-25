import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import {
  fractionText,
  measuresOf,
  swapFoodOf,
  swapsForLine,
  swapsForLines,
} from "recipe-website-common/util/swaps";
import {
  ALLERGENS,
  SWAP_SOURCES,
  SWAP_TABLE,
  type SwapFood,
} from "recipe-website-common/util/swapTable";
import { onShelf } from "recipe-website-common/components/View/Swaps/OnShelf";

/* "Out of it?": the table of swaps, and what a recipe line gets from it. */

const plain = (text: string) =>
  text.replace(/<Multiplyable baseNumber="([^"]*)" \/>/g, "$1");
const uses = (line: string) =>
  swapsForLine(line)?.swaps.map(({ use, forEach }) =>
    plain(forEach ? `[${forEach}] ${use}` : use),
  );
const foods: SwapFood[] = SWAP_TABLE.flatMap((group) => [...group.foods]);

describe("the swap table", () => {
  it("has each food once, with a source and an id of its own for each swap", () => {
    const names = foods.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const { swaps } of foods) {
      expect(new Set(swaps.map(({ id }) => id)).size).toBe(swaps.length);
      for (const { from, needs } of swaps) {
        expect(from.length).toBeGreaterThan(0);
        expect(needs.length).toBeGreaterThan(0);
      }
    }
    const used = new Set(
      foods.flatMap(({ swaps }) => swaps.flatMap(({ from }) => from)),
    );
    expect([...used].sort()).toEqual(Object.keys(SWAP_SOURCES).sort());
  });

  it("finds every name it lists, and reads every amount in it", () => {
    for (const food of foods) {
      for (const name of food.names) {
        for (const per of food.per) {
          const line = `${per} ${food.form ?? ""} ${name}`;
          expect([line, swapFoodOf(line)?.name]).toEqual([line, food.name]);
          for (const swap of swapsForLine(line)!.swaps) {
            expect(swap.forEach).toBeUndefined();
            expect(swap.use).not.toMatch(/[{}]|NaN|undefined/);
          }
        }
      }
    }
  });

  it("says each common allergen a swap's own words name", () => {
    const told: [RegExp, (typeof ALLERGENS)[number]][] = [
      [
        /(?<!coconut )\bmilk\b|yogurt|\bcream\b(?! of tartar)|(?<!peanut )\bbutter\b|pecorino|asiago/i,
        "milk",
      ],
      [/\bflour\b|crackers|soy sauce/i, "wheat"],
      [/soy sauce|tamari/i, "soy"],
      [/peanut/i, "peanuts"],
      [/sesame|tahini/i, "sesame"],
      [/fish sauce|anchov/i, "fish"],
      [/\beggs?\b|mayonnaise/i, "egg"],
      [/almond|walnut|cashew|pecan/i, "tree nuts"],
      [/oyster|shrimp/i, "shellfish"],
    ];
    for (const { name, swaps } of foods) {
      for (const { use, brings = [] } of swaps) {
        const words = use.replace("cream of tartar", "tartar");
        expect([name, use, [...brings].sort()]).toEqual([
          name,
          use,
          told
            .filter(([says]) => says.test(words))
            .map(([, allergen]) => allergen)
            .sort(),
        ]);
      }
    }
  });

  it("never calls a swap safe, or free of anything", () => {
    for (const { swaps } of foods) {
      for (const { use, note = "" } of swaps) {
        expect(`${use} ${note}`).not.toMatch(
          /\bsafe\b(?!\.)|allerg|[a-z]-free|vegan/i,
        );
      }
    }
  });

  it("is what docs/ingredient-swaps.md says", async () => {
    await expect(markdown()).toMatchFileSnapshot(
      resolve("websites/recipe-website/docs/ingredient-swaps.md"),
    );
  });
});

describe("a line's swaps", () => {
  it("works the amount out from the line's", () => {
    expect(uses("1 1/2 cups cold buttermilk, plus more for brushing")).toEqual([
      "1 1/2 Tbsp lemon juice, topped up with milk to 1 1/2 cups. Let it stand 5 minutes.",
      "1/2 cup plain Greek yogurt thinned with 1 cup milk",
      "3/4 cup plain yogurt thinned with 3/4 cup water",
    ]);
    expect(uses("2 large eggs")![0]).toBe(
      "2 Tbsp ground flaxseed stirred into 6 Tbsp water. Let it stand 5 to 10 minutes.",
    );
    expect(uses("3 cloves garlic, minced")).toEqual([
      "3/8 tsp garlic powder, or 3/4 tsp granulated garlic",
    ]);
  });

  it("keeps its amounts scalable, as the recipe's own are", () => {
    expect(swapsForLine("1 cup sour cream")).toMatchObject({
      what: '<Multiplyable baseNumber="1" /> cup sour cream',
      swaps: [
        {
          use: '<Multiplyable baseNumber="1" /> cup plain full-fat Greek yogurt',
        },
      ],
    });
  });

  it("reads a stored line's amount", () => {
    expect(
      uses('<Multiplyable baseNumber="1/2" /> cup packed light brown sugar'),
    ).toEqual([
      "1/2 cup white sugar with 1 1/2 tsp molasses",
      "1/2 cup white sugar",
    ]);
  });

  it("weighs by the gram chart, and answers a metric line in millilitres", () => {
    expect(uses("227 g buttermilk")![1]).toBe(
      "80 ml plain Greek yogurt thinned with 160 ml milk",
    );
    expect(uses("1 lb butter")).toEqual([
      "1 1/2 cups neutral oil, such as canola",
    ]);
    /* Never millilitres of sugar or flour. */
    expect(uses("213 g dark brown sugar")).toEqual([
      "1 cup white sugar with 2 Tbsp molasses",
    ]);
  });

  it("says for how much where the line doesn't", () => {
    expect(uses("Buttermilk, for brushing")![0]).toMatch(
      /^\[1 cup\] 1 Tbsp lemon juice/,
    );
    expect(uses("2 (14.5 oz) cans chicken broth")).toEqual([
      "[1 cup] 1 cup boiling water with 1 tsp bouillon powder stirred in",
    ]);
    expect(uses("Parmesan, for serving")![0]).toBe(
      "The same amount of Pecorino Romano",
    );
    expect(swapsForLine("juice of 1 lemon")!.what).toBe("juice of 1 lemon");
    expect(swapsForLine("1/0 cup butter")!.what).toBe("1/0 cup butter");
  });

  it("keeps the whole line where its amount is only in its words", () => {
    for (const line of [
      "1 (14.5 oz) can chicken broth",
      "2 (8 ounce) cans tomato sauce",
      "1 (6 oz) can tomato paste",
      "1 head garlic",
      "1 tbsp minced garlic",
      "4 sprigs thyme",
      "1 bottle red wine",
      "1 packet active dry yeast",
      "1 cup butter, plus 2 tbsp for the pan",
      "1 cup butter, softened, divided",
      '<Multiplyable baseNumber="2" /> (8 oz) cans tomato sauce',
    ]) {
      expect(swapsForLine(line)).toMatchObject({ what: line, whole: true });
    }
    expect(swapsForLine("Buttermilk, for brushing")!.what).toBe(
      "buttermilk, for brushing",
    );
    expect(swapsForLine("Parmesan, for serving")!.what).toBe(
      "Parmesan, for serving",
    );
    expect(swapsForLine("1 cup cold butter, cubed")).toMatchObject({
      what: '<Multiplyable baseNumber="1" /> cup butter',
    });
    expect(swapsForLine("1 cup cold butter, cubed")!.whole).toBeUndefined();
  });

  it("doesn't round a pinch up, which the scale would multiply", () => {
    expect(uses("1/4 tsp baking powder")).toEqual([
      "1/16 tsp baking soda with 1/8 tsp cream of tartar",
    ]);
    expect(uses("1 tbsp unsalted butter")![0]).toContain("leave 1/32 tsp of");
  });

  it("tells fresh from dried", () => {
    expect(uses("1 tbsp fresh thyme leaves")).toEqual(["1 tsp dried thyme"]);
    expect(uses("1 tsp thyme")).toEqual(["1 Tbsp chopped fresh thyme"]);
    expect(uses("1 tsp ground ginger")).toBeUndefined();
  });

  it("leaves a line alone that isn't the food, or offers its own choice", () => {
    for (const line of [
      "1 can coconut milk",
      "1 cup peanut butter",
      "1 cup butter lettuce",
      "4 egg yolks",
      "2 hard-boiled eggs, chopped",
      "6 eggs",
      "1 tsp garlic salt",
      "butter or oil",
      "1 cup buttermilk (or whole milk)",
      "salt and pepper",
      "2 cups all-purpose flour",
    ]) {
      expect([line, uses(line)]).toEqual([line, undefined]);
    }
    expect(
      swapsForLines([
        { ingredient: "Butter", type: "heading" },
        { ingredient: "1 cup butter" },
      ]).map(Boolean),
    ).toEqual([false, true]);
  });

  it("offers nothing on a line for a diet or an allergy, wherever it says so", () => {
    const said = [
      ..."gluten-free|gluten free|Gluten‑Free|glutenfree|GF|g.f.|wheat-free|certified gluten free|free of gluten|free from any wheat|made without gluten|no gluten|not containing gluten|coeliac-safe|celiac friendly|dairy-free if needed|dairy free|DF|non-dairy|nondairy|no dairy|lactose-free|milk-free|casein free|pareve|vegan|vegan, such as Miyoko's|plant-based|plant based|vegetarian|egg-free|eggless|no eggs|soy-free|nut-free|tree nut free|peanut-free|sesame free|fish-free|allergy-friendly|allergen-free|for allergies|if you're lactose intolerant|v|vg|or a substitute|your favorite alternative|use a replacer".split(
        "|",
      ),
    ];
    const lines = [
      "2 tbsp soy sauce",
      "1 cup breadcrumbs",
      "1 cup bread flour",
      "1 cup sour cream",
      "1 cup milk",
      "1 cup butter",
      "1 cup mayonnaise",
      "1 cup vegetable broth",
      "1 egg",
    ];
    for (const line of lines) {
      expect([line, !!uses(line)]).toEqual([line, true]);
      for (const words of said) {
        const each = [`${line} (${words})`];
        if (words.length > 2) {
          each.push(`${line}, ${words}`, `${words} ${line}`);
        }
        for (const text of each) {
          expect([text, uses(text)]).toEqual([text, undefined]);
        }
      }
    }
    expect(uses("[breadcrumbs](/recipe/gluten-free-breadcrumbs)")).toBe(
      undefined,
    );
  });

  it("offers nothing for milk, eggs or crumbs made of something else", () => {
    for (const line of [
      "1 cup milk (oat, soy or almond)",
      "1 cup milk, almond",
      "1 cup buttermilk (soy milk with vinegar)",
      "1 cup heavy cream, coconut",
      "1 egg (flax egg)",
      "1 cup butter (Earth Balance)",
      "1 cup panko (rice)",
      "1 cup milk (I used oatmilk)",
      "1 cup milk (we use Oatly)",
      "1 cup milk (no cow's milk)",
      "1 cup milk (any milk works)",
      "1 cup milk (any)",
      "1 cup milk, your preferred kind",
      "1 cup milk, dairy or not",
      "1 cup butter, margarine",
      "1 cup bread flour (King Arthur Measure for Measure)",
      "2 tbsp soy sauce, San-J",
      "2 tbsp soy sauce, gluten*free*",
      "2 tbsp soy sauce (tamari)",
    ]) {
      expect([line, uses(line)]).toEqual([line, undefined]);
    }
  });

  it("isn't put off by words that only look like a diet", () => {
    for (const line of [
      "2 eggs, free-range",
      "1 cup milk, nonfat",
      "1/2 cup cold butter, cut into pea-sized pieces",
      "1/2 cup butter, cut into almond-size bits",
      "1 cup sour cream, fat-free",
    ]) {
      expect([line, !!uses(line)]).toEqual([line, true]);
    }
  });

  it("says every allergen the recipe itself goes without", () => {
    const warned = (line: string, about: string[]) =>
      swapsForLines([{ ingredient: line }], about)[0]!.swaps.map(
        ({ brings, mayBring }) => [...brings, ...mayBring],
      );
    expect(warned("1 cup milk", ["Pancakes"])).toEqual([[]]);
    expect(warned("1 cup milk", ["Vegan Pancakes"])).toEqual([["milk"]]);
    expect(warned("1 cup milk", ["Pancakes", "dairy-free"])).toEqual([
      ["milk"],
    ]);
    expect(warned("2 tbsp soy sauce", ["Ramen", "gluten-free"])).toEqual([
      ["wheat"],
      [],
    ]);
    expect(warned("1 cup bread flour", ["Loaf (GF)"])).toEqual([["wheat"]]);
    /* Only of what it goes without: this one has milk. */
    expect(warned("1 cup milk", ["Gluten-Free Milk Bread"])).toEqual([[]]);
    expect(
      swapsForLines([
        { ingredient: "For the dairy-free frosting", type: "heading" },
        { ingredient: "1 cup sour cream" },
      ])[1]!.swaps[0].brings,
    ).toEqual(["milk"]);
  });

  it("warns only of what the food didn't have", () => {
    const brought = (line: string) =>
      swapsForLine(line)!.swaps.map(({ brings }) => brings);
    expect(brought("1 cup buttermilk")).toEqual([[], [], []]);
    expect(brought("1/4 cup tahini")).toEqual([["peanuts"]]);
    expect(brought("1 egg")).toEqual([[], [], ["milk"]]);
    expect(brought("2 tbsp fish sauce")).toEqual([["soy", "wheat"]]);
    expect(swapsForLine("1 cup chicken stock")!.swaps[0].mayBring).toEqual([
      "wheat",
      "soy",
      "milk",
    ]);
  });
});

describe("measures", () => {
  const said = (tsp: number) =>
    measuresOf(tsp)
      .map(({ number, unit }) => `${number} ${unit}`)
      .join(" + ");
  it("are ones a kitchen has", () => {
    expect(said(48)).toBe("1 cup");
    expect(said(16)).toBe("1/3 cup");
    expect(said(18)).toBe("6 Tbsp");
    expect(said(42)).toBe("3/4 cup + 2 Tbsp");
    expect(said(54)).toBe("1 cup + 2 Tbsp");
    expect(said(4)).toBe("1 Tbsp + 1 tsp");
    expect(said(4.5)).toBe("1 1/2 Tbsp");
    expect(said(4 / 3)).toBe("1 1/3 tsp");
    expect(said(1 / 16)).toBe("1/16 tsp");
    expect(said(0.01)).toBe("1/32 tsp");
  });
  it("stay within a tenth of the amount", () => {
    const tsp = { cup: 48, cups: 48, Tbsp: 3, tsp: 1 } as Record<
      string,
      number
    >;
    const value = (text: string) =>
      text.split(" ").reduce((sum, each) => {
        const [top, bottom = "1"] = each.split("/");
        return sum + Number(top) / Number(bottom);
      }, 0);
    for (let amount = 0.75; amount < 500; amount *= 1.013) {
      const total = measuresOf(amount).reduce(
        (sum, { number, unit }) => sum + value(number) * tsp[unit],
        0,
      );
      expect(Math.abs(total - amount) / amount).toBeLessThan(0.1);
    }
  });
  it("writes fractions as recipes do", () => {
    expect([0.5, 1.75, 2 / 3, 4 / 3, 3].map(fractionText)).toEqual([
      "1/2",
      "1 3/4",
      "2/3",
      "1 1/3",
      "3",
    ]);
  });
});

describe("on your shelf", () => {
  it("reads the list as Make does", () => {
    expect(
      onShelf(["lemon juice", "milk"], ["lemons", "coconut milk"]),
    ).toEqual(["lemon juice"]);
    expect(onShelf(["greek yogurt"], [])).toEqual([]);
  });
});

// --- the table, for a person to read ---------------------------------------

function markdown(): string {
  const effects = {
    works: "Works in baking.",
    changes: "⚠️ Changes what you bake.",
    no: "⚠️ Not for baking.",
  };
  const list = (words: readonly string[], last: string) =>
    words.length < 2
      ? words.join("")
      : `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;
  const lines = [
    "# Out of it? The swaps",
    "",
    "What the recipe page offers instead of an ingredient you are out of, and how",
    "much. **This page is written from `common/util/swapTable.ts`**: change that,",
    "then run `pnpm exec vitest run test/swaps.test.ts -u`.",
    "",
    "- Every amount was looked up on 2026-12-24 in the source beside it, and put in",
    "  our own words. The app asks no model for one.",
    "- The page works the amounts out for the line and the reader's scale, and works",
    "  offline and on the public site.",
    "- 🥜 marks one of the nine allergens on US food labels that the ingredient you",
    "  ran out of didn't have. Nothing is ever said to be safe for an allergy.",
    '- "Use this today" stands in for the line on the page, in the steps\' "Uses" and',
    "  in the cook view for 12 hours, on that device. The recipe, its nutrition and",
    "  the shopping list don't change.",
    "- A drink has no swaps: the table wasn't written for one.",
    "- A line that offers its own choice (butter or oil) has none either, nor do",
    "  four eggs or more, or boiled ones: those are the dish.",
    '- A line for a diet or an allergy has none ("soy sauce, gluten free", "milk',
    '  (oat or soy)"): these swaps are for the ordinary food. In a recipe whose',
    "  name, tags or headings say it is vegan or free of something, a swap that",
    "  has it says so.",
  ];
  for (const { title, foods: group } of SWAP_TABLE) {
    lines.push("", `## ${title}`);
    for (const food of group) {
      /* One herb says it for the four. */
      if (/ (?:rosemary|oregano|sage)$/.test(food.name)) continue;
      const has = new Set(food.has ?? []);
      lines.push(
        "",
        `### ${food.name.charAt(0).toUpperCase()}${food.name.slice(1)}, ${plain(food.per[0])}`,
        "",
        ...(/thyme$/.test(food.name)
          ? ["Rosemary, oregano and sage the same way.", ""]
          : []),
      );
      const [line] = [`${food.per[0]} ${food.form ?? ""} ${food.names[0]}`];
      swapsForLine(line)!.swaps.forEach((swap, i) => {
        const row = food.swaps[i];
        const brings = (row.brings ?? []).filter((each) => !has.has(each));
        const may = (row.mayBring ?? []).filter((each) => !has.has(each));
        lines.push(
          [
            `- **${plain(swap.use).replace(/([^.])$/, "$1.")}**`,
            ...(row.baking ? [effects[row.baking]] : []),
            ...(row.note ? [row.note] : []),
            ...(brings.length ? [`🥜 Brings in ${list(brings, "and")}.`] : []),
            ...(may.length ? [`🥜 May bring in ${list(may, "or")}.`] : []),
            `Source: ${row.from
              .map(
                (id) => `[${SWAP_SOURCES[id].name}](${SWAP_SOURCES[id].url})`,
              )
              .join("; ")}.`,
          ].join(" "),
        );
      });
    }
  }
  return `${lines.join("\n")}\n`;
}
