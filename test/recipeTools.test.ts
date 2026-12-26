import { describe, expect, it } from "vitest";
import { recipeIndexValue } from "recipe-website-common/controller/recipeContentConfig";
import type { Recipe } from "recipe-website-common/controller/types";
import {
  KITCHEN_TOOLS,
  toolIds,
  toolPhraseAt,
  usesTool,
} from "recipe-website-common/util/kitchenTools";
import { toolOptions } from "recipe-website-common/components/SearchForm/QueryAutocomplete";
import { recipeTools } from "recipe-website-common/util/recipeTools";

/** The tools of a recipe with these steps (each its own entry). */
const steps = (...texts: string[]) =>
  recipeTools({ name: "R", instructions: texts.map((text) => ({ text })) });

describe("recipeTools: what the steps say", () => {
  it.each<[string, string[]]>([
    ["Add everything to the slow cooker.", ["slow-cooker"]],
    ["Cook in a Crock-Pot on low for 8 hours.", ["slow-cooker"]],
    ["Pressure cook on high for 10 minutes.", ["pressure-cooker"]],
    ["Set the Instant Pot® to sauté.", ["pressure-cooker"]],
    ["Air-fry at 400°F for 12 minutes.", ["air-fryer"]],
    [
      "In the bowl of a stand mixer fitted with the paddle attachment, beat the butter.",
      ["mixer", "stand-mixer"],
    ],
    ["Beat with an electric hand mixer.", ["mixer", "hand-mixer"]],
    ["Pulse in a food processor until fine.", ["food-processor"]],
    ["Purée with an immersion blender.", ["blender", "immersion-blender"]],
    ["Preheat the oven to 350°F.", ["oven"]],
    ["Bake for 20 minutes.", ["oven"]],
    ["Preheat the grill, then grill the corn.", ["grill"]],
    ["Heat the oil in a large Dutch oven.", ["dutch-oven"]],
    ["Whisk by hand in a mixing bowl.", []],
    ["Use an oven-safe skillet.", []],
    ["Sear it in a grill pan.", []],
    ["Serve with grilled bread and baked beans.", []],
  ])("%s", (text, tools) => {
    expect(steps(text)).toEqual(tools);
  });

  it("reads a mixer from a speed, when no other machine is running", () => {
    expect(steps("Beat butter and sugar on medium-high speed.")).toEqual([
      "mixer",
    ]);
    expect(
      steps("Add it all to a blender.", "Mix on high speed for a minute."),
    ).toEqual(["blender"]);
  });

  it("does not count a tool it says it doesn't use", () => {
    expect(steps("Stir it together, no mixer needed.")).toEqual([]);
    expect(steps("You don't need a stand mixer for this.")).toEqual([]);
    expect(steps("Use a fork instead of a blender.")).toEqual([]);
  });
});

describe("recipeTools: what it can be made without", () => {
  it.each<[string, string[]]>([
    ["Knead the dough, by hand or mixer, until smooth.", ["mixer?"]],
    ["Beat with a hand mixer or whisk.", ["mixer?", "hand-mixer?"]],
    [
      "Whip in stand mixer or shake in a jar until it separates.",
      ["mixer?", "stand-mixer?"],
    ],
    ["Blend in a blender or food processor.", ["food-processor?", "blender?"]],
    ["Whisk until smooth, or use a blender.", ["blender?"]],
    ["Heat in a Dutch oven or large pot.", ["dutch-oven?"]],
    ["If using a stand mixer, knead on low.", ["mixer?", "stand-mixer?"]],
    ["Bake or grill until charred.", ["grill?", "oven?"]],
    ["Use a kitchen torch or the broiler.", ["kitchen-torch?", "oven?"]],
    ["Heat a skillet (cast iron works well).", ["cast-iron?"]],
    ["Switch to the dough hook or knead by hand.", ["mixer?", "stand-mixer?"]],
  ])("%s", (text, tools) => {
    expect(steps(text)).toEqual(tools);
  });

  it("two kinds of mixer are still a mixer", () => {
    expect(steps("Beat with a stand mixer or a hand mixer.")).toEqual([
      "mixer",
      "stand-mixer?",
      "hand-mixer?",
    ]);
    /* The paddle belongs to the one of the two that has it. */
    expect(
      steps(
        "Using a hand mixer or a stand mixer fitted with a paddle attachment, beat it.",
      ),
    ).toEqual(["mixer", "stand-mixer?", "hand-mixer?"]);
    expect(steps("Using a hand or stand mixer, cream the butter.")).toEqual([
      "mixer",
    ]);
  });

  it("an or that offers nothing else changes nothing", () => {
    expect(steps("Beat with the mixer 3 minutes or until fluffy.")).toEqual([
      "mixer",
    ]);
    expect(steps("Bake in a 9x5 or a loaf pan for 5 or 6 minutes.")).toEqual([
      "oven",
    ]);
    expect(
      steps("Use a stand mixer with the paddle or whisk attachment."),
    ).toEqual(["mixer", "stand-mixer"]);
    expect(steps("Bake until golden, with sugar on top if you like.")).toEqual([
      "oven",
    ]);
  });

  it("the mixer, after a way without one, is the same mixer", () => {
    expect(
      steps(
        "Beat the eggs with a mixer or a whisk.",
        "With the mixer on low, add the flour.",
      ),
    ).toEqual(["mixer?"]);
    expect(
      steps(
        "Beat the eggs with a mixer or a whisk.",
        "Whip the cream with a mixer.",
      ),
    ).toEqual(["mixer"]);
  });

  it("a line that says how to do without spares it everywhere", () => {
    expect(
      steps(
        "Knead in a stand mixer for 5 minutes.",
        "If you don't have a stand mixer, knead by hand.",
      ),
    ).toEqual(["mixer?", "stand-mixer?"]);
    expect(
      steps(
        "Knead in a stand mixer. Alternatively, knead by hand for 10 minutes.",
      ),
    ).toEqual(["mixer?", "stand-mixer?"]);
    expect(
      recipeTools({
        name: "Pesto",
        instructions: [{ text: "Pulse in a food processor." }],
        notes: ["If you don't have a food processor, chop it by hand."],
      }),
    ).toEqual(["food-processor?"]);
  });

  it("a note's tool is another way to make it", () => {
    expect(
      recipeTools({
        name: "Chili",
        instructions: [{ text: "Simmer for an hour." }],
        notes: ["Slow cooker: cook on low for 6 hours."],
      }),
    ).toEqual(["slow-cooker?"]);
    /* The search for the words found these before; it still does. */
    expect(
      recipeTools({ name: "Chili", description: "Great in a slow cooker." }),
    ).toEqual(["slow-cooker?"]);
  });

  it("of several methods, only what all of them use is needed", () => {
    const instructions = [
      { name: "Prep", instructions: [{ text: "Pulse in a food processor." }] },
      {
        name: "Slow Cooker Method",
        instructions: [{ text: "Cook on low. Broil at the end." }],
      },
      {
        name: "Stovetop Method",
        instructions: [{ text: "Simmer, then broil." }],
      },
    ];
    expect(recipeTools({ name: "Ribs", instructions })).toEqual([
      "slow-cooker?",
      "food-processor",
      "oven",
    ]);
    expect(
      steps("Season the pork.", "Slow cooker: cook on low for 8 hours."),
    ).toEqual(["slow-cooker?"]);
  });

  it("of a set of options, only what every option uses is needed", () => {
    const instructions = [
      {
        name: "Bagels",
        choice: "Then make",
        instructions: [{ text: "Bake for 20 minutes." }],
      },
      {
        name: "Flatbread",
        choice: "Then make",
        instructions: [{ text: "Cook on the grill." }],
      },
    ];
    expect(recipeTools({ name: "Dough", instructions })).toEqual([
      "grill?",
      "oven?",
    ]);
  });
});

describe("recipeTools: the name, tags, equipment and drinks", () => {
  it("a name or a tag says it is needed", () => {
    expect(recipeTools({ name: "Slow Cooker Chili" })).toEqual(["slow-cooker"]);
    expect(recipeTools({ name: "Chili", tags: ["slow-cooker"] })).toEqual([
      "slow-cooker",
    ]);
    expect(recipeTools({ name: "No-Mixer Cookies" })).toEqual([]);
    expect(recipeTools({ name: "No-Bake Cheesecake" })).toEqual([]);
  });

  it("an equipment list counts, and other lines don't", () => {
    expect(
      recipeTools({
        name: "Custard",
        ingredients: [
          { ingredient: "1 cup blender hollandaise" },
          { type: "heading", ingredient: "Special equipment" },
          { ingredient: "a kitchen torch" },
        ],
      }),
    ).toEqual(["kitchen-torch"]);
  });

  it("a blended drink needs a blender, and a drink's mixer is the tonic", () => {
    expect(
      recipeTools({
        name: "Frozen Daiquiri",
        drink: { method: "blend" },
        instructions: [{ text: "Blend with ice." }],
      }),
    ).toEqual(["blender"]);
    expect(
      recipeTools({
        name: "Highball",
        drink: { method: "build" },
        instructions: [{ text: "Top with your mixer." }],
      }),
    ).toEqual([]);
  });

  it("the index carries them, and nothing when there are none", () => {
    const recipe = {
      name: "Bread",
      date: 1,
      instructions: [{ text: "Bake it." }],
    } as Recipe;
    expect(recipeIndexValue(recipe).tools).toEqual(["oven"]);
    expect(
      recipeIndexValue({ ...recipe, instructions: [] }),
    ).not.toHaveProperty("tools");
  });
});

describe("kitchenTools: names", () => {
  it("no name belongs to two tools, and every parent exists", () => {
    const names = KITCHEN_TOOLS.flatMap((tool) => tool.names);
    expect(new Set(names).size).toBe(names.length);
    for (const { of } of KITCHEN_TOOLS) {
      if (of) expect(KITCHEN_TOOLS.some(({ id }) => id === of)).toBe(true);
    }
  });

  it("reads a name, another name, a list and a name being typed", () => {
    expect(toolIds("slow cooker")).toEqual(["slow-cooker"]);
    expect(toolIds("slow-cooker")).toEqual(["slow-cooker"]);
    expect(toolIds("crockpots")).toEqual(["slow-cooker"]);
    expect(toolIds("mixer or blender")).toEqual(["mixer", "blender"]);
    expect(toolIds("proc")).toEqual(["food-processor"]);
    expect(toolIds("zither")).toEqual([]);
  });

  it("uses it, and needs it", () => {
    expect(usesTool(["mixer?"], "mixer")).toBe(true);
    expect(usesTool(["mixer?"], "mixer", true)).toBe(false);
    expect(usesTool(["mixer"], "mixer", true)).toBe(true);
    expect(usesTool(undefined, "mixer")).toBe(false);
  });

  it.each<[string, string, boolean]>([
    ["slow cooker", "slow cooker", false],
    ["slow cooker recipes", "slow cooker", false],
    ["in the instant pot", "instant pot", false],
    ["on the grill", "grill", false],
    ["no mixer", "mixer", true],
    ["no oven", "oven", true],
    ["without a food processor", "food processor", true],
    ["without using an oven", "oven", true],
    ["that dont need a mixer", "mixer", true],
    ["no mixer or blender", "mixer or blender", true],
    ["no mixer, blender or oven", "mixer or blender or oven", true],
    ["slow cooker or instant pot", "slow cooker or instant pot", false],
  ])("%s", (text, value, negated) => {
    expect(toolPhraseAt(text)).toEqual({
      length: text.length,
      value,
      negated,
    });
  });

  it.each([
    "grill",
    "oven",
    "grilled cheese",
    "mixed nuts",
    "no sugar",
    "slow",
  ])("%s is words", (text) => {
    expect(toolPhraseAt(text)).toBeUndefined();
  });
});

describe("toolOptions: what tool: suggests", () => {
  const recipes = [
    { tools: ["mixer", "stand-mixer"] },
    { tools: ["mixer?"] },
    { tools: ["slow-cooker"] },
    {},
  ];
  const offered = (prefix: string) =>
    toolOptions(prefix, recipes).map(({ label, count }) => `${label} ${count}`);

  it("offers what some recipe uses, by any name, most used first", () => {
    expect(offered("")).toEqual(["Mixer 2", "Slow cooker 1", "Stand mixer 1"]);
    expect(offered("crock")).toEqual(["Slow cooker 1"]);
    expect(offered("air")).toEqual([]);
    /* Typed out: only the narrower kind is left to offer. */
    expect(offered("mixer")).toEqual(["Stand mixer 1"]);
    expect(toolOptions("slow", recipes)[0].replacement).toBe(
      'tool:"slow cooker"',
    );
  });
});
