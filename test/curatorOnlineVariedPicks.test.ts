// @vitest-environment node
//
// 63c: which pages the online search holds, from Roger's real runs on
// Claude of 2026-12-09 (jobs 01M9F2D7RSG48FKKXCG5N07MPA,
// 01M9F2FAT3PB9GBRWZZ64R9QEV, 01M9F2R0QBD2BWBCJG118469R9,
// 01M9F2R0Z2K4SKSP00BVNH5CM9, 01M9F3R86ZYV4BT441A0NX2B70,
// 01M9F3R8KQYQHA74KE64ZPMKBD, 01M9FFPAES9FDA9T97N1XSRXD2,
// 01M9FFPAHJZ0HJPZZZQ64C4KYP):
//
// - F5: "salmon or white fish" held three salmon dinners, two of them one
//   dish; a red lentil stew and a red lentil soup were held together;
// - F6: "things to make in an aebleskiver pan" held three plain
//   aebleskiver, which Roger has; the takoyaki one was read as a dish;
// - F7: a BBC collection page was held as one recipe;
// - F12: "savory stuffed aebleskiver" held two sweet ones as "misses
//   savory"; an okonomiyaki missing every wish was held; the Times' white
//   beans and greens was not close to Roger's own;
// - F14: "black bean or chickpea burger, taco or bowl" held a chicken bowl
//   and a bean salad.
//
// A SearXNG stand-in and pages on 127.0.0.1 serve the shapes; a stand-in
// model answers — never a real one, never a real search.

import { mkdtemp, rm } from "fs-extra";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  ONLINE_PICK_MEETS_SCHEMA,
  ONLINE_REPLACE_READS,
  onlineAnswer,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  ONLINE_PICK_SAME_LINE,
  askForms,
  checkKinds,
  checkSame,
  choiceFit,
  differInMethod,
  twinAllowed,
  choiceQueries,
  coverOrder,
  dishCore,
  pageChoices,
  restatesForms,
  withAskForms,
  kindMusts,
  listPageUrl,
  offWords,
  sameDishCore,
  subjectChoices,
  withSameField,
} from "../websites/recipe-website/editor/controller/agent/intents/onlinePicks";
import {
  equipmentOf,
  equipmentQueries,
  namesakeOf,
  ownedNamesakes,
  usesQueries,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineSets";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import { readWishes } from "../websites/recipe-website/editor/controller/agent/wishes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import {
  GpuFullError,
  type ChatJsonRequest,
  type ChatJsonResult,
} from "../websites/recipe-website/editor/controller/llm/client";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";
import {
  parseCases,
  type NewImportsCase,
} from "../websites/recipe-website/editor/scripts/agentMeasure";
import {
  checkPickRules,
  parsePickRules,
  plainDishName,
} from "../websites/recipe-website/editor/scripts/pickRules";

const MODEL_URL = "http://model.test:11434";

const CASES_FILE = resolve(
  __dirname,
  "../websites/recipe-website/editor/scripts/curator-cases.json",
);

/** A 63c case, by id. */
function caseOf(id: string): NewImportsCase {
  const found = parseCases(JSON.parse(readFileSync(CASES_FILE, "utf8"))).find(
    (entry) => entry.id === id,
  );
  if (found?.kind !== "new-imports") throw new Error(`no case ${id}`);
  return found;
}

/* ------------------------------------------------------------------ */
/* A subject that names alternatives (F5, F14)                          */
/* ------------------------------------------------------------------ */

describe("a subject that names alternatives (63c)", () => {
  it("reads the foods and the forms a subject chooses between", () => {
    expect(subjectChoices("salmon or white fish dinner")).toEqual({
      foods: ["salmon", "white fish"],
      forms: [],
      meal: "dinner",
    });
    expect(subjectChoices("lentil or chickpea dinner")).toEqual({
      foods: ["lentil", "chickpea"],
      forms: [],
      meal: "dinner",
    });
    expect(
      subjectChoices("black bean or chickpea burger, taco or bowl"),
    ).toEqual({
      foods: ["black bean", "chickpea"],
      forms: ["burger", "taco", "bowl"],
    });
    expect(subjectChoices("soup or stew")).toEqual({
      foods: [],
      forms: ["soup", "stew"],
    });
    /* One form shared by the foods is no choice of form. */
    expect(subjectChoices("chicken or beef tacos")).toEqual({
      foods: ["chicken", "beef"],
      forms: [],
      form: "taco",
      /* The words as said, for the searches. */
      said: { taco: "tacos" },
    });
  });

  it("reads no choice where the subject names none", () => {
    for (const subject of [
      "pulled pork",
      "chicken and rice",
      "lemon bars",
      "takoyaki",
      /* One alternative of each kind is no choice. */
      "chickpea burger",
    ]) {
      expect(subjectChoices(subject), subject).toBeUndefined();
    }
  });

  it("gives each alternative a search of its own", () => {
    expect(
      choiceQueries(subjectChoices("salmon or white fish dinner")!),
    ).toEqual(["salmon dinner recipe", "white fish dinner recipe"]);
    expect(
      choiceQueries(
        subjectChoices("black bean or chickpea burger, taco or bowl")!,
      ),
    ).toEqual([
      "black bean burger recipe",
      "chickpea taco recipe",
      "black bean bowl recipe",
    ]);
    expect(choiceQueries(subjectChoices("chicken or beef tacos")!)).toEqual([
      "chicken tacos recipe",
      "beef tacos recipe",
    ]);
  });

  it("checks a page's main food and its form (the run's chicken bowl and bean salad)", () => {
    const choices = subjectChoices(
      "black bean or chickpea burger, taco or bowl",
    )!;
    /* It lists black beans, and is a chicken dish all the same. */
    const chicken = choiceFit(
      {
        name: "Southwest Chicken Bowls",
        lines: ["1 1/2 lb chicken breasts", "1 (15 oz) can black beans"],
      },
      choices,
    );
    expect(chicken.off).toEqual({
      axis: "food",
      asked: "black bean or chickpea",
      is: "chicken",
    });
    expect(offWords(chicken.off!)).toBe(
      "it is a chicken dish, not black bean or chickpea",
    );
    const salad = choiceFit(
      { name: "Chickpea and Black Bean Salad", lines: ["250 g chickpeas"] },
      choices,
    );
    expect(salad.off).toEqual({
      axis: "form",
      asked: "burger, taco or bowl",
      is: "salad",
    });
    expect(offWords(salad.off!)).toBe(
      "it is a salad, not a burger, taco or bowl",
    );
    expect(
      choiceFit({ name: "15-Minute Chipotle Chickpea Taco Bowls" }, choices),
    ).toEqual({ foods: [1], forms: [1, 2] });
    /* A name that names no main food is read on its lines. */
    expect(
      choiceFit(
        {
          name: "Easy Weeknight Burrito Bowls",
          lines: ["2 cans black beans, rinsed", "1 cup rice"],
        },
        choices,
      ),
    ).toEqual({ foods: [0], forms: [2] });
    /* Lines that name neither leave it unsure: the judge's, never a drop
     * (review 1). */
    expect(
      choiceFit(
        { name: "Weeknight Burrito Bowls", lines: ["1 lb ground beef"] },
        choices,
      ),
    ).toEqual({ foods: [], forms: [2] });
    /* No lines, no main food named: the judge's to say. */
    expect(choiceFit({ name: "Smoky Veggie Burgers" }, choices)).toEqual({
      foods: [],
      forms: [0],
    });
  });

  it("knows a white fish by its name, and never fish sauce", () => {
    const choices = subjectChoices("salmon or white fish dinner")!;
    expect(
      choiceFit({ name: "Easy Salmon Florentine" }, choices).foods,
    ).toEqual([0]);
    expect(
      choiceFit({ name: "Lemon Butter Baked Cod" }, choices).foods,
    ).toEqual([1]);
    expect(
      choiceFit({ name: "Acqua Pazza - Italian Poached Fish" }, choices).foods,
    ).toEqual([1]);
    expect(
      choiceFit(
        { name: "Weeknight Skillet Supper", lines: ["2 tbsp fish sauce"] },
        choices,
      ),
    ).toEqual({ foods: [], forms: [] });
    /* A choice of vegetables is no choice of main food: a bean soup with
     * kale is still a kale dinner. */
    expect(
      choiceFit(
        { name: "White Bean Soup", lines: ["1 bunch kale", "2 cans beans"] },
        subjectChoices("kale or chard dinner")!,
      ),
    ).toEqual({ foods: [0], forms: [] });
  });

  it("orders the picks to cover each alternative, keeping the judge's order", () => {
    const options: Record<string, number[]> = {
      s1: [0],
      s2: [0],
      s3: [0],
      cod: [1],
      unsure: [],
    };
    const of = (entry: string) => options[entry];
    expect(coverOrder(["s1", "s2", "s3", "cod"], of, 2, 3)).toEqual([
      "s1",
      "s2",
      "cod",
      "s3",
    ]);
    expect(coverOrder(["s1", "s2", "cod"], of, 2, 2)).toEqual([
      "s1",
      "cod",
      "s2",
    ]);
    /* Nothing of the other alternative: as it came. */
    expect(coverOrder(["s1", "s2", "s3"], of, 2, 2)).toEqual([
      "s1",
      "s2",
      "s3",
    ]);
    /* One asked for, or one alternative: as it came. */
    expect(coverOrder(["s1", "cod"], of, 2, 1)).toEqual(["s1", "cod"]);
    expect(coverOrder(["unsure", "s1", "cod"], of, 2, 3)).toEqual([
      "unsure",
      "s1",
      "cod",
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* One dish once, by what the dish is (F5, F12)                         */
/* ------------------------------------------------------------------ */

describe("one dish once, by what the dish is (63c)", () => {
  it("leaves a name's dressing and soft method words out of its dish", () => {
    expect(dishCore("Smoky Red Lentil Stew with Chickpeas")).toEqual([
      "red",
      "lentil",
      "soup",
      "chickpea",
    ]);
    expect(
      dishCore("Creamy Skillet White Beans with Greens and Parmesan"),
    ).toEqual(["white", "bean", "green", "parmesan"]);
    expect(dishCore("One-Pot Pan-Seared Chicken")).toEqual(["chicken"]);
    /* The words that make another version stay. */
    expect(dishCore("Slow Cooker Pulled Pork")).toEqual([
      "slow",
      "cooker",
      "pulled",
      "pork",
    ]);
    expect(dishCore("Sheet Pan Shrimp")).toEqual(["sheet", "pan", "shrimp"]);
  });

  it("calls the runs' twins one dish", () => {
    expect(
      sameDishCore(
        "Smoky Red Lentil Stew with Chickpeas",
        "Red Lentil and Chickpea Soup",
        "lentil or chickpea dinner",
      ),
    ).toBe(true);
    expect(
      sameDishCore(
        "Braised White Beans and Greens With Parmesan",
        "Creamy Skillet White Beans with Greens and Parmesan",
        "chard collard greens or kale dinner",
      ),
    ).toBe(true);
  });

  it("keeps different dishes, and 53e's versions, apart", () => {
    for (const [a, b, subject] of [
      ["Slow Cooker Pulled Pork", "Pulled Pork", "pulled pork"],
      ["Slow Cooker Pulled Pork", "Instant Pot Pulled Pork", "pulled pork"],
      [
        "Pulled Pork Tacos (Slow Cooker)",
        "Pulled Pork Sandwiches (Slow Cooker)",
        "pulled pork",
      ],
      [
        "Lebanese Chickpea Stew",
        "Red Lentil and Chickpea Soup",
        "lentil or chickpea dinner",
      ],
      ["Dal (Indian Lentil Curry)", "Everyday Dal", "lentil main dishes"],
      [
        "Masoor Dal Recipe (Red Lentil Dal)",
        "Dal (Indian Lentil Curry)",
        "lentil main dishes",
      ],
      [
        "Ground Turkey Taco Skillet Recipe",
        "Ground Turkey Enchilada Skillet Meal",
        "ground turkey dinner",
      ],
      ["Korean Ground Turkey", "Ground Turkey Pasta", "ground turkey dinner"],
      /* Two words say too little. */
      ["Creamy Chicken Soup", "Chicken Stew", "chicken"],
      /* Nothing beside the subject: only its dressing differs. */
      ["Crispy Smoky Red Lentil Soup", "Red Lentil Soup", "red lentil soup"],
    ] as const) {
      expect(sameDishCore(a, b, subject), `${a} / ${b}`).toBe(false);
    }
  });

  it("reads the judge's twins: an earlier pick that is no twin itself", () => {
    const answer = {
      picks: [
        { n: 1, why: "a", same: 0 },
        { n: 2, why: "b", same: 1 },
        { n: 3, why: "c" },
        /* Its twin is a twin, a page not shown, itself: none. */
        { n: 4, why: "d", same: 2 },
        { n: 5, why: "e", same: 9 },
        { n: 6, why: "f", same: 6 },
        { n: 7, why: "g", same: "3" },
      ],
    };
    expect([...checkSame(answer, 7)]).toEqual([
      [2, 1],
      [7, 3],
    ]);
    expect([...checkSame({ picks: "no" }, 3)]).toEqual([]);
    /* A later page is no twin of an earlier pick's. */
    expect([...checkSame({ picks: [{ n: 1, same: 2 }, { n: 2 }] }, 2)]).toEqual(
      [],
    );
  });

  it("adds an optional same to a pick schema, and names the salmon twins", () => {
    const schema = withSameField(
      ONLINE_PICK_MEETS_SCHEMA as unknown as Record<string, unknown>,
    ) as {
      properties: {
        picks: {
          items: { properties: Record<string, unknown>; required: string[] };
        };
      };
    };
    expect(schema.properties.picks.items.properties.same).toEqual({
      type: "integer",
    });
    expect(schema.properties.picks.items.required).toEqual([
      "n",
      "why",
      "meets",
    ]);
    expect(ONLINE_PICK_SAME_LINE).toContain('"same"');
  });
});

/* ------------------------------------------------------------------ */
/* Lists, kinds, the pan                                                */
/* ------------------------------------------------------------------ */

describe("a list page by its address (63c, F7)", () => {
  it("knows a collection, a category and a topic page", () => {
    for (const url of [
      "https://www.bbc.co.uk/food/collections/great_green_vegetable_sides",
      "https://www.tasteofhome.com/collection/top-10-zucchini-recipes/",
      "https://www.recipetineats.com/category/vegetable-sides/",
      "https://cooking.nytimes.com/topics/side-dishes",
      "https://www.alisoneroman.com/recipes/collections/fish-seafood/",
    ]) {
      expect(listPageUrl(url), url).toBe(true);
    }
    for (const url of [
      "https://www.bbc.co.uk/food/recipes/one_pan_pasta_bolognese_90540",
      "https://www.skinnytaste.com/garlic-shrimp/",
      "https://krollskorner.com/recipes/dinner/easy-shell-pasta-ground-turkey/",
      /* The page's own name may say it. */
      "https://example.com/recipes/collection",
      "not a url",
    ]) {
      expect(listPageUrl(url), url).toBe(false);
    }
  });
});

describe("a kind of the dish is a must (63c, F12)", () => {
  const nice = (texts: string[]) =>
    readWishes(texts, { by: "ask", kind: "nice" });

  it("makes “savory” before the dish a must", () => {
    expect(
      kindMusts(
        nice(["savory"]),
        "2 savory stuffed aebleskiver recipes I don't already have",
        "stuffed aebleskiver",
      ).map((wish) => wish.kind),
    ).toEqual(["must"]);
    expect(
      kindMusts(
        nice(["vegetarian"]),
        "3 vegetarian lentil or chickpea dinners I don't already have",
        "lentil or chickpea dinner",
      ).map((wish) => wish.kind),
    ).toEqual(["must"]);
    expect(
      kindMusts(
        nice(["savory", "mini egg bites"]),
        "2 savory okonomiyaki-style balls or mini egg bites made in a takoyaki pan",
        "okonomiyaki balls",
      ).map((wish) => wish.kind),
    ).toEqual(["must", "nice"]);
  });

  it("leaves a hedge, another wish and a chip as they are", () => {
    expect(
      kindMusts(
        nice(["savory"]),
        "2 stuffed aebleskiver recipes, ideally savory ones",
        "stuffed aebleskiver",
      )[0].kind,
    ).toBe("nice");
    expect(
      kindMusts(
        nice(["savory"]),
        "3 things to make in a takoyaki pan, savory or sweet",
        "takoyaki pan dishes",
      )[0].kind,
    ).toBe("nice");
    expect(
      kindMusts(
        nice(["weeknight", "quick"]),
        "3 quick weeknight salmon dinners",
        "salmon dinner",
      ).map((wish) => wish.kind),
    ).toEqual(["nice", "nice"]);
    expect(
      kindMusts(
        readWishes(["savory"], { by: "you", kind: "nice" }),
        "2 savory stuffed aebleskiver recipes",
        "stuffed aebleskiver",
      )[0].kind,
    ).toBe("nice");
  });
});

describe("things to make in a pan (63c, F6)", () => {
  const AEBLE_ASK =
    "3 things to make in an aebleskiver pan that I don't already have";
  const TAKO_ASK =
    "3 things to make in a takoyaki pan, savory or sweet, that I don't already have";

  it("reads the runs' subjects as the pan", () => {
    expect(equipmentOf("takoyaki pan dishes", TAKO_ASK)?.pans).toEqual([
      "takoyaki pan",
    ]);
    expect(equipmentOf("aebleskiver", AEBLE_ASK)?.pans).toEqual([
      "aebleskiver pan",
    ]);
    expect(
      equipmentOf("things to make in a takoyaki pan", TAKO_ASK)?.pans,
    ).toEqual(["takoyaki pan"]);
    expect(
      equipmentOf("takoyaki pan", "what to make in my takoyaki pan")?.dishes,
    ).toEqual(["takoyaki"]);
    /* As before: a dish cooked a way is no equipment ask. */
    expect(equipmentOf("pancakes in a takoyaki pan")).toBeUndefined();
    expect(
      equipmentOf("pulled pork", "2 pulled pork recipes in the slow cooker"),
    ).toBeUndefined();
    expect(
      equipmentOf("sheet pan dinners", "sheet pan dinners"),
    ).toBeUndefined();
  });

  it("finds the pan's own dish among yours, never a version of it", () => {
    const pan = equipmentOf("takoyaki or aebleskiver pan")!;
    const bank = [
      { slug: "lemon-bars", name: "Lemon Bars" },
      { slug: "takoyaki", name: "Takoyaki" },
      { slug: "danish-aebleskiver-recipe", name: "Danish Aebleskiver Recipe" },
    ];
    const owned = ownedNamesakes(pan, bank);
    expect([...owned].map(([dish, recipe]) => [dish, recipe.slug])).toEqual([
      ["takoyaki", "takoyaki"],
      ["aebleskiver", "danish-aebleskiver-recipe"],
    ]);
    expect(
      ownedNamesakes(equipmentOf("aebleskiver pan")!, [
        { slug: "a", name: "Æbleskiver (Danish Pancake Balls)" },
      ]).get("aebleskiver")?.slug,
    ).toBe("a");
    expect(
      ownedNamesakes(equipmentOf("aebleskiver pan")!, [
        { slug: "e", name: "Ebelskivers with Lingonberry Jam" },
      ]).size,
    ).toBe(0);
    /* The run's three picks are each the dish again. */
    for (const name of [
      "Authentic Aebleskiver",
      "Aebleskiver",
      "Original Recipe for Danish Aebleskiver (Pancake balls)",
      "Aebleskivers Recipe",
    ]) {
      expect(namesakeOf(name, pan, owned)?.slug, name).toBe(
        "danish-aebleskiver-recipe",
      );
    }
    expect(namesakeOf("Traditional Osaka Takoyaki", pan, owned)?.slug).toBe(
      "takoyaki",
    );
    for (const name of [
      "Nutella Dessert Takoyaki",
      "Cheddar and Sausage Stuffed Aebleskiver",
      "Kuzhi Paniyaram",
      "Aebleskiver Pan Egg Bites",
    ]) {
      expect(namesakeOf(name, pan, owned), name).toBeUndefined();
    }
  });

  it("searches the pan's uses first, and other dishes you lack", () => {
    const pan = equipmentOf("aebleskiver pan")!;
    expect(equipmentQueries(pan).main).toBe("aebleskiver recipe");
    expect(
      usesQueries(pan, { owned: new Set(["aebleskiver"]), have: () => false }),
    ).toEqual({
      main: "aebleskiver pan recipes",
      more: [
        "what to make in an aebleskiver pan",
        "paniyaram recipe",
        "kanom krok recipe",
        "aebleskiver pan recipe ideas",
      ],
    });
    /* A dish you have is not searched again; one you lack is. */
    const both = equipmentOf("takoyaki or aebleskiver pan")!;
    expect(
      usesQueries(both, {
        owned: new Set(["takoyaki"]),
        have: (dish) => dish === "paniyaram" || dish === "kanom krok",
      }),
    ).toEqual({
      main: "takoyaki pan recipes",
      more: [
        "aebleskiver recipe",
        "what to make in an aebleskiver pan",
        "poffertjes recipe",
        "takoyaki pan egg bites recipe",
      ],
    });
  });
});

/* ------------------------------------------------------------------ */
/* The cases and their scorer                                           */
/* ------------------------------------------------------------------ */

describe("cases z9–z13 and their pick rules (63c)", () => {
  it("holds Roger's asks verbatim", () => {
    expect(caseOf("z9").ask).toBe(
      "3 weeknight salmon or white fish dinners I don't already have",
    );
    expect(caseOf("z10").ask).toBe(
      "3 things to make in an aebleskiver pan that I don't already have",
    );
    expect(caseOf("z10").intent).toBe("online");
    expect(caseOf("z11").ask).toBe(
      "3 quick green vegetable side dishes like broccoli, zucchini or asparagus that I don't already have",
    );
    expect(caseOf("z12").ask).toBe(
      "2 savory stuffed aebleskiver recipes I don't already have",
    );
    expect(caseOf("z13").ask).toBe(
      "3 black bean or chickpea burger, taco or bowl dinners I don't already have",
    );
  });

  it("z9: three salmon is a miss; a salmon and a cod pass", () => {
    const rules = caseOf("z9").picks!;
    expect(
      checkPickRules(
        [
          { name: "Easy Salmon Florentine" },
          { name: "Pan Seared Salmon with Creamy Spinach and Tomatoes" },
          { name: "Pan-Seared Salmon Recipe with Beurre Blanc Sauce" },
        ],
        rules,
      ),
    ).toEqual([
      "none of the 3 imports names “white fish” or “whitefish” or “fish”…: the ask named it as an alternative",
    ]);
    expect(
      checkPickRules(
        [{ name: "Easy Salmon Florentine" }, { name: "Lemon Butter Cod" }],
        rules,
      ),
    ).toEqual([]);
    /* One held: nothing to cover. */
    expect(checkPickRules([{ name: "Easy Salmon Florentine" }], rules)).toEqual(
      [],
    );
  });

  it("z10: the plain dish again is a miss; a version is not", () => {
    const rules = caseOf("z10").picks!;
    for (const name of [
      "Authentic Aebleskiver",
      "Aebleskiver",
      "Original Recipe for Danish Aebleskiver (Pancake balls)",
      "Æbleskiver (Classic Danish Pancake Balls)",
    ]) {
      expect(plainDishName(name, rules.notPlain!), name).toBe(true);
    }
    for (const name of [
      "Nutella Stuffed Aebleskiver",
      "Aebleskiver Pan Egg Bites",
      "Kuzhi Paniyaram",
    ]) {
      expect(plainDishName(name, rules.notPlain!), name).toBe(false);
    }
    expect(checkPickRules([{ name: "Authentic Aebleskiver" }], rules)).toEqual([
      "Authentic Aebleskiver: the plain “aebleskiver” again, not something else to make",
    ]);
  });

  it("z11, z12, z13: a list page, a missed kind, another dish", () => {
    expect(
      checkPickRules(
        [
          {
            name: "Green vegetable sides",
            url: "https://www.bbc.co.uk/food/collections/great_green_vegetable_sides",
          },
        ],
        caseOf("z11").picks!,
      ),
    ).toEqual([
      "Green vegetable sides: a list page (“/collections/”), held as a recipe",
    ]);
    expect(
      checkPickRules(
        [{ name: "Stuffed Ebelskivers" }],
        caseOf("z12").picks!,
        "1. Stuffed Ebelskivers — foodnetwork.com. Misses “savory”.",
      ),
    ).toEqual(["the answer says “Misses “savory””"]);
    expect(
      checkPickRules(
        [
          { name: "15-Minute Chipotle Chickpea Taco Bowls" },
          { name: "Southwest Chicken Bowls" },
          { name: "Chickpea and Black Bean Salad" },
        ],
        caseOf("z13").picks!,
      ),
    ).toEqual([
      "Southwest Chicken Bowls: its name names no “black bean” or “chickpea” or “garbanzo” or “bean”",
      "Chickpea and Black Bean Salad: its name names no “burger” or “taco” or “bowl”",
    ]);
  });

  it("refuses a rule it does not know, and a bad list", () => {
    expect(() => parsePickRules({ nameIs: ["x"] }, "case t")).toThrow(
      "case t: picks has no rule “nameIs”",
    );
    expect(() => parsePickRules({ cover: ["salmon"] }, "case t")).toThrow(
      "case t: picks.cover takes a list of lists of words",
    );
    expect(() => parsePickRules([], "case t")).toThrow(
      "case t: picks takes an object of rules",
    );
  });
});

describe("the kinds of dish an ask names, in its own words", () => {
  it("reads a list joined by or, and nothing a dish comes with", () => {
    for (const [ask, forms] of [
      ["Find 2 lentil soups, stews or curries", "soups stews curries"],
      ["recipes for soup or stew, please", "soup stew"],
      ["4 wraps/sandwiches/bowls for lunch", "wraps sandwiches bowls"],
      ["soup, salad, or sandwich ideas", "soup salad sandwich"],
      ["I want turkey chili or a big grain bowl", "chili bowl"],
      [
        "fritters, patties or a hash that use leftovers",
        "fritters patties hash",
      ],
      ["3 salmon or white fish dinners", ""],
      ["fish tacos", ""],
      ["soup with bread or rolls", ""],
      ["toppings for burgers or tacos", ""],
      ["burger or taco toppings", ""],
      ["no soup or stew, just salads", ""],
      ["something with pasta or noodles", ""],
    ]) {
      expect(askForms(ask).join(" "), ask).toBe(forms);
    }
  });

  it("puts them back in a subject that lost them, and in no other", () => {
    const ask = "2 lentil soups, stews or curries";
    const whole = "lentil soups, stews or curries";
    expect(withAskForms("lentil soup stew curry", ask)).toBe(whole);
    expect(withAskForms("lentil", ask)).toBe(whole);
    expect(withAskForms("lentil soup or stew", ask)).toBe(whole);
    /* Read whole, or another dish: as it was. */
    expect(withAskForms("lentil curry, soup or stew", ask)).toBe(
      "lentil curry, soup or stew",
    );
    expect(withAskForms("lentil salad", ask)).toBe("lentil salad");
    expect(withAskForms("pulled pork", "3 pulled pork recipes")).toBe(
      "pulled pork",
    );
    expect(restatesForms("a soup, stew or curry", whole)).toBe(true);
    expect(restatesForms("a spicy soup", whole)).toBe(false);
  });

  it("checks pages against them when the subject can't hold them", () => {
    const ask = "4 vegetarian wraps, sandwiches or bowls";
    expect(pageChoices("vegetarian wrap sandwich bowl", ask)).toEqual({
      foods: [],
      forms: ["wrap", "sandwich", "bowl"],
    });
    expect(pageChoices("caesar salad", ask)).toBeUndefined();
    expect(
      pageChoices("salmon or white fish dinner", "salmon or white fish"),
    ).toEqual(subjectChoices("salmon or white fish dinner"));
  });

  it("takes only a kind asked for, or none, from the check", () => {
    const pages = [
      { n: 1, kind: "Stew" },
      { n: 2, kind: "none" },
      { n: 3, kind: "salad" },
      { n: 9, kind: "soup" },
    ];
    expect([...checkKinds({ pages }, 4, ["soup", "stew"])]).toEqual([
      [1, 1],
      [2, -1],
    ]);
    expect(checkKinds("no", 4, ["soup"]).size).toBe(0);
  });
});

describe("the answer names what was left out as not asked for (63c)", () => {
  it("lists each page with why", () => {
    const outcome: OnlineOutcome = {
      kind: "online",
      subject: "black bean or chickpea burger, taco or bowl",
      count: 3,
      proposed: [
        {
          url: "https://a.test/tacos",
          name: "Chickpea Taco Bowls",
          slug: "chickpea-taco-bowls",
        },
      ],
      close: [],
      had: [],
      offAsk: [
        {
          url: "https://b.test/bowls",
          name: "Southwest Chicken Bowls",
          why: "it is a chicken dish, not black bean or chickpea",
        },
      ],
    };
    const text = onlineAnswer(outcome, [], [], true);
    expect(text).toContain("**Left out: not what you asked for**");
    expect(text).toContain(
      "- [Southwest Chicken Bowls](https://b.test/bowls) — b.test: it is a chicken dish, not black bean or chickpea",
    );
  });
});

/* ------------------------------------------------------------------ */
/* The review of 1d6f5f52: what must not be read                        */
/* ------------------------------------------------------------------ */

describe("review: a page is left out only on what its name surely says (63c)", () => {
  const off = (subject: string, name: string, lines?: string[]) =>
    choiceFit({ name, ...(lines ? { lines } : {}) }, subjectChoices(subject)!)
      .off;

  it("knows a food by its cuts and dishes, and never calls an asked food another", () => {
    const tacos = subjectChoices("chicken or beef tacos")!;
    expect(choiceFit({ name: "Steak Tacos" }, tacos).foods).toEqual([1]);
    expect(choiceFit({ name: "Carne Asada Tacos" }, tacos).foods).toEqual([1]);
    expect(choiceFit({ name: "Short Rib Tacos" }, tacos).foods).toEqual([1]);
    const beans = "black bean or chickpea burger, taco or bowl";
    for (const name of [
      "Three Bean Tacos",
      "Southwest Bean Burgers",
      "Egg-Free Falafel Burgers",
      "Black and Pinto Bean Tacos",
      "Hummus Bowls",
    ]) {
      expect(off(beans, name), name).toBeUndefined();
    }
    expect(
      choiceFit({ name: "Egg-Free Falafel Burgers" }, subjectChoices(beans)!),
    ).toEqual({ foods: [1], forms: [0] });
    /* Every word of an alternative, in any place. */
    expect(
      choiceFit({ name: "Black and Pinto Bean Tacos" }, subjectChoices(beans)!)
        .foods,
    ).toEqual([0]);
    expect(
      choiceFit(
        { name: "Sausage and Peppers" },
        subjectChoices("pork or chicken dinner")!,
      ).foods,
    ).toEqual([0]);
    expect(
      choiceFit(
        { name: "Dal Tadka" },
        subjectChoices("lentil or chickpea dinner")!,
      ).foods,
    ).toEqual([0]);
    /* Lines that name none of them are the judge's, never a drop. */
    expect(
      off(beans, "Weeknight Veggie Burgers", ["2 cups cooked quinoa"]),
    ).toBeUndefined();
    /* Another main food by name still is one. */
    expect(off(beans, "Southwest Chicken Bowls")?.is).toBe("chicken");
    expect(off("chicken or beef tacos", "Shrimp Tacos")?.is).toBe("shrimp");
  });

  it("calls a form another only by the word the dish ends on", () => {
    for (const name of [
      "Pasta e Fagioli",
      "Chicken and Dumplings",
      "Minestrone with Noodles",
      "Beef Bourguignon",
      "Turkey Meatball Soup with Pasta",
    ]) {
      expect(off("soup or stew", name), name).toBeUndefined();
    }
    expect(off("soup or stew", "Chicken Caesar Salad")?.is).toBe("salad");
    expect(off("soup or stew", "Lentil Curry (Easy)")?.is).toBe("curry");
    expect(
      off("black bean or chickpea burger, taco or bowl", "Black Bean Soup")?.is,
    ).toBe("soup");
  });

  it("shares the last alternative's dish, and keeps the words as said", () => {
    expect(subjectChoices("ham or turkey croquettes")).toEqual({
      foods: ["ham", "turkey"],
      forms: [],
      form: "croquette",
      said: { croquette: "croquettes" },
    });
    expect(choiceQueries(subjectChoices("ham or turkey croquettes")!)).toEqual([
      "ham croquettes recipe",
      "turkey croquettes recipe",
    ]);
    expect(choiceQueries(subjectChoices("apple or pear tart")!)).toEqual([
      "apple tart recipe",
      "pear tart recipe",
    ]);
    expect(choiceQueries(subjectChoices("lemon or lime bars")!)).toEqual([
      "lemon bars recipe",
      "lime bars recipe",
    ]);
    /* "cookies" is a cookie, never a "cooky"; a pie no "py". */
    expect(subjectChoices("cookies or brownies")).toEqual({
      foods: [],
      forms: ["cookie", "brownie"],
      said: { cookie: "cookies", brownie: "brownies" },
    });
    expect(choiceQueries(subjectChoices("cookies or brownies")!)).toEqual([
      "cookies recipe",
      "brownies recipe",
    ]);
    expect(
      choiceFit(
        { name: "Chocolate Chip Cookies" },
        subjectChoices("cookies or brownies")!,
      ).forms,
    ).toEqual([0]);
    expect(
      choiceFit({ name: "Apple Hand Pies" }, subjectChoices("pies or tarts")!)
        .forms,
    ).toEqual([0]);
  });

  it("reads no choice of dish in an or of kinds, numbers, joins or pairs", () => {
    for (const subject of [
      "sweet or savory crepes",
      "vegetarian or vegan lentil dinners",
      "5 or 6 ingredient dinners",
      "with or without nuts brownies",
      "salt or pepper",
      "fish or chips",
      "hot or cold sandwiches",
      "sweet or sour chicken",
    ]) {
      expect(subjectChoices(subject), subject).toBeUndefined();
    }
  });
});

describe("review: twins by name and by the judge (63c)", () => {
  it("never calls a vegan or vegetarian version the dish again", () => {
    expect(dishCore("Vegan Chocolate Chip Cookies")).toEqual([
      "vegan",
      "chocolate",
      "chip",
      "cookie",
    ]);
    expect(
      sameDishCore(
        "Vegan Chocolate Chip Cookies",
        "Chocolate Chip Cookies",
        "cookies",
      ),
    ).toBe(false);
    expect(
      sameDishCore(
        "Vegetarian Red Lentil Chickpea Soup",
        "Red Lentil Chickpea Soup",
        "soup",
      ),
    ).toBe(false);
  });

  it("keeps apart names that differ in a method that makes a version", () => {
    expect(
      differInMethod(
        "Pan-Seared Salmon with Lemon Butter",
        "Baked Salmon with Lemon Butter",
      ),
    ).toBe(true);
    expect(
      sameDishCore(
        "Pan-Seared Salmon with Lemon Butter",
        "Baked Salmon with Lemon Butter",
        "salmon dinner",
      ),
    ).toBe(false);
    expect(
      sameDishCore(
        "Grilled Lemon Herb Chicken Thighs",
        "Air Fryer Lemon Herb Chicken Thighs",
        "chicken",
      ),
    ).toBe(false);
    /* Soft method words still make no other dish. */
    expect(
      differInMethod(
        "Braised White Beans and Greens With Parmesan",
        "Creamy Skillet White Beans with Greens and Parmesan",
      ),
    ).toBe(false);
  });

  it("checks the judge's twins in code", () => {
    /* 53e's versions stay two, whatever the judge says. */
    expect(
      twinAllowed(
        "Slow Cooker Pulled Pork",
        "Smoked Pulled Pork",
        "pulled pork",
      ),
    ).toBe(false);
    expect(
      twinAllowed("Pulled Pork", "Best Easy Pulled Pork", "pulled pork"),
    ).toBe(false);
    expect(
      twinAllowed(
        "Baked Salmon Florentine",
        "Pan Seared Salmon with Creamy Spinach and Tomatoes",
        "salmon or white fish dinner",
      ),
    ).toBe(false);
    /* The run's twins: allowed. */
    expect(
      twinAllowed(
        "Easy Salmon Florentine",
        "Pan Seared Salmon with Creamy Spinach and Tomatoes",
        "salmon or white fish dinner",
      ),
    ).toBe(true);
  });
});

describe("review: a kind word that is no kind of the dish (63c)", () => {
  const kinds = (texts: string[], ask: string, subject: string) =>
    kindMusts(readWishes(texts, { by: "ask", kind: "nice" }), ask, subject).map(
      (wish) => wish.kind,
    );

  it("leaves compounds, negations and an or of kinds nice", () => {
    for (const [wish, ask, subject] of [
      ["sweet", "3 sweet potato casserole recipes", "sweet potato casserole"],
      ["sweet", "3 sweet potato casserole recipes", "potato casserole"],
      ["sweet", "2 sweet corn fritters recipes", "corn fritters"],
      ["sweet", "2 sweet and sour chicken recipes", "chicken"],
      ["sweet", "3 sweet italian sausage dinners", "sausage dinner"],
      ["sweet", "2 not too sweet banana bread recipes", "banana bread"],
      ["sweet", "2 less sweet banana bread recipes", "banana bread"],
      ["vegan", "3 non-vegan lentil dinners", "lentil dinner"],
      [
        "vegetarian",
        "3 lentil dinners, they don't have to be vegetarian lentil dinners",
        "lentil dinner",
      ],
    ] as const) {
      expect(kinds([wish], ask, subject), ask).toEqual(["nice"]);
    }
    expect(
      kinds(
        ["vegetarian", "vegan"],
        "3 vegetarian or vegan lentil dinners",
        "lentil dinner",
      ),
    ).toEqual(["nice", "nice"]);
    /* The plain case still is one. */
    expect(
      kinds(
        ["sweet"],
        "2 sweet stuffed aebleskiver recipes",
        "stuffed aebleskiver",
      ),
    ).toEqual(["must"]);
  });
});

describe("review: a weak list word needs a list's title (63c)", () => {
  it("reads a single recipe filed under a category, a course, an occasion", () => {
    for (const [url, title] of [
      ["https://a.test/category/desserts/apple-pie/", "Apple Pie - A Test"],
      [
        "https://a.test/recipes/courses/dinner/beef-stew",
        "Beef Stew Recipe | A Test",
      ],
      [
        "https://a.test/recipe/occasions/christmas/mince-pies",
        "Mince Pies - A Test",
      ],
      ["https://a.test/gallery/best-chili-recipe", "The Best Chili Recipe"],
    ] as const) {
      expect(listPageUrl(url, title), url).toBe(false);
      /* A page read with nothing to cook: the address alone says it. */
      expect(listPageUrl(url), url).toBe(true);
    }
    expect(
      listPageUrl(
        "https://www.recipetineats.com/category/vegetable-sides/",
        "Veg and Salad Sides - RecipeTin Eats",
      ),
    ).toBe(true);
    expect(
      listPageUrl(
        "https://a.test/category/desserts/",
        "25 Best Dessert Recipes - A Test",
      ),
    ).toBe(true);
    /* A collection is one whatever its title. */
    expect(
      listPageUrl(
        "https://www.bbc.co.uk/food/collections/great_green_vegetable_sides",
        "Green vegetable sides - BBC Food",
      ),
    ).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Whole runs                                                           */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;
const servers: Server[] = [];

/** A JSON-LD recipe page; with no ingredients, a name and nothing to cook. */
function recipePage(name: string, ingredients: string[]): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    description: `${name}, done well.`,
    ...(ingredients.length > 0
      ? {
          recipeYield: "4 servings",
          totalTime: "PT30M",
          recipeIngredient: ingredients,
          recipeInstructions: [
            { "@type": "HowToStep", text: "Mix it." },
            { "@type": "HowToStep", text: "Cook it." },
          ],
        }
      : {}),
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** One site on 127.0.0.1 answering a page at `path`; its URL. */
async function site(html: string, path?: string): Promise<string> {
  /* Each page its own path: a source is keyed without its port. */
  const at = path ?? `/p${(pageCount += 1)}`;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== at) {
      response.writeHead(404).end("not found");
      return;
    }
    response.writeHead(200, { "content-type": "text/html" }).end(html);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}${at}`;
}
let pageCount = 0;

type Row = { title: string; url: string; snippet?: string };

/** A SearXNG stand-in answering each query from `rowsFor`; the queries asked. */
async function searchOf(rowsFor: (key: string) => Row[]) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const q = url.searchParams.get("q") ?? "";
    const pageNo = Number(url.searchParams.get("pageno") ?? "1");
    const key = pageNo > 1 ? `${q}#${pageNo}` : q;
    asked.push(key);
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        results: rowsFor(key).map(({ snippet, ...row }) => ({
          ...row,
          content: snippet ?? "",
        })),
      }),
    );
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv(
    "RECIPE_SEARCH_URL",
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  );
  return asked;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "online-varied-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "online-varied-content-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  vi.stubEnv("RECIPE_SEARCH_ENGINES", "");
  vi.stubEnv("RECIPE_SEARCH_FALLBACK_ENGINES", "off");
  vi.stubEnv("RECIPE_SEARCH_GAP_MS", "0");
  vi.stubEnv("RECIPE_POLITE_GAP_MS", "0");
  setFetchGuardTesting({ allowHosts: ["127.0.0.1"] });
  /* A corpus with indexes (F30). */
  await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
});

afterEach(async () => {
  setFetchGuardTesting(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise((resolve) => server.close(resolve))),
  );
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

/** The stand-in's answers by schema name; every request it saw. */
/** An answer that is a function answers by the request it was asked. */
function standInChat(answers: Record<string, unknown>) {
  const calls: ChatJsonRequest[] = [];
  const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    calls.push(request);
    if (!(request.schemaName! in answers)) {
      throw new Error(`no stand-in answer for ${request.schemaName}`);
    }
    const answer = answers[request.schemaName!];
    return {
      data:
        typeof answer === "function"
          ? (answer as (request: ChatJsonRequest) => unknown)(request)
          : answer,
      model: "qwen3.5:9b",
      durationMs: 2,
      promptTokens: 50,
      outputTokens: 10,
    };
  };
  return { chat, calls };
}

async function run(
  prompt: string,
  chat: ReturnType<typeof standInChat>["chat"],
): Promise<{ result: AgentJobResult; records: TranscriptRecord[] }> {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    intent: "online",
  };
  const outcome = await runJob(
    {
      kind: "agent",
      label: jobLabel(spec),
      spec,
      tier: jobTier(spec),
      resources: jobResources(spec),
    },
    (job) =>
      runAgentJob(spec, {
        ctx,
        job,
        dir,
        testing: { allowHosts: ["127.0.0.1"] },
        standIn: { preferredSites: [], chat },
      }),
    { dir, mirror: null },
  );
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  return {
    result: outcome.result as AgentJobResult,
    records: transcriptRecords(text),
  };
}

/** The inputs a run passed to `tool`, in order. */
const inputsOf = (records: TranscriptRecord[], tool: string) =>
  historyOf(records).flatMap((message) =>
    message.role === "assistant"
      ? message.toolCalls
          .filter((call) => call.name === tool)
          .map((call) => call.input as Record<string, unknown>)
      : [],
  );
const heldUrls = (records: TranscriptRecord[]) =>
  heldCalls(records).map((call) => (call.input as { url: string }).url);
/** What the run said as it went. */
const said = (records: TranscriptRecord[]) =>
  historyOf(records)
    .flatMap((message) => (message.role === "assistant" ? [message.text] : []))
    .join("\n");

const SALMON = ["4 salmon fillets", "2 tbsp olive oil", "5 oz spinach"];

describe("online: an ask of alternatives (63c, F5 and F14)", () => {
  it("z13: checks the main food and the form, and says what it left out", async () => {
    const tacoBowls = await site(
      recipePage("15-Minute Chipotle Chickpea Taco Bowls", [
        "2 cans chickpeas",
        "1 tbsp chipotle powder",
      ]),
    );
    const chicken = await site(
      recipePage("Southwest Chicken Bowls", [
        "1 1/2 lb chicken breasts",
        "1 (15 oz) can black beans",
      ]),
    );
    const salad = await site(
      recipePage("Chickpea and Black Bean Salad", [
        "250 g chickpeas",
        "250 g black beans",
      ]),
    );
    const burgers = await site(
      recipePage("Smoky Black Bean Burgers", [
        "2 cans black beans",
        "1/2 cup breadcrumbs",
      ]),
    );
    const turkey = await site(
      recipePage("Turkey Taco Bowls", ["1 lb ground turkey"]),
    );
    const subject = "black bean or chickpea burger, taco or bowl";
    const asked = await searchOf((key) =>
      key === `${subject} recipe`
        ? [
            {
              title: "Chipotle Chickpea Taco Bowls - A Sassy Spoon",
              url: tacoBowls,
            },
            /* Titles that hide what the page is. */
            { title: "Southwest Bowls - Mallory", url: chicken },
            { title: "A Vegetable Taste From A to Z - Bowl Food", url: salad },
            /* A title that says it: never read. */
            { title: "Turkey Taco Bowls - Weeknight", url: turkey },
          ]
        : key === "black bean burger recipe"
          ? [{ title: "Smoky Black Bean Burgers - Bean Bowl", url: burgers }]
          : [],
    );
    const { chat } = standInChat({
      intent_online_ask: { subject, count: 3, constraints: [] },
    });
    const { result, records } = await run(caseOf("z13").ask, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    /* Each food with a form in turn, beside the subject's own search. */
    expect(asked).toEqual(
      expect.arrayContaining([
        `${subject} recipe`,
        "black bean burger recipe",
        "chickpea taco recipe",
        "black bean bowl recipe",
      ]),
    );
    const read = inputsOf(records, "page_inspect").map((input) => input.url);
    expect(read).not.toContain(turkey);
    expect(said(records)).toContain(
      "Left 1 search result unread: not black bean or chickpea, or not a burger, taco or bowl by its title",
    );
    expect(heldUrls(records).sort()).toEqual([tacoBowls, burgers].sort());
    expect(outcome.offAsk).toEqual([
      {
        url: chicken,
        name: "Southwest Chicken Bowls",
        why: "it is a chicken dish, not black bean or chickpea",
      },
      {
        url: salad,
        name: "Chickpea and Black Bean Salad",
        why: "it is a salad, not a burger, taco or bowl",
      },
    ]);
    expect(result.text).toContain("**Left out: not what you asked for**");
    expect(result.text).toContain("I found 2 of the 3 you asked for");
    /* The case's own rules, on what was held. */
    expect(
      checkPickRules(
        outcome.proposed.map(({ name, url }) => ({ name, url })),
        caseOf("z13").picks!,
        result.text,
      ),
    ).toEqual([]);
  });

  describe("the kinds of dish the ask names, when the read loses them", () => {
    /* What each page is, as the kind check says it: by name, or none. */
    const kindsOf =
      (kinds: Record<string, string>) => (request: ChatJsonRequest) => ({
        pages: [...request.user.matchAll(/^(\d+)\. (.*?) — /gm)].flatMap(
          ([, n, name]) =>
            name in kinds ? [{ n: Number(n), kind: kinds[name] }] : [],
        ),
      });
    /** A run over `pages`, all found by the subject's own search. */
    async function runOver(
      ask: string,
      read: { subject: string; count: number; constraints?: string[] },
      pages: Record<string, string[]>,
      kinds?: Record<string, string>,
    ) {
      const rows = await Promise.all(
        Object.entries(pages).map(async ([name, lines]) => ({
          title: `${name} - Site`,
          url: await site(recipePage(name, lines)),
        })),
      );
      const asked = await searchOf((key) => (/#|^best /.test(key) ? [] : rows));
      const { chat, calls } = standInChat({
        intent_online_ask: { constraints: [], ...read },
        ...(kinds ? { intent_online_kind: kindsOf(kinds) } : {}),
      });
      const { result } = await run(ask, chat);
      expect(result.stopReason).toBe("done");
      const outcome = result.outcome as OnlineOutcome;
      return {
        asked,
        calls,
        outcome,
        held: outcome.proposed.map((item) => item.name).sort(),
      };
    }

    it("puts them back, and holds no other dish", async () => {
      const { asked, calls, outcome, held } = await runOver(
        "4 lentil soups, stews or curries I don't already have",
        /* As qwen3.5:9b read z13: the comma and the "or" gone. */
        { subject: "lentil soup stew curry", count: 4 },
        {
          "Smoky Red Lentil Stew": ["2 cups red lentils"],
          "Lentil and Sweet Potato Bake": ["1 cup lentils", "2 sweet potatoes"],
          "Marinated Lentils": ["1 cup lentils", "3 tbsp vinegar"],
          "Coconut Curried Lentils": ["1 cup split lentils", "1 tsp cumin"],
        },
        { "Marinated Lentils": "none", "Coconut Curried Lentils": "curry" },
      );
      expect(outcome.subject).toBe("lentil soups, stews or curries");
      expect(asked).toEqual(
        expect.arrayContaining([
          "lentil soups recipe",
          "lentil stews recipe",
          "lentil curries recipe",
        ]),
      );
      /* Any one of the kinds will do: a stew alone, and a curry alone. */
      expect(held).toEqual([
        "Coconut Curried Lentils",
        "Smoky Red Lentil Stew",
      ]);
      const check = calls.find(
        (call) => call.schemaName === "intent_online_kind",
      )!;
      /* Asked only of the two whose names don't say. */
      expect(check.user).toContain("Kinds: soup, stew, curry");
      expect(check.user).not.toContain("Smoky Red Lentil Stew");
      expect(outcome.offAsk?.map(({ name, why }) => [name, why])).toEqual(
        expect.arrayContaining([
          ["Marinated Lentils", "it is not a soup, stew or curry"],
        ]),
      );
    });

    it("reads them as a wish the read made of them, once", async () => {
      const { outcome, held } = await runOver(
        "2 pork or chicken tacos, bowls or wraps",
        {
          subject: "pork or chicken dinner",
          count: 2,
          constraints: ["tacos, bowls or wraps"],
        },
        {
          "Pulled Pork Tacos": ["2 lb pork"],
          "Chicken Pot Pie": ["1 lb chicken"],
          "Chicken Shawarma Bowls": ["1 lb chicken"],
        },
      );
      expect(outcome.subject).toBe("pork or chicken tacos, bowls or wraps");
      expect(outcome.constraints ?? []).toEqual([]);
      expect(held).toEqual(["Chicken Shawarma Bowls", "Pulled Pork Tacos"]);
    });

    it("keeps a page the check says nothing of", async () => {
      const { held } = await runOver(
        "2 mushroom risottos or pastas",
        { subject: "mushroom", count: 2 },
        {
          "Mushroom Risotto": ["1 lb mushrooms"],
          "Creamy Mushroom Orzo": ["1 lb mushrooms", "1 cup orzo"],
        },
        {},
      );
      expect(held).toEqual(["Creamy Mushroom Orzo", "Mushroom Risotto"]);
    });

    it("asks nothing more of an ask that names no kinds", async () => {
      const { asked, calls, outcome, held } = await runOver(
        "2 salmon or white fish dinners I don't already have",
        { subject: "salmon or white fish dinner", count: 2 },
        {
          "Easy Salmon Florentine": SALMON,
          "Lemon Butter Cod": ["4 cod fillets"],
        },
      );
      expect(calls.map((call) => call.schemaName)).toEqual([
        "intent_online_ask",
      ]);
      expect(outcome.subject).toBe("salmon or white fish dinner");
      expect(asked).toContain("salmon dinner recipe");
      expect(held).toEqual(["Easy Salmon Florentine", "Lemon Butter Cod"]);
    });
  });

  it("z9: reads on for the alternative no page is yet, and holds one of each", async () => {
    const florentine = await site(recipePage("Easy Salmon Florentine", SALMON));
    const dill = await site(
      recipePage("Baked Salmon with Dill", ["1 lb salmon", "2 tbsp dill"]),
    );
    const cod = await site(
      recipePage("Lemon Butter Baked Cod", ["4 cod fillets", "1 lemon"]),
    );
    const subject = "salmon or white fish dinner";
    const asked = await searchOf((key) =>
      key === `${subject} recipe`
        ? [
            {
              title: "Easy Salmon Florentine - Healthy Fitness Meals",
              url: florentine,
            },
            { title: "Baked Salmon with Dill - Dinner Table", url: dill },
          ]
        : key === `${subject} recipe#2`
          ? [{ title: "Lemon Butter Baked Cod - Fish Supper", url: cod }]
          : [],
    );
    const { chat, calls } = standInChat({
      intent_online_ask: { subject, count: 2, constraints: [] },
      /* The judge picks the two salmon it was shown first. */
      intent_online_pick: {
        picks: [
          { n: 1, why: "Creamy spinach and mushrooms." },
          { n: 2, why: "Simple, with dill." },
        ],
      },
    });
    const { result, records } = await run(
      "2 salmon or white fish dinners I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(asked).toEqual(
      expect.arrayContaining([
        "salmon dinner recipe",
        "white fish dinner recipe",
      ]),
    );
    expect(said(records)).toContain(
      "The pages gave 2 of 2, none of them white fish: searching for more",
    );
    /* A choice among three: no twins asked, the schema as before. */
    const pick = calls.find(
      (call) => call.schemaName === "intent_online_pick",
    )!;
    expect(pick.system).not.toContain(ONLINE_PICK_SAME_LINE);
    /* One of each, the judge's first salmon and the cod it left. */
    expect(heldUrls(records)).toEqual([florentine, cod]);
    expect(
      checkPickRules(
        (result.outcome as OnlineOutcome).proposed.map(({ name, url }) => ({
          name,
          url,
        })),
        caseOf("z9").picks!,
        result.text,
      ),
    ).toEqual([]);
  });

  it("z9: a check names the twin no name shows, and the run holds one of the dish", async () => {
    const florentine = await site(recipePage("Easy Salmon Florentine", SALMON));
    const creamy = await site(
      recipePage("Pan Seared Salmon with Creamy Spinach and Tomatoes", [
        "4 salmon fillets",
        "2 cups baby spinach",
        "1/2 cup heavy cream",
      ]),
    );
    const beurre = await site(
      recipePage("Pan-Seared Salmon Recipe with Beurre Blanc Sauce", [
        "4 salmon fillets",
        "1/3 cup dry white wine",
        "8 tbsp butter",
      ]),
    );
    const subject = "salmon or white fish dinner";
    await searchOf((key) =>
      key.startsWith(`${subject} recipe`) && !key.includes("#")
        ? [
            {
              title: "Easy Salmon Florentine - Healthy Fitness Meals",
              url: florentine,
            },
            {
              title:
                "Pan Seared Salmon with Creamy Spinach and Tomatoes - Away From the Box",
              url: creamy,
            },
            {
              title:
                "Pan-Seared Salmon with Beurre Blanc - Entertaining with Beth",
              url: beurre,
            },
          ]
        : [],
    );
    const { chat, calls } = standInChat({
      intent_online_ask: { subject, count: 3, constraints: ["kid friendly"] },
      intent_online_pick: {
        picks: [
          { n: 1, why: "Salmon on creamy spinach.", meets: ["A"], same: 0 },
          { n: 2, why: "Salmon in creamy spinach.", meets: ["A"], same: 1 },
          { n: 3, why: "A butter sauce.", meets: ["A"] },
        ],
      },
    });
    const { result, records } = await run(
      "3 kid friendly salmon or white fish dinners I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    const pick = calls.find(
      (call) => call.schemaName === "intent_online_pick",
    )!;
    expect(pick.system).toContain(ONLINE_PICK_SAME_LINE);
    expect(pick.schema).toEqual(
      withSameField(
        ONLINE_PICK_MEETS_SCHEMA as unknown as Record<string, unknown>,
      ),
    );
    expect(heldUrls(records)).toEqual([florentine, beurre]);
    expect(outcome.alike).toEqual([
      {
        url: creamy,
        name: "Pan Seared Salmon with Creamy Spinach and Tomatoes",
        like: {
          url: florentine,
          name: "Easy Salmon Florentine",
          site: expect.any(String),
        },
        /* R39: it looked for another, and there was none to find. */
        looked: true,
      },
    ]);
    expect(result.text).toContain("**The same dish as one above** (left out):");
    expect(result.text).toContain(
      "I found 2 of the 3 you asked for that you don't already have, each a different dish: 1 more page was the same dish as one of these. I looked for another dish in place of what I left out, and found none that fits.",
    );
  });

  describe("another dish in a near twin's place (R39)", () => {
    const subject = "salmon dinner";
    const SPINACH = [
      "4 salmon fillets",
      "2 cups baby spinach",
      "1/2 cup heavy cream",
    ];
    /* A salmon florentine, its twin under another name, and what the later
     * searches give. */
    async function pages(later: Record<string, string>) {
      const florentine = await site(
        recipePage("Easy Salmon Florentine", SALMON),
      );
      const creamy = await site(
        recipePage(
          "Pan Seared Salmon with Creamy Spinach and Tomatoes",
          SPINACH,
        ),
      );
      const asked = await searchOf((key) =>
        !key.startsWith(subject)
          ? []
          : key.includes("#")
            ? Object.entries(later).map(([title, url]) => ({ title, url }))
            : [
                { title: "Easy Salmon Florentine - Fitness", url: florentine },
                {
                  title: "Pan Seared Salmon with Creamy Spinach and Tomatoes",
                  url: creamy,
                },
              ],
      );
      return { florentine, creamy, asked };
    }
    /* The judge: page 2 is page 1's dish; a second check says what `again`
     * does of the page found, the last one shown. */
    const judge = (again: Record<string, unknown>) => {
      let checks = 0;
      return () => {
        checks += 1;
        return checks === 1
          ? {
              picks: [
                { n: 1, why: "Creamy spinach.", meets: ["A"], same: 0 },
                { n: 2, why: "The same.", meets: ["A"], same: 1 },
              ],
            }
          : {
              picks: [
                { n: 1, why: "Creamy spinach.", meets: ["A"] },
                { n: 2, why: "Found.", ...again },
              ],
            };
      };
    };
    const ask = "2 kid friendly salmon dinners I don't already have";
    const read = { subject, count: 2, constraints: ["kid friendly"] };

    it("finds one, has it judged beside the page kept, and says whose place it takes", async () => {
      const cakes = await site(
        recipePage("Crispy Salmon Cakes with Dill", [
          "1 lb salmon",
          "1 cup breadcrumbs",
          "dill",
        ]),
      );
      const { florentine, creamy } = await pages({
        "Crispy Salmon Cakes with Dill - Cakes Site": cakes,
      });
      const { chat, calls } = standInChat({
        intent_online_ask: read,
        intent_online_pick: judge({ meets: ["A"] }),
      });
      const { result, records } = await run(ask, chat);
      const outcome = result.outcome as OnlineOutcome;
      expect(heldUrls(records)).toEqual([florentine, cakes]);
      expect(outcome.proposed[1]).toMatchObject({
        name: "Crispy Salmon Cakes with Dill",
        meets: ["kid friendly"],
        inPlaceOf: {
          name: "Pan Seared Salmon with Creamy Spinach and Tomatoes",
          like: "Easy Salmon Florentine",
        },
      });
      expect(outcome.alike).toMatchObject([
        { url: creamy, looked: true, by: { url: cakes } },
      ]);
      const checks = calls.filter(
        (call) => call.schemaName === "intent_online_pick",
      );
      expect(checks).toHaveLength(2);
      expect(checks[1].user).toContain("1. Easy Salmon Florentine");
      expect(checks[1].user).toContain("2. Crispy Salmon Cakes with Dill");
      expect(checks[1].user).not.toContain("Creamy Spinach and Tomatoes");
      expect(result.text).toContain(
        "In its place: “Crispy Salmon Cakes with Dill”",
      );
      expect(result.text).not.toContain("I found 1 of the 2");
    });

    it("never puts a second near twin in the first one's place", async () => {
      const skillet = await site(recipePage("Tuscan Skillet Salmon", SPINACH));
      const { florentine } = await pages({
        "Tuscan Skillet Salmon - Third Site": skillet,
      });
      const { chat } = standInChat({
        intent_online_ask: read,
        intent_online_pick: judge({ meets: ["A"], same: 1 }),
      });
      const { result, records } = await run(ask, chat);
      const outcome = result.outcome as OnlineOutcome;
      expect(heldUrls(records)).toEqual([florentine]);
      expect(outcome.alike).toHaveLength(2);
      expect(result.text).toContain("found none that fits");
    });

    it("keeps the page it had when the GPU fills on the extra check", async () => {
      const cakes = await site(
        recipePage("Crispy Salmon Cakes with Dill", ["1 lb salmon", "dill"]),
      );
      const { florentine } = await pages({
        "Crispy Salmon Cakes with Dill - Cakes Site": cakes,
      });
      const first = judge({ meets: ["A"] });
      let checks = 0;
      const { chat } = standInChat({
        intent_online_ask: read,
        intent_online_pick: () => {
          checks += 1;
          if (checks > 1) {
            throw new GpuFullError({
              model: "qwen3.5:9b",
              freeBytes: 2_800_000_000,
              neededBytes: 7_400_000_000,
              sizeBytes: 6_600_000_000,
              sizeFrom: "weights",
              othersBytes: 5_800_000_000,
              vramUsed: 5_800_000_000,
              vramTotal: 8_573_157_376,
            });
          }
          return first();
        },
      });
      const { result, records } = await run(ask, chat);
      expect(checks).toBe(2);
      expect(result.stopReason).toBe("done");
      expect(heldUrls(records)).toEqual([florentine]);
    });

    /* z13 with a twin among its three pages, and what the later searches
     * give: main held the two that fit, and so must a run that looks on. */
    async function beanRun(
      later: [name: string, lines: string[]][],
      again: Record<string, unknown>,
    ) {
      const beans = "black bean or chickpea burger, taco or bowl";
      const row = async ([name, lines]: [string, string[]]) => ({
        title: `${name} - Bean Site`,
        url: await site(recipePage(name, lines)),
      });
      const first = [
        await row([
          "Chickpea Taco Bowls with Avocado Crema",
          ["2 cans chickpeas"],
        ]),
        await row(["Smoky Black Bean Burgers", ["2 cans black beans"]]),
        await row([
          "Zesty Chickpea Tacos with Lime Slaw",
          ["2 cans chickpeas"],
        ]),
      ];
      const more = await Promise.all(later.map(row));
      await searchOf((key) =>
        key.startsWith(beans) ? (key.includes("#") ? more : first) : [],
      );
      let checks = 0;
      const { chat } = standInChat({
        intent_online_ask: {
          subject: beans,
          count: 3,
          constraints: ["a dinner dish"],
        },
        intent_online_pick: () => {
          checks += 1;
          const page = (n: number, rest: object) => ({
            n,
            why: "Beans.",
            meets: ["A"],
            ...rest,
          });
          return {
            picks: [
              page(1, {}),
              page(2, {}),
              page(3, checks === 1 ? { same: 1 } : again),
            ],
          };
        },
      });
      const { result } = await run(caseOf("z13").ask, chat);
      const { proposed } = result.outcome as OnlineOutcome;
      return {
        checks,
        text: result.text,
        held: proposed.map((item) => item.name),
        faults: checkPickRules(proposed, caseOf("z13").picks!, result.text),
      };
    }
    const FIT = [
      "Chickpea Taco Bowls with Avocado Crema",
      "Smoky Black Bean Burgers",
    ];

    it("z13: takes no page whose name names no form asked for, and reads on", async () => {
      const pitas: [string, string[]] = [
        "Crispy Chickpea Pitas",
        ["2 cans chickpeas"],
      ];
      const none = await beanRun([pitas], {});
      expect(none.held).toEqual(FIT);
      expect(none.faults).toEqual([]);
      expect(none.checks).toBe(1);
      expect(none.text).toContain("found none that fits");

      const tacos = await beanRun(
        [pitas, ["Black Bean Tacos with Mango", ["2 cans black beans"]]],
        {},
      );
      expect(tacos.held).toEqual([...FIT, "Black Bean Tacos with Mango"]);
      expect(tacos.faults).toEqual([]);
    });

    it("takes no page the judge says misses something asked", async () => {
      const { held, checks, text } = await beanRun(
        [["Black Bean Tacos with Mango", ["2 cans black beans"]]],
        { meets: [] },
      );
      expect(checks).toBe(2);
      expect(held).toEqual(FIT);
      expect(text).toContain("found none that fits");
    });

    it("reads no more than its own few pages", async () => {
      /* Pages with no recipe: each is a read that gives nothing. */
      const later: Record<string, string> = {};
      for (let index = 0; index < 9; index += 1) {
        later[`Fish Supper Number ${index}`] = await site(
          "<html><body><p>No recipe here.</p></body></html>",
        );
      }
      const { asked } = await pages(later);
      const { chat, calls } = standInChat({
        intent_online_ask: read,
        intent_online_pick: judge({ meets: ["A"] }),
      });
      const { result, records } = await run(ask, chat);
      expect(result.stopReason).toBe("done");
      expect(heldUrls(records)).toHaveLength(1);
      /* Nothing found, so nothing to judge again. */
      expect(
        calls.filter((call) => call.schemaName === "intent_online_pick"),
      ).toHaveLength(1);
      const reads = records.filter(
        (record) =>
          record.type === "message" &&
          record.message.role === "tool" &&
          record.message.name === "page_inspect",
      );
      expect(reads.length).toBeLessThanOrEqual(2 + ONLINE_REPLACE_READS);
      expect(asked.length).toBeLessThan(8);
    });
  });

  it("sets a soup aside as its stew's twin, and calls the Times' beans close to yours", async () => {
    await createRecipe(ctx, {
      name: "Creamy Skillet White Beans with Greens and Parmesan",
      date: 1_010,
    });
    const stew = await site(
      recipePage("Smoky Red Lentil Stew with Chickpeas", [
        "2 cups red lentils",
        "1 can chickpeas",
      ]),
    );
    const soup = await site(
      recipePage("Red Lentil and Chickpea Soup", [
        "1 cup red lentils",
        "2 cans chickpeas",
      ]),
    );
    const lebanese = await site(
      recipePage("Lebanese Chickpea Stew", ["3 cups chickpeas", "za'atar"]),
    );
    const times = await site(
      recipePage("Braised White Beans and Greens With Parmesan", [
        "2 cans cannellini beans",
        "1 bunch kale",
      ]),
    );
    const subject = "lentil or chickpea dinner";
    await searchOf((key) =>
      key === `${subject} recipe`
        ? [
            {
              title: "Smoky Red Lentil Stew with Chickpeas - Vegan Huggs",
              url: stew,
            },
            {
              title: "Red Lentil and Chickpea Soup - Kalyn's Kitchen",
              url: soup,
            },
            { title: "Lebanese Chickpea Stew - Holy Cow Vegan", url: lebanese },
            {
              title:
                "Braised White Beans and Greens With Parmesan - NYT Cooking",
              url: times,
            },
          ]
        : [],
    );
    const { chat } = standInChat({
      intent_online_ask: { subject, count: 3, constraints: [] },
    });
    const { result, records } = await run(
      "3 lentil or chickpea dinners I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(heldUrls(records)).toEqual([stew, lebanese]);
    /* Its title was enough: the soup was never read. */
    expect(inputsOf(records, "page_inspect").map((input) => input.url)).toEqual(
      [stew, lebanese],
    );
    expect(outcome.alike?.map((item) => item.url)).toEqual([soup]);
    expect(outcome.close).toEqual([
      {
        url: times,
        name: "Braised White Beans and Greens With Parmesan",
        like: {
          slug: "creamy-skillet-white-beans-with-greens-and-parmesan",
          name: "Creamy Skillet White Beans with Greens and Parmesan",
        },
      },
    ]);
  });
});

describe("online: things to make in a pan you have the dish of (63c, F6)", () => {
  it("z10: searches the pan's uses, and never holds the plain dish again", async () => {
    await createRecipe(ctx, { name: "Danish Aebleskiver Recipe", date: 1_010 });
    const BATTER = ["2 cups flour", "2 cups buttermilk", "3 eggs"];
    const authentic = await site(recipePage("Authentic Aebleskiver", BATTER));
    const nutella = await site(
      recipePage("Nutella Stuffed Aebleskiver", [...BATTER, "1/2 cup Nutella"]),
    );
    const eggBites = await site(
      recipePage("Aebleskiver Pan Egg Bites", ["6 eggs", "1/2 cup cheddar"]),
    );
    const paniyaram = await site(
      recipePage("Kuzhi Paniyaram", ["2 cups idli batter", "1 onion"]),
    );
    /* Its title hides that it is the dish again. */
    const hidden = await site(recipePage("Aebleskiver", BATTER));
    const asked = await searchOf((key) =>
      key === "aebleskiver pan recipes"
        ? [
            {
              title: "Authentic Aebleskiver - The Daring Gourmet",
              url: authentic,
            },
            { title: "Nutella Stuffed Aebleskiver - Pan Fun", url: nutella },
            { title: "Aebleskiver Pan Egg Bites - Brunch Club", url: eggBites },
            {
              title: "Round Danish Treats Recipe - Nordic Kitchen",
              url: hidden,
            },
          ]
        : key === "paniyaram recipe"
          ? [
              {
                title: "Kuzhi Paniyaram Recipe - South Kitchen",
                url: paniyaram,
              },
            ]
          : [],
    );
    const { chat } = standInChat({
      /* R4's read of the takoyaki line: the pan and "dishes". */
      intent_online_ask: {
        subject: "aebleskiver pan dishes",
        count: 3,
        constraints: [],
      },
    });
    const { result, records } = await run(caseOf("z10").ask, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    /* The pan's uses first, other dishes made in it — never the dish's own
     * search, nor the pan as a dish. */
    expect(asked[0]).toBe("aebleskiver pan recipes");
    expect(asked).toEqual(
      expect.arrayContaining([
        "what to make in an aebleskiver pan",
        "paniyaram recipe",
        "kanom krok recipe",
      ]),
    );
    expect(asked).not.toContain("aebleskiver recipe");
    expect(asked.join("\n")).not.toContain("aebleskiver pan dishes recipe");
    expect(heldUrls(records).sort()).toEqual(
      [nutella, eggBites, paniyaram].sort(),
    );
    expect(outcome.close).toEqual([
      {
        url: authentic,
        name: "Authentic Aebleskiver",
        like: {
          slug: "danish-aebleskiver-recipe",
          name: "Danish Aebleskiver Recipe",
        },
      },
      {
        url: hidden,
        name: "Aebleskiver",
        like: {
          slug: "danish-aebleskiver-recipe",
          name: "Danish Aebleskiver Recipe",
        },
      },
    ]);
    expect(outcome.yours).toEqual([
      { slug: "danish-aebleskiver-recipe", name: "Danish Aebleskiver Recipe" },
    ]);
    const z10 = caseOf("z10");
    expect(
      checkPickRules(
        outcome.proposed.map(({ name, url }) => ({ name, url })),
        z10.picks!,
        result.text,
      ),
    ).toEqual([]);
  });
});

describe("online: a page that lists recipes (63c, F7)", () => {
  it("z11: never reads a collection by its address, nor holds a recipe with nothing to cook", async () => {
    const collection = await site(
      recipePage("Green vegetable sides", []),
      "/food/collections/great_green_vegetable_sides",
    );
    /* A list that states a Recipe with a name and nothing else, at an
     * address and under a search title that say nothing. */
    const empty = await site(
      recipePage("12 Green Vegetable Side Dish Recipes", []),
    );
    const broccoli = await site(
      recipePage("Lemony Roasted Broccoli", ["1 head broccoli", "1 lemon"]),
    );
    const subject = "green vegetable side dish";
    await searchOf((key) =>
      key === `${subject} recipe`
        ? [
            { title: "Green vegetable sides - BBC Food", url: collection },
            { title: "Green vegetable side dish - Garden Plate", url: empty },
            {
              title: "Lemony Roasted Broccoli side dish - Green Fork",
              url: broccoli,
            },
          ]
        : [],
    );
    const { chat } = standInChat({
      intent_online_ask: { subject, count: 3, constraints: [] },
    });
    const { result, records } = await run(caseOf("z11").ask, chat);
    expect(result.stopReason).toBe("done");
    const read = inputsOf(records, "page_inspect").map((input) => input.url);
    expect(read).not.toContain(collection);
    expect(read).toContain(empty);
    expect(said(records)).toContain("no ingredients or steps on the page");
    expect(heldUrls(records)).toEqual([broccoli]);
    expect(
      checkPickRules(
        (result.outcome as OnlineOutcome).proposed.map(({ name, url }) => ({
          name,
          url,
        })),
        caseOf("z11").picks!,
        result.text,
      ),
    ).toEqual([]);
  });
});

describe("online: a kind of the dish, and a pick that meets nothing (63c, F12)", () => {
  it("z12: “savory” before the dish is a must — a sweet one is left out, never held with its miss", async () => {
    const sweet = await site(
      recipePage("Stuffed Ebelskivers", ["2 cups flour", "1/2 cup jam"]),
    );
    const savory = await site(
      recipePage("Cheddar and Sausage Stuffed Aebleskiver", [
        "2 cups flour",
        "1 cup cheddar",
        "8 oz breakfast sausage",
      ]),
    );
    await searchOf((key) =>
      key.startsWith("stuffed aebleskiver recipe") && !key.includes("#")
        ? [
            { title: "Stuffed Ebelskivers - Food Network", url: sweet },
            {
              title: "Cheddar and Sausage Stuffed Aebleskiver - Brunch Club",
              url: savory,
            },
          ]
        : [],
    );
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "stuffed aebleskiver",
        count: 2,
        constraints: ["savory"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "Filled with jam.", meets: [] },
          { n: 2, why: "Cheese and sausage.", meets: ["A"] },
        ],
      },
    });
    const { result, records } = await run(caseOf("z12").ask, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.wishes).toEqual([
      expect.objectContaining({ text: "savory", kind: "must", by: "ask" }),
    ]);
    expect(heldUrls(records)).toEqual([savory]);
    expect(outcome.unfit).toEqual([
      expect.objectContaining({ url: sweet, misses: ["savory"], judged: true }),
    ]);
    expect(result.text).toContain(
      "Only 1 of the pages I read meets what you asked for (“savory”)",
    );
    expect(
      checkPickRules(
        outcome.proposed.map(({ name, url }) => ({ name, url })),
        caseOf("z12").picks!,
        result.text,
      ),
    ).toEqual([]);
  });

  it("never holds a pick the judge finds meeting none of two wishes", async () => {
    const hiroshima = await site(
      recipePage("Hiroshima Okonomiyaki", ["1 cup flour", "1/2 cabbage"]),
    );
    const bites = await site(
      recipePage("Okonomiyaki Balls", ["1 cup flour", "2 eggs", "cabbage"]),
    );
    await searchOf((key) =>
      key === "okonomiyaki balls recipe"
        ? [
            {
              title: "Hiroshima Okonomiyaki balls - Chopstick Chronicles",
              url: hiroshima,
            },
            { title: "Okonomiyaki Balls - Pan Fun", url: bites },
          ]
        : [],
    );
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "okonomiyaki balls",
        count: 2,
        constraints: ["mini egg bites", "extra crispy"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "A layered pancake.", meets: [] },
          { n: 2, why: "Bite-sized and crisp.", meets: ["B"] },
        ],
      },
    });
    const { result, records } = await run(
      "2 okonomiyaki balls I don't already have, maybe mini egg bites, maybe extra crispy",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    /* Hedged wishes stay nice: one missed is still a close pick. */
    expect(outcome.wishes?.map((wish) => wish.kind)).toEqual(["nice", "nice"]);
    expect(heldUrls(records)).toEqual([bites]);
    expect(outcome.proposed[0].misses).toEqual(["mini egg bites"]);
    expect(outcome.offAsk).toEqual([
      {
        url: hiroshima,
        name: "Hiroshima Okonomiyaki",
        why: "it meets none of “mini egg bites”, “extra crispy”",
      },
    ]);
    expect(result.text).toContain(
      "it meets none of “mini egg bites”, “extra crispy”",
    );
  });
});

describe("review: the runs stay in their budgets and trust no empty answer (63c)", () => {
  it("stops at the read cap when an alternative can't be filled", async () => {
    const names = [
      "Easy Salmon Florentine",
      "Baked Salmon with Dill",
      "Maple Glazed Salmon",
      "Blackened Salmon",
      "Salmon Teriyaki",
      "Miso Salmon",
      "Salmon Piccata",
      "Honey Mustard Salmon",
      "Salmon Tacos",
      "Cajun Salmon",
    ];
    const pages: string[] = [];
    for (const name of names) {
      pages.push(await site(recipePage(name, ["4 salmon fillets", "salt"])));
    }
    const subject = "salmon or white fish dinner";
    const rows = (from: number, to: number) =>
      names.slice(from, to).map((name, index) => ({
        title: `${name} - Site ${from + index}`,
        url: pages[from + index],
      }));
    const asked = await searchOf((key) =>
      key === `${subject} recipe`
        ? rows(0, 5)
        : key === `${subject} recipe#2`
          ? rows(5, 8)
          : key === `best ${subject} recipe`
            ? rows(8, 10)
            : [],
    );
    const { chat } = standInChat({
      intent_online_ask: { subject, count: 2, constraints: [] },
      intent_online_pick: {
        picks: [
          { n: 1, why: "Creamy spinach." },
          { n: 2, why: "Simple, with dill." },
        ],
      },
    });
    const { result, records } = await run(
      "2 salmon or white fish dinners I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    /* It looked for the white fish, and never past the six reads. */
    expect(asked).toContain("white fish dinner recipe");
    expect(inputsOf(records, "page_inspect").length).toBeLessThanOrEqual(6);
    expect(asked.filter((key) => key.includes("#")).length).toBeLessThanOrEqual(
      2,
    );
    /* Two salmon, as the judge picked: nothing else was there. */
    expect(heldUrls(records)).toEqual([pages[0], pages[1]]);
    expect((result.outcome as OnlineOutcome).offAsk).toBeUndefined();
  });

  it("holds the pages with their misses when the judge answers nothing for every one", async () => {
    const first = await site(
      recipePage("Okonomiyaki Bites", ["1 cup flour", "cabbage"]),
    );
    const second = await site(
      recipePage("Osaka Okonomiyaki Balls", ["1 cup flour", "2 eggs"]),
    );
    await searchOf((key) =>
      key === "okonomiyaki balls recipe"
        ? [
            { title: "Okonomiyaki Bites - Pan Fun", url: first },
            { title: "Osaka Okonomiyaki Balls - Chopsticks", url: second },
          ]
        : [],
    );
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "okonomiyaki balls",
        count: 2,
        constraints: ["mini egg bites", "extra crispy"],
      },
      /* A lazy answer: no page meets anything. */
      intent_online_pick: {
        picks: [
          { n: 1, why: "Bites.", meets: [] },
          { n: 2, why: "Balls.", meets: [] },
        ],
      },
    });
    const { result, records } = await run(
      "2 okonomiyaki balls I don't already have, maybe mini egg bites, maybe extra crispy",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(heldUrls(records)).toEqual([first, second]);
    expect(outcome.offAsk).toBeUndefined();
    expect(outcome.proposed.map((item) => item.misses)).toEqual([
      ["mini egg bites", "extra crispy"],
      ["mini egg bites", "extra crispy"],
    ]);
  });

  it("holds both versions when the judge calls a smoked and a slow cooker pulled pork one dish", async () => {
    const slow = await site(
      recipePage("Slow Cooker Pulled Pork", ["4 lb pork shoulder"]),
    );
    const smoked = await site(
      recipePage("Smoked Pulled Pork", ["8 lb pork butt", "hickory"]),
    );
    await searchOf((key) =>
      key.startsWith("pulled pork recipe") && !key.includes("#")
        ? [
            { title: "Slow Cooker Pulled Pork - Crock Site", url: slow },
            { title: "Smoked Pulled Pork - Smoke Site", url: smoked },
          ]
        : [],
    );
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "pulled pork",
        count: 2,
        constraints: ["kid friendly"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "Hands off.", meets: ["A"] },
          { n: 2, why: "Smoky.", meets: ["A"], same: 1 },
        ],
      },
    });
    const { result, records } = await run(
      "2 kid friendly pulled pork recipes I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(heldUrls(records)).toEqual([slow, smoked]);
    expect((result.outcome as OnlineOutcome).alike).toBeUndefined();
  });
});
