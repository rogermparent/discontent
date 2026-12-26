import { describe, expect, it } from "vitest";
import {
  monthView,
  recipesByProduce,
  seasonItems,
  type SeasonBookRecipe,
} from "../websites/recipe-website/common/util/inSeason";
import {
  COUNTRY_KEY,
  DEFAULT_REGION,
  parseRegion,
  PRODUCE,
  produce,
  readMonths,
  REGIONS,
  regionOf,
  type ProduceKey,
  type RegionKey,
} from "../websites/recipe-website/common/util/produceSeasons";
import {
  exportRegion,
  PRODUCE_REGION_ENV,
} from "../websites/recipe-website/common/config/produceRegion";

const JANUARY = 0;
const JULY = 6;
const DECEMBER = 11;

let date = 0;
const recipe = (
  name: string,
  ingredients: string[],
  more: Partial<SeasonBookRecipe> = {},
): SeasonBookRecipe => ({
  slug: name.toLowerCase().replace(/[^a-z]+/g, "-"),
  name,
  date: (date += 1),
  ingredients,
  ...more,
});

/** Which produce one line counts for, in a recipe of that name. */
const forLine = (line: string, name = "Tuesday supper") =>
  [...recipesByProduce([recipe(name, [line])]).keys()].sort();

describe("the seasons", () => {
  it("reads ranges, lists and a range through New Year", () => {
    expect(readMonths("May")).toEqual([4]);
    expect(readMonths("Jun, Aug-Oct")).toEqual([5, 7, 8, 9]);
    expect(readMonths("Oct-Feb")).toEqual([0, 1, 9, 10, 11]);
    expect(readMonths("all")).toHaveLength(12);
    expect(() => readMonths("Juni")).toThrow("Not months");
  });

  it.each(Object.keys(REGIONS) as RegionKey[])(
    "%s has readable months and a source to open",
    (key) => {
      const { seasons, sources } = regionOf(key);
      expect(Object.keys(seasons).length).toBeGreaterThan(30);
      for (const months of Object.values(seasons)) {
        expect(readMonths(months).length).toBeGreaterThan(0);
      }
      expect(sources.length).toBeGreaterThan(0);
      for (const { url } of sources) expect(url).toMatch(/^https:\/\//);
    },
  );

  it("knows a region by its key, and nothing else", () => {
    expect(parseRegion("southeast")).toBe("southeast");
    for (const other of ["toString", "", "Southeast", undefined, 3]) {
      expect(parseRegion(other)).toBeUndefined();
    }
    expect(exportRegion({ [PRODUCE_REGION_ENV]: "midwest" })).toBe("midwest");
    expect(exportRegion({ [PRODUCE_REGION_ENV]: "" })).toBe(DEFAULT_REGION);
  });

  it("finds each thing by its own name", () => {
    for (const key of Object.keys(PRODUCE) as ProduceKey[]) {
      const { name } = produce(key);
      expect(forLine(`2 cups ${name.toLowerCase()}`, name), key).toContain(key);
    }
  });
});

describe("the recipes for a thing", () => {
  it.each<[string, ProduceKey[]]>([
    ["2 large Honeycrisp apples, peeled", ["apples"]],
    ["1 small head green cabbage, shredded", ["cabbage"]],
    ["1 1/2 pounds Brussels sprouts, halved", ["brussels-sprouts"]],
    ["4 cups broccoli florets", ["broccoli"]],
    ["3 cups fresh corn kernels", ["corn"]],
    ["1 small butternut squash (about 2 lb)", ["winter-squash"]],
    ["2 medium zucchini", ["summer-squash"]],
    ["1 pint cherry tomatoes", ["tomatoes"]],
    ["2 pounds Yukon Gold potatoes", ["potatoes"]],
    ["2 sweet potatoes", ["sweet-potatoes"]],
    ["1 cup fresh or frozen blueberries", ["blueberries"]],
    ["1 (15 oz) can pumpkin puree", ["pumpkins"]],
    ["1/2 cup pomegranate seeds", ["pomegranates"]],
    ["1 celery root, peeled", ["celeriac"]],
    ["kale or spinach, 4 cups", ["kale", "spinach"]],
  ])("counts %s", (line, keys) => {
    expect(forLine(line)).toEqual(keys);
  });

  it.each([
    "1 (14 oz) can diced tomatoes",
    "2 tablespoons tomato paste",
    "10 oz frozen spinach, thawed",
    "1/2 cup dried cranberries",
    "1/2 cup sun-dried tomatoes",
    "1 cup apple cider",
    "1 tablespoon cider vinegar",
    "1 cup unsweetened applesauce",
    "2 tablespoons cornstarch",
    "1 cup cornmeal",
    "1 teaspoon fennel seeds",
    "1 cup black-eyed peas",
    "1 maraschino cherry",
    "2 tablespoons prepared horseradish",
    "1 tablespoon raspberry jam",
    "1 cup potato chips",
    "salt and pepper",
  ])("leaves out %s", (line) => {
    expect(forLine(line)).toEqual([]);
  });

  it("takes an onion or a lemon only when the recipe is named for it", () => {
    expect(forLine("2 yellow onions, sliced")).toEqual([]);
    expect(forLine("2 yellow onions", "French Onion Soup")).toEqual(["onions"]);
    expect(forLine("1/4 cup lemon juice")).toEqual([]);
    expect(forLine("1/4 cup lemon juice", "Lemon Bars")).toEqual(["lemons"]);
    expect(forLine("1 tablespoon ground ginger", "Gingerbread")).toEqual([]);
  });

  it("skips headings, garnishes and the option not taken", () => {
    const rows = recipesByProduce([
      recipe("Soup", ["Apples", "1 cup water"], { ingredientHeadings: [0] }),
      recipe("Pie", ["3 pears", "3 apples"], { ingredientAlternates: [1] }),
      recipe("Punch", ["1 apple, sliced, for garnish"]),
    ]);
    expect([...rows.keys()]).toEqual(["pears"]);
  });

  it("puts its namesakes first, dishes before drinks, then the newest", () => {
    const rows = recipesByProduce(
      [
        recipe("Apple Pie", ["6 apples"], { image: "a.jpg" }),
        recipe("Apple Sangria", ["2 apples"], { image: "b.jpg" }),
        recipe("Pork Chops", ["2 apples"], { image: "c.jpg" }),
        recipe("Apple Crisp", ["6 apples"], { image: "d.jpg" }),
        recipe("Apple Slaw", ["2 apples"]),
      ],
      ({ name }) => name.includes("Sangria"),
    );
    expect(rows.get("apples")?.map(({ name }) => name)).toEqual([
      "Apple Crisp",
      "Apple Pie",
      "Apple Slaw",
      "Apple Sangria",
      "Pork Chops",
    ]);
  });
});

describe("a month", () => {
  const book = recipesByProduce([
    ...Array.from({ length: 6 }, (_, n) => recipe(`Apple ${n}`, ["3 apples"])),
    recipe("Cranberry Relish", ["12 oz fresh cranberries"]),
  ]);
  const keys = (items: { key: string }[]) => items.map(({ key }) => key);
  const items = seasonItems("new-england", book);

  it("shows what's grown here, then what comes from farther away", () => {
    const view = monthView(items, DECEMBER);
    /* The shortest season first. */
    expect(keys(view.here)).toEqual(["cranberries", "apples"]);
    expect(view.here.map(({ last }) => last)).toEqual([true, false]);
    expect(keys(view.away)).toEqual(
      expect.arrayContaining(["oranges", "grapefruit", "cabbage", "beets"]),
    );
    expect(keys(view.away)).not.toContain("tomatoes");
    expect(keys(view.always)).toEqual(
      expect.arrayContaining(["potatoes", "mushrooms", "carrots", "onions"]),
    );
  });

  it("never shows a thing twice", () => {
    for (const region of Object.keys(REGIONS) as RegionKey[]) {
      const each = seasonItems(region, book);
      for (let month = 0; month < 12; month += 1) {
        const { here, away, always, next, nextAway } = monthView(each, month);
        const now = keys([...here, ...away, ...always]);
        expect(new Set(now).size).toBe(now.length);
        const soon = keys([...next, ...nextAway]);
        expect(new Set(soon).size).toBe(soon.length);
      }
    }
  });

  it("says what next month brings", () => {
    expect(keys(monthView(items, 4).next)).toEqual(
      expect.arrayContaining(["strawberries", "peas", "beets"]),
    );
    expect(keys(monthView(items, 4).nextAway)).toContain("cherries");
    expect(keys(monthView(items, JANUARY).next)).toEqual([]);
  });

  it("caps a thing's recipes and counts the rest", () => {
    const apples = items.find(({ key }) => key === "apples");
    expect(apples?.recipes).toHaveLength(4);
    expect(apples?.more).toBe(2);
  });

  it("has nothing farther away than the whole country", () => {
    const view = monthView(seasonItems(COUNTRY_KEY, book), JULY);
    expect(keys(view.here)).toContain("watermelon");
    expect(view.away).toEqual([]);
    expect(view.nextAway).toEqual([]);
  });
});
