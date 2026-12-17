/**
 * 62n: "Add groups from the source" — the card reader (`cardGroups`), the
 * laying of groups on a recipe's lines (`lineGroups`), the model's checked
 * grouping (`groupLines`, a stand-in model only) and the job's seat
 * (`readGroups`, with the page given: nothing is fetched).
 */
import { readFileSync } from "fs";
import { join, resolve } from "path";
import { describe, expect, it, vi } from "vitest";
import {
  cardGroups,
  withSourceGroups,
} from "../websites/recipe-website/common/util/cardGroups";
import {
  applySourceGroups,
  groupIngredients,
  groupSteps,
  matchScore,
  unmatchedWords,
  type SourceGroups,
} from "../websites/recipe-website/common/util/lineGroups";
import { createIngredient } from "../websites/recipe-website/common/util/parseIngredients";
import type {
  Ingredient,
  InstructionEntry,
} from "../websites/recipe-website/common/controller/types";
import {
  checkGroupsAnswer,
  groupLinesWithModel,
} from "../websites/recipe-website/editor/controller/llm/groupLines";
import { readGroups } from "../websites/recipe-website/editor/controller/curation/fillGroups";
import { formatGroups } from "../websites/recipe-website/editor/cli/commands/fill";
import type { ChatJsonResult } from "../websites/recipe-website/editor/controller/llm/client";

const FIXTURES = resolve(__dirname, "fixtures/groups");
const page = (name: string) =>
  readFileSync(join(FIXTURES, `${name}.html`), "utf8");

/** Lines as an import stores them (`Multiplyable` markup and all). */
const lines = (...texts: string[]): Ingredient[] =>
  texts.map((text) => createIngredient(text)!);

const TART_LINES = [
  "1 1/4 cups all-purpose flour",
  "1/2 cup cold butter (cubed)",
  "2 tablespoons sugar",
  "3 large eggs",
  "1/2 cup lemon juice",
  "3/4 cup sugar",
];
const TART_STEPS: InstructionEntry[] = [
  { text: "Rub the butter into the flour and sugar." },
  { text: "Press into the tin and bake 15 minutes." },
  { text: "Whisk the eggs, juice and sugar." },
  { text: "Pour into the crust and bake 20 minutes." },
];

describe("cardGroups (62n)", () => {
  it("reads WP Recipe Maker's ingredient and step groups", () => {
    const card = cardGroups(page("wprm"));
    expect(card?.plugin).toBe("WP Recipe Maker");
    expect(card?.ingredients?.map((section) => section.name)).toEqual([
      "For the crust",
      "For the filling",
    ]);
    expect(card?.ingredients?.[0].lines).toEqual([
      "1 ¼ cups all-purpose flour",
      "½ cup cold butter cubed",
      "2 tablespoons sugar",
    ]);
    expect(card?.steps?.map((section) => section.name)).toEqual([
      "Crust",
      "Filling",
    ]);
    expect(card?.steps?.[1].lines).toEqual([
      "Whisk the eggs, juice and sugar.",
      "Pour into the crust and bake 20 minutes.",
    ]);
  });

  it("reads Tasty Recipes' bold paragraphs, colon and all", () => {
    const card = cardGroups(page("tasty"));
    expect(card?.plugin).toBe("Tasty Recipes");
    expect(card?.ingredients?.map((section) => section.name)).toEqual([
      "Biscuits",
      "Berries",
    ]);
    expect(card?.ingredients?.[1].lines).toEqual([
      "1 lb strawberries, sliced",
      "2 tbsp sugar",
    ]);
    /* One unnamed list of steps is no grouping. */
    expect(card?.steps).toBeUndefined();
    expect(card?.lists).toEqual(["ingredients", "steps"]);
  });

  it("reads a plain card's h4 headings after its Ingredients heading", () => {
    const card = cardGroups(page("plain-card"));
    expect(card?.plugin).toBe("the recipe card");
    expect(card?.ingredients).toEqual([
      { lines: ["1 lb chicken thighs", "1 tsp cumin"] },
      {
        name: "For the salsa",
        lines: ["2 tomatoes, diced", "1/2 onion, diced", "1 lime"],
      },
      { name: "To serve", lines: ["8 tortillas"] },
    ]);
  });

  it("says a card lists its ingredients flat, and a page with no card has none", () => {
    const flat = cardGroups(page("flat-card"));
    expect(flat?.plugin).toBe("Mediavine Create");
    expect(flat?.ingredients).toBeUndefined();
    expect(flat?.lists).toContain("ingredients");
    expect(cardGroups(page("no-card"))).toBeUndefined();
  });

  it("keeps the card's groups beside an import's flat reading", () => {
    const reading: {
      recipe: {
        ingredients: Ingredient[];
        instructions: InstructionEntry[];
        sourceGroups?: SourceGroups;
      };
      warnings: string[];
    } = {
      recipe: { ingredients: lines(...TART_LINES), instructions: TART_STEPS },
      warnings: [],
    };
    const kept = withSourceGroups(reading, page("wprm"));
    expect(kept.recipe.sourceGroups?.how).toBe("card");
    expect(kept.recipe.sourceGroups?.by).toBe("WP Recipe Maker");
    /* Nothing applied: the lines are as they were. */
    expect(kept.recipe.ingredients).toBe(reading.recipe.ingredients);
    /* A card listing its ingredients flat: no groups, said as none. */
    expect(
      withSourceGroups(reading, page("flat-card")).recipe.sourceGroups,
    ).toEqual({ how: "card", by: "Mediavine Create" });
    /* No card the code reads, or a reading already grouped: as it was. */
    expect(withSourceGroups(reading, page("no-card"))).toBe(reading);
    const grouped = {
      ...reading,
      recipe: {
        ...reading.recipe,
        ingredients: [
          { ingredient: "Crust:", type: "heading" as const },
          ...reading.recipe.ingredients,
        ],
        instructions: [{ name: "All", instructions: [{ text: "Bake." }] }],
      },
    };
    expect(withSourceGroups(grouped, page("wprm"))).toBe(grouped);
  });
});

describe("lineGroups (62n)", () => {
  it("matches a line through markup, unit spellings and fractions", () => {
    const stored = createIngredient("1 1/4 cups all-purpose flour")!.ingredient;
    expect(stored).toContain("Multiplyable");
    expect(matchScore(stored, "1 ¼ cups all-purpose flour")).toBe(3);
    expect(matchScore("1 c. flour", "1 cup flour")).toBe(3);
    expect(matchScore("2 Tbsp sugar", "2 tablespoons sugar")).toBe(3);
    expect(
      matchScore("1/2 cup butter", "1/2 cup cold butter cubed"),
    ).toBeGreaterThan(0);
    expect(matchScore("salt", "1 lb chicken thighs")).toBe(0);
  });

  it("puts headings in around the lines, never changing one", () => {
    const ingredients = lines(...TART_LINES);
    const card = cardGroups(page("wprm"))!;
    const grouped = groupIngredients(ingredients, card.ingredients);
    expect(grouped.status).toBe("grouped");
    expect(grouped.moved).toBe(false);
    expect(grouped.list?.map((line) => line.ingredient)).toEqual([
      "For the crust:",
      ingredients[0].ingredient,
      ingredients[1].ingredient,
      ingredients[2].ingredient,
      "For the filling:",
      ingredients[3].ingredient,
      ingredients[4].ingredient,
      ingredients[5].ingredient,
    ]);
    expect(grouped.list?.[0]).toEqual({
      ingredient: "For the crust:",
      type: "heading",
    });
    /* The line objects themselves, untouched. */
    expect(grouped.list?.[1]).toBe(ingredients[0]);
    expect(grouped.placed).toBe(6);
  });

  it("leaves a line that matches nothing where it is, and says so", () => {
    const ingredients = lines(
      "1 1/4 cups all-purpose flour",
      "a pinch of saffron",
      "1/2 cup cold butter (cubed)",
      "2 tablespoons sugar",
      "3 large eggs",
      "1/2 cup lemon juice",
      "3/4 cup sugar",
    );
    const grouped = groupIngredients(
      ingredients,
      cardGroups(page("wprm"))!.ingredients,
    );
    expect(grouped.status).toBe("grouped");
    expect(grouped.list?.map((line) => line.ingredient)[2]).toBe(
      ingredients[1].ingredient,
    );
    expect(grouped.unmatched).toEqual(["a pinch of saffron"]);
    expect(grouped.list).toHaveLength(ingredients.length + 2);
  });

  it("moves lines under their groups when the recipe's order differs", () => {
    const ingredients = lines(
      "3 large eggs",
      "1 1/4 cups all-purpose flour",
      "1/2 cup lemon juice",
      "1/2 cup cold butter (cubed)",
      "a pinch of saffron",
    );
    const grouped = groupIngredients(
      ingredients,
      cardGroups(page("wprm"))!.ingredients,
    );
    expect(grouped.status).toBe("grouped");
    expect(grouped.moved).toBe(true);
    expect(grouped.list?.map((line) => line.ingredient)).toEqual([
      "For the crust:",
      ingredients[1].ingredient,
      ingredients[3].ingredient,
      "For the filling:",
      ingredients[0].ingredient,
      ingredients[2].ingredient,
      ingredients[4].ingredient,
    ]);
  });

  it("pairs a line the page has twice by occurrence, first with first (review 1)", () => {
    const sections = [
      {
        name: "For the crust",
        lines: ["1 egg", "1 cup flour", "1/2 cup butter"],
      },
      {
        name: "For the filling",
        lines: ["1 egg", "1 cup sugar", "2 cups milk"],
      },
    ];
    const ingredients = lines(
      "kosher salt",
      "pinch nutmeg",
      "1 egg",
      "1 cup flour",
      "1/2 cup butter",
      "1 egg",
      "1 cup sugar",
      "2 cups milk",
    );
    const grouped = groupIngredients(ingredients, sections);
    expect(grouped.status).toBe("grouped");
    expect(grouped.moved).toBe(false);
    expect(grouped.list).toEqual([
      ingredients[0],
      ingredients[1],
      { ingredient: "For the crust:", type: "heading" },
      ingredients[2],
      ingredients[3],
      ingredients[4],
      { ingredient: "For the filling:", type: "heading" },
      ingredients[5],
      ingredients[6],
      ingredients[7],
    ]);
    expect(grouped.unmatched).toEqual(["kosher salt", "pinch nutmeg"]);
    expect(grouped.leading).toBe(2);
  });

  it("pairs a line twice in one group in order (review 1)", () => {
    const sections = [
      { name: "Dough", lines: ["1 egg", "2 cups flour", "1 egg"] },
      { name: "Glaze", lines: ["1 cup powdered sugar", "2 tbsp milk"] },
    ];
    const ingredients = lines(
      "1 egg",
      "2 cups flour",
      "1 egg",
      "1 cup powdered sugar",
      "2 tbsp milk",
    );
    const grouped = groupIngredients(ingredients, sections);
    expect(grouped.moved).toBe(false);
    expect(grouped.list?.map((line) => line.ingredient)).toEqual([
      "Dough:",
      ingredients[0].ingredient,
      ingredients[1].ingredient,
      ingredients[2].ingredient,
      "Glaze:",
      ingredients[3].ingredient,
      ingredients[4].ingredient,
    ]);
  });

  it("keeps unmatched lines ahead of the first heading when lines move (review 1)", () => {
    const ingredients = lines(
      "kosher salt",
      "3 large eggs",
      "1 1/4 cups all-purpose flour",
      "1/2 cup lemon juice",
      "1/2 cup cold butter (cubed)",
      "a pinch of saffron",
    );
    const grouped = groupIngredients(
      ingredients,
      cardGroups(page("wprm"))!.ingredients,
    );
    expect(grouped.moved).toBe(true);
    expect(grouped.list?.map((line) => line.ingredient)).toEqual([
      ingredients[0].ingredient,
      "For the crust:",
      ingredients[2].ingredient,
      ingredients[4].ingredient,
      "For the filling:",
      ingredients[1].ingredient,
      ingredients[3].ingredient,
      ingredients[5].ingredient,
    ]);
    expect(grouped.leading).toBe(1);
    expect(unmatchedWords(grouped)).toBe(
      "kept ahead of the first group: kosher salt; after the last group: a pinch of saffron",
    );
  });

  it("gives the lines before the page's first heading no heading", () => {
    const ingredients = lines(
      "1 lb chicken thighs",
      "1 tsp ground cumin",
      "2 tomatoes, diced",
      "1/2 onion, diced",
      "1 lime",
      "8 small tortillas",
    );
    const grouped = groupIngredients(
      ingredients,
      cardGroups(page("plain-card"))!.ingredients,
    );
    expect(grouped.headings).toEqual(["For the salsa", "To serve"]);
    expect(grouped.list?.[0]).toBe(ingredients[0]);
    expect(grouped.list?.[2]).toEqual({
      ingredient: "For the salsa:",
      type: "heading",
    });
  });

  it("leaves an already grouped list alone", () => {
    const ingredients = [
      { ingredient: "Crust:", type: "heading" as const },
      ...lines(...TART_LINES),
    ];
    const grouped = groupIngredients(
      ingredients,
      cardGroups(page("wprm"))!.ingredients,
    );
    expect(grouped.status).toBe("already");
    expect(grouped.list).toBeUndefined();
    const steps = groupSteps(
      [{ name: "Crust", instructions: [{ text: "Bake." }] }],
      cardGroups(page("wprm"))!.steps,
    );
    expect(steps.status).toBe("already");
  });

  it("says no-match when the source's groups are another recipe's", () => {
    const grouped = groupIngredients(
      lines("1 cup rice", "2 cups water", "1 tsp salt"),
      cardGroups(page("wprm"))!.ingredients,
    );
    expect(grouped.status).toBe("no-match");
    expect(grouped.unmatched).toHaveLength(3);
  });

  it("groups flat steps, keeping each step whole", () => {
    const steps: InstructionEntry[] = TART_STEPS.map((step, index) =>
      index === 0 ? { ...step, uses: ["butter", "flour"] } : step,
    );
    const grouped = groupSteps(steps, cardGroups(page("wprm"))!.steps);
    expect(grouped.status).toBe("grouped");
    expect(grouped.list).toEqual([
      { name: "Crust", instructions: [steps[0], steps[1]] },
      { name: "Filling", instructions: [steps[2], steps[3]] },
    ]);
    expect(
      (grouped.list?.[0] as { instructions: unknown[] }).instructions[0],
    ).toBe(steps[0]);
  });

  it("lays both lists at once", () => {
    const card = cardGroups(page("wprm"))!;
    const applied = applySourceGroups(
      { ingredients: lines(...TART_LINES), instructions: TART_STEPS },
      { ingredients: card.ingredients, steps: card.steps },
    );
    expect(applied.changed).toBe(true);
    expect(applied.ingredients.headings).toEqual([
      "For the crust",
      "For the filling",
    ]);
    expect(applied.steps.headings).toEqual(["Crust", "Filling"]);
  });
});

const CRUMBLE_LINES = [
  "4 apples",
  "2 tbsp sugar",
  "1 tsp cinnamon",
  "1 cup flour",
  "1/2 cup butter",
  "1/2 cup oats",
];
const CRUMBLE_TEXT =
  "Apple Crumble\nFor the apples: 4 apples, 2 tbsp sugar, 1 tsp cinnamon.\nFor the topping: 1 cup flour, 1/2 cup butter, 1/2 cup oats.";

describe("the model's grouping, checked (62n)", () => {
  const good = {
    groups: [
      { heading: "For the apples:", lines: [0, 1, 2] },
      { heading: "For the topping", lines: [3, 4, 5] },
    ],
  };

  it("takes headings from the page and every line once, in order", () => {
    const checked = checkGroupsAnswer(good, CRUMBLE_LINES, CRUMBLE_TEXT);
    expect(checked.warnings).toEqual([]);
    expect(checked.sections).toEqual([
      { name: "For the apples", lines: CRUMBLE_LINES.slice(0, 3) },
      { name: "For the topping", lines: CRUMBLE_LINES.slice(3) },
    ]);
  });

  it("refuses an invented heading", () => {
    const checked = checkGroupsAnswer(
      { groups: [good.groups[0], { heading: "Streusel", lines: [3, 4, 5] }] },
      CRUMBLE_LINES,
      CRUMBLE_TEXT,
    );
    expect(checked.sections).toBeUndefined();
    expect(checked.warnings[0]).toMatch(/"Streusel" is not on the page/);
  });

  it("refuses a missing, a repeated or an invented line number", () => {
    const answer = (second: number[]) => ({
      groups: [good.groups[0], { heading: "For the topping", lines: second }],
    });
    expect(
      checkGroupsAnswer(answer([3, 4]), CRUMBLE_LINES, CRUMBLE_TEXT)
        .warnings[0],
    ).toMatch(/left out 1 of the 6 lines/);
    expect(
      checkGroupsAnswer(answer([2, 3, 4, 5]), CRUMBLE_LINES, CRUMBLE_TEXT)
        .warnings[0],
    ).toMatch(/line 2 in twice/);
    expect(
      checkGroupsAnswer(answer([3, 4, 5, 6]), CRUMBLE_LINES, CRUMBLE_TEXT)
        .warnings[0],
    ).toMatch(/line 6, which is not one of the 6/);
    expect(
      checkGroupsAnswer(answer([3, 5, 4]), CRUMBLE_LINES, CRUMBLE_TEXT)
        .warnings[0],
    ).toMatch(/out of order/);
    expect(
      checkGroupsAnswer({ nope: true }, CRUMBLE_LINES, CRUMBLE_TEXT).sections,
    ).toBeUndefined();
  });

  it("asks a stand-in model, never a real one", async () => {
    const chat = vi.fn(
      async (): Promise<ChatJsonResult> =>
        ({ data: good, model: "stand-in" }) as unknown as ChatJsonResult,
    );
    const read = await groupLinesWithModel(CRUMBLE_LINES, CRUMBLE_TEXT, {
      config: {
        api: "ollama",
        url: "http://127.0.0.1:1",
        model: "stand-in",
      } as never,
      chat,
    });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(read.sections?.map((section) => section.name)).toEqual([
      "For the apples",
      "For the topping",
    ]);
  });
});

describe("readGroups (62n), the page given", () => {
  const fetched = (html: string) => ({
    html,
    status: 200,
    ok: true,
    finalUrl: "https://example.com/recipe",
  });

  it("reads the card by code and asks no model", async () => {
    const groupLines = vi.fn();
    const result = await readGroups(
      {
        url: "https://example.com/recipe",
        ingredients: lines(...TART_LINES),
        instructions: TART_STEPS,
      },
      { page: fetched(page("wprm")), groupLines },
    );
    expect(groupLines).not.toHaveBeenCalled();
    expect(result.groups?.how).toBe("card");
    /* No model was asked: the job names none (review 5). */
    expect(result.modelAsked).toBeUndefined();
    expect(result.ingredients.status).toBe("grouped");
    expect(result.steps.status).toBe("grouped");
    expect(result.patch.ingredients?.[0]).toEqual({
      ingredient: "For the crust:",
      type: "heading",
    });
    expect(result.patch.instructions?.[0]).toEqual({
      name: "Crust",
      instructions: [
        { text: TART_STEPS[0].text },
        { text: (TART_STEPS[1] as { text: string }).text },
      ],
    });
  });

  it("keeps a line's fill-ins in the patch (65k2 review)", async () => {
    const ingredients = lines(...TART_LINES).map((line, at) =>
      at === 4
        ? { ...line, fills: [{ name: "citrus", words: "lemon" }] }
        : line,
    );
    const result = await readGroups(
      {
        url: "https://example.com/recipe",
        ingredients,
        instructions: TART_STEPS,
      },
      { page: fetched(page("wprm")), groupLines: vi.fn() },
    );
    expect(result.ingredients.status).toBe("grouped");
    expect(
      result.patch.ingredients?.find(
        (line) => typeof line !== "string" && line.fills,
      ),
    ).toEqual({
      ingredient: ingredients[4].ingredient,
      fills: [{ name: "citrus", words: "lemon" }],
    });
  });

  it("asks the model only when the page has no card the code reads", async () => {
    const groupLines = vi.fn(async (texts: readonly string[]) => ({
      sections: [
        { name: "For the apples", lines: texts.slice(0, 3) },
        { name: "For the topping", lines: texts.slice(3) },
      ],
      model: "stand-in model",
      warnings: [],
    }));
    const result = await readGroups(
      {
        url: "https://example.com/crumble",
        ingredients: lines(...CRUMBLE_LINES),
        instructions: [{ text: "Bake." }],
      },
      { page: fetched(page("no-card")), groupLines },
    );
    expect(groupLines).toHaveBeenCalledTimes(1);
    expect(result.groups).toMatchObject({ how: "model", by: "stand-in model" });
    expect(result.modelAsked).toBe(true);
    expect(result.ingredients.headings).toEqual([
      "For the apples",
      "For the topping",
    ]);
  });

  it("asks no model when the card lists its ingredients flat", async () => {
    const groupLines = vi.fn();
    const result = await readGroups(
      {
        url: "https://example.com/beans",
        ingredients: lines("1 can beans", "1 red onion", "2 tbsp vinegar"),
        instructions: [],
      },
      { page: fetched(page("flat-card")), groupLines },
    );
    expect(groupLines).not.toHaveBeenCalled();
    expect(result.groups).toBeUndefined();
    expect(result.ingredients.status).toBe("none");
    expect(result.warnings?.[0]).toMatch(/without groups/);
    expect(result.patch).toEqual({});
  });

  it("reads nothing for lists already grouped, and refuses a video", async () => {
    const result = await readGroups(
      {
        url: "https://example.com/recipe",
        ingredients: [{ ingredient: "Crust:", type: "heading" }],
        instructions: [{ name: "Crust", instructions: [{ text: "Bake." }] }],
      },
      /* No page given and no fetch made: it never gets that far. */
      {},
    );
    expect(result.ingredients.status).toBe("already");
    expect(result.steps.status).toBe("already");
    await expect(
      readGroups({
        url: "https://www.youtube.com/watch?v=abc",
        ingredients: [],
        instructions: [],
      }),
    ).rejects.toThrow(/not a video/);
  });

  it("is what a form lays over its own lines, by text", () => {
    const groups: SourceGroups = {
      how: "card",
      by: "WP Recipe Maker",
      ...cardGroups(page("wprm"))!,
    };
    /* A line edited a little still matches; one rewritten stays put. */
    const now = lines(
      "1 1/4 cups all-purpose flour",
      "1/2 cup very cold butter",
      "2 tablespoons sugar",
      "3 large eggs",
      "the juice of four lemons",
      "3/4 cup sugar",
    );
    const applied = applySourceGroups({ ingredients: now }, groups);
    expect(applied.ingredients.status).toBe("grouped");
    expect(applied.ingredients.list).toHaveLength(8);
    expect(applied.ingredients.list?.[2]).toBe(now[1]);
    expect(applied.ingredients.unmatched).toEqual(["the juice of four lemons"]);
    /* In place: after the eggs, inside the filling's group. */
    expect(applied.ingredients.list?.[6]).toBe(now[4]);
  });
});

describe("recipes fill --groups' words (62n review 5)", () => {
  const used = {
    use: "local" as const,
    model: "stand-in-model",
    choice: "auto" as const,
    from: "settings" as const,
    why: "gpu-free",
    reason: "GPU free — reading locally",
  };
  const base = {
    groupsOnly: true as const,
    written: false,
    url: "https://example.com/recipe",
    ingredients: {
      status: "grouped" as const,
      headings: ["For the crust", "For the filling"],
      placed: 6,
      total: 6,
      unmatched: [],
      leading: 0,
      moved: false,
    },
    steps: {
      status: "none" as const,
      headings: [],
      placed: 0,
      total: 4,
      unmatched: [],
      leading: 0,
      moved: false,
    },
    patch: {},
  };

  it("names no model for a card read by code", () => {
    const words = formatGroups({
      ...base,
      groups: { how: "card", by: "WP Recipe Maker" },
      modelUsed: used,
    });
    expect(words).toContain("groups read from the page's card");
    expect(words).not.toContain("stand-in-model");
  });

  it("names the model that grouped the lines", () => {
    const words = formatGroups({
      ...base,
      groups: { how: "model", by: "stand-in-model" },
      modelUsed: used,
      modelAsked: true,
    });
    expect(words).toContain("Read with the local model (stand-in-model)");
  });
});
