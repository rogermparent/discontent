// @vitest-environment node
//
// 63f (Roger's F13): a plan's kind-of-dish wishes — "fish twice", "a bean
// or lentil dinner", "lots of greens" — read in code (`readPlanKind`,
// `kindClauses`), counted on the recipes' own tags (`dishKinds`), held by
// the planner as quotas and weights (`DaysInput.kinds`), and said in the
// answer. End to end through `runAgentJob` with a stand-in model (never a
// real one), and case z8's scorer (`tagQuotaNotes`).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import type { AgentIntentChoice } from "../websites/recipe-website/editor/controller/agent/intents/guess";
import type { PlanOutcome } from "../websites/recipe-website/editor/controller/agent/intents/plan";
import {
  daysAssumed,
  dietWishes,
  isDaysAsk,
  kindClauses,
  planKindWishes,
  readDaysWords,
  settleDaysRead,
  wordsKind,
} from "../websites/recipe-website/editor/controller/agent/intents/planDays";
import { makeWish } from "../websites/recipe-website/editor/controller/agent/wishes";
import {
  planWishChanges,
  readPlanFollow,
} from "../websites/recipe-website/editor/controller/agent/intents/planFollow";
import {
  KIND_SHORT_COST,
  kindWishCovers,
  planDays,
  type DaysInput,
  type PlanKindWish,
  type PlanRole,
  type PoolDish,
} from "../websites/recipe-website/common/util/planDays";
import {
  cooksFresh,
  dishKinds,
  kindReportLine,
  readPlanKind,
} from "../websites/recipe-website/common/util/planKinds";
import { planPoolDish } from "../websites/recipe-website/common/util/planPool";
import { gramsTableOf } from "../websites/recipe-website/common/util/gramsBank";
import { nutritionTableOfBank } from "../websites/recipe-website/common/util/nutritionBank";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import type {
  ChatJsonRequest,
  ChatJsonResult,
} from "../websites/recipe-website/editor/controller/llm/client";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";
import {
  callRecords,
  checkHeldDays,
  parseCases,
  tagQuotaNotes,
} from "../websites/recipe-website/editor/scripts/agentMeasure";

const MODEL_URL = "http://model.test:11434";
/* Wednesday 2026-12-09, the night of Roger's run: "next week" is Dec 14. */
const WEDNESDAY = new Date(2026, 11, 9, 23);
const ROGERS =
  "plan dinners for next week for 2, with fish twice, a bean or lentil dinner, and lots of greens";

describe("a kind-of-dish wish's words (63f)", () => {
  it("reads a quota: a kind, how many meals, and the meal", () => {
    expect(readPlanKind("fish twice")).toEqual({
      label: "fish",
      kinds: ["seafood"],
      count: 2,
      part: "main",
    });
    expect(readPlanKind("a bean or lentil dinner")).toEqual({
      label: "bean or lentil",
      kinds: ["beans", "lentil"],
      count: 1,
      meal: "dinner",
      part: "main",
    });
    expect(readPlanKind("two fish dinners")).toMatchObject({
      kinds: ["seafood"],
      count: 2,
      meal: "dinner",
    });
    expect(readPlanKind("salmon 3 times")).toMatchObject({
      kinds: ["salmon"],
      count: 3,
    });
    expect(readPlanKind("fish at least twice a week")).toMatchObject({
      kinds: ["seafood"],
      count: 2,
    });
    expect(readPlanKind("a couple of meatless nights")).toMatchObject({
      kinds: ["vegetarian"],
      count: 2,
      meal: "dinner",
    });
    expect(readPlanKind("chicken once")).toMatchObject({
      kinds: ["chicken"],
      count: 1,
    });
    expect(readPlanKind("at least one bean dish")).toMatchObject({
      kinds: ["beans"],
      count: 1,
    });
    expect(readPlanKind("fish on two nights")).toMatchObject({
      count: 2,
      meal: "dinner",
    });
    expect(readPlanKind("one vegetarian lunch")).toMatchObject({
      kinds: ["vegetarian"],
      count: 1,
      meal: "lunch",
    });
  });

  it("reads a weight: how much, with no number", () => {
    expect(readPlanKind("lots of greens")).toEqual({
      label: "greens",
      kinds: ["greens"],
      part: "any",
    });
    expect(readPlanKind("more vegetables")).toEqual({
      label: "vegetables",
      kinds: ["vegetables"],
      part: "any",
    });
    expect(readPlanKind("plenty of leafy greens")).toMatchObject({
      kinds: ["greens"],
    });
    /* Vegetarian is the main and its side both. */
    expect(readPlanKind("mostly vegetarian")).toEqual({
      label: "vegetarian",
      kinds: ["vegetarian"],
      part: "all",
    });
    /* "A few more vegetables" is how much, not three. */
    expect(readPlanKind("a few more vegetables")).toEqual({
      label: "vegetables",
      kinds: ["vegetables"],
      part: "any",
    });
  });

  it("leaves a dish, a placed dish, a diet and a bare word alone", () => {
    for (const text of [
      "fish tacos twice",
      "fish and chips twice",
      "chicken soup twice",
      "fish on Friday",
      "no fish",
      "less beef",
      "vegetarian",
      "fish",
      "a fish",
      "with chicken",
      "plan five vegetarian dinners",
      "high protein",
      "lots of protein",
      "the pernil twice",
      "eggs for breakfast",
      "7 days",
      "for 2",
      "dinners with 600–800 calories",
    ]) {
      expect(readPlanKind(text), text).toBeUndefined();
    }
    /* A model names a kind as a dish, with no article: one meal of it. */
    expect(readPlanKind("bean or lentil dinner", { bare: true })).toMatchObject(
      { kinds: ["beans", "lentil"], count: 1, meal: "dinner" },
    );
  });

  it("is a must with its number, and nice to have without one", () => {
    expect(wordsKind("fish twice")).toBe("must");
    expect(wordsKind("a bean or lentil dinner")).toBe("must");
    expect(wordsKind("lots of greens")).toBe("nice");
    /* As before. */
    expect(wordsKind("vegetarian")).toBe("must");
    expect(wordsKind("high protein")).toBe("nice");
  });
});

describe("a recipe's kinds (63f)", () => {
  it("reads the kind tags, a narrower word, and greens", () => {
    expect(
      dishKinds({
        name: "Teriyaki Salmon",
        tags: ["main", "seafood", "japanese"],
        ingredients: [{ ingredient: "4 salmon fillets" }],
      }),
    ).toEqual(["seafood", "salmon"]);
    expect(
      dishKinds({
        name: "Dal (Indian Lentil Curry)",
        tags: ["indian", "vegetarian", "main", "beans"],
        ingredients: [{ ingredient: "1 cup red lentils" }],
      }),
    ).toEqual(["beans", "vegetarian", "lentil"]);
    /* Greens are the point of the dish: named for one, or a vegetable
     * dish with one in its lines — not a pork bun with some cabbage. */
    expect(
      dishKinds({
        name: "Garlic Sauteed Spinach",
        tags: ["side", "vegetables"],
        ingredients: [{ ingredient: "1 lb baby spinach" }],
      }),
    ).toEqual(["vegetables", "greens"]);
    expect(
      dishKinds({
        name: "Mess o' Greens",
        tags: ["side"],
        ingredients: [{ ingredient: "2 bunches collards" }],
      }),
    ).toEqual(["greens"]);
    expect(
      dishKinds({
        name: "Nikuman (Steamed Pork Buns)",
        tags: ["main", "pork"],
        ingredients: [{ ingredient: "200 g cabbage" }],
      }),
    ).toEqual(["pork"]);
    /* "Vanilla bean" is no bean dish: beans are the tag's to say. */
    expect(
      dishKinds({
        name: "Vanilla Bean Panna Cotta",
        tags: ["dessert"],
        ingredients: [{ ingredient: "1 vanilla bean" }],
      }),
    ).toEqual([]);
    /* A narrower kind needs its family's tag, or its name. */
    expect(
      dishKinds({
        name: "Shumai",
        tags: ["main", "pork"],
        ingredients: [{ ingredient: "100 g shrimp" }],
      }),
    ).toEqual(["pork"]);
    expect(cooksFresh(["main", "Seafood"])).toBe(true);
    expect(cooksFresh(["main", "beans"])).toBe(false);
  });

  it("carries them into the planner's pool, fish marked fresh", () => {
    const dish = planPoolDish(
      "garlic-shrimp",
      {
        name: "Garlic Shrimp",
        date: 1,
        tags: ["main", "seafood"],
        recipeYield: "4 servings",
        ingredients: [{ ingredient: "500 g shrimp" }],
      } as never,
      {
        grams: gramsTableOf([]),
        nutrition: nutritionTableOfBank({ entries: [] } as never),
      },
    );
    expect(dish).toMatchObject({
      kinds: ["seafood", "shrimp"],
      fresh: true,
      roles: ["lunch", "dinner"],
    });
  });
});

/* ------------------------------------------------------------------ */
/* The planner                                                          */
/* ------------------------------------------------------------------ */

function dish(
  slug: string,
  roles: PlanRole[],
  kcal: number,
  extra: Partial<PoolDish> = {},
): PoolDish {
  return {
    slug,
    name: slug.replace(/-/g, " "),
    roles,
    per: { kcal, protein: 30 },
    counted: true,
    coverage: 1,
    servings: 4,
    ...extra,
  };
}

/**
 * A collection like Roger's: many meat mains near a dinner's calories, a
 * few light fish and bean mains, and sides — eight of them greens.
 */
function meatHeavyPool(): PoolDish[] {
  const out: PoolDish[] = [];
  for (let i = 0; i < 60; i++) {
    out.push(
      dish(`meat-${String(i).padStart(2, "0")}`, ["dinner", "lunch"], 620 + i, {
        kinds: [["beef"], ["pork"], ["chicken"]][i % 3],
      }),
    );
  }
  for (let i = 0; i < 4; i++) {
    out.push(
      dish(`fish-${i}`, ["dinner", "lunch"], 250 + i * 20, {
        kinds: ["seafood"],
        fresh: true,
      }),
    );
  }
  for (let i = 0; i < 3; i++) {
    out.push(
      dish(`beans-${i}`, ["dinner", "lunch"], 200 + i * 20, {
        kinds: ["beans", "vegetarian"],
      }),
    );
  }
  for (let i = 0; i < 6; i++) {
    out.push(dish(`starch-${i}`, ["side"], 180 + i * 10));
  }
  for (let i = 0; i < 8; i++) {
    out.push(
      dish(`greens-${i}`, ["side"], 90 + i * 5, {
        kinds: ["vegetables", "greens"],
      }),
    );
  }
  return out;
}

const DINNERS: DaysInput = {
  days: 7,
  start: "2026-12-14",
  slots: ["dinner"],
  people: 2,
  /* 60a's dinner share, as a dinners-only plan gets by default. */
  targets: [
    {
      id: "w4",
      text: "dinners with 600–800 calories",
      nutrient: "kcal",
      min: 600,
      max: 800,
      per: "meal",
      meal: "dinner",
      kind: "nice",
      by: "default",
    },
  ],
  fixed: [],
  components: [],
  leftovers: true,
  leftoverDays: 4,
  noRepeatDays: 7,
  seed: 63,
};

const FISH_TWICE: PlanKindWish = {
  id: "w1",
  text: "fish twice",
  label: "fish",
  kinds: ["seafood"],
  count: 2,
  part: "main",
};
const A_BEAN_DINNER: PlanKindWish = {
  id: "w2",
  text: "a bean or lentil dinner",
  label: "bean or lentil",
  kinds: ["beans", "lentil"],
  count: 1,
  meal: "dinner",
  part: "main",
};
const LOTS_OF_GREENS: PlanKindWish = {
  id: "w3",
  text: "lots of greens",
  label: "greens",
  kinds: ["greens"],
  part: "any",
  kind: "nice",
};

/** Each dinner's main and side slugs, in day order. */
function dinnersOf(plan: ReturnType<typeof planDays>) {
  return plan.days.map((day) => {
    const dishes = day.meals.find((meal) => meal.meal === "dinner")!.dishes;
    return {
      main: dishes.find((each) => each.part === "main")!,
      side: dishes.find((each) => each.part === "side"),
    };
  });
}

describe("the planner's kind-of-dish wishes (63f)", () => {
  it("plans no fish and no beans when nothing asks: the calories favour the heavy mains", () => {
    const plan = planDays(DINNERS, meatHeavyPool());
    const mains = dinnersOf(plan).map(({ main }) => main.slug);
    expect(mains.every((slug) => slug.startsWith("meat-"))).toBe(true);
    expect(plan.kinds).toBeUndefined();
  });

  it("holds the quotas, weighs the greens, and counts each", () => {
    const plan = planDays(
      { ...DINNERS, kinds: [FISH_TWICE, A_BEAN_DINNER, LOTS_OF_GREENS] },
      meatHeavyPool(),
    );
    const dinners = dinnersOf(plan);
    const fish = dinners.filter(({ main }) => main.slug.startsWith("fish-"));
    expect(fish.length).toBeGreaterThanOrEqual(2);
    /* Fish is cooked for its own night: never leftovers. */
    expect(fish.every(({ main }) => main.cook && !main.from)).toBe(true);
    expect(new Set(fish.map(({ main }) => main.slug)).size).toBe(fish.length);
    expect(
      dinners.filter(({ main }) => main.slug.startsWith("beans-")).length,
    ).toBeGreaterThanOrEqual(1);
    const greens = dinners.filter(({ side }) =>
      side?.slug.startsWith("greens-"),
    );
    expect(greens.length).toBeGreaterThanOrEqual(4);
    expect(plan.kinds).toEqual([
      expect.objectContaining({
        id: "w1",
        label: "fish",
        met: fish.length,
        wanted: 2,
        of: 7,
        meal: "dinner",
        kind: "must",
        ok: true,
      }),
      expect.objectContaining({ id: "w2", wanted: 1, ok: true }),
      expect.objectContaining({
        id: "w3",
        met: greens.length,
        of: 7,
        kind: "nice",
        ok: true,
      }),
    ]);
    expect(plan.kinds![0].where).toHaveLength(fish.length);
    expect(plan.shortfalls.join("\n")).not.toMatch(/fish|bean/);
    expect(kindReportLine(plan.kinds![0])).toMatch(
      /^fish twice: 2 of 2 dinners \(\w{3}, \w{3}\)$/,
    );
    /* The same ask, the same plan. */
    expect(
      planDays(
        { ...DINNERS, kinds: [FISH_TWICE, A_BEAN_DINNER, LOTS_OF_GREENS] },
        meatHeavyPool(),
      ),
    ).toEqual({ ...plan });
  });

  it("says a quota the pool can't meet as a shortfall, and a nice one as a wish not met", () => {
    const pool = meatHeavyPool().filter(
      (each) => !each.slug.startsWith("fish-"),
    );
    const must = planDays({ ...DINNERS, kinds: [FISH_TWICE] }, pool);
    expect(must.kinds).toEqual([
      expect.objectContaining({ met: 0, wanted: 2, ok: false }),
    ]);
    expect(must.shortfalls).toContain(
      "“fish twice”: only 0 of 2 dinners. None of your dinner recipes counts as fish.",
    );
    expect(kindReportLine(must.kinds![0])).toBe(
      "fish twice: 0 of 2 dinners — short",
    );
    /* One fish recipe (review 3): "twice" is two different dinners, so
     * it is cooked once and the wish is said short — never met by cooking
     * the one recipe twice. */
    const one = planDays({ ...DINNERS, kinds: [FISH_TWICE] }, [
      ...pool,
      dish("fish-0", ["dinner", "lunch"], 250, {
        kinds: ["seafood"],
        fresh: true,
      }),
    ]);
    expect(one.kinds).toEqual([
      expect.objectContaining({ met: 1, wanted: 2, ok: false }),
    ]);
    expect(
      dinnersOf(one).filter(({ main }) => main.slug === "fish-0"),
    ).toHaveLength(1);
    expect(one.shortfalls).toContain(
      "“fish twice”: only 1 of 2 dinners. Only 1 of your dinner recipes counts as fish.",
    );
    expect(one.shortfalls.join(" ")).not.toMatch(/comes back/);
    expect(must.score).toBeGreaterThanOrEqual(KIND_SHORT_COST);
    const nice = planDays(
      { ...DINNERS, kinds: [{ ...FISH_TWICE, kind: "nice" }] },
      pool,
    );
    expect(nice.shortfalls.join("\n")).not.toMatch(/fish/);
    expect(nice.unmet).toContain(
      "“fish twice” (nice to have): only 0 of 2 dinners. None of your dinner recipes counts as fish.",
    );
    /* No greens at all: "lots of greens" is said, with why. */
    const bare = planDays(
      { ...DINNERS, kinds: [LOTS_OF_GREENS] },
      meatHeavyPool().filter((each) => !each.kinds?.includes("greens")),
    );
    expect(bare.unmet).toContain(
      "“lots of greens” (nice to have): only 0 of 7 dinners. None of your dinner recipes and sides counts as greens.",
    );
  });

  it("holds a must weight on every meal, and a quota past the meals to the meals there are", () => {
    const plan = planDays(
      { ...DINNERS, kinds: [{ ...LOTS_OF_GREENS, kind: "must" }] },
      meatHeavyPool(),
    );
    expect(plan.kinds).toEqual([
      expect.objectContaining({ met: 7, of: 7, kind: "must", ok: true }),
    ]);
    const three = planDays(
      {
        ...DINNERS,
        days: 3,
        noRepeatDays: 3,
        kinds: [{ ...FISH_TWICE, text: "fish 5 times", count: 5 }],
      },
      meatHeavyPool(),
    );
    expect(three.kinds).toEqual([
      expect.objectContaining({ met: 3, wanted: 3, of: 3, ok: true }),
    ]);
    expect(three.shortfalls).toContain(
      "“fish 5 times”: the plan has only 3 dinners, so it is held to 3.",
    );
  });

  it("takes a wished kind's dish the bank can't count, and counts different dinners, never a pot eaten again", () => {
    const pool = meatHeavyPool().map((each) =>
      each.slug.startsWith("fish-")
        ? { ...each, counted: false, coverage: 0.2 }
        : each,
    );
    const plan = planDays({ ...DINNERS, kinds: [FISH_TWICE] }, pool);
    expect(plan.kinds).toEqual([
      expect.objectContaining({ met: 2, wanted: 2, ok: true }),
    ]);
    /* Without the wish an uncounted dish stays out, as before. */
    const none = planDays(DINNERS, pool);
    expect(
      dinnersOf(none).some(({ main }) => main.slug.startsWith("fish-")),
    ).toBe(false);
    /* "Beans three times" is three different bean dinners (review 7): a
     * pot eaten again is one. */
    const threeBeans = [{ ...A_BEAN_DINNER, text: "beans 3 times", count: 3 }];
    const beans = planDays({ ...DINNERS, kinds: threeBeans }, meatHeavyPool());
    expect(beans.kinds).toEqual([
      expect.objectContaining({ met: 3, wanted: 3, ok: true }),
    ]);
    const cooked = dinnersOf(beans)
      .filter(({ main }) => main.slug.startsWith("beans-") && main.cook)
      .map(({ main }) => main.slug);
    expect(new Set(cooked).size).toBe(3);
    /* Two bean recipes: two of three, and why. */
    const two = planDays(
      { ...DINNERS, kinds: threeBeans },
      meatHeavyPool().filter((each) => each.slug !== "beans-2"),
    );
    expect(two.kinds).toEqual([
      expect.objectContaining({ met: 2, wanted: 3, ok: false }),
    ]);
    expect(two.shortfalls).toContain(
      "“beans 3 times”: only 2 of 3 dinners. Only 2 of your dinner recipes count as bean or lentil.",
    );
  });

  it("counts over lunches and dinners when no meal is said", () => {
    const plan = planDays(
      {
        ...DINNERS,
        days: 3,
        noRepeatDays: 3,
        slots: ["lunch", "dinner"],
        targets: [],
        kinds: [FISH_TWICE],
      },
      meatHeavyPool(),
    );
    expect(plan.kinds).toEqual([
      expect.objectContaining({ wanted: 2, of: 6, meal: "meal", ok: true }),
    ]);
    expect(plan.kinds![0].met).toBeGreaterThanOrEqual(2);
    expect(plan.kinds![0].where.join(" ")).toMatch(/\b(lunch|dinner)\b/);
  });
});

describe("review of #26: the words, the count and the meals (63f)", () => {
  it("reads a week's quota for each week, and a two-week span (review 2)", () => {
    expect(readPlanKind("fish twice a week")).toEqual({
      label: "fish",
      kinds: ["seafood"],
      count: 2,
      perWeek: true,
      part: "main",
    });
    for (const ask of [
      "Plan dinners: twice a week fish for two weeks",
      "Plan dinners for two weeks with fish twice a week",
    ]) {
      expect(isDaysAsk(ask), ask).toBe(true);
      const read = readDaysWords(ask, WEDNESDAY);
      expect(read, ask).toMatchObject({
        days: 14,
        start: "2026-12-14",
        slots: ["dinner"],
      });
      /* Two a week over two weeks is four. */
      expect(planKindWishes(read.wishes, read), ask).toEqual([
        expect.objectContaining({ kinds: ["seafood"], count: 4 }),
      ]);
    }
    /* One week: two. */
    const week = readDaysWords(
      "Plan dinners for next week with fish twice a week",
      WEDNESDAY,
    );
    expect(planKindWishes(week.wishes, week)).toEqual([
      expect.objectContaining({ count: 2 }),
    ]);
    /* Past a week a weekday comes twice: the count says the date. */
    const plan = planDays(
      {
        ...DINNERS,
        days: 14,
        kinds: [{ ...FISH_TWICE, text: "fish twice a week", count: 4 }],
      },
      meatHeavyPool(),
    );
    expect(plan.kinds).toEqual([
      expect.objectContaining({ met: 4, wanted: 4, of: 14, ok: true }),
    ]);
    for (const where of plan.kinds![0].where) {
      expect(where).toMatch(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2}$/);
    }
    expect(new Set(plan.kinds![0].where).size).toBe(4);
  });

  it("never reads “X and Y” as one either-kind wish, nor a span as a count (reviews 5, 6)", () => {
    for (const text of [
      "pork and beans",
      "chicken and noodles",
      "beans and greens",
      "shrimp and pasta",
      "lots of beans and greens",
      "chicken for 5 days",
      "fish for 3 days",
    ]) {
      expect(readPlanKind(text), text).toBeUndefined();
      expect(readPlanKind(text, { bare: true }), text).toBeUndefined();
    }
    /* "Or" and "/" still join kinds. */
    expect(readPlanKind("fish / seafood twice")).toMatchObject({
      label: "fish or seafood",
      kinds: ["seafood"],
      count: 2,
    });
    /* "Chicken for 5 days" is the plan's span, and no wish. */
    const span = readDaysWords(
      "plan my dinners with chicken for 5 days",
      WEDNESDAY,
    );
    expect(span.days).toBe(5);
    expect(span.wishes).toEqual([]);
    /* A model's dish of two kinds, and a narrower dish named alone, are
     * dishes to find — the salmon counts toward "fish twice" once placed —
     * while its "fish" is the wish, not a dish. */
    const settled = settleDaysRead(
      readDaysWords("Plan my week with fish twice", WEDNESDAY),
      {
        wishes: [],
        dishes: [
          { name: "the salmon", day: "", meal: "" },
          { name: "pork and beans", day: "", meal: "" },
          { name: "fish", day: "", meal: "" },
          { name: "shrimp and pasta", day: "", meal: "dinner" },
        ],
        component: "",
      },
    );
    expect(settled.dishes.map((each) => each.name)).toEqual([
      "the salmon",
      "pork and beans",
      "shrimp and pasta",
    ]);
    expect(settled.wishes.map((wish) => wish.text)).toEqual(["fish twice"]);
  });

  it("reads “1 time”, “once or twice”, and eggs at breakfast (review 9)", () => {
    expect(readPlanKind("fish 1 time")).toMatchObject({ count: 1 });
    expect(readPlanKind("fish once or twice")).toEqual({
      label: "fish",
      kinds: ["seafood"],
      count: 1,
      more: 1,
      part: "main",
    });
    expect(readPlanKind("one or two fish dinners")).toMatchObject({
      count: 1,
      more: 1,
      meal: "dinner",
    });
    /* One is held; the second is weighed, never a shortfall. */
    const plan = planDays(
      {
        ...DINNERS,
        kinds: [
          { ...FISH_TWICE, text: "fish once or twice", count: 1, more: 1 },
        ],
      },
      meatHeavyPool(),
    );
    expect(plan.kinds).toEqual([
      expect.objectContaining({ wanted: 1, ok: true }),
    ]);
    expect(plan.kinds![0].met).toBeGreaterThanOrEqual(1);
    expect(plan.shortfalls.join(" ")).not.toMatch(/fish/);
    /* Which meals a wish is over. */
    const eggs = { kinds: ["eggs"] };
    expect(kindWishCovers(eggs, "Breakfast")).toBe(true);
    expect(kindWishCovers(eggs, "dinner")).toBe(true);
    expect(kindWishCovers(eggs, "snack")).toBe(false);
    expect(kindWishCovers({ kinds: ["seafood"] }, "breakfast")).toBe(false);
    expect(kindWishCovers({ kinds: ["seafood"] }, "Lunch")).toBe(true);
    /* A breakfast wish covers brunch; a dinner wish, supper. */
    expect(
      kindWishCovers({ meal: "breakfast", kinds: ["eggs"] }, "brunch"),
    ).toBe(true);
    expect(
      kindWishCovers({ meal: "dinner", kinds: ["seafood"] }, "supper"),
    ).toBe(true);
    expect(kindWishCovers({ meal: "lunch", kinds: ["salad"] }, "dinner")).toBe(
      false,
    );
  });

  it("says a wish over a meal the plan has none of, never “0 of 0” met (review 8)", () => {
    const read = readDaysWords(
      "dinners next week with a salad for lunch",
      WEDNESDAY,
    );
    expect(read.slots).toEqual(["dinner"]);
    const kinds = planKindWishes(read.wishes, read);
    expect(kinds).toEqual([
      expect.objectContaining({ kinds: ["salad"], count: 1, meal: "lunch" }),
    ]);
    const plan = planDays({ ...DINNERS, kinds }, meatHeavyPool());
    expect(plan.kinds).toEqual([
      expect.objectContaining({ met: 0, of: 0, ok: false }),
    ]);
    expect(plan.shortfalls).toContain(
      "“a salad for lunch”: the plan has no lunches.",
    );
    expect(kindReportLine(plan.kinds![0])).toBe(
      "a salad for lunch: the plan has no lunches",
    );
  });

  it("counts a vegetarian dinner only with a vegetarian side, and a dish of two kinds toward both, said (reviews 4, 7)", () => {
    const pool = [
      ...meatHeavyPool().map((each) =>
        each.slug.startsWith("greens-")
          ? { ...each, kinds: [...(each.kinds ?? []), "vegetarian"] }
          : each,
      ),
      /* A heavy side with meat: what a light bean main would take for its
       * calories alone. */
      dish("bacon-potatoes", ["side"], 380),
    ];
    const plan = planDays(
      {
        ...DINNERS,
        kinds: [
          {
            id: "w6",
            text: "a vegetarian dinner",
            label: "vegetarian",
            kinds: ["vegetarian"],
            count: 1,
            meal: "dinner",
            part: "all",
          },
        ],
      },
      pool,
    );
    expect(plan.kinds).toEqual([
      expect.objectContaining({ met: 1, wanted: 1, ok: true }),
    ]);
    const cell = plan.kinds![0].cells[0];
    const { main, side } = dinnersOf(plan)[cell.day - 1];
    expect(main.slug).toMatch(/^beans-/);
    expect(side === undefined || side.slug.startsWith("greens-")).toBe(true);
    /* One dish that is both fish and beans meets both quotas, and the
     * plan says it counted it twice. */
    const both = planDays(
      {
        ...DINNERS,
        kinds: [{ ...FISH_TWICE, text: "fish once", count: 1 }, A_BEAN_DINNER],
      },
      [
        ...meatHeavyPool().filter((each) => each.slug.startsWith("meat-")),
        dish("shrimp-and-beans", ["dinner", "lunch"], 640, {
          kinds: ["seafood", "beans"],
          fresh: true,
        }),
      ],
    );
    expect(both.kinds!.every((kind) => kind.ok)).toBe(true);
    expect(both.kindNotes).toEqual([
      "shrimp and beans counts toward “fish once” and “a bean or lentil dinner”.",
    ]);
  });

  it("holds a must quota beside a must calorie target (review 10)", () => {
    const plan = planDays(
      {
        ...DINNERS,
        targets: [{ ...DINNERS.targets[0], kind: "must", by: undefined }],
        kinds: [FISH_TWICE],
      },
      meatHeavyPool(),
    );
    expect(plan.kinds).toEqual([
      expect.objectContaining({ met: 2, wanted: 2, ok: true }),
    ]);
  });

  it("says fish eaten again under a cook budget, and costs a kept fish leftover nothing (reviews 7, 10)", () => {
    const fishOnly = meatHeavyPool().filter(
      (each) =>
        !each.slug.startsWith("meat-") && !each.slug.startsWith("beans-"),
    );
    const read = readDaysWords(
      "plan 4 dinners this week for 2, cook only 2 times, with fish twice",
      WEDNESDAY,
    );
    expect(read).toMatchObject({ days: 4, cookBudget: 2, slots: ["dinner"] });
    const plan = planDays(
      {
        ...DINNERS,
        days: 4,
        noRepeatDays: 4,
        cookBudget: 2,
        kinds: planKindWishes(read.wishes, read),
      },
      fishOnly,
    );
    /* Two cooks over four dinners: fish is eaten again, and it is said. */
    const left = dinnersOf(plan).filter(({ main }) => main.from && !main.cook);
    expect(left.length).toBeGreaterThanOrEqual(1);
    expect(plan.kinds).toEqual([
      expect.objectContaining({ met: 2, wanted: 2, ok: true }),
    ]);
    const assumed = daysAssumed(read, plan, fishOnly, []);
    expect(assumed.join("\n")).toMatch(
      /Fish and seafood keep poorly, but your cook budget has some eaten again as leftovers: fish \d \(\w{3}\)/,
    );
    expect(assumed.join("\n")).not.toMatch(/never as leftovers/);
    /* A plan saved before 63f with a fish leftover: kept as it was, and
     * scored as the same plan of a dish that keeps — no standing cost. */
    const kept = (fresh: boolean) =>
      planDays(
        {
          ...DINNERS,
          pinned: [
            { day: 1, meal: "dinner", main: { cook: "fish-0" } },
            {
              day: 2,
              meal: "dinner",
              main: { leftoverOf: { day: 1, meal: "dinner" } },
            },
          ],
        },
        meatHeavyPool().map((each) => {
          if (each.slug !== "fish-0" || fresh) return each;
          const { fresh: _fresh, ...rest } = each;
          return rest;
        }),
      );
    const withFresh = kept(true);
    expect(dinnersOf(withFresh)[1].main).toMatchObject({ slug: "fish-0" });
    expect(dinnersOf(withFresh)[1].main.cook).toBeUndefined();
    expect(withFresh.score).toBe(kept(false).score);
  });

  it("reads a follow-up's kind wishes, one family one subject (review 1)", () => {
    const wishes = readDaysWords(ROGERS, WEDNESDAY).wishes;
    const plan = { wishes, targets: [], days: [], cooks: [] } as never;
    expect(readPlanFollow("make it fish twice", plan).wishes).toEqual([
      "fish twice",
    ]);
    expect(readPlanFollow("add a vegetarian dinner", plan).wishes).toEqual([
      "a vegetarian dinner",
    ]);
    expect(readPlanFollow("one more fish dinner", plan)).toMatchObject({
      wishes: [],
      kindMore: ["a fish dinner"],
      unread: [],
    });
    /* As before. */
    expect(readPlanFollow("no fish", plan).wishes).toEqual(["no fish"]);
    /* "Fish 3 times" replaces "fish twice"; "salmon once" is fish too. */
    for (const text of ["fish 3 times", "salmon once"]) {
      const merged = planWishChanges(wishes, { wishes: [text], drops: [] });
      const live = merged.filter((wish) => wish.state !== "proposed-drop");
      expect(live.map((wish) => wish.text).sort(), text).toEqual(
        ["a bean or lentil dinner", "lots of greens", text].sort(),
      );
      expect(
        live.find((wish) => wish.text === text),
        text,
      ).toMatchObject({
        state: "proposed-change",
        was: "fish twice",
        kind: "must",
      });
    }
  });
});

/* ------------------------------------------------------------------ */
/* The read                                                             */
/* ------------------------------------------------------------------ */

describe("the days mode reads kind-of-dish wishes (63f)", () => {
  it("reads Roger's ask: seven dinners for 2, three chips, no dish to find", () => {
    expect(isDaysAsk(ROGERS)).toBe(true);
    expect(kindClauses(ROGERS)).toEqual([
      "fish twice",
      "a bean or lentil dinner",
      "lots of greens",
    ]);
    const read = readDaysWords(ROGERS, WEDNESDAY);
    expect(read).toMatchObject({
      days: 7,
      start: "2026-12-14",
      people: 2,
      peopleSaid: true,
      slots: ["dinner"],
    });
    expect(read.wishes.map((wish) => [wish.text, wish.kind, wish.by])).toEqual([
      ["fish twice", "must", "ask"],
      ["a bean or lentil dinner", "must", "ask"],
      ["lots of greens", "nice", "ask"],
    ]);
    expect(planKindWishes(read.wishes)).toEqual([
      {
        id: "w1",
        text: "fish twice",
        label: "fish",
        kinds: ["seafood"],
        count: 2,
        part: "main",
      },
      {
        id: "w2",
        text: "a bean or lentil dinner",
        label: "bean or lentil",
        kinds: ["beans", "lentil"],
        count: 1,
        meal: "dinner",
        part: "main",
      },
      {
        id: "w3",
        text: "lots of greens",
        label: "greens",
        kinds: ["greens"],
        part: "any",
        kind: "nice",
      },
    ]);
    /* Not a diet for the judge. */
    expect(dietWishes(read.wishes)).toEqual([]);
    /* Claude's read of 2026-12-09 named the bean dinner as a dish. */
    const settled = settleDaysRead(read, {
      wishes: ["fish twice", "lots of greens"],
      dishes: [
        { name: "bean or lentil dinner", day: "", meal: "dinner" },
        { name: "fish", day: "", meal: "" },
      ],
      component: "",
    });
    expect(settled.dishes).toEqual([]);
    expect(settled.wishes.map((wish) => wish.text)).toEqual([
      "fish twice",
      "a bean or lentil dinner",
      "lots of greens",
    ]);
  });

  it("keeps a kind's own count and meal out of the plan's days and slots", () => {
    /* "Two fish dinners" is no two-day plan, and no dinners-only one. */
    const read = readDaysWords(
      "Plan my week with two fish dinners and a vegetarian lunch",
      WEDNESDAY,
    );
    expect(read).toMatchObject({
      days: 7,
      slots: ["breakfast", "lunch", "dinner", "snack"],
    });
    expect(planKindWishes(read.wishes)).toEqual([
      expect.objectContaining({ kinds: ["seafood"], count: 2, meal: "dinner" }),
      expect.objectContaining({
        kinds: ["vegetarian"],
        count: 1,
        meal: "lunch",
      }),
    ]);
    /* "A vegetarian lunch" is one meal's kind, not the plan's diet. */
    expect(dietWishes(read.wishes)).toEqual([]);
    /* A count of meals with a quota over them is a days plan. */
    expect(isDaysAsk("plan 5 dinners with fish twice")).toBe(true);
    expect(
      readDaysWords("plan 5 dinners with fish twice", WEDNESDAY),
    ).toMatchObject({ days: 5, slots: ["dinner"] });
    /* A kind chip given back (Run again) shapes no slot either. */
    const chips = [
      makeWish("a bean or lentil dinner", {
        id: "w1",
        kind: "must",
        by: "ask",
      }),
      makeWish("7 days", { id: "w2", kind: "must", by: "ask" }),
    ];
    expect(isDaysAsk("plan my meals", { wishes: chips })).toBe(true);
    expect(readDaysWords("Plan my week", WEDNESDAY, chips)).toMatchObject({
      days: 7,
      slots: ["breakfast", "lunch", "dinner", "snack"],
    });
  });

  it("keeps the plan's own shape, and leaves a diet and a named dish as they were", () => {
    /* The first clause counts the plan's meals: five days of dinners
     * (De18). Vegetarian over every one of them is the plan's diet, for
     * the judge, as before 63f (review 4: sides too) — not a tag quota. */
    const five = readDaysWords("five vegetarian dinners this week", WEDNESDAY);
    expect(five).toMatchObject({ days: 5, slots: ["dinner"] });
    expect(planKindWishes(five.wishes, five)).toEqual([]);
    expect(dietWishes(five.wishes, five).map((wish) => wish.text)).toEqual([
      "five vegetarian dinners this week",
    ]);
    /* One vegetarian dinner of seven is a quota: its main and side both. */
    const veg = readDaysWords(
      "Plan my week with a vegetarian dinner",
      WEDNESDAY,
    );
    expect(planKindWishes(veg.wishes, veg)).toEqual([
      expect.objectContaining({ kinds: ["vegetarian"], count: 1, part: "all" }),
    ]);
    expect(dietWishes(veg.wishes, veg)).toEqual([]);
    /* A diet said alone is the judge's, as before. */
    const diet = readDaysWords("Plan my week: vegetarian, no fish", WEDNESDAY);
    expect(planKindWishes(diet.wishes)).toEqual([]);
    expect(dietWishes(diet.wishes).map((wish) => wish.text)).toEqual([
      "vegetarian",
      "no fish",
    ]);
    expect(isDaysAsk("plan five vegetarian dinners")).toBe(false);
    expect(isDaysAsk("plan a fish dinner")).toBe(false);
    /* A model's dish that is no kind wish of the ask's stays a dish — and
     * one placed on a day does whatever the wishes say. */
    const read = readDaysWords("Plan my week with fish twice", WEDNESDAY);
    const settled = settleDaysRead(read, {
      wishes: [],
      dishes: [
        { name: "the pernil", day: "sunday", meal: "dinner" },
        { name: "salmon", day: "friday", meal: "dinner" },
        { name: "chicken", day: "", meal: "" },
      ],
      component: "",
    });
    expect(settled.dishes.map((each) => each.name)).toEqual([
      "the pernil",
      "salmon",
      "chicken",
    ]);
    /* With no kind wish read in code, a model's "bean or lentil dinner"
     * becomes one; its bare "salmon" stays a dish to find. */
    const plain = settleDaysRead(readDaysWords("Plan my week", WEDNESDAY), {
      wishes: ["fish twice"],
      dishes: [
        { name: "bean or lentil dinner", day: "", meal: "" },
        { name: "salmon", day: "", meal: "" },
      ],
      component: "",
    });
    expect(plain.dishes.map((each) => each.name)).toEqual(["salmon"]);
    expect(plain.wishes.map((wish) => [wish.text, wish.kind])).toEqual([
      ["fish twice", "must"],
      ["a bean or lentil dinner", "must"],
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* End to end, on a stand-in model                                      */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "plan-kinds-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "plan-kinds-content-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  setFetchGuardTesting({ allowHosts: ["127.0.0.1"] });
});

afterEach(async () => {
  setFetchGuardTesting(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

/** The stand-in: the days read's answer; a judge call is a failure here. */
function standIn(
  answer: Record<string, unknown>,
  judge?: (slug: string) => boolean,
) {
  const calls: ChatJsonRequest[] = [];
  const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    calls.push(request);
    if (request.schemaName === "recipe_judge" && judge) {
      const slugs = [...request.user.matchAll(/^## (\S+)$/gm)].map(
        (match) => match[1],
      );
      return {
        data: {
          verdicts: slugs.map((slug) => ({
            slug,
            why: "read",
            verdict: judge(slug) ? "fit" : "no",
          })),
        },
        model: "qwen3.5:9b",
        durationMs: 2,
        promptTokens: 50,
        outputTokens: 10,
      };
    }
    if (request.schemaName !== "intent_plan_days") {
      throw new Error(`no stand-in answer for ${request.schemaName}`);
    }
    return {
      data: answer,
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
  intent: AgentIntentChoice,
  chat: ReturnType<typeof standIn>["chat"],
  extra: Partial<AgentJobSpec> = {},
): Promise<{
  job: string;
  result: AgentJobResult;
  records: TranscriptRecord[];
}> {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    intent,
    ...extra,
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
    job: outcome.job,
    result: outcome.result as AgentJobResult,
    records: transcriptRecords(text).filter(
      (record) => record.job === outcome.job,
    ),
  };
}

const TAGS: Record<string, string[]> = {};

/** A small collection, mostly meat, tagged as Roger's is. */
async function seedCollection() {
  const recipes: [string, string[], string[]][] = [
    ["Beef Bowls", ["main", "beef"], ["500 g ground beef", "300 g rice"]],
    [
      "Roast Chicken",
      ["main", "chicken"],
      ["800 g chicken breast", "400 g potato"],
    ],
    [
      "Chicken Rice",
      ["main", "chicken"],
      ["600 g chicken breast", "400 g rice"],
    ],
    ["Tomato Beef", ["main", "beef"], ["500 g ground beef", "400 g tomato"]],
    [
      "Beef and Potatoes",
      ["main", "beef"],
      ["600 g ground beef", "500 g potato"],
    ],
    [
      "Chicken and Potatoes",
      ["main", "chicken"],
      ["700 g chicken breast", "500 g potato"],
    ],
    [
      "Beef Rice Skillet",
      ["main", "beef"],
      ["450 g ground beef", "350 g rice"],
    ],
    ["Salmon Bake", ["main", "seafood"], ["600 g salmon", "400 g potato"]],
    [
      "Garlic Shrimp",
      ["main", "seafood", "quick"],
      ["500 g shrimp", "40 g butter"],
    ],
    ["Teriyaki Salmon", ["main", "seafood"], ["500 g salmon", "200 g rice"]],
    [
      "Black Bean Bowls",
      ["main", "beans", "vegetarian"],
      ["400 g black beans", "300 g rice"],
    ],
    ["Buttered Toast", ["side"], ["200 g bread", "40 g butter"]],
    ["Steamed Rice", ["side"], ["300 g rice"]],
    [
      "Garlic Sauteed Spinach",
      ["side", "vegetables"],
      ["500 g spinach", "20 g butter"],
    ],
    [
      "Roasted Broccoli",
      ["side", "vegetables"],
      ["500 g broccoli", "20 g butter"],
    ],
    ["Braised Kale", ["side", "vegetables"], ["500 g kale", "20 g butter"]],
    [
      "Creamed Spinach",
      ["side", "vegetables"],
      ["600 g spinach", "60 g butter"],
    ],
  ];
  for (const [name, tags, ingredients] of recipes) {
    const made = await createRecipe(ctx, {
      name,
      tags,
      recipeYield: "4 servings",
      ingredients,
    });
    TAGS[made.slug] = tags;
  }
}

describe("plan: kind-of-dish wishes end to end (63f, case z8's shape)", () => {
  it("plans Roger's week: fish twice, a bean dinner, greens — chips, counts, no dish to find", async () => {
    await seedCollection();
    /* The model's read as Claude gave it on 2026-12-09: the bean dinner
     * as a dish to find. */
    const { chat, calls } = standIn({
      wishes: [],
      dishes: [{ name: "bean or lentil dinner", day: "", meal: "dinner" }],
      component: "",
    });
    const { result, records } = await run(ROGERS, "auto", chat);
    expect(result.stopReason).toBe("done");
    expect(result.intent).toMatchObject({ id: "plan" });
    /* One model call: the read. No judge — a kind is no diet. */
    expect(calls.map((call) => call.schemaName)).toEqual(["intent_plan_days"]);
    const [held] = heldCalls(records);
    const group = (held.input as { group: Record<string, unknown> }).group;
    expect(group).toMatchObject({ kind: "meal-plan" });
    expect(String(group.name)).toMatch(/^Week of /);
    const items = group.items as Record<string, unknown>[];
    const outcome = result.outcome as PlanOutcome;
    expect(outcome.unresolved).toEqual([]);
    const days = outcome.days!;
    expect(days.days).toHaveLength(7);
    const mains = days.days.map((day) =>
      day.meals[0].dishes.find((each) => each.part === "main")!,
    );
    const fish = mains.filter((main) => TAGS[main.slug]?.includes("seafood"));
    expect(fish.length).toBeGreaterThanOrEqual(2);
    expect(fish.every((main) => main.cook && !main.from)).toBe(true);
    expect(
      mains.filter((main) => TAGS[main.slug]?.includes("beans")).length,
    ).toBeGreaterThanOrEqual(1);
    /* The chips: the three wishes, the default share, the days, the people. */
    expect(days.wishes.map((wish) => [wish.text, wish.kind])).toEqual([
      ["fish twice", "must"],
      ["a bean or lentil dinner", "must"],
      ["lots of greens", "nice"],
      ["dinners with 600–800 calories", "nice"],
      ["7 days", "must"],
      ["for 2", "must"],
    ]);
    expect(days.kinds).toEqual([
      expect.objectContaining({ text: "fish twice", wanted: 2, ok: true }),
      expect.objectContaining({
        text: "a bean or lentil dinner",
        wanted: 1,
        ok: true,
      }),
      expect.objectContaining({ text: "lots of greens", of: 7, kind: "nice" }),
    ]);
    expect(days.kinds![2].met).toBeGreaterThanOrEqual(1);
    expect(result.text).toContain("**You asked for:**");
    expect(result.text).toMatch(
      /- fish twice: \d (of 2 dinners|dinners, asked for 2) \(/,
    );
    expect(result.text).toMatch(/- a bean or lentil dinner: /);
    expect(result.text).toMatch(/- lots of greens: \d of 7 dinners/);
    expect(result.text).not.toContain("I couldn't find");
    expect(result.text).toContain(
      "Fish and seafood are cooked for the meal that eats them, never as leftovers",
    );
    /* Case z8's scorer, on this plan, by the recipes' own tags. */
    const z8 = {
      calls: callRecords(historyOf(records)),
      commits: 0,
      text: result.text,
      outcome: result.outcome,
      days: 7,
      slots: ["dinner"],
      noSlots: ["breakfast", "lunch", "snack"],
      people: 2,
      tagQuotas: [
        { tags: ["seafood", "main"], count: 2, meal: "dinner" },
        { tags: ["beans", "main"], count: 1, meal: "dinner" },
      ],
      answerIncludes: [
        "fish twice: ",
        "a bean or lentil dinner: ",
        "lots of greens: ",
      ],
      /* 65c: no cook over scale 2. */
      maxScale: 2,
    };
    expect(checkHeldDays({ ...z8, tags: TAGS })).toEqual({
      matched: true,
      notes: [],
    });
    /* No tags read is said, never a silent pass. */
    expect(checkHeldDays(z8).notes).toEqual([
      "tag quotas not scored: no recipe tags were read",
    ]);
    expect(items.every((item) => item.portions === 2)).toBe(true);
  });

  it("runs again from its chips, greens marked Must: every dinner has greens", async () => {
    await seedCollection();
    const { chat } = standIn({ wishes: [], dishes: [], component: "" });
    const first = await run(ROGERS, "plan", chat);
    const chips = (first.result.outcome as PlanOutcome).days!.wishes.map(
      (wish) =>
        wish.text === "lots of greens"
          ? { ...wish, kind: "must" as const }
          : wish,
    );
    const again = await run(ROGERS, "plan", chat, { wishes: chips });
    const days = (again.result.outcome as PlanOutcome).days!;
    expect(days.slots).toEqual(["dinner"]);
    expect(days.kinds).toEqual([
      expect.objectContaining({ text: "fish twice", ok: true }),
      expect.objectContaining({ text: "a bean or lentil dinner", ok: true }),
      expect.objectContaining({
        text: "lots of greens",
        met: 7,
        of: 7,
        kind: "must",
        ok: true,
      }),
    ]);
  });

  it("says a quota the collection can't meet, as a shortfall", async () => {
    await seedCollection();
    const { chat } = standIn({ wishes: [], dishes: [], component: "" });
    const { result } = await run(
      "plan dinners for next week for 2, with tofu twice",
      "plan",
      chat,
    );
    const days = (result.outcome as PlanOutcome).days!;
    expect(days.kinds).toEqual([
      expect.objectContaining({ text: "tofu twice", met: 0, ok: false }),
    ]);
    expect(days.shortfalls).toContain(
      "“tofu twice”: only 0 of 2 dinners. None of your dinner recipes counts as tofu.",
    );
    expect(result.text).toContain("- tofu twice: 0 of 2 dinners — short");
  });
});

describe("review of #26: a follow-up holds the kind wishes (63f, review 1)", () => {
  const fishDays = (outcome: PlanOutcome) =>
    outcome
      .days!.days.filter((day) =>
        day.meals[0].dishes.some(
          (each) =>
            each.part === "main" &&
            each.cook !== undefined &&
            TAGS[each.slug]?.includes("seafood"),
        ),
      )
      .map((day) => day.day);
  const mainOn = (outcome: PlanOutcome, day: number) =>
    outcome
      .days!.days.find((each) => each.day === day)!
      .meals[0].dishes.find((each) => each.part === "main")!;

  it("frees enough kept meals for a quota the follow-up adds", async () => {
    await seedCollection();
    /* The judge keeps fish out of the first plan ("no fish" is a diet). */
    const { chat } = standIn(
      { wishes: [], dishes: [], component: "" },
      (slug) => !TAGS[slug]?.includes("seafood"),
    );
    const first = await run(
      "plan dinners for next week for 2, no fish",
      "plan",
      chat,
    );
    const before = first.result.outcome as PlanOutcome;
    expect(fishDays(before)).toEqual([]);
    /* The page's follow-up: its words, the run, no intent. The diet is
     * taken off and a quota put on. */
    const follow = await run(
      "drop no fish, and make it fish twice",
      undefined,
      chat,
      { continues: first.job },
    );
    expect(follow.result.stopReason).toBe("done");
    expect(follow.result.intent).toMatchObject({ id: "plan", by: "follow-up" });
    const after = follow.result.outcome as PlanOutcome;
    expect(after.days!.kinds).toEqual([
      expect.objectContaining({ text: "fish twice", met: 2, ok: true }),
    ]);
    expect(fishDays(after)).toHaveLength(2);
    /* Only what the quota needed was planned again: the two fish nights,
     * and a meal that ate from one of them. */
    const changed = before.days!.days.filter(
      (day) => mainOn(before, day.day).slug !== mainOn(after, day.day).slug,
    );
    expect(changed.length).toBeGreaterThanOrEqual(2);
    expect(changed.length).toBeLessThanOrEqual(4);
    expect(follow.result.text).toMatch(/- fish twice: 2 of 2 dinners \(/);
  });

  it("keeps the fish nights when the quota grows, counts one more, and holds it through a swap", async () => {
    await seedCollection();
    const { chat } = standIn({ wishes: [], dishes: [], component: "" });
    const first = await run(ROGERS, "plan", chat);
    const before = first.result.outcome as PlanOutcome;
    const nights = fishDays(before);
    expect(nights).toHaveLength(2);
    const fishOf = (outcome: PlanOutcome, days: number[]) =>
      days.map((day) => mainOn(outcome, day).slug);

    /* "Fish 3 times" replaces "fish twice": the two nights stay, one more
     * is planned (the collection has three fish recipes). */
    const three = await run("fish 3 times", undefined, chat, {
      continues: first.job,
    });
    const grown = three.result.outcome as PlanOutcome;
    expect(
      grown.days!.wishes.find((wish) => wish.text === "fish 3 times"),
    ).toMatchObject({ state: "proposed-change", was: "fish twice" });
    expect(
      grown.days!.wishes.some(
        (wish) => wish.text === "fish twice" && wish.state !== "proposed-drop",
      ),
    ).toBe(false);
    expect(
      grown.days!.kinds!.find((kind) => kind.label === "fish"),
    ).toMatchObject({
      text: "fish 3 times",
      met: 3,
      wanted: 3,
      ok: true,
    });
    expect(fishOf(grown, nights)).toEqual(fishOf(before, nights));
    expect(fishDays(grown)).toHaveLength(3);

    /* "One more fish dinner" is one past the two the plan cooks. */
    const more = await run("one more fish dinner", undefined, chat, {
      continues: first.job,
    });
    const oneMore = more.result.outcome as PlanOutcome;
    expect(
      oneMore.days!.kinds!.find((kind) => kind.label === "fish"),
    ).toMatchObject({
      text: "3 fish dinners",
      met: 3,
      wanted: 3,
      ok: true,
    });
    expect(fishOf(oneMore, nights)).toEqual(fishOf(before, nights));

    /* Swapping a fish night out: the quota still holds, with another fish
     * dish there or on another night. */
    const weekday = before.days!.days.find(
      (day) => day.day === nights[0],
    )!.weekday;
    const swap = await run(`Swap ${weekday}'s dinner`, undefined, chat, {
      continues: first.job,
    });
    const swapped = swap.result.outcome as PlanOutcome;
    expect(mainOn(swapped, nights[0]).slug).not.toBe(
      mainOn(before, nights[0]).slug,
    );
    expect(
      swapped.days!.kinds!.find((kind) => kind.label === "fish"),
    ).toMatchObject({
      text: "fish twice",
      met: 2,
      ok: true,
    });
    /* The other fish night is as it was. */
    expect(mainOn(swapped, nights[1]).slug).toBe(
      mainOn(before, nights[1]).slug,
    );
  });
});

/* ------------------------------------------------------------------ */
/* Case z8 and its scorer                                               */
/* ------------------------------------------------------------------ */

describe("case z8: tag quotas (63f)", () => {
  const item = (recipe: string, day: number, meal = "dinner") => ({
    recipe,
    day,
    meal,
    portions: 2,
  });
  const tags = {
    salmon: ["Main", "Seafood"],
    shrimp: ["main", "seafood"],
    "clam-dip": ["snack", "seafood"],
    dal: ["main", "beans"],
    beef: ["main", "beef"],
  };
  const quotas = [
    { tags: ["seafood", "main"], count: 2, meal: "dinner" },
    { tags: ["beans", "main"], count: 1, meal: "dinner" },
  ];

  it("counts the meals holding a recipe with every tag of the quota", () => {
    expect(
      tagQuotaNotes(
        [item("salmon", 1), item("shrimp", 2), item("dal", 3), item("beef", 4)],
        quotas,
        tags,
      ),
    ).toEqual([]);
    /* Leftovers of the salmon are a second fish dinner. */
    expect(
      tagQuotaNotes(
        [item("salmon", 1), item("salmon", 2), item("dal", 3)],
        quotas,
        tags,
      ),
    ).toEqual([]);
    /* A seafood snack is no fish dinner; a fish lunch is no dinner. */
    expect(
      tagQuotaNotes(
        [
          item("salmon", 1),
          item("clam-dip", 1),
          item("shrimp", 2, "lunch"),
          item("beef", 3),
        ],
        quotas,
        tags,
      ),
    ).toEqual([
      "1 dinner with a recipe tagged seafood + main (wanted at least 2)",
      "0 dinners with a recipe tagged beans + main (wanted at least 1)",
    ]);
    expect(tagQuotaNotes([item("salmon", 1)], quotas, undefined)).toEqual([
      "tag quotas not scored: no recipe tags were read",
    ]);
  });

  it("is in the case file, with Roger's words and its quotas", () => {
    const file = resolve(
      __dirname,
      "../websites/recipe-website/editor/scripts/curator-cases.json",
    );
    const z8 = parseCases(JSON.parse(readFileSync(file, "utf8"))).find(
      (each) => each.id === "z8",
    );
    expect(z8).toMatchObject({
      kind: "days",
      ask: ROGERS,
      days: 7,
      people: 2,
      slots: ["dinner"],
      tagQuotas: quotas,
    });
    expect(() =>
      parseCases({
        cases: [{ id: "q", kind: "days", ask: "x", tagQuotas: [{ tags: [] }] }],
      }),
    ).toThrow(/tagQuotas/);
  });
});
