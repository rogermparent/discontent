// @vitest-environment node
//
// 65g: the two code misses of the curator case rerun on Claude after epic
// 65 (2026-12-16).
//
// - y (0/2): "two standard and two non-standard" takoyaki or aebleskiver
//   pan uses held "Stovetop Waffles in a Cast Iron Waffle Maker" and "Just
//   Add Water Pancake Mix" as the non-standard picks — a followed list's
//   incidental links, neither page naming the pan, its dish or a ball. A
//   page settled in the other group now names the pan somewhere code reads
//   it (name, description, lines or steps: `draftStepTexts`), or fits no
//   group (whole runs in `curatorOnlineQuotas.test.ts`).
// - z16 (1/2): "4 cups vegetable broth (or chicken broth + 1 cup / 250 ml
//   if needed…)" kept a page from `vegetarian` while the judge said "Meets
//   vegetarian" and the run held it as a fit. The stand-in-first shape is a
//   choice now, and a vegetarian must is read in code as the tag is
//   (`dietConstraint`, `vegetarianVerdict`), code's word winning (a whole
//   run in `curatorOnlineTags.test.ts`).
//
// Pure readings only — never a model, never real content.

import { describe, expect, it } from "vitest";

import {
  importTags,
  leavesVegetarianChoice,
  vegetarianReading,
} from "../websites/recipe-website/editor/controller/agent/intents/askTags";
import {
  dietConstraint,
  draftStepTexts,
  mustCheck,
  mustChecks,
  unsaidBroth,
  vegetarianVerdict,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  equipmentOf,
  namesEquipmentUse,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineSets";

describe("a meatless stand-in before the meat is a choice (65g, z16)", () => {
  it("reads the stand-in-first shapes, the run's line among them", () => {
    for (const line of [
      "4 cups vegetable broth (or chicken broth + 1 cup / 250 ml if needed to thin)",
      "4 cups vegetable or chicken broth",
      "vegetable or chicken stock",
      "2 cups vegetable broth, or chicken broth",
      "1 quart vegetable/chicken stock",
      "2 tbsp soy sauce or fish sauce",
    ]) {
      expect(leavesVegetarianChoice(line), line).toBe(true);
    }
  });

  it("stays conservative: no stand-in before, another meat after, a fraction or water", () => {
    for (const line of [
      "1/2 cup chicken or turkey stock",
      "1 cup water or chicken stock",
      "4 cups vegetable or chicken broth and 4 slices bacon",
      "vegetable broth or chicken broth, plus 1 lb sausage",
      "1 cup vegetable broth, divided, or chicken broth",
      "1 cup vegetable oil, 2 lb chicken thighs",
      "salt / pepper / chicken",
      "1 1/2 chicken breasts",
      "2 lb chicken and vegetables",
      "4 cups chicken broth",
    ]) {
      expect(leavesVegetarianChoice(line), line).toBe(false);
    }
  });
});

describe("a vegetarian must read in code, as the tag is (65g, z16)", () => {
  it("reads a diet must, and nothing else", () => {
    for (const [constraint, diet] of [
      ["vegetarian", "vegetarian"],
      ["Vegetarian", "vegetarian"],
      ["meatless", "vegetarian"],
      ["meat-free", "vegetarian"],
      ["no meat", "vegetarian"],
      ["vegetarian dinners", "vegetarian"],
      ["vegetarian option", "vegetarian"],
      ["must be vegetarian", "vegetarian"],
      ["vegan", "vegan"],
      ["plant-based", "vegan"],
    ] as const) {
      expect(dietConstraint(constraint), constraint).toBe(diet);
    }
    for (const constraint of [
      "uses chickpeas",
      "pescatarian",
      "vegetarian or fish",
      "not vegetarian",
      "dairy-free",
      "lentils",
    ]) {
      expect(dietConstraint(constraint), constraint).toBeUndefined();
    }
  });

  it("lacks on a meat line, a meat in the name; uses on clean lines; unsure on a choice or no lines", () => {
    expect(
      vegetarianVerdict({
        name: "Lentil Soup",
        lines: ["1 cup lentils", "4 cups chicken broth"],
      }),
    ).toBe("lacks");
    expect(
      vegetarianVerdict({ name: "Chicken and Chickpea Stew", lines: [] }),
    ).toBe("lacks");
    expect(
      vegetarianVerdict({
        name: "Chickpea Curry",
        lines: ["2 cans chickpeas", "1 can coconut milk"],
      }),
    ).toBe("uses");
    /* The run's line: vegetarian by a choice, so the judge's word. */
    expect(
      vegetarianVerdict({
        name: "Mediterranean Lentil and Orzo",
        lines: [
          "1 cup brown lentils",
          "4 cups vegetable broth (or chicken broth + 1 cup / 250 ml if needed)",
        ],
      }),
    ).toBe("unsure");
    /* Lines with no letters say nothing. */
    expect(vegetarianVerdict({ name: "Dal", lines: ['"', "''"] })).toBe(
      "unsure",
    );
    /* Vegan: meat is a sure miss, no meat is never a sure meet. */
    expect(
      vegetarianVerdict(
        { name: "Chickpea Curry", lines: ["2 cans chickpeas", "1 cup yogurt"] },
        true,
      ),
    ).toBe("unsure");
    expect(
      vegetarianVerdict({ name: "Bean Chili", lines: ["2 tbsp lard"] }, true),
    ).toBe("lacks");
  });

  it("is one of the musts code reads (`mustCheck`)", () => {
    const check = mustCheck("vegetarian", "lentil or chickpea dinner");
    expect(check).toBeDefined();
    expect(check!({ lines: ["4 cups chicken broth"] })).toBe("lacks");
    expect(check!({ lines: ["1 cup lentils"] })).toBe("uses");
    expect(
      mustCheck("vegan", "")!({ lines: ["1 cup lentils", "2 eggs"] }),
    ).toBe("unsure");
    expect([
      ...mustChecks(["vegetarian", "creamy"], "lentil dinner").keys(),
    ]).toEqual([0]);
  });
});

describe("a draft's steps as text (65g, y)", () => {
  it("reads strings, steps and groups, markup gone", () => {
    expect(
      draftStepTexts({
        instructions: [
          "Whisk the <b>eggs</b>.",
          { text: "Fill each well of the aebleskiver pan." },
          {
            name: "To serve",
            instructions: [{ text: "Dust with sugar." }, "  "],
          },
          { text: "" },
          7,
        ],
      }),
    ).toEqual([
      "Whisk the eggs .",
      "Fill each well of the aebleskiver pan.",
      "Dust with sugar.",
    ]);
    expect(draftStepTexts({})).toEqual([]);
  });
});

describe("review of #44: the pan's other dishes, meatless versions, unsaid broth (65g)", () => {
  it("counts another dish made in the pan, or its own pan, as a use of it", () => {
    const tako = equipmentOf("takoyaki pan")!;
    expect(tako.others).toContain("aebleskiver");
    for (const text of [
      "Danish Aebleskiver",
      "Ebelskivers with jam",
      "Kuzhi Paniyaram",
      "Dutch Poffertjes",
      "Cake pops in an aebleskiver pan",
      "Takoyaki pan brownie bites",
    ]) {
      expect(namesEquipmentUse(text, tako), text).toBe(true);
    }
    for (const text of [
      "Stovetop Waffles in a Cast Iron Waffle Maker",
      "Just Add Water Pancake Mix",
      "Mini Frittata Bites",
    ]) {
      expect(namesEquipmentUse(text, tako), text).toBe(false);
    }
  });

  it("reads a meatless version of a meat as no meat, but the judge's to vouch for", () => {
    for (const name of [
      "Vegetarian Meatballs",
      "Chickpea Tuna Salad",
      "Vegan Bacon",
      "Tofu Chicken Nuggets",
    ]) {
      const page = { name, lines: ["1 cup flour"] };
      expect(vegetarianReading(page).vegetarian, name).toBe(true);
      expect(vegetarianVerdict(page), name).toBe("unsure");
    }
    for (const line of [
      "1 tbsp vegan Worcestershire sauce",
      "1 tbsp vegetarian oyster sauce",
      "12 oz Beyond Meat crumbles",
      "2 tbsp vegan fish sauce",
      "8 oz plant-based chicken",
      "1 package Impossible beef",
      "8 oz mock duck",
      "1 lb faux chicken strips",
      "12 meatless meatballs",
    ]) {
      const page = { name: "Weeknight Bowl", lines: ["1 cup rice", line] };
      expect(vegetarianReading(page).vegetarian, line).toBe(true);
      expect(vegetarianVerdict(page), line).toBe("unsure");
    }
    /* The tag reading counts such a line as no meat. */
    expect(
      importTags("3 vegetarian dinners", {
        name: "Spaghetti and Meatballs",
        lines: ["1 lb spaghetti", "12 oz Beyond Meat crumbles"],
      }),
    ).toEqual(["main"]);
    expect(
      importTags("3 vegetarian dinners", {
        name: "Weeknight Pasta",
        lines: ["1 lb spaghetti", "12 oz Beyond Meat crumbles"],
      }),
    ).toEqual(["main", "vegetarian"]);
  });

  it("still reads real meat beside a version, imitation crab, and a meat dish's name", () => {
    for (const page of [
      { name: "Bowl", lines: ["4 oz vegan bacon and 4 slices bacon"] },
      { name: "Bowl", lines: ["8 oz imitation crab"] },
      { name: "Bowl", lines: ["1 tbsp vegetarian oyster sauce", "1 lb pork"] },
      { name: "Mushroom Chicken", lines: ["8 oz mushrooms"] },
      { name: "Vegetable Beef Soup", lines: ["2 carrots"] },
    ]) {
      expect(vegetarianVerdict(page), JSON.stringify(page)).toBe("lacks");
    }
  });

  it("leaves an unsaid broth to the judge, and a meatless one sure", () => {
    for (const line of [
      "4 cups stock",
      "2 cups broth",
      "1 bouillon cube",
      "1/4 cup pan drippings",
      "2 tbsp demi-glace",
    ]) {
      expect(unsaidBroth(line), line).toBe(true);
      expect(
        vegetarianVerdict({
          name: "Lentil Soup",
          lines: ["1 cup lentils", line],
        }),
        line,
      ).toBe("unsure");
    }
    for (const line of [
      "4 cups vegetable stock",
      "2 cups mushroom broth",
      "1 veggie bouillon cube",
      "2 tbsp vegetarian demi-glace",
      "1 quart vegan broth",
    ]) {
      expect(unsaidBroth(line), line).toBe(false);
      expect(
        vegetarianVerdict({
          name: "Lentil Soup",
          lines: ["1 cup lentils", line],
        }),
        line,
      ).toBe("uses");
    }
  });
});
