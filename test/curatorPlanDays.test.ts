// @vitest-environment node
//
// 58e1 (D8–D12): the plan intent's days mode end to end, through
// `runAgentJob` with a stand-in model (never a real one): the read in
// code, the candidates and their nutrition, the planner, one held
// `group_create` whose items carry day / meal / portions / cook / from,
// `PlanOutcome.days`, and cases w2 and w3's scorer on what it held. And
// the reads in code alone: `isDaysAsk`, `readDaysWords`, `wishTargets`.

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
  DEFAULT_KCAL_WISH,
  DEFAULT_MEAL_SHARES,
  NICE_DIETS_JUDGED_MAX,
  daysAssumed,
  daysPlanName,
  daysGroupItems,
  dietPool,
  niceDiets,
  dishNutrientWishes,
  pageNotes,
  isDaysAsk,
  labelKeyOf,
  mealsPerCookIn,
  mealsPerCookWords,
  onlyMainMeal,
  plansWholeDays,
  readDaysWords,
  withCalorieDefault,
  withMyDaysTargets,
  wishTargets,
  wordsKind,
} from "../websites/recipe-website/editor/controller/agent/intents/planDays";
import type { IntentRun } from "../websites/recipe-website/editor/controller/agent/intents/runner";
import { makeWish } from "../websites/recipe-website/editor/controller/agent/wishes";
import type { PoolDish } from "../websites/recipe-website/common/util/planDays";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { addCooked } from "../websites/recipe-website/editor/controller/curation/cooked";
import { createGroup } from "../websites/recipe-website/editor/controller/curation/groups";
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
  scaleNotes,
  scaleValue,
  defaultKcalNotes,
  defaultShareNotes,
  mealsPerCookNotes,
} from "../websites/recipe-website/editor/scripts/agentMeasure";

const MODEL_URL = "http://model.test:11434";
/* A Thursday, as the doc's dry run was. */
const THURSDAY = new Date(2026, 11, 3, 10);

describe("the days mode's reads in code (58e1)", () => {
  it("knows a whole-day ask, and leaves the others to the plan as before", () => {
    for (const ask of [
      "Plan my week: about 2,000 calories a day and at least 120 g protein. I skip breakfast.",
      "Plan 5 days for 2 of us: dinners, with lunches from the leftovers, no snacks.",
      "Make a big pot of chili on Sunday and use it in three different dishes this week.",
      "two meals a day, brunch on weekends",
    ]) {
      expect(isDaysAsk(ask), ask).toBe(true);
    }
    for (const ask of [
      "plan five vegetarian dinners",
      "Plan Thanksgiving from its menu as a meal plan tagged thanksgiving; we bring 2 servings of the cranberry curd tart plus a simple side",
      "plan Christmas with the pernil",
      /* Cases h, s and t stay on their paths too. */
      "Plan Christmas from its menu as a meal plan tagged christmas; we're making the pernil for 6, plus a breakfast and a dessert",
      "take the cranberry curd tart off the Thanksgiving plan and give me a plan for 8",
      "replace my Christmas plan with the pernil and a dessert",
      /* De18: a nutrient or leftovers without a span or "a day" is a count
       * ask or one dish, on the plan's own path. */
      "plan five high-protein dinners",
      "plan three low-carb dinners for 4",
      "plan a dinner with my leftover ham",
    ]) {
      expect(isDaysAsk(ask), ask).toBe(false);
    }
    for (const ask of [
      "about 2,000 calories a day",
      "plan dinners with 40 g protein each day",
      "five high-protein dinners this week",
      "leftovers for lunch every day",
    ]) {
      expect(isDaysAsk(ask), ask).toBe(true);
    }
  });

  it("reads a count of meals as that many days of that meal, and a people count as people (De18)", () => {
    const five = readDaysWords("five high-protein dinners this week", THURSDAY);
    expect(five).toMatchObject({ days: 5, slots: ["dinner"] });
    expect(wishTargets(five.wishes)).toEqual([
      expect.objectContaining({ nutrient: "protein", min: 50, per: "day" }),
    ]);
    const lowCarb = readDaysWords(
      "plan three low-carb dinners for 4 this week",
      THURSDAY,
    );
    expect(lowCarb).toMatchObject({ days: 3, people: 4, slots: ["dinner"] });
    /* "For 4" is people, not at most 4 g of carbohydrate. */
    expect(wishTargets(lowCarb.wishes)).toEqual([
      expect.objectContaining({ nutrient: "carbs", max: 275 }),
    ]);
    expect(readDaysWords("two meals a day for 4 days", THURSDAY)).toMatchObject(
      { days: 4, slots: ["lunch", "dinner"] },
    );
    expect(
      readDaysWords("a week for 2, no snacks, no leftovers", THURSDAY),
    ).toMatchObject({
      days: 7,
      people: 2,
      leftovers: false,
      leftoversSaid: true,
    });
    expect(dishNutrientWishes("plan five high-protein dinners")).toEqual([
      "high in protein",
    ]);
    expect(dishNutrientWishes("plan three low-carb dinners for 4")).toEqual([
      "low in carbohydrate",
    ]);
    expect(dishNutrientWishes("plan five vegetarian dinners")).toEqual([]);
  });

  it("reads case w: a week from Monday, no breakfast, two targets", () => {
    const read = readDaysWords(
      "Plan my week: about 2,000 calories a day and at least 120 g protein. I skip breakfast.",
      THURSDAY,
    );
    expect(read).toMatchObject({
      days: 7,
      start: "2026-12-07",
      people: 1,
      peopleSaid: false,
      slots: ["lunch", "dinner", "snack"],
      /* De13: leftovers unless the ask says none. */
      leftovers: true,
      leftoversSaid: false,
      components: [],
    });
    expect(daysPlanName(read)).toBe("Week of Dec 7");
    expect(
      read.wishes.map((wish) => [wish.text, wish.about, wish.kind]),
    ).toEqual([
      ["about 2,000 calories a day", "nutrient", "must"],
      ["at least 120 g protein", "nutrient", "must"],
      ["I skip breakfast", "slot", "must"],
    ]);
    /* "About" is ±5% (D9); "at least" a floor. */
    expect(wishTargets(read.wishes)).toEqual([
      {
        id: "w1",
        text: "about 2,000 calories a day",
        nutrient: "kcal",
        min: 1900,
        max: 2100,
        per: "day",
      },
      {
        id: "w2",
        text: "at least 120 g protein",
        nutrient: "protein",
        min: 120,
        per: "day",
      },
    ]);
  });

  it("reads case w2: 5 days from tomorrow for 2, lunch and dinner, leftovers", () => {
    const read = readDaysWords(
      "Plan 5 days for 2 of us: dinners, with lunches from the leftovers, no snacks.",
      THURSDAY,
    );
    expect(read).toMatchObject({
      days: 5,
      start: "2026-12-04",
      people: 2,
      peopleSaid: true,
      slots: ["lunch", "dinner"],
      leftovers: true,
      leftoverDays: 4,
    });
    expect(daysPlanName(read)).toBe("5 days from Dec 4");
  });

  it("reads case w3: the chili on Sunday, in three dishes, the plan from that Sunday", () => {
    const read = readDaysWords(
      "Make a big pot of chili on Sunday and use it in three different dishes this week.",
      THURSDAY,
    );
    expect(read).toMatchObject({
      days: 7,
      start: "2026-12-06",
      slots: ["breakfast", "lunch", "dinner", "snack"],
      components: [{ name: "chili", weekday: 0, dishes: 3 }],
    });
  });

  it("reads slots, a span and limits", () => {
    const read = readDaysWords(
      "two meals a day for 4 days, brunch on weekends, under 2,300 mg sodium, under 700 calories per meal",
      THURSDAY,
    );
    expect(read).toMatchObject({
      days: 4,
      slots: ["lunch", "dinner"],
      weekendSlots: ["brunch", "dinner"],
    });
    expect(
      wishTargets(read.wishes).map(({ nutrient, max, per }) => ({
        nutrient,
        max,
        per,
      })),
    ).toEqual([
      { nutrient: "sodium", max: 2300, per: "day" },
      { nutrient: "kcal", max: 700, per: "meal" },
    ]);
    /* 58d's nutrient ids meet 58a's label keys in one place. */
    expect(labelKeyOf("sugar")).toBe("sugars");
    expect(labelKeyOf("addedSugar")).toBe("addedSugars");
    expect(labelKeyOf("protein")).toBe("protein");
  });
});

/* ------------------------------------------------------------------ */
/* End to end                                                           */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "plan-days-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "plan-days-content-"));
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

/** The stand-in: the days read's answer, and every judge's verdicts. */
function standIn(answer: Record<string, unknown>) {
  const calls: ChatJsonRequest[] = [];
  const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    calls.push(request);
    if (request.schemaName === "recipe_judge") {
      const slugs = [...request.user.matchAll(/^## (\S+)$/gm)].map(
        (match) => match[1],
      );
      return {
        data: {
          verdicts: slugs.map((slug) => ({
            slug,
            why: "fits",
            verdict: "fit",
          })),
        },
        model: "qwen3.5:9b",
        durationMs: 3,
        promptTokens: 100,
        outputTokens: 20,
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

/*
 * A run draws its plan by its own job's id (72a), so a random one is another
 * week each time, and about one in sixty has an evening of leftovers where a
 * test expects a cook. The jobs of a test are numbered instead.
 */
const jobIds = vi.hoisted(() => ({ made: 0, next: "" }));
vi.mock("@discontent/cms/util/ulid", async (original) => {
  const real = await original<typeof import("@discontent/cms/util/ulid")>();
  return {
    ...real,
    ulid: (...given: Parameters<typeof real.ulid>) => {
      const id = jobIds.next || real.ulid(...given);
      jobIds.next = "";
      return id;
    },
  };
});
beforeEach(() => {
  jobIds.made = 0;
});

async function run(
  prompt: string,
  intent: AgentIntentChoice,
  chat: ReturnType<typeof standIn>["chat"],
  extra: Partial<AgentJobSpec> = {},
): Promise<{ result: AgentJobResult; records: TranscriptRecord[] }> {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    intent,
    ...extra,
  };
  jobIds.made += 1;
  jobIds.next = `01KDAYS${String(jobIds.made).padStart(19, "0")}`;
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

function toolNames(records: TranscriptRecord[]): string[] {
  return historyOf(records).flatMap((message) =>
    message.role === "assistant"
      ? message.toolCalls.map((call) => call.name)
      : [],
  );
}

/** Mains and sides whose lines weigh, so 58a counts every one. */
async function seedMeals() {
  const mains: [string, string[]][] = [
    ["Beef Bowls", ["500 g ground beef", "300 g rice"]],
    ["Roast Chicken", ["800 g chicken breast", "400 g potato"]],
    ["Salmon Bake", ["600 g salmon", "400 g potato"]],
    ["Chicken Rice", ["600 g chicken breast", "400 g rice"]],
    ["Tomato Beef", ["500 g ground beef", "400 g tomato"]],
  ];
  for (const [name, ingredients] of mains) {
    await createRecipe(ctx, {
      name,
      tags: ["main"],
      recipeYield: "4 servings",
      ingredients,
    });
  }
  await createRecipe(ctx, {
    name: "Buttered Toast",
    tags: ["side"],
    recipeYield: "4 servings",
    ingredients: ["200 g bread", "40 g butter"],
  });
}

const DAYS_ANSWER = { wishes: [], dishes: [], component: "" };

describe("plan: whole days (58e1)", () => {
  it("holds a plan of dinners for 2 with lunches from the leftovers (case w2's shape)", async () => {
    await seedMeals();
    const { chat, calls } = standIn(DAYS_ANSWER);
    const ask =
      "Plan 3 days for 2 of us: dinners, with lunches from the leftovers, no snacks.";
    const { result, records } = await run(ask, "auto", chat);
    expect(result.stopReason).toBe("done");
    expect(result.intent).toMatchObject({ id: "plan" });
    /* One model call (the read); no judge (no diet); one held write. */
    expect(calls.map((call) => call.schemaName)).toEqual(["intent_plan_days"]);
    expect(toolNames(records)).toEqual(["group_create"]);
    const [held] = heldCalls(records);
    const group = (held.input as { group: Record<string, unknown> }).group;
    expect(group).toMatchObject({ kind: "meal-plan" });
    expect(String(group.name)).toMatch(/^3 days from /);
    expect(typeof group.date).toBe("string");
    const items = group.items as Record<string, unknown>[];
    expect(items.every((item) => item.portions === 2)).toBe(true);
    expect(new Set(items.map((item) => item.meal))).toEqual(
      new Set(["lunch", "dinner"]),
    );
    /* Day 1's lunch is cooked; days 2 and 3 eat the dinner before. */
    const lunches = items.filter((item) => item.meal === "lunch");
    expect(lunches.filter((item) => item.from !== undefined)).toHaveLength(2);
    const dinnerOf = (day: number) =>
      items.find(
        (item) => item.day === day && item.meal === "dinner" && item.cook,
      )!;
    for (const day of [2, 3]) {
      const lunch = lunches.find((item) => item.day === day)!;
      expect(lunch.from).toBe(dinnerOf(day - 1).cook);
      expect(lunch.recipe).toBe(dinnerOf(day - 1).recipe);
      expect(String(lunch.label)).toMatch(/ · Lunch$/);
    }
    /* A dinner eaten again is cooked for 4 portions: twice its 4-serving
     * yield is 1×, so no scale; a 2-portion cook is ×1/2. */
    expect(dinnerOf(1).scale).toBeUndefined();
    expect(dinnerOf(3).scale).toBe("1/2");
    /* Case w2's scorer, on this plan. */
    expect(
      checkHeldDays({
        calls: callRecords(historyOf(records)),
        commits: 0,
        text: result.text,
        outcome: result.outcome,
        days: 3,
        slots: ["lunch", "dinner"],
        noSlots: ["snack", "breakfast"],
        fromItems: 2,
        people: 2,
      }),
    ).toEqual({ matched: true, notes: [] });
    const outcome = result.outcome as PlanOutcome;
    expect(outcome.days).toMatchObject({
      people: 2,
      slots: ["lunch", "dinner"],
    });
    expect(outcome.days!.days).toHaveLength(3);
    expect(outcome.days!.days[0].totals.kcal).toBeGreaterThan(0);
    expect(result.text).toContain("held for your OK");
    expect(result.text).toContain("**Cooking:**");
    expect(result.text).toMatch(/from \w{3}'s\)/);
  });

  it("uses a component three ways (case w3's shape)", async () => {
    await seedMeals();
    await createRecipe(ctx, {
      name: "Chili",
      tags: ["soup"],
      recipeYield: "6 servings",
      ingredients: [
        "700 g ground beef",
        "800 g tomato",
        "1 tablespoon chili powder",
      ],
    });
    await createRecipe(ctx, {
      name: "Chili Mac",
      tags: ["main"],
      recipeYield: "4 servings",
      ingredients: ["2 cups leftover chili", "300 g rice"],
    });
    await createRecipe(ctx, {
      name: "Chili Rice Bowls",
      tags: ["main"],
      recipeYield: "4 servings",
      ingredients: ["1 batch [Chili](/recipe/chili)", "300 g rice"],
    });
    /* Not a user: the spice. */
    await createRecipe(ctx, {
      name: "Spiced Chicken",
      tags: ["main"],
      recipeYield: "4 servings",
      ingredients: ["600 g chicken breast", "1 tablespoon chili powder"],
    });
    const { chat } = standIn({ ...DAYS_ANSWER, component: "chili" });
    const { result, records } = await run(
      "Make a big pot of chili on Sunday and use it in three different dishes this week.",
      "auto",
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(toolNames(records)).toEqual(["recipe_search", "group_create"]);
    const [held] = heldCalls(records);
    const items = (
      held.input as { group: { items: Record<string, unknown>[] } }
    ).group.items;
    const chili = items.find((item) => item.recipe === "chili" && item.cook)!;
    expect(chili).toMatchObject({ day: 1, meal: "dinner" });
    /* Its users, cooked; and (De13, 59c Dc1) at most one later lunch or
     * dinner, inside the window, eats the chili itself — by score: with
     * users that feed three meals (59c review 2) it may be none. */
    const users = items.filter(
      (item) => item.from === chili.cook && item.cook !== undefined,
    );
    expect(users.map((item) => item.recipe).sort()).toEqual([
      "chili-mac",
      "chili-rice-bowls",
    ]);
    const again = items.filter(
      (item) => item.from === chili.cook && !item.cook,
    );
    expect(again.length).toBeLessThanOrEqual(1);
    for (const meal of again) {
      expect(meal).toMatchObject({ recipe: "chili" });
      expect(["lunch", "dinner"]).toContain(meal.meal);
      expect(meal.day as number).toBeGreaterThan(1);
      expect(meal.day as number).toBeLessThanOrEqual(5);
    }
    expect(
      items.some(
        (item) => item.recipe === "spiced-chicken" && item.from === chili.cook,
      ),
    ).toBe(false);
    expect(
      checkHeldDays({
        calls: callRecords(historyOf(records)),
        commits: 0,
        text: result.text,
        days: 7,
        component: 3,
        answerIncludes: ["chili"],
      }),
    ).toEqual({ matched: true, notes: [] });
    expect(result.text).toContain("uses Sun's Chili");
  });

  it("reads an untagged user from the component's search, and a named dish no course tag takes", async () => {
    await seedMeals();
    await createRecipe(ctx, {
      name: "Chili",
      tags: ["soup"],
      recipeYield: "6 servings",
      ingredients: ["700 g ground beef", "800 g tomato"],
    });
    /* No course tag: found only by the search over ingredients. */
    await createRecipe(ctx, {
      name: "Chili Nachos",
      recipeYield: "4 servings",
      ingredients: ["2 cups leftover chili", "200 g tortilla chips"],
    });
    /* No course tag, and named by the ask. */
    await createRecipe(ctx, {
      name: "Grandma's Meatloaf",
      recipeYield: "6 servings",
      ingredients: ["900 g ground beef", "100 g bread"],
    });
    const { chat } = standIn({
      ...DAYS_ANSWER,
      component: "chili",
      dishes: [
        { name: "Grandma's Meatloaf", day: "wednesday", meal: "dinner" },
      ],
    });
    const { result, records } = await run(
      "Make a big pot of chili on Sunday and use it in two dishes this week, and Grandma's Meatloaf on Wednesday.",
      "plan",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const [held] = heldCalls(records);
    const items = (
      held.input as { group: { items: Record<string, unknown>[] } }
    ).group.items;
    const chili = items.find((item) => item.recipe === "chili" && item.cook)!;
    expect(
      items.filter((item) => item.from === chili.cook && item.cook),
    ).toEqual([expect.objectContaining({ recipe: "chili-nachos" })]);
    /* Sunday is day 1: Wednesday is day 4. */
    const meatloaf = items.find((item) => item.recipe === "grandmas-meatloaf")!;
    expect(meatloaf).toMatchObject({ day: 4, meal: "dinner", portions: 1 });
    const outcome = result.outcome as PlanOutcome;
    expect(
      outcome.items.find((item) => item.slug === "grandmas-meatloaf")?.name,
    ).toBe("Grandma's Meatloaf");
    /* Counted: Wednesday's totals carry the meatloaf's beef. */
    expect(outcome.days!.days[3].totals.protein).toBeGreaterThan(30);
  });

  it("runs with the wishes it was given, read from no words (Dd4, extended to plan)", async () => {
    await seedMeals();
    const { chat } = standIn({
      ...DAYS_ANSWER,
      /* The words' own wishes: ignored when given chips. */
      wishes: ["at most 1,000 calories a day"],
    });
    const { result } = await run("plan 2 days of dinners", "plan", chat, {
      wishes: [
        {
          id: "w1",
          text: "at least 60 g protein",
          kind: "must",
          about: "nutrient",
          by: "you",
        },
        { id: "w2", text: "no snacks", kind: "must", about: "slot", by: "you" },
      ],
    });
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as PlanOutcome;
    expect(outcome.days!.wishes.map((wish) => wish.text)).toEqual([
      "at least 60 g protein",
      "no snacks",
    ]);
    expect(outcome.days!.targets).toEqual([
      expect.objectContaining({ nutrient: "protein", min: 60, per: "day" }),
    ]);
    expect(outcome.days!.slots).toEqual(["dinner"]);
    /* Every day's protein a person is said against the target. */
    for (const day of outcome.days!.days) {
      expect(typeof day.meets[outcome.days!.targets[0].id]).toBe("boolean");
    }
  });
});

describe("plan: 59c's whole days (Dc1–Dc6)", () => {
  it("reads a nutrient with a number as a must, and one without as nice to have (Dc6)", () => {
    expect(wordsKind("at least 120 g protein")).toBe("must");
    expect(wordsKind("about 2,000 calories a day")).toBe("must");
    expect(wordsKind("high protein")).toBe("nice");
    expect(wordsKind("low sodium")).toBe("nice");
    expect(wordsKind("vegetarian")).toBe("must");
    expect(wordsKind("no fish")).toBe("must");
    const read = readDaysWords(
      "plan my week: high protein, at most 2,300 mg sodium, vegetarian",
      THURSDAY,
    );
    expect(read.wishes.map((wish) => [wish.text, wish.kind])).toEqual([
      ["high protein", "nice"],
      ["at most 2,300 mg sodium", "must"],
      ["vegetarian", "must"],
    ]);
    expect(wishTargets(read.wishes)).toEqual([
      expect.objectContaining({ nutrient: "protein", kind: "nice" }),
      expect.not.objectContaining({ kind: "nice" }),
    ]);
  });

  it("lays the default calories on whole days only, as a nice chip marked default (Dc3)", () => {
    const week = readDaysWords("plan my week", THURSDAY);
    const withDefault = withCalorieDefault(week);
    expect(withDefault.wishes.at(-1)).toMatchObject({
      text: DEFAULT_KCAL_WISH,
      kind: "nice",
      by: "default",
      about: "nutrient",
    });
    expect(wishTargets(withDefault.wishes)).toEqual([
      expect.objectContaining({
        nutrient: "kcal",
        min: 1900,
        max: 2100,
        per: "day",
        kind: "nice",
      }),
    ]);
    /* Dinners alone are no whole day: (60a) they take the dinner share,
     * not the 2,000; a calorie target the ask names, or My days switching
     * it off, leaves it off. */
    const dinners = readDaysWords("Plan 4 days of dinners", THURSDAY);
    expect(wishTargets(withCalorieDefault(dinners).wishes)).toEqual([
      expect.objectContaining({ per: "meal", meal: "dinner", min: 600 }),
    ]);
    const said = readDaysWords(
      "plan my week, about 1,800 kcal a day",
      THURSDAY,
    );
    expect(withCalorieDefault(said)).toBe(said);
    expect(withCalorieDefault(week, { calorieDefault: false })).toBe(week);
    /* A per-meal limit is no daily target: the default still applies. */
    const perMeal = readDaysWords(
      "plan my week, under 700 calories per meal",
      THURSDAY,
    );
    expect(withCalorieDefault(perMeal).wishes.at(-1)?.by).toBe("default");
    /* 59c review 3: dinner and any other main meal — "I skip lunch" too. */
    expect(plansWholeDays(["lunch", "dinner"])).toBe(true);
    expect(plansWholeDays(["brunch", "dinner"])).toBe(true);
    expect(plansWholeDays(["breakfast", "dinner"])).toBe(true);
    expect(plansWholeDays(["breakfast", "dinner", "snack"])).toBe(true);
    expect(plansWholeDays(["dinner"])).toBe(false);
    expect(plansWholeDays(["dinner", "snack"])).toBe(false);
    expect(plansWholeDays(["breakfast", "lunch"])).toBe(false);
    const skipLunch = readDaysWords("plan my week, I skip lunch", THURSDAY);
    expect(skipLunch.slots).not.toContain("lunch");
    expect(withCalorieDefault(skipLunch).wishes.at(-1)?.by).toBe("default");
  });

  it("judges at most three nice diet wishes, and says the rest weren't weighed (59c review 7)", async () => {
    const texts = ["vegetarian", "no pork", "no fish", "no mushrooms"];
    const wishes = texts.map((text, i) =>
      makeWish(text, { id: `w${i + 1}`, kind: "nice", by: "ask" }),
    );
    const pool: PoolDish[] = ["a", "b"].map((slug) => ({
      slug,
      name: slug,
      roles: ["dinner"],
      per: { kcal: 600 },
      counted: true,
      coverage: 1,
      servings: 4,
    }));
    const criteria: string[] = [];
    const stand = {
      say: () => {},
      judge: async (criterion: string) => {
        criteria.push(criterion);
        return { verdicts: [] };
      },
    } as unknown as IntentRun;
    const out = await dietPool(stand, pool, wishes, 1, new Set());
    expect(NICE_DIETS_JUDGED_MAX).toBe(3);
    /* One role with dishes: one call a judged wish, the fourth none. */
    expect(criteria).toEqual(
      texts.slice(0, 3).map((text) => `A dish that is ${text}.`),
    );
    expect(out.map((dish) => dish.slug)).toEqual(["a", "b"]);
    expect(niceDiets(wishes).map((wish) => wish.text)).toEqual(
      texts.slice(0, 3),
    );
    const read = readDaysWords("plan my week", THURSDAY);
    const assumed = daysAssumed(
      { ...read, wishes },
      { days: [], cooks: [], shortfalls: [], score: 0 },
      pool,
      [],
    );
    expect(assumed).toContain(
      "A plan weighs at most 3 nice-to-have diet or ingredient wishes, so “no mushrooms” wasn't weighed at all: mark it Must to hold it.",
    );
  });

  it("lays My days' targets on as nice, or as musts when Settings says so (Dc6)", () => {
    const read = readDaysWords("plan my week", THURSDAY);
    expect(
      withMyDaysTargets(read, ["at least 120 g protein"]).wishes.at(-1),
    ).toMatchObject({ kind: "nice", by: "settings" });
    expect(
      withMyDaysTargets(read, ["at least 120 g protein"], {
        must: true,
      }).wishes.at(-1),
    ).toMatchObject({ kind: "must", by: "settings" });
    /* My days' calories stand in for the default. */
    const mine = withMyDaysTargets(read, ["about 1,800 calories a day"]);
    expect(withCalorieDefault(mine)).toBe(mine);
  });

  it("plans dinners that eat earlier dinners, with no lunch rows (case w6's shape)", async () => {
    await seedMeals();
    const { chat } = standIn(DAYS_ANSWER);
    const { result, records } = await run(
      "Plan 4 days of dinners, leftovers welcome",
      "plan",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const [held] = heldCalls(records);
    const items = (
      held.input as { group: { items: Record<string, unknown>[] } }
    ).group.items;
    expect(new Set(items.map((item) => item.meal))).toEqual(
      new Set(["dinner"]),
    );
    const eaten = items.filter((item) => item.from && !item.cook);
    expect(eaten.length).toBeGreaterThan(0);
    for (const item of eaten) {
      const cook = items.find((each) => each.cook === item.from)!;
      expect(cook.meal).toBe("dinner");
      expect(item.recipe).toBe(cook.recipe);
      expect(item.day as number).toBeGreaterThan(cook.day as number);
    }
    /* Dinners alone are not a whole day: no daily calorie default —
     * (60a) the dinner share in its place. */
    const outcome = result.outcome as PlanOutcome;
    expect(
      outcome.days!.wishes.filter((wish) => wish.by === "default"),
    ).toEqual([
      expect.objectContaining({ text: DEFAULT_MEAL_SHARES.dinner.words }),
    ]);
    expect(
      checkHeldDays({
        calls: callRecords(historyOf(records)),
        commits: 0,
        text: result.text,
        outcome: result.outcome,
        days: 4,
        slots: ["dinner"],
        noSlots: ["lunch", "breakfast", "snack"],
        fromItems: 1,
      }),
    ).toEqual({ matched: true, notes: [] });
    /* Said by the ask: no leftovers line in Assumed, and no daily default. */
    expect(result.text).not.toContain("Some meals are leftovers");
    expect(result.text).not.toContain("2,000 kcal a day a person");
  });

  it("says the default calories, aims for them and says a nice miss as unmet, not a shortfall (case w7's shape)", async () => {
    await seedMeals();
    const { chat } = standIn(DAYS_ANSWER);
    const { result, records } = await run("Plan my week", "plan", chat);
    expect(result.stopReason).toBe("done");
    const days = (result.outcome as PlanOutcome).days!;
    const wish = days.wishes.find((each) => each.by === "default")!;
    expect(wish).toMatchObject({ text: DEFAULT_KCAL_WISH, kind: "nice" });
    expect(days.targets).toEqual([
      expect.objectContaining({ id: wish.id, kind: "nice", nutrient: "kcal" }),
    ]);
    expect(result.text).toContain(
      "Nothing set a calorie target, so I aimed for about 2,000 kcal a day a person",
    );
    expect(result.text).toContain("Settings › My days");
    /* The seed's mains are light: the days fall short, said as a wish not
     * met — never a shortfall. */
    expect(days.shortfalls.some((line) => /calories/.test(line))).toBe(false);
    expect(days.unmet).toEqual([
      expect.stringMatching(
        /^“about 2,000 calories a day” \(nice to have\) isn't met on /,
      ),
    ]);
    const scored = (defaultKcal: boolean) =>
      checkHeldDays({
        calls: callRecords(historyOf(records)),
        commits: 0,
        text: result.text,
        outcome: result.outcome,
        days: 7,
        targets: true,
        defaultKcal,
      });
    /* Said, so the targets check passes; missed, so w7's doesn't. */
    expect(scored(false)).toEqual({ matched: true, notes: [] });
    expect(scored(true).matched).toBe(false);
    expect(scored(true).notes[0]).toMatch(/misses the default calories/);
    /* 59c review 4: an unmet line excuses a nice target's miss only, and
     * only when it names the target and the day; a must's never. */
    const scoredWith = (outcome: unknown) =>
      checkHeldDays({
        calls: callRecords(historyOf(records)),
        commits: 0,
        text: result.text,
        outcome,
        days: 7,
        targets: true,
      });
    const asMust = {
      ...result.outcome,
      days: {
        ...days,
        targets: days.targets.map((target) => ({ ...target, kind: undefined })),
      },
    };
    expect(scoredWith(asMust).notes).toContainEqual(
      expect.stringMatching(
        /^\w{3} misses “about 2,000 calories a day” and says nothing$/,
      ),
    );
    const vague = {
      ...result.outcome,
      days: {
        ...days,
        unmet: days.unmet!.map((line) =>
          line.replace("about 2,000 calories a day", "a goal"),
        ),
      },
    };
    expect(scoredWith(vague).notes).toContainEqual(
      expect.stringMatching(/\(nice\) and says nothing$/),
    );
  });

  it("weighs a nice diet: the judge's no is kept in the pool, costed and said (Dc5)", async () => {
    await seedMeals();
    /* Two servings: two dinners at most (59c review 2), so a third dinner
     * is another dish or a repeat. */
    await createRecipe(ctx, {
      name: "Potato Stew",
      tags: ["main"],
      recipeYield: "2 servings",
      ingredients: ["600 g potato", "400 g tomato"],
    });
    const judged: string[] = [];
    const base = standIn(DAYS_ANSWER).chat;
    const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
      if (request.schemaName !== "recipe_judge") return base(request);
      judged.push(request.user);
      const slugs = [...request.user.matchAll(/^## (\S+)$/gm)].map(
        (match) => match[1],
      );
      return {
        data: {
          verdicts: slugs.map((slug) => ({
            slug,
            why: "judged",
            verdict: slug === "potato-stew" ? "fit" : "no",
          })),
        },
        model: "qwen3.5:9b",
        durationMs: 3,
        promptTokens: 100,
        outputTokens: 20,
      };
    };
    const { result } = await run("plan 3 days of dinners", "plan", chat, {
      wishes: [
        {
          id: "w1",
          text: "vegetarian",
          kind: "nice",
          about: "diet",
          by: "you",
        },
      ],
    });
    expect(result.stopReason).toBe("done");
    expect(judged.length).toBeGreaterThan(0);
    const days = (result.outcome as PlanOutcome).days!;
    const dishes = days.days.flatMap((day) =>
      day.meals.flatMap((meal) => meal.dishes.map((dish) => dish.slug)),
    );
    /* The meatless one first, by cost; the rest are kept (nice), said. */
    expect(dishes).toContain("potato-stew");
    expect(dishes.some((slug) => slug !== "potato-stew")).toBe(true);
    expect(days.unmet).toEqual([
      expect.stringMatching(/^“vegetarian” \(nice to have\) isn't met by /),
    ]);
    expect(result.text).toContain("“vegetarian” (nice to have) isn't met by");
  });

  it("scores the default calories met, and a nice miss named by its day (w7's scorer)", () => {
    const outcome = (met: boolean) => ({
      days: {
        wishes: [
          { id: "w1", text: DEFAULT_KCAL_WISH, kind: "nice", by: "default" },
        ],
        targets: [
          {
            id: "w1",
            text: DEFAULT_KCAL_WISH,
            nutrient: "kcal",
            min: 1900,
            max: 2100,
            per: "day",
            kind: "nice",
          },
        ],
        days: [
          { weekday: "Mon", meets: { w1: true } },
          { weekday: "Tue", meets: { w1: met } },
        ],
        shortfalls: [],
        ...(met
          ? {}
          : {
              unmet: [
                "“about 2,000 calories a day” (nice to have) isn't met on Tue (1,700 kcal).",
              ],
            }),
      },
    });
    expect(defaultKcalNotes(outcome(true), "about 2,000 kcal")).toEqual([]);
    expect(defaultKcalNotes(outcome(false), "nothing")).toEqual([
      "Tue misses the default calories",
      "the answer doesn't say 2,000",
    ]);
    expect(defaultKcalNotes({ days: { wishes: [] } }, "")).toEqual([
      "no default calorie wish",
    ]);
  });
});

describe("plan: 60a's share and cap (Da1–Da5)", () => {
  it("aims a plan of one main meal at that meal's share, nice and marked default (Da1, Da2)", () => {
    const share = (ask: string) =>
      wishTargets(
        withCalorieDefault(readDaysWords(ask, THURSDAY)).wishes.filter(
          (wish) => wish.by === "default",
        ),
      );
    const dinners = withCalorieDefault(
      readDaysWords("Plan 5 days of dinners", THURSDAY),
    );
    expect(dinners.wishes.at(-1)).toMatchObject({
      text: "dinners with 600–800 calories",
      kind: "nice",
      by: "default",
      about: "nutrient",
    });
    expect(wishTargets(dinners.wishes)).toEqual([
      {
        id: dinners.wishes.at(-1)!.id,
        text: "dinners with 600–800 calories",
        nutrient: "kcal",
        min: 600,
        max: 800,
        per: "meal",
        meal: "dinner",
        kind: "nice",
        by: "default",
      },
    ]);
    /* Snacks aside, as 59c's rule has them. */
    expect(share("Plan 5 days of dinners and a snack every day")).toEqual([
      expect.objectContaining({ meal: "dinner", min: 600, max: 800 }),
    ]);
    /* Da2: a lunches-only plan its own share, and a breakfasts-only one. */
    expect(share("Plan 5 days of lunches")).toEqual([
      expect.objectContaining({ meal: "lunch", min: 400, max: 700 }),
    ]);
    expect(share("Plan 5 days of breakfasts")).toEqual([
      expect.objectContaining({ meal: "breakfast", min: 300, max: 500 }),
    ]);
    /* Brunch alone, or a whole day, takes no share. */
    expect(onlyMainMeal(["brunch"])).toBe("brunch");
    expect(DEFAULT_MEAL_SHARES.brunch).toBeUndefined();
    expect(onlyMainMeal(["supper", "snack"])).toBe("dinner");
    expect(onlyMainMeal(["lunch", "dinner"])).toBeUndefined();
    expect(onlyMainMeal(["pre-workout"])).toBeUndefined();
    expect(share("plan my week")).toEqual([
      expect.objectContaining({ per: "day", min: 1900 }),
    ]);
  });

  it("switches the share off as the 2,000 is, and lets a calorie target stand in (Da1)", () => {
    const dinners = readDaysWords("Plan 5 days of dinners", THURSDAY);
    /* My days' checkbox. */
    expect(withCalorieDefault(dinners, { calorieDefault: false })).toBe(
      dinners,
    );
    /* A calorie target of the ask's, a meal's or a day's. */
    for (const ask of [
      "Plan 5 days of dinners under 900 calories each",
      "Plan 5 days of dinners, about 700 calories a day",
    ]) {
      const read = readDaysWords(ask, THURSDAY);
      expect(
        wishTargets(read.wishes).some((target) => target.nutrient === "kcal"),
        ask,
      ).toBe(true);
      expect(withCalorieDefault(read), ask).toBe(read);
    }
    /* My days' calories for a meal stand in; (Da6) a day's do not. */
    const mine = withMyDaysTargets(dinners, ["dinners under 900 calories"]);
    expect(withCalorieDefault(mine)).toBe(mine);
    /* Another nutrient is no calorie target: the share still applies. */
    const protein = readDaysWords(
      "Plan 5 days of dinners with at least 40 g protein",
      THURSDAY,
    );
    expect(withCalorieDefault(protein).wishes.at(-1)?.by).toBe("default");
  });

  it("sets My days' daily calories aside on a one-meal plan, and aims at the share instead (Da6)", () => {
    const dinners = readDaysWords("Plan 5 days of dinners", THURSDAY);
    const mine = withMyDaysTargets(dinners, [
      "about 2,000 calories a day",
      "at least 120 g protein",
    ]);
    /* The protein stays; the day's calories are set aside, and said. */
    expect(mine.wishes.map((wish) => [wish.text, wish.by])).toEqual([
      ["at least 120 g protein", "settings"],
    ]);
    expect(mine.myDaysKcalAside).toEqual(["about 2,000 calories a day"]);
    const shared = withCalorieDefault(mine);
    expect(wishTargets(shared.wishes)).toEqual([
      expect.objectContaining({ nutrient: "protein", per: "day" }),
      expect.objectContaining({
        nutrient: "kcal",
        per: "meal",
        meal: "dinner",
        min: 600,
        max: 800,
        kind: "nice",
        by: "default",
      }),
    ]);
    const plan = { days: [], cooks: [], shortfalls: [], score: 0 };
    const assumed = daysAssumed(shared, plan, [], []);
    expect(assumed).toContain(
      "Your My days calories (“about 2,000 calories a day”) are for a whole day, and dinner is the only meal planned, so each dinner aims at 600–800 kcal a person instead — its share — as a nice-to-have: change it on its chip (or mark it Must), or take the chip off for no target.",
    );
    expect(assumed.join(" ")).not.toContain("Nothing set a calorie target");
    /* A must from My days is set aside the same way. */
    expect(
      withMyDaysTargets(dinners, ["about 1,800 calories a day"], {
        must: true,
      }).myDaysKcalAside,
    ).toEqual(["about 1,800 calories a day"]);
    /* Lunches alone and breakfasts alone too; brunch alone and a whole day
     * keep them. */
    for (const ask of ["Plan 5 days of lunches", "Plan 5 days of breakfasts"]) {
      expect(
        withMyDaysTargets(readDaysWords(ask, THURSDAY), [
          "about 2,000 calories a day",
        ]).myDaysKcalAside,
        ask,
      ).toEqual(["about 2,000 calories a day"]);
    }
    const week = withMyDaysTargets(readDaysWords("plan my week", THURSDAY), [
      "about 2,000 calories a day",
    ]);
    expect(week.myDaysKcalAside).toBeUndefined();
    expect(week.wishes.at(-1)).toMatchObject({
      text: "about 2,000 calories a day",
      by: "settings",
    });
    /* The ask's calories stand in for My days' as before: nothing aside. */
    const asked = withMyDaysTargets(
      readDaysWords("Plan 5 days of dinners under 900 calories each", THURSDAY),
      ["about 2,000 calories a day"],
    );
    expect(asked.myDaysKcalAside).toBeUndefined();
    /* The default switched off: no share, and Assumed says the day's
     * calories were left out. */
    const off = withCalorieDefault(mine, { calorieDefault: false });
    expect(off.wishes.some((wish) => wish.by === "default")).toBe(false);
    expect(daysAssumed(off, plan, [], [])).toContain(
      "Your My days calories (“about 2,000 calories a day”) are for a whole day, and dinner is the only meal planned, so this plan leaves them out.",
    );
  });

  it("says the share in Assumed with how to change it, and an over-cap ask held to 4", () => {
    const read = withCalorieDefault(
      readDaysWords("Plan 5 days of dinners", THURSDAY),
    );
    const plan = { days: [], cooks: [], shortfalls: [], score: 0 };
    const assumed = daysAssumed(read, plan, [], []);
    expect(assumed).toContain(
      "Nothing set a calorie target, and dinner is the only meal planned, so I aimed each dinner at 600–800 kcal a person — its share of a 2,000 kcal day — as a nice-to-have: change it on its chip (or mark it Must), take the chip off for no target, or set your own in Settings › My days, where the default can be switched off.",
    );
    expect(assumed.join(" ")).not.toContain("2,000 kcal a day a person");
    const six = readDaysWords("Plan my week, cook once, eat 6 times", THURSDAY);
    expect(six).toMatchObject({ mealsPerCook: 4, mealsPerCookSaid: 6 });
    expect(daysAssumed(six, plan, [], [])).toContain(
      "A plan has one cook feed at most 4 meals, so I held each to 4, not 6.",
    );
  });

  it("reads how many meals one cook feeds from the ask, as a chip that shapes the plan (Da4)", () => {
    const cases: [string, number][] = [
      ["Plan my week, cook once and eat three times", 3],
      ["Plan my week, cook once, eat twice", 2],
      ["Plan my week, leftovers for 3 days", 3],
      ["Plan my week, each cook should last 2 meals", 2],
      ["Plan my week, each cook should last 3 meals", 3],
      ["Plan my week, no more than 2 meals from one pot", 2],
      ["Plan my week with 4 meals per cook", 4],
    ];
    for (const [ask, meals] of cases) {
      const read = readDaysWords(ask, THURSDAY);
      expect(read, ask).toMatchObject({
        days: 7,
        mealsPerCook: meals,
        mealsPerCookSaid: meals,
        leftovers: true,
        leftoversSaid: true,
      });
      /* "3 meals" is no count of dinners: the day's meals stand. */
      expect(read.slots, ask).toEqual([
        "breakfast",
        "lunch",
        "dinner",
        "snack",
      ]);
      /* One chip says it, and reads back as the same cap. */
      const chips = read.wishes.filter((wish) => wish.about === "leftovers");
      expect(chips, ask).toHaveLength(1);
      expect(mealsPerCookIn(chips[0].text)?.meals, ask).toBe(meals);
      expect(chips[0].kind).toBe("must");
    }
    /* "Cook once and eat three times" made a "cook once" chip: one chip
     * that says the number stands in for it. */
    expect(
      readDaysWords(
        "Plan my week, cook once and eat three times",
        THURSDAY,
      ).wishes.map((wish) => wish.text),
    ).toEqual([mealsPerCookWords(3)]);
    /* A window is no cap; one meal a cook is none either. */
    const window = readDaysWords(
      "Plan my week, leftovers for up to 3 days",
      THURSDAY,
    );
    expect(window.leftoverDays).toBe(3);
    expect(window.mealsPerCook).toBeUndefined();
    expect(mealsPerCookIn("each cook should last 1 meal")).toBeUndefined();
    expect(mealsPerCookIn("leftovers for lunch")).toBeUndefined();
    /* 60a review: a pot or a batch beside "meals" is no cap, and no
     * leftovers chip — "one pot meals" is the kind of dish. */
    for (const text of [
      "one pot meals",
      "a batch of soup for weekday meals",
      "one cook per day, simple meals",
      "a cook book recipe for meals",
      "make them one pot meals",
    ]) {
      expect(mealsPerCookIn(text), text).toBeUndefined();
    }
    const onePot = readDaysWords("Plan 5 days of one pot meals", THURSDAY);
    expect(onePot.days).toBe(5);
    expect(onePot.mealsPerCook).toBeUndefined();
    expect(onePot.mealsPerCookSaid).toBeUndefined();
    expect(onePot.wishes.filter((wish) => wish.about === "leftovers")).toEqual(
      [],
    );
    /* Not a cook budget: "one cook" is no count of cooks. */
    expect(
      readDaysWords("Plan my week, one cook feeds up to 3 meals", THURSDAY)
        .cookBudget,
    ).toBeUndefined();
  });

  it("takes the cap from My days when the ask says none, and from the chips when given (Da3, Da4)", () => {
    const two = readDaysWords("plan my week", THURSDAY, undefined, {
      mealsPerCook: 2,
    });
    expect(two).toMatchObject({ mealsPerCook: 2, fromMyDays: ["cap"] });
    expect(two.mealsPerCookSaid).toBeUndefined();
    expect(two.wishes).toEqual([]);
    expect(
      daysAssumed(
        two,
        { days: [], cooks: [], shortfalls: [], score: 0 },
        [],
        [],
      ),
    ).toContain(
      "From your days (Settings › My days): one cook feeds up to 2 meals.",
    );
    /* My days' 3 is the planner's own: nothing to say. */
    const three = readDaysWords("plan my week", THURSDAY, undefined, {
      mealsPerCook: 3,
    });
    expect(three.fromMyDays).toBeUndefined();
    /* The ask's words win over My days. */
    expect(
      readDaysWords(
        "plan my week, cook once, eat 4 times",
        THURSDAY,
        undefined,
        {
          mealsPerCook: 2,
        },
      ).mealsPerCook,
    ).toBe(4);
    /* Given chips: the chip says it; taken off, My days' again. */
    const chip = makeWish(mealsPerCookWords(4), {
      id: "w1",
      kind: "must",
      by: "ask",
    });
    expect(chip.about).toBe("leftovers");
    expect(
      readDaysWords("plan my week, cook once, eat 4 times", THURSDAY, [chip], {
        mealsPerCook: 2,
      }).mealsPerCook,
    ).toBe(4);
    expect(
      readDaysWords("plan my week, cook once, eat 4 times", THURSDAY, [], {
        mealsPerCook: 2,
      }).mealsPerCook,
    ).toBe(2);
  });

  it("plans 4 days of dinners at the dinner share, and says it (case w8's shape)", async () => {
    await seedMeals();
    const { chat } = standIn(DAYS_ANSWER);
    const { result, records } = await run(
      "Plan 4 days of dinners",
      "plan",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const days = (result.outcome as PlanOutcome).days!;
    const wish = days.wishes.find((each) => each.by === "default")!;
    expect(wish).toMatchObject({
      text: "dinners with 600–800 calories",
      kind: "nice",
    });
    expect(days.targets).toEqual([
      expect.objectContaining({
        id: wish.id,
        per: "meal",
        meal: "dinner",
        kind: "nice",
      }),
    ]);
    expect(result.text).toContain("I aimed each dinner at 600–800 kcal");
    /* Nothing of the share is a shortfall; each dinner off it is said. */
    expect(days.shortfalls.join(" ")).not.toContain("600–800");
    const scored = checkHeldDays({
      calls: callRecords(historyOf(records)),
      commits: 0,
      text: result.text,
      outcome: result.outcome,
      days: 4,
      slots: ["dinner"],
      noSlots: ["lunch", "breakfast", "snack"],
      defaultShare: true,
    });
    expect(scored).toEqual({ matched: true, notes: [] });
  });

  it("holds the ask's cap on every lunch and dinner cook (case w9's shape)", async () => {
    await seedMeals();
    const { chat } = standIn(DAYS_ANSWER);
    const { result, records } = await run(
      "Plan my week, each cook should last 2 meals",
      "plan",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const days = (result.outcome as PlanOutcome).days!;
    expect(days.days).toHaveLength(7);
    expect(days.basis?.mealsPerCook).toBe(2);
    const chip = days.wishes.find((wish) => wish.about === "leftovers")!;
    expect(chip.text).toBe("each cook should last 2 meals");
    const [held] = heldCalls(records);
    const items = (
      held.input as { group: { items: Record<string, unknown>[] } }
    ).group.items;
    expect(mealsPerCookNotes(result.outcome, items, 2)).toEqual([]);
    expect(
      checkHeldDays({
        calls: callRecords(historyOf(records)),
        commits: 0,
        text: result.text,
        outcome: result.outcome,
        days: 7,
        slots: ["lunch", "dinner"],
        mealsPerCook: 2,
      }),
    ).toEqual({ matched: true, notes: [] });
  });

  it("scores the dinner share and the cap (w8's and w9's scorers)", () => {
    const outcome = (kcal: number, unmet?: string[]) => ({
      days: {
        slots: ["dinner"],
        wishes: [
          {
            id: "w1",
            text: "dinners with 600–800 calories",
            kind: "nice",
            by: "default",
          },
        ],
        targets: [
          {
            id: "w1",
            text: "dinners with 600–800 calories",
            nutrient: "kcal",
            min: 600,
            max: 800,
            per: "meal",
            meal: "dinner",
            kind: "nice",
          },
        ],
        days: [
          { weekday: "Mon", totals: { kcal: 700 }, meets: {} },
          { weekday: "Tue", totals: { kcal }, meets: {} },
        ],
        shortfalls: [],
        ...(unmet ? { unmet } : {}),
      },
    });
    const said = "aimed each dinner at 600–800 kcal";
    expect(defaultShareNotes(outcome(650), said)).toEqual([]);
    expect(
      defaultShareNotes(
        outcome(510, [
          "“dinners with 600–800 calories” (nice to have) isn't met at Tue dinner (510 kcal, 90 kcal under).",
        ]),
        said,
      ),
    ).toEqual([]);
    /* 60a review: an uncounted dinner, said as such, is said. */
    expect(
      defaultShareNotes(
        outcome(0, [
          "Tue: mystery stew isn't counted (under 60% of its ingredients weighed), so its meal's totals leave it out.",
        ]),
        said,
      ),
    ).toEqual([]);
    expect(defaultShareNotes(outcome(510), "nothing")).toEqual([
      "Tue's dinner (510 kcal) is outside 600–800 and says nothing",
      "the answer doesn't say 600–800",
    ]);
    expect(
      defaultShareNotes(
        { days: { ...outcome(650).days, slots: ["lunch", "dinner"] } },
        said,
      ),
    ).toEqual(["not a plan of dinners alone (lunch, dinner)"]);
    expect(
      defaultShareNotes({ days: { slots: ["dinner"], wishes: [] } }, said),
    ).toEqual(["no default dinner share"]);
    /* w9's: the cap held, and each lunch or dinner cook within it. */
    const items = [
      { recipe: "stew", day: 1, meal: "dinner", cook: "c1" },
      { recipe: "stew", day: 2, meal: "lunch", from: "c1" },
      { recipe: "stew", day: 3, meal: "lunch", from: "c1" },
      { recipe: "muffins", day: 1, meal: "breakfast", cook: "c2" },
      ...[2, 3, 4].map((day) => ({
        recipe: "muffins",
        day,
        meal: "breakfast",
        from: "c2",
      })),
    ];
    const held = (cap?: number) => ({
      days: { basis: cap === undefined ? {} : { mealsPerCook: cap } },
    });
    expect(mealsPerCookNotes(held(3), items, 3)).toEqual([]);
    expect(mealsPerCookNotes(held(2), items, 2)).toEqual([
      "stew feeds 3 meals (at most 2)",
    ]);
    expect(mealsPerCookNotes(held(), items, 3)).toEqual([
      "the plan holds no cap (asked 3)",
    ]);
  });
});

describe("a plan's page labels and scale (65c)", () => {
  const poolDish = (slug: string, extra: Partial<PoolDish>): PoolDish => ({
    slug,
    name: slug.replace(/-/g, " "),
    roles: ["dinner"],
    per: { kcal: 300 },
    counted: true,
    coverage: 1,
    servings: 4,
    ...extra,
  });

  it("says a page's servings and a page's label for the dishes the plan eats, and no other (f06, f07)", () => {
    const pool = [
      poolDish("dandelion-greens", {
        servings: 3,
        pageServings: { from: 1, page: 210 },
      }),
      poolDish("mujadara", { pageLabel: { weighed: 127, page: 386 } }),
      poolDish("orzo-and-beans", { pageLabel: { weighed: 92, page: 415 } }),
    ];
    const dish = (slug: string) => ({
      slug,
      name: slug.replace(/-/g, " "),
      portions: 2,
      cook: "c1",
      part: "main" as const,
    });
    const plan = {
      days: [
        {
          day: 1,
          date: "2026-12-14",
          weekday: "Mon",
          meals: [{ meal: "dinner", dishes: [dish("dandelion-greens")] }],
          totals: {},
          meets: {},
          uncounted: [],
        },
        {
          day: 2,
          date: "2026-12-15",
          weekday: "Tue",
          meals: [{ meal: "dinner", dishes: [dish("mujadara")] }],
          totals: {},
          meets: {},
          uncounted: [],
        },
      ],
      cooks: [],
      shortfalls: [],
      score: 0,
    };
    expect(pageNotes(plan, pool)).toEqual([
      "This recipe gives no servings count, so its servings come from the page's label, not a guess from its calories: dandelion greens makes 3, not 1 (its page says 210 kcal a serving).",
      "Counted by its page's label, since the ingredients weigh far lighter than the page says: mujadara (386 kcal a serving on its page; 127 kcal weighed).",
    ]);
    /* In the plan's Assumed, too. */
    const read = readDaysWords("plan dinners for next week for 2", THURSDAY);
    expect(daysAssumed(read, plan, pool, [])).toEqual(
      expect.arrayContaining(pageNotes(plan, pool)),
    );
    /* A plan that eats none of them says nothing. */
    expect(pageNotes({ ...plan, days: [] }, pool)).toEqual([]);
  });

  it("scores a cook's scale against a case's maxScale (z8)", () => {
    expect(scaleValue("4")).toBe(4);
    expect(scaleValue("1.5")).toBe(1.5);
    expect(scaleValue("1/2")).toBe(0.5);
    expect(scaleValue("")).toBeUndefined();
    expect(scaleValue(undefined)).toBeUndefined();
    const items = [
      { recipe: "sauteed-dandelion-greens-with-eggs", cook: "c7", scale: "4" },
      { recipe: "sauteed-dandelion-greens-with-eggs", from: "c7" },
      { recipe: "fish-and-chips", cook: "c3", scale: "1/8" },
      { recipe: "pork-shepherds-pie", cook: "c9", scale: "2" },
    ];
    expect(scaleNotes(items, 2)).toEqual([
      "sauteed-dandelion-greens-with-eggs is cooked at scale 4 (at most 2)",
    ]);
    expect(scaleNotes(items.slice(1), 2)).toEqual([]);
  });
});

describe("68s: a days plan's cook scale (daysGroupItems)", () => {
  const cook = (id: string, slug: string, portions: number) => ({
    id,
    slug,
    name: slug,
    day: 0,
    meal: "dinner",
    portions,
    meals: 1,
  });
  const pool = new Map<string, PoolDish>([
    [
      "egg-rolls",
      { slug: "egg-rolls", servings: 24, pieces: true } as PoolDish,
    ],
    ["lasagna", { slug: "lasagna", servings: 12 } as PoolDish],
  ]);
  const scales = (portions: number) =>
    daysGroupItems(
      {
        days: [],
        cooks: [
          cook("c1", "egg-rolls", portions),
          cook("c2", "lasagna", portions),
        ],
        shortfalls: [],
        score: 0,
      },
      pool,
    ).scales;

  it("never cuts counted pieces under one batch; a whole pan cuts", () => {
    const under = scales(4);
    expect(under.get("c1")).toBeUndefined();
    expect(under.get("c2")).toBe("1/3");
  });

  it("scales counted pieces up past their servings, as anything", () => {
    const over = scales(48);
    expect(over.get("c1")).toBe("2");
    expect(over.get("c2")).toBe("4");
  });
});

describe("plan: what was had lately (72a)", () => {
  /* Alike in calories, so only what was had tells them apart. */
  const seedAlike = async () => {
    for (const name of [
      "Beef Bowls",
      "Salmon Bake",
      "Lamb Stew",
      "Pork Chops",
      "Duck Rice",
      "Turkey Pie",
    ]) {
      await createRecipe(ctx, {
        name,
        tags: ["main"],
        recipeYield: "4 servings",
        ingredients: ["800 g ground beef", "300 g rice"],
      });
    }
  };

  it("leaves it out, says so in the answer, and never in the saved plan", async () => {
    await seedAlike();
    await addCooked(ctx, {
      recipe: "beef-bowls",
      date: new Date().toISOString().slice(0, 10),
      note: "Too salty",
    });
    const ask = "Plan 3 days of dinners, no leftovers";
    const start = readDaysWords(ask, new Date(), undefined, {}).start;
    await createGroup(ctx, {
      name: "Before",
      kind: "meal-plan",
      date: Date.parse(`${start}T00:00:00Z`) - 5 * 86_400_000,
      items: [{ recipe: "salmon-bake" }],
    });
    const { chat } = standIn(DAYS_ANSWER);
    const { result, records } = await run(ask, "plan", chat);
    const outcome = result.outcome as PlanOutcome;
    expect(outcome.items.map((item) => item.slug)).not.toContain("beef-bowls");
    expect(outcome.items.map((item) => item.slug)).not.toContain("salmon-bake");
    expect(result.text).toContain(
      "I left out what you made or planned in the last 3 weeks: Beef Bowls, Salmon Bake.",
    );
    const held = JSON.stringify(heldCalls(records).map((call) => call.input));
    expect(held).toContain("group");
    expect(held).not.toMatch(/salty|lately|left out|made or planned/i);
  });

  it("draws another week when the same ask is asked again", async () => {
    await seedAlike();
    const weeks = new Set<string>();
    for (let asked = 0; asked < 4; asked++) {
      const { chat } = standIn(DAYS_ANSWER);
      const { result } = await run("Plan 3 days of dinners", "plan", chat);
      weeks.add(
        (result.outcome as PlanOutcome).items
          .map((item) => item.slug)
          .sort()
          .join(),
      );
    }
    expect(weeks.size).toBeGreaterThan(1);
  });
});
