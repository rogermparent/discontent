/**
 * 65i: "Get ready to cook" — groups read from a recipe's own steps (by code,
 * and by a stand-in model, checked), shared ingredients and reordering, a
 * one-part recipe, the cook view's numbers, and `readyToCook`'s parts on
 * their own (one failing leaves the others). Never a real model; no page is
 * fetched (the recipes have no source, or the page is given).
 */
import { describe, expect, it, vi } from "vitest";
import type {
  Ingredient,
  InstructionEntry,
} from "../websites/recipe-website/common/controller/types";
import { applySourceGroups } from "../websites/recipe-website/common/util/lineGroups";
import {
  checkInferredAnswer,
  cookViewSummary,
  headingInSteps,
  cookViewWords,
  inferGroupsByCode,
  inferOutline,
  linesKept,
  stepOpener,
  stepTimerCount,
  storedUsesKept,
} from "../websites/recipe-website/common/util/stepGroups";
import {
  resolveStepUses,
  stepSection,
  usesLine,
} from "../websites/recipe-website/common/util/stepIngredients";
import { readyTimeClash } from "../websites/recipe-website/common/components/Form/readyMark";
import { inferGroupsWithModel } from "../websites/recipe-website/editor/controller/llm/inferGroups";
import { readyToCook } from "../websites/recipe-website/editor/controller/curation/readyToCook";
import { formatReady } from "../websites/recipe-website/editor/cli/commands/ready";
import type { ChatJsonResult } from "../websites/recipe-website/editor/controller/llm/client";
import type { suggestUses } from "../websites/recipe-website/editor/controller/llm/suggestUses";
import type { estimateTimes } from "../websites/recipe-website/editor/controller/llm/estimateTimes";
import {
  checkUsesAnswer,
  stableAnswers,
  usesOutline,
} from "../websites/recipe-website/common/util/usesSuggestions";

const lines = (...texts: string[]): Ingredient[] =>
  texts.map((ingredient) => ({ ingredient }));
const steps = (...texts: string[]): InstructionEntry[] =>
  texts.map((text) => ({ text }));

/** Ingredient lines under each heading, as the grouped list reads. */
function byHeading(list: readonly Ingredient[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let at = "";
  for (const line of list) {
    if (line.type === "heading") {
      at = line.ingredient.replace(/:$/, "");
      out[at] = [];
    } else {
      (out[at] ??= []).push(line.ingredient);
    }
  }
  return out;
}

/** Step texts under each group name. */
function stepsByGroup(
  list: readonly InstructionEntry[],
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const entry of list) {
    if ("instructions" in entry) {
      out[entry.name] = entry.instructions.map((step) => step.text);
    } else {
      (out[""] ??= []).push(entry.text);
    }
  }
  return out;
}

/* A tart whose steps open their parts, salt listed last and used first in
 * the crust (and again in the filling). */
const TART = {
  name: "Lemon Tart",
  ingredients: lines(
    "1 1/4 cups flour",
    "1/2 cup cold butter",
    "3 large eggs",
    "1/2 cup lemon juice",
    "3/4 cup sugar",
    "1/4 teaspoon salt",
  ),
  instructions: steps(
    "Preheat the oven to 375°F.",
    "Make the crust: rub the butter into the flour with a pinch of the salt. Press into the tin and bake 15 minutes.",
    "For the filling: whisk the eggs, lemon juice and sugar with the rest of the salt.",
    "Pour into the crust and bake 20 minutes.",
  ),
};

/*
 * Citrus Curd Linzer Cookies (Roger's live check, 2026-12-16): its lines
 * copied as stored. The page has no groups; the steps make a brown-butter
 * dough, a citrus curd, then the cookies. Butter, sugar and salt are each
 * listed twice (dough and curd), so the page's matcher names none of them.
 */
const M = (amount: string, rest: string) =>
  `<Multiplyable baseNumber="${amount}" /> ${rest}`;
const LINZER_LINES = lines(
  M("3/4", "cup unsalted butter"),
  M("1 2/3", "cups flour"),
  M("1/4", "tsp salt"),
  M("1/4", "tsp baking powder"),
  M("3/4", "cup sugar"),
  M("1", "tsp vanilla bean paste (or extract)"),
  M("2", "large egg yolks, at room temperature"),
  M("1", "Tbsp milk"),
  M("1/2", "tsp lime zest"),
  M("1/2", "tsp Meyer lemon zest"),
  M("1/2", "tsp orange zest"),
  M("1", "Tbsp lime juice"),
  M("1", "Tbsp Meyer lemon juice"),
  M("1", "Tbsp orange juice"),
  M("1/4", "cup sugar"),
  "pinch of salt",
  M("1", "large egg, at room temperature"),
  M("2", "Tbsp unsalted butter, cut into small pieces"),
  "powdered sugar, for dusting",
);
const LINZER_STEPS = [
  "Cook butter in a heavy saucepan over medium heat, stirring constantly until it foams, turns clear, and then turns a deep brown, about 6 minutes. Pour browned butter into a large mixer bowl and let cool slightly. Whisk together flour, salt, and baking powder in a medium bowl.",
  "Add sugar and vanilla bean paste to mixer bowl with brown butter. Beat at medium speed for 1 minute, until well combined. Beat in egg yolks. Reduce speed to low and gradually add flour mixture just until incorporated. Add milk and mix on low speed until dough comes together in large pieces. Divide dough in half and scrape out onto two pieces of plastic wrap. Shape dough into disks and wrap well. Chill until firm enough to roll easily, about 1 1/2 hours.",
  "While dough chills, make the citrus curd. Whisk together citrus zest, citrus juice, sugar, salt, and egg in a heavy saucepan. Cook over moderately low heat, whisking constantly, until slightly thickened. Add butter a few pieces at a time, whisking constantly until melted, before adding more butter. Continue until curd is smooth and thickened, and coats the back of a spoon (about 5 minutes total). Strain curd through a fine mesh sieve into a bowl. Press a piece of plastic directly on the surface, and chill until cold – at least one hour.",
  "Preheat oven to 350°F and line two baking sheets with silicone mats or parchment paper. Roll out one disk of dough to just shy of 1/4-inch thick on a well floured board, rotating dough frequently to keep from sticking (if dough is too cold to roll easily, let sit at room temperature for 15 minutes). Use a floured 2 1/4-inch fluted biscuit cutter to cut out cookies. Gather scraps, re-roll, and cut until you have 16 cookies. Repeat with remaining disk of dough; use a floured 1-inch round cutter to remove centers from 16 cookies. Place cookies on baking sheets and chill for 15 minutes.",
  "Bake, rotating pans halfway through, for 10 to 12 minutes, until lightly golden and edges are set. Cool for 10 minutes on baking sheets, then transfer to a wire rack to cool completely.",
  "Turn over whole cookies and pipe about 1 teaspoon citrus curd in the center of each cookie (or use an offset spatula). Dust cutout cookies with powdered sugar and sandwich cookies together. Store leftover cookies in an airtight container in the refrigerator.",
];
const LINZER = {
  name: "Citrus Curd Linzer Cookies",
  ingredients: LINZER_LINES,
  instructions: steps(...LINZER_STEPS),
};
const DOUGH = LINZER_LINES.slice(0, 8).map((line) => line.ingredient);
const CURD = LINZER_LINES.slice(8, 18).map((line) => line.ingredient);
const DUSTING = [LINZER_LINES[18].ingredient];

/**
 * The answer Claude (claude-sonnet-5) gave for the linzer cookies in the live
 * check (1-based): its last part is "Assembly", a word no step uses.
 */
const LINZER_ANSWER = {
  groups: [
    { heading: "Dough", ingredients: [1, 2, 3, 4, 5, 6, 7, 8], steps: [1, 2] },
    {
      heading: "Citrus curd",
      ingredients: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
      steps: [3],
    },
    { heading: "Assembly", ingredients: [19], steps: [4, 5, 6] },
  ],
};

const STAND_IN = {
  api: "ollama",
  url: "http://127.0.0.1:1",
  model: "stand-in",
} as never;

/** `inferGroupsWithModel` over a stand-in `chat` answering `data`. */
function modelSaying(data: unknown) {
  const chat = vi.fn(
    async (): Promise<ChatJsonResult> =>
      ({ data, model: "stand-in" }) as unknown as ChatJsonResult,
  );
  const infer: typeof inferGroupsWithModel = (recipe, options) =>
    inferGroupsWithModel(recipe, { ...options, config: STAND_IN, chat });
  return { chat, infer };
}

/** A uses stand-in: each step brings in the lines whose last word it says, first use only. */
const usesStandIn: typeof suggestUses = async (recipe) => {
  const ingredients = recipe.ingredients ?? [];
  const instructions = recipe.instructions ?? [];
  const outline = usesOutline(ingredients, instructions);
  const taken = new Set<number>();
  const answer = {
    steps: outline.steps.map((step) => ({
      step: step.number,
      lines: outline.lines
        .map((index, k) => ({ index, number: k + 1 }))
        .filter(({ index, number }) => {
          const word = ingredients[index].ingredient
            .toLowerCase()
            .split(/[^a-z]+/)
            .filter(Boolean)
            .pop();
          const hit =
            !!word &&
            step.text.toLowerCase().includes(word) &&
            !taken.has(number);
          if (hit) taken.add(number);
          return hit;
        })
        .map(({ number }) => number),
    })),
  };
  const checked = checkUsesAnswer(answer, outline, ingredients, instructions);
  return { answers: checked.answers, model: "stand-in uses", warnings: [] };
};

const estimateStandIn: typeof estimateTimes = async (_recipe, options) => ({
  estimate: {
    values: Object.fromEntries(
      (options?.want ?? []).map((field) => [field, 25]),
    ),
    fields: [...(options?.want ?? [])],
    basis: "25 min of hands-on work.",
    model: "stand-in estimate",
  },
  warnings: [],
});

describe("step openers (65i)", () => {
  it("reads the parts a step opens, and not a sentence that only looks like one", () => {
    expect(stepOpener({ text: "Make the crust: rub the butter in." })).toBe(
      "Crust",
    );
    expect(stepOpener({ text: "For the citrus curd, whisk the eggs." })).toBe(
      "Citrus curd",
    );
    expect(stepOpener({ text: "To make the glaze: stir." })).toBe("Glaze");
    expect(stepOpener({ text: "Filling: whisk the eggs." })).toBe("Filling");
    expect(stepOpener({ name: "Make the dough", text: "Beat." })).toBe("Dough");
    expect(stepOpener({ text: "Note: it keeps a week." })).toBeUndefined();
    expect(
      stepOpener({ text: "For the best results, chill it." }),
    ).toBeUndefined();
    expect(
      stepOpener({ text: "Make sure the oven is hot, then bake." }),
    ).toBeUndefined();
    expect(
      stepOpener({ text: "While dough chills, make the citrus curd." }),
    ).toBeUndefined();
  });
});

describe("groups from the steps, by code (65i)", () => {
  it("groups the tart by its openers; the salt shared by both parts stays one line, in the crust, and moves there", () => {
    const code = inferGroupsByCode(TART.ingredients, TART.instructions);
    expect(code.status).toBe("grouped");
    const applied = applySourceGroups(TART, code.groups!);
    expect(applied.ingredients.status).toBe("grouped");
    expect(applied.ingredients.moved).toBe(true);
    expect(byHeading(applied.ingredients.list!)).toEqual({
      Crust: ["1 1/4 cups flour", "1/2 cup cold butter", "1/4 teaspoon salt"],
      Filling: ["3 large eggs", "1/2 cup lemon juice", "3/4 cup sugar"],
    });
    expect(stepsByGroup(applied.steps.list!)).toEqual({
      "": ["Preheat the oven to 375°F."],
      Crust: [(TART.instructions[1] as { text: string }).text],
      Filling: [
        (TART.instructions[2] as { text: string }).text,
        (TART.instructions[3] as { text: string }).text,
      ],
    });
    /* Every line object kept, none changed. */
    expect(
      linesKept(TART, {
        ingredients: applied.ingredients.list!,
        instructions: applied.steps.list!,
      }),
    ).toBe(true);
    for (const line of TART.ingredients) {
      expect(applied.ingredients.list).toContain(line);
    }
  });

  it("orders a moved group's lines by first use in the steps", () => {
    const recipe = {
      ingredients: lines("1 cup milk", "salt", "2 eggs", "1 cup flour"),
      instructions: steps(
        "Make the batter: whisk the flour with the eggs.",
        "Add a pinch of salt.",
        "For the sauce: warm the milk.",
      ),
    };
    const code = inferGroupsByCode(recipe.ingredients, recipe.instructions);
    const applied = applySourceGroups(recipe, code.groups!);
    /* The milk, listed first, is the sauce's: the lines move, and the
     * batter's follow the steps that use them. */
    expect(applied.ingredients.moved).toBe(true);
    expect(byHeading(applied.ingredients.list!)).toEqual({
      Batter: ["2 eggs", "1 cup flour", "salt"],
      Sauce: ["1 cup milk"],
    });
  });

  it("groups the linzer cookies when the steps open their parts — curd lines in the curd, none in the dough", () => {
    const opened = steps(
      `For the dough: ${LINZER_STEPS[0]}`,
      LINZER_STEPS[1],
      `For the citrus curd: ${LINZER_STEPS[2]}`,
      `For the cookies: ${LINZER_STEPS[3]}`,
      LINZER_STEPS[4],
      LINZER_STEPS[5],
    );
    const code = inferGroupsByCode(LINZER_LINES, opened);
    expect(code.status).toBe("grouped");
    const applied = applySourceGroups(
      { ingredients: LINZER_LINES, instructions: opened },
      code.groups!,
    );
    expect(applied.ingredients.moved).toBe(false);
    expect(byHeading(applied.ingredients.list!)).toEqual({
      Dough: DOUGH,
      "Citrus curd": CURD,
      Cookies: DUSTING,
    });
    expect(Object.keys(stepsByGroup(applied.steps.list!))).toEqual([
      "Dough",
      "Citrus curd",
      "Cookies",
    ]);
  });

  it("is unsure of the linzer cookies as written (no step opens a part), and of a one-part recipe", () => {
    expect(inferGroupsByCode(LINZER_LINES, LINZER.instructions).status).toBe(
      "unsure",
    );
    expect(
      inferGroupsByCode(
        lines("2 cups flour", "1 egg"),
        steps("Mix it all.", "Bake 20 minutes."),
      ).status,
    ).toBe("unsure");
  });

  it("takes a recipe's own step groups as its parts", () => {
    const grouped: InstructionEntry[] = [
      {
        name: "Crust",
        instructions: [{ text: "Rub the butter into the flour." }],
      },
      {
        name: "Filling",
        instructions: [{ text: "Whisk the eggs and sugar." }],
      },
    ];
    const code = inferGroupsByCode(
      lines("1 cup flour", "1/2 cup butter", "2 eggs", "1/2 cup sugar"),
      grouped,
    );
    expect(code.status).toBe("grouped");
    const applied = applySourceGroups(
      {
        ingredients: lines(
          "1 cup flour",
          "1/2 cup butter",
          "2 eggs",
          "1/2 cup sugar",
        ),
        instructions: grouped,
      },
      code.groups!,
    );
    expect(applied.steps.status).toBe("already");
    expect(byHeading(applied.ingredients.list!)).toEqual({
      Crust: ["1 cup flour", "1/2 cup butter"],
      Filling: ["2 eggs", "1/2 cup sugar"],
    });
  });
});

describe("groups from the steps, by the model, checked (65i)", () => {
  const check = (data: unknown) =>
    checkInferredAnswer(data, LINZER_LINES, LINZER.instructions, "stand-in");

  it("takes a good answer: the linzer cookies in dough, curd and assembly", () => {
    const checked = check(LINZER_ANSWER);
    expect(checked.refused).toBeUndefined();
    const applied = applySourceGroups(LINZER, checked.groups!);
    expect(byHeading(applied.ingredients.list!)).toEqual({
      Dough: DOUGH,
      "Citrus curd": CURD,
      Assembly: DUSTING,
    });
    expect(stepsByGroup(applied.steps.list!)).toEqual({
      Dough: LINZER_STEPS.slice(0, 2),
      "Citrus curd": [LINZER_STEPS[2]],
      Assembly: LINZER_STEPS.slice(3),
    });
  });

  it("finds a heading's words in the steps give or take an ending, and lets a role heading through", () => {
    const text = LINZER_STEPS.join(" ");
    expect(headingInSteps("Citrus curd", text)).toBe(true);
    expect(headingInSteps("Cookie", text)).toBe(true);
    expect(headingInSteps("Assembly", text)).toBe(true);
    expect(headingInSteps("To serve", text)).toBe(true);
    expect(headingInSteps("Lemon glaze", text)).toBe(false);
    expect(headingInSteps("Jam", text)).toBe(false);
    /* An inflection, never a prefix: "butternut" is not "butter". */
    expect(headingInSteps("Assemble", "Assembly: sandwich them.")).toBe(true);
    expect(headingInSteps("Filling", "Fill the shells.")).toBe(true);
    expect(headingInSteps("Baked", "Bake 20 minutes.")).toBe(true);
    expect(
      headingInSteps("Butternut squash", "Melt the butter over the squash."),
    ).toBe(false);
    expect(headingInSteps("Butter", "Add the butternut squash.")).toBe(false);
  });

  it("takes a heading only as plain text, short, and once", () => {
    const [dough, curd, assembly] = LINZER_ANSWER.groups;
    const refused = (heading: string, at = 0) =>
      check({
        groups: [dough, curd, assembly].map((group, k) =>
          k === at ? { ...group, heading } : group,
        ),
      }).refused;
    expect(refused("[Dough](https://example.test)")).toMatch(/not plain text/);
    expect(refused("<b>Dough</b>")).toMatch(/not plain text/);
    expect(refused("**Dough**")).toMatch(/not plain text/);
    expect(refused("Dough for the very best cookies")).toMatch(
      /too long for a part's name/,
    );
    expect(refused("Citrus curd ".repeat(6).trim(), 1)).toMatch(/too long/);
    /* Two parts by one name, folded: refused. */
    expect(refused("Doughs", 1)).toBe('it named two parts "Doughs"');
  });

  it("lets a role heading name only the last part, and never be the only named one", () => {
    const [dough, curd, assembly] = LINZER_ANSWER.groups;
    expect(
      check({
        groups: [
          dough,
          { ...curd, heading: "Assembly" },
          { ...assembly, heading: "Cookies" },
        ],
      }).refused,
    ).toBe('the heading "Assembly" names a role, which only the last part may');
    /* An unnamed lead and "Assembly": one part, not two. */
    expect(
      check({
        groups: [
          {
            heading: "",
            ingredients: Array.from({ length: 18 }, (_, k) => k + 1),
            steps: [1, 2, 3],
          },
          { heading: "Assembly", ingredients: [19], steps: [4, 5, 6] },
        ],
      }).onePart,
    ).toBe(true);
    /* A food beside it: two parts. */
    expect(
      check({
        groups: [
          {
            heading: "Cookies",
            ingredients: Array.from({ length: 18 }, (_, k) => k + 1),
            steps: [1, 2, 3],
          },
          { heading: "Assembly", ingredients: [19], steps: [4, 5, 6] },
        ],
      }).groups,
    ).toBeDefined();
  });

  it("numbers the lines and steps it shows, headings unnumbered", () => {
    const outline = inferOutline(LINZER_LINES, LINZER.instructions);
    expect(outline.lines).toHaveLength(19);
    expect(outline.steps).toBe(6);
    expect(outline.text).toContain("1. 3/4 cup unsalted butter");
    expect(outline.text).toContain(
      "3. While dough chills, make the citrus curd.",
    );
  });

  it("refuses a dropped line, a line twice, a line not listed, a step out of order, and a heading not in the steps", () => {
    const groups = LINZER_ANSWER.groups;
    expect(
      check({
        groups: [{ ...groups[0], ingredients: [1, 2, 3] }, ...groups.slice(1)],
      }).refused,
    ).toMatch(/left out 5 of the 19 ingredient lines/);
    expect(
      check({
        groups: [
          { ...groups[0], ingredients: [...groups[0].ingredients, 9] },
          ...groups.slice(1),
        ],
      }).refused,
    ).toMatch(/ingredient line 9 in twice/);
    /* A line the recipe does not have: no new line text can come in. */
    expect(
      check({
        groups: [
          { ...groups[0], ingredients: [...groups[0].ingredients, 20] },
          ...groups.slice(1),
        ],
      }).refused,
    ).toMatch(/ingredient line 20, which is not one of the 19/);
    expect(
      check({
        groups: [
          { ...groups[0], steps: [1, 3] },
          { ...groups[1], steps: [2] },
          groups[2],
        ],
      }).refused,
    ).toMatch(/out of order/);
    expect(
      check({
        groups: [
          groups[0],
          { ...groups[1], heading: "Lemon glaze" },
          groups[2],
        ],
      }).refused,
    ).toBe('the heading "Lemon glaze" is not in the steps');
    expect(check({ nope: true }).refused).toMatch(/not a list of groups/);
  });

  it("reads one group, or none, as one part — no failure", () => {
    expect(check({ groups: [] }).onePart).toBe(true);
    expect(
      check({
        groups: [
          {
            heading: "Cookies",
            ingredients: Array.from({ length: 19 }, (_, k) => k + 1),
            steps: [1, 2, 3, 4, 5, 6],
          },
        ],
      }).onePart,
    ).toBe(true);
  });

  it("asks a stand-in model, never a real one, and says why it refused", async () => {
    const { chat, infer } = modelSaying({
      groups: [LINZER_ANSWER.groups[0]],
    });
    const read = await infer(LINZER, {});
    expect(chat).toHaveBeenCalledTimes(1);
    expect(read.onePart).toBe(true);
    const bad = modelSaying({
      groups: [
        LINZER_ANSWER.groups[0],
        { ...LINZER_ANSWER.groups[1], heading: "Jam" },
        LINZER_ANSWER.groups[2],
      ],
    });
    const refused = await bad.infer(LINZER, {});
    expect(refused.groups).toBeUndefined();
    expect(refused.warnings).toEqual([
      'The model\'s grouping was not used: the heading "Jam" is not in the steps.',
    ]);
  });

  it("guards the laying: a changed line is caught", () => {
    expect(
      linesKept(TART, {
        ingredients: [
          { ingredient: "Crust:", type: "heading" },
          ...TART.ingredients.slice(0, 5),
          { ingredient: "1 teaspoon salt" },
        ],
        instructions: TART.instructions,
      }),
    ).toBe(false);
  });
});

describe("step uses that survive the groups (65i review)", () => {
  /* The linzer cookies grouped as Claude grouped them. */
  const grouped = () => {
    const checked = checkInferredAnswer(
      LINZER_ANSWER,
      LINZER_LINES,
      LINZER.instructions,
      "stand-in",
    );
    const applied = applySourceGroups(LINZER, checked.groups!);
    return {
      ingredients: applied.ingredients.list!,
      instructions: applied.steps.list!,
    };
  };
  /* The curd step's answer over the grouped lists: every curd line. */
  const curdAnswer = (lists: ReturnType<typeof grouped>) => {
    const outline = usesOutline(lists.ingredients, lists.instructions);
    return checkUsesAnswer(
      { steps: [{ step: 3, lines: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18] }] },
      outline,
      lists.ingredients,
      lists.instructions,
    ).answers;
  };

  it("names the curd's butter so it is the curd's butter with the groups Undone too", () => {
    const lists = grouped();
    const answers = curdAnswer(lists);
    expect(answers).toHaveLength(1);
    const butter = lists.ingredients.indexOf(LINZER_LINES[17]);
    const at = answers[0].lines.indexOf(butter);
    const short = answers[0].uses[at];
    /* The bug: the short name, inside "Citrus curd", is the 2 Tbsp — and
     * with the groups gone it is the dough's ¾ cup. */
    expect(
      usesLine(lists.ingredients, short, stepSection(lists.instructions[1])),
    ).toBe(butter);
    expect(usesLine(LINZER_LINES, short)).toBe(0);

    const stable = stableAnswers(answers, lists, LINZER);
    expect(stable.unnamed).toEqual([]);
    const names = stable.answers[0].uses;
    /* Every name finds the same line in both shapes. */
    for (const [k, line] of stable.answers[0].lines.entries()) {
      expect(usesLine(LINZER_LINES, names[k])).toBe(
        LINZER_LINES.indexOf(lists.ingredients[line]),
      );
    }
    expect(names[at]).toBe("2 Tbsp unsalted butter, cut into small pieces");

    /* Accept it, Undo the groups: the stored list still brings in the
     * curd's lines, 8 to 17. */
    const flat = LINZER.instructions.map((step, k) =>
      k === 2 ? { ...(step as { text: string }), uses: names } : step,
    );
    expect(resolveStepUses(LINZER_LINES, flat).lines[2][0]).toEqual([
      8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
    ]);
  });

  it("gives readyToCook's patch the stable names", async () => {
    const { infer } = modelSaying(LINZER_ANSWER);
    const result = await readyToCook(
      { draft: { ...LINZER, prepTime: 10, cookTime: 180 } },
      {
        inferGroups: infer,
        suggestUses: async (recipe) => {
          const answers = curdAnswer({
            ingredients: [...(recipe.ingredients ?? [])],
            instructions: [...(recipe.instructions ?? [])],
          });
          return { answers, model: "stand-in uses", warnings: [] };
        },
        estimateTimes: estimateStandIn,
      },
    );
    expect(result.uses.status).toBe("done");
    const curd = result.patch.instructions?.[1] as {
      instructions: { uses?: string[] }[];
    };
    const stored = curd.instructions[0].uses!;
    for (const name of stored) {
      expect(usesLine(LINZER_LINES, name)).toBeGreaterThanOrEqual(8);
    }
  });

  it("refuses a grouping that would point a step's stored uses at other lines", async () => {
    /* Step 3 stores "unsalted butter": the dough's, with no sections. */
    const stored = LINZER.instructions.map((step, k) =>
      k === 2
        ? { ...(step as { text: string }), uses: ["unsalted butter"] }
        : step,
    );
    expect(resolveStepUses(LINZER_LINES, stored).lines[2][0]).toEqual([0]);
    const lists = grouped();
    const regrouped = {
      ingredients: lists.ingredients,
      instructions: lists.instructions.map((entry, k) =>
        k === 1 && "instructions" in entry
          ? {
              ...entry,
              instructions: [
                { ...entry.instructions[0], uses: ["unsalted butter"] },
              ],
            }
          : entry,
      ),
    };
    expect(
      linesKept({ ingredients: LINZER_LINES, instructions: stored }, regrouped),
    ).toBe(true);
    expect(
      storedUsesKept(
        { ingredients: LINZER_LINES, instructions: stored },
        regrouped,
      ),
    ).toBe(false);
    expect(storedUsesKept(LINZER, lists)).toBe(true);

    const { infer } = modelSaying(LINZER_ANSWER);
    const result = await readyToCook(
      {
        draft: { ...LINZER, instructions: stored, prepTime: 10, cookTime: 180 },
      },
      {
        inferGroups: infer,
        suggestUses: usesStandIn,
        estimateTimes: estimateStandIn,
      },
    );
    expect(result.groups.status).toBe("failed");
    expect(result.groups.said).toBe(
      "The grouping would have pointed a step's stored ingredients at other lines, so it was not used.",
    );
    expect(result.patch.ingredients).toBeUndefined();
  });
});

describe("estimated times against the total now (65i review)", () => {
  it("drops an estimate longer than a total typed while the job ran", () => {
    expect(readyTimeClash("prepTime", 40, 30)).toBe(
      "the total (30 min) is shorter than the estimated prep time (40 min)",
    );
    expect(readyTimeClash("cookTime", 45, 30)).toMatch(/cook time \(45 min\)/);
    expect(readyTimeClash("prepTime", 20, 30)).toBeUndefined();
    expect(readyTimeClash("prepTime", 40, 0)).toBeUndefined();
    expect(readyTimeClash("prepTime", 40, undefined)).toBeUndefined();
  });
});

describe("what the cook view will show (65i)", () => {
  it("counts timers as the cook view reads them, run by run", () => {
    expect(
      stepTimerCount("Bake for 10 to 12 minutes, then cool 10 minutes."),
    ).toBe(2);
    expect(stepTimerCount("[Bake 20 minutes](https://x.test)")).toBe(0);
    expect(stepTimerCount("Mix well.")).toBe(0);
  });

  it("says groups, steps that know their ingredients and timers", () => {
    const summary = cookViewSummary(TART.ingredients, TART.instructions);
    expect(summary).toMatchObject({ groups: 0, steps: 4, timers: 2 });
    expect(
      cookViewWords({ groups: 3, steps: 9, stepsKnown: 9, timers: 4 }),
    ).toBe("3 groups, 9 of 9 steps know their ingredients, 4 timers");
  });
});

describe("readyToCook (65i)", () => {
  it("proposes the linzer cookies' groups by the model, uses and times — and writes nothing", async () => {
    /* The live check's shape: Dough, Citrus curd, Assembly. */
    const { chat, infer } = modelSaying(LINZER_ANSWER);
    const result = await readyToCook(
      { draft: { ...LINZER, prepTime: 0, cookTime: 180, totalTime: 180 } },
      {
        inferGroups: infer,
        suggestUses: usesStandIn,
        estimateTimes: estimateStandIn,
      },
    );
    expect(chat).toHaveBeenCalledTimes(1);
    expect(result.modelAsked).toBe(true);
    expect(result.groups.status).toBe("done");
    expect(result.groups.groups?.how).toBe("steps-model");
    expect(result.groups.said).toMatch(
      /^Grouped by local model stand-in, from the recipe's own steps: steps — Dough, Citrus curd, Assembly; ingredients — Dough, Citrus curd, Assembly\.$/,
    );
    expect(byHeading(result.patch.ingredients as Ingredient[])).toEqual({
      Dough: DOUGH,
      "Citrus curd": CURD,
      Assembly: DUSTING,
    });
    expect(
      result.patch.instructions?.map(
        (entry) => (entry as { name?: string }).name,
      ),
    ).toEqual(["Dough", "Citrus curd", "Assembly"]);
    /* Only the empty prep time is estimated; the cook time is there. */
    expect(result.times.status).toBe("done");
    expect(result.patch.prepTime).toBe(25);
    expect(result.patch.cookTime).toBeUndefined();
    expect(result.uses.status).toBe("done");
    expect(result.cookView.before.groups).toBe(0);
    expect(result.cookView.after.groups).toBe(3);
    expect(result.cookView.after.timers).toBe(result.cookView.before.timers);
    expect(result.cookView.after.stepsKnown).toBeGreaterThanOrEqual(
      result.cookView.before.stepsKnown,
    );
    /* The CLI's dry words. */
    const words = formatReady({
      ...result,
      slug: "citrus-curd-linzer-cookies",
    });
    expect(words).toContain("groups (done): Grouped by local model stand-in");
    expect(words).toContain("  Citrus curd: 1 step, 10 ingredient lines");
    expect(words).toContain("patch — not written");
  });

  it("groups by code with no model asked for the groups, and keeps a step's stored uses", async () => {
    const infer = vi.fn();
    const suggest = vi.fn(usesStandIn);
    const stored = {
      ...TART,
      instructions: TART.instructions.map((step, k) =>
        k === 0 ? { ...(step as { text: string }), uses: [] } : step,
      ),
      prepTime: 15,
      cookTime: 35,
    };
    const result = await readyToCook(
      { draft: stored },
      {
        inferGroups: infer,
        suggestUses: suggest,
        estimateTimes: estimateStandIn,
      },
    );
    expect(infer).not.toHaveBeenCalled();
    expect(result.groups.groups?.how).toBe("steps");
    expect(result.groups.said).toContain("Ingredient lines were moved");
    expect(result.times.status).toBe("nothing");
    /* Step 1 stored "nothing": kept as it was. */
    const first = result.patch.instructions?.[0] as {
      text: string;
      uses?: string[];
    };
    expect(first).toEqual({ text: "Preheat the oven to 375°F.", uses: [] });
  });

  it("keeps a line's fill-ins in the patch's grouped lines (65k2 review)", async () => {
    const stored = {
      ...TART,
      ingredients: TART.ingredients.map((line) =>
        line.ingredient === "1/2 cup lemon juice"
          ? { ...line, fills: [{ name: "citrus", words: "lemon" }] }
          : line,
      ),
    };
    const result = await readyToCook(
      { draft: stored },
      {
        inferGroups: vi.fn(),
        suggestUses: vi.fn(usesStandIn),
        estimateTimes: estimateStandIn,
      },
    );
    expect(result.groups.groups?.how).toBe("steps");
    expect(
      result.patch.ingredients?.find(
        (line) =>
          typeof line !== "string" && line.ingredient === "1/2 cup lemon juice",
      ),
    ).toEqual({
      ingredient: "1/2 cup lemon juice",
      fills: [{ name: "citrus", words: "lemon" }],
    });
  });

  it("says one part, no groups — not a failure — and still readies the rest", async () => {
    const { infer } = modelSaying({ groups: [] });
    const result = await readyToCook(
      {
        draft: {
          name: "Pancakes",
          ingredients: lines("2 cups flour", "2 eggs", "1 1/2 cups milk"),
          instructions: steps(
            "Whisk the flour, eggs and milk.",
            "Cook on a hot griddle, 2 minutes a side.",
          ),
        },
      },
      {
        inferGroups: infer,
        suggestUses: usesStandIn,
        estimateTimes: estimateStandIn,
      },
    );
    expect(result.groups).toMatchObject({ status: "nothing", onePart: true });
    expect(result.groups.said).toMatch(/^One part, no groups/);
    expect(result.patch.ingredients).toBeUndefined();
    expect(result.times.status).toBe("done");
    expect(result.patch).toMatchObject({ prepTime: 25, cookTime: 25 });
  });

  it("keeps each part on its own: a failing estimate and a failing reading of the uses leave the groups", async () => {
    const result = await readyToCook(
      { draft: TART },
      {
        suggestUses: async () => {
          throw new Error("the uses stand-in broke");
        },
        estimateTimes: async () => {
          throw new Error("the estimate stand-in broke");
        },
      },
    );
    expect(result.groups.status).toBe("done");
    expect(result.patch.ingredients).toBeDefined();
    expect(result.uses.status).toBe("failed");
    expect(result.uses.said).toContain("the uses stand-in broke");
    expect(result.times.status).toBe("failed");
    expect(result.times.said).toContain("the estimate stand-in broke");
    expect(result.patch.prepTime).toBeUndefined();
  });

  it("leaves lists already grouped alone", async () => {
    const result = await readyToCook(
      {
        draft: {
          ingredients: [
            { ingredient: "Crust:", type: "heading" },
            ...lines("1 cup flour"),
          ],
          instructions: [
            { name: "Crust", instructions: [{ text: "Bake 10 minutes." }] },
          ],
          prepTime: 5,
          cookTime: 10,
        },
      },
      { suggestUses: usesStandIn, estimateTimes: estimateStandIn },
    );
    expect(result.groups.status).toBe("nothing");
    expect(result.groups.said).toMatch(/^Already grouped/);
  });
});
