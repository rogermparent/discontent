// @vitest-environment node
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
import {
  checkBuilt,
  composeAsk,
  choicesFrom,
  specOf,
} from "../websites/recipe-website/editor/controller/agent/askComposer";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  guessAsk,
  type AgentIntentChoice,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import {
  readDaysWords,
  settleDaysRead,
} from "../websites/recipe-website/editor/controller/agent/intents/planDays";
import type { PlanOutcome } from "../websites/recipe-website/editor/controller/agent/intents/plan";
import { readPlanFollow } from "../websites/recipe-website/editor/controller/agent/intents/planFollowRead";
import { asksUseUp } from "../websites/recipe-website/editor/controller/agent/intents/useUpAsk";
import { runPickerJob } from "../websites/recipe-website/editor/controller/agent/pickerRun";
import {
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  patchInventory,
  readInventory,
} from "../websites/recipe-website/editor/controller/curation/inventory";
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
  foodUsers,
  readUseUp,
  shelfFoods,
  unusedWords,
  USE_UP_ON_HAND,
} from "../websites/recipe-website/common/util/planUseUp";
import {
  readBook,
  suggest,
} from "../websites/recipe-website/common/util/suggestPicker";

/*
 * R15: plans that use up what's on hand. The words are read in code, the
 * shelf as `/make` reads it, and the planner holds each food as one dish that
 * uses it; no model is asked anything it wasn't before.
 */

const MODEL_URL = "http://127.0.0.1:1";
const NOW = new Date(2026, 11, 3, 12);

describe("the words", () => {
  const read = (ask: string) => {
    const found = asksUseUp(ask);
    return (
      found && {
        ...(found.onHand ? { onHand: true } : {}),
        foods: found.foods,
        rest: found.rest,
      }
    );
  };

  it("takes the foods, and leaves the rest of the ask as it was", () => {
    expect(
      read(
        "plan dinners for next week for 2, use up the spinach, the yogurt and half a cabbage before they go off, and fish twice",
      ),
    ).toMatchObject({
      foods: ["spinach", "yogurt", "cabbage"],
      rest: expect.stringMatching(
        /^plan dinners for next week for 2 .*fish twice$/,
      ),
    });
    expect(
      read(
        "plan 4 dinners, use up the bag of carrots in the fridge and the ground beef this week for 4 people",
      ),
    ).toEqual({
      foods: ["carrots", "ground beef"],
      rest: "plan 4 dinners this week for 4 people",
    });
    expect(
      read("plan my week, finish off the cabbage and skip breakfast"),
    ).toMatchObject({
      foods: ["cabbage"],
      rest: "plan my week and skip breakfast",
    });
  });

  it("reads the shelf however it is said", () => {
    for (const words of [
      "that use up what's on hand",
      "using what I have",
      "from what we've got in the freezer",
      "around what’s in the fridge",
      "that use up my fridge",
      "with whatever I have left",
      "using the stuff in my pantry",
    ]) {
      expect(read(`plan 5 dinners ${words}`), words).toEqual({
        onHand: true,
        foods: [],
        rest: "plan 5 dinners",
      });
    }
  });

  it("is not a use-up ask when it isn't", () => {
    for (const ask of [
      "plan my week to use up the leftovers",
      "plan 3 dinners with chicken",
      "plan Christmas with what I have to bring",
      "make a big pot of chili and use it in three dishes",
    ]) {
      expect(read(ask), ask).toBeUndefined();
    }
  });

  it("is a plan when meals are planned round it, and the pantry's when not", () => {
    for (const ask of [
      "plan 5 dinners this week that use up what's on hand",
      "a week of dinners from what I have on hand",
      "plan a dinner that uses up the spinach",
    ]) {
      expect(guessAsk(ask)?.id, ask).toBe("plan");
    }
    expect(guessAsk("what can I make to use up the spinach")?.id).toBe(
      "pantry",
    );
    expect(guessAsk("I used up the spinach")?.id).toBe("pantry");
  });

  it("makes a chip each: a food a must, the shelf nice to have", () => {
    const days = readDaysWords(
      "Plan 5 dinners this week, use up the spinach and what's on hand",
      NOW,
    );
    expect(days).toMatchObject({ days: 5, slots: ["dinner"] });
    expect(days.wishes.map(({ text, kind }) => [text, kind])).toEqual([
      ["use up spinach", "must"],
      [USE_UP_ON_HAND, "nice"],
    ]);
    expect(readUseUp("use up spinach")).toEqual({ food: "spinach" });
    expect(readUseUp(USE_UP_ON_HAND)).toEqual({ onHand: true });
    expect(
      readDaysWords("plan a dinner that uses up the spinach", NOW).days,
    ).toBe(1);
    /* A model that hands the food back as a dish names nothing to find. */
    expect(
      settleDaysRead(days, {
        wishes: ["use up spinach"],
        dishes: [{ name: "spinach" }, { name: "Beef Bowls" }],
        component: "",
      }).dishes.map((dish) => dish.name),
    ).toEqual(["Beef Bowls"]);
  });
});

describe("the shelf", () => {
  it("plans round what goes off first, never a staple, a spice or a bottle", () => {
    expect(
      shelfFoods([
        "vodka",
        "black beans",
        "eggs",
        "spinach",
        "soy sauce",
        "cinnamon",
        "chicken thighs",
        "rice vinegar",
        "tomato paste",
        "frozen peas",
      ]).map((food) => food.name),
    ).toEqual(["spinach", "chicken thighs", "black beans", "frozen peas"]);
    expect(
      shelfFoods(["spinach", "kale"], ["kale"]).map((f) => f.name),
    ).toEqual(["spinach"]);
  });

  it("knows a recipe that uses a food, and one that only sounds like it", () => {
    const users = foodUsers(
      [
        {
          slug: "bake",
          name: "Bake",
          ingredients: ["2 lb chicken thighs", "3 cups baby spinach"],
        },
        {
          slug: "soup",
          name: "Soup",
          ingredients: ["4 cups chicken broth", "1/2 cup sour cream"],
        },
      ],
      ["chicken", "spinach", "sour cream"],
    );
    expect(users.get("bake")).toEqual(["chicken", "spinach"]);
    expect(users.get("soup")).toEqual(["sour cream"]);
  });
});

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
    records: transcriptRecords(text),
  };
}

const DAYS_ANSWER = { wishes: [], dishes: [], component: "" };

/** Dinners alike in calories, so only what they use tells them apart. */
async function seedAlike() {
  const extra: Record<string, string> = {
    "Beef Bowls": "300 g rice",
    "Lamb Stew": "300 g rice",
    "Pork Chops": "300 g rice",
    "Duck Rice": "300 g rice",
    "Turkey Pie": "300 g rice",
    "Meat Loaf": "300 g rice",
    "Green Lasagna": "300 g spinach",
    "Cabbage Rolls": "300 g cabbage",
    "Cabbage and Spinach Pie": "150 g cabbage",
  };
  for (const [name, line] of Object.entries(extra)) {
    await createRecipe(ctx, {
      name,
      tags: ["main"],
      recipeYield: "2 servings",
      ingredients: [
        "400 g ground beef",
        line,
        ...(name === "Cabbage and Spinach Pie" ? ["150 g spinach"] : []),
      ],
    });
  }
}

const outcomeOf = (result: AgentJobResult) => result.outcome as PlanOutcome;
const slugsOf = (result: AgentJobResult) =>
  outcomeOf(result).items.map((item) => item.slug);

describe("a plan round it, on a stand-in model", () => {
  it("cooks the dish that uses both foods, and says which dish uses what", async () => {
    await seedAlike();
    const { chat, calls } = standIn(DAYS_ANSWER);
    const { result } = await run(
      "Plan 2 dinners this week, no leftovers, use up the spinach, the cabbage and the dragon fruit",
      "auto",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const { useUp, shortfalls } = outcomeOf(result).days!;
    expect(useUp?.used.map((each) => each.food)).toEqual([
      "spinach",
      "cabbage",
    ]);
    expect(useUp?.unused).toEqual([{ food: "dragon fruit", none: true }]);
    expect(shortfalls).toContain(
      "Nothing in the plan uses up the dragon fruit.",
    );
    expect(result.text).toContain("**Uses up:**");
    expect(result.text).toMatch(/- spinach: \[.*(?:Lasagna|Pie)\]/);
    expect(result.text).toContain(
      "No recipe of yours that fits these meals uses dragon fruit.",
    );
    /* One read of the ask; nothing more is asked of a model. */
    expect(calls.map((call) => call.schemaName)).toEqual(["intent_plan_days"]);
  });

  it("weighs what is on hand, changes nothing there, and says what it left", async () => {
    await seedAlike();
    await patchInventory(ctx, {
      add: ["spinach", "cabbage", "vodka", "soy sauce", "yogurt"],
    });
    for (let asked = 0; asked < 3; asked += 1) {
      const { chat } = standIn(DAYS_ANSWER);
      const { result, records } = await run(
        "Plan 3 dinners this week, no leftovers, that use up what's on hand",
        "auto",
        chat,
      );
      const plan = outcomeOf(result);
      expect(plan.days?.useUp?.used.map((each) => each.food).sort()).toEqual([
        "cabbage",
        "spinach",
      ]);
      expect(plan.days?.assumed[0]).toMatch(
        /^Of 5 things on hand I planned around 3: cabbage, spinach, yogurt\./,
      );
      /* Weighed, so what nothing uses is no shortfall. */
      expect(plan.days?.shortfalls.join()).not.toContain("yogurt");
      expect(heldCalls(records).map((call) => call.tool)).toEqual([
        "group_create",
      ]);
    }
    expect((await readInventory(ctx)).items).toHaveLength(5);
  });

  it("plans as usual, and says so, with nothing on hand", async () => {
    await seedAlike();
    const { chat } = standIn(DAYS_ANSWER);
    const { result } = await run(
      "Plan 2 dinners this week using what I have",
      "auto",
      chat,
    );
    expect(slugsOf(result).length).toBeGreaterThan(0);
    expect(result.text).toContain(
      "Nothing is on hand yet, so I planned as usual",
    );
    expect(outcomeOf(result).days?.useUp).toBeUndefined();
  });

  it("takes one more food in a follow-up, and frees a dinner for it", async () => {
    await seedAlike();
    const first = standIn(DAYS_ANSWER);
    const one = await run(
      "Plan 3 dinners this week, no leftovers, use up the spinach",
      "auto",
      first.chat,
    );
    const follow = readPlanFollow(
      "use up the cabbage too",
      outcomeOf(one.result).days!,
    );
    expect(follow.wishes).toEqual(["use up cabbage"]);
    expect(follow.unread).toEqual([]);
    /* More of what is cooked is not a food to use up. */
    expect(
      readPlanFollow(
        "use up the pernil in two more lunches",
        outcomeOf(one.result).days!,
      ).wishes,
    ).toEqual([]);
    const { chat } = standIn(DAYS_ANSWER);
    const { result } = await run("use up the cabbage too", "auto", chat, {
      continues: one.job,
    });
    expect(outcomeOf(result).days?.wishes.map((wish) => wish.text)).toEqual(
      expect.arrayContaining(["use up spinach", "use up cabbage"]),
    );
    expect(
      outcomeOf(result)
        .days?.useUp?.used.map((each) => each.food)
        .sort(),
    ).toEqual(["cabbage", "spinach"]);
  });
});

it("tells a food no recipe uses from one this plan left", () => {
  expect(
    unusedWords({
      used: [],
      unused: [{ food: "leeks" }, { food: "quince", none: true }],
    }),
  ).toBe(
    "Not used: leeks. No recipe of yours that fits these meals uses quince.",
  );
});

describe("with no model", () => {
  it("picks dinners that use what no pick used yet", () => {
    const recipes = ["one", "two", "three", "four", "five", "six"].map(
      (slug) => ({
        slug,
        name: `Dish ${slug}`,
        tags: ["main"],
        ingredients: ["1 onion"],
      }),
    );
    const useUp = new Map([
      ["two", [{ name: "spinach", weight: 1 }]],
      ["four", [{ name: "spinach", weight: 1 }]],
      ["five", [{ name: "kale", weight: 1 }]],
    ]);
    for (let seed = 1; seed <= 12; seed += 1) {
      const { picks } = suggest(readBook(recipes, []), {
        what: "week",
        count: 2,
        kinds: [],
        weeknight: false,
        wishes: [],
        seed,
        useUp,
      });
      const used = new Set(
        picks.flatMap((pick) =>
          (useUp.get(pick.slug) ?? []).map((f) => f.name),
        ),
      );
      expect(used, `seed ${seed}`).toEqual(new Set(["spinach", "kale"]));
      expect(picks[0].why.join()).toMatch(/uses (?:spinach|kale)/);
    }
  });

  it("takes the choice from the panel to the run's answer", async () => {
    await seedAlike();
    await patchInventory(ctx, { add: ["spinach", "cabbage"] });
    const spec = specOf({
      ...choicesFrom(
        {
          what: "week",
          count: 3,
          people: 2,
          onHand: false,
          weeknight: false,
          wishes: [],
          kinds: [],
        },
        0,
      ),
      useUp: true,
    });
    expect(checkBuilt(spec)).toEqual(spec);
    expect(checkBuilt({ ...spec, useUp: "yes" })).toBeUndefined();
    const { prompt, intent } = composeAsk(spec);
    expect(prompt).toBe(
      "Plan 3 dinners this week for 2, use up what's on hand",
    );
    expect(guessAsk(prompt)?.id).toBe(intent);
    const agentSpec: AgentJobSpec = {
      kind: "agent",
      contentDirectory,
      prompt,
      hold: true,
      intent: "plan",
      picker: true,
      built: spec,
    };
    const outcome = await runJob(
      {
        kind: "agent",
        label: jobLabel(agentSpec),
        spec: agentSpec,
        tier: jobTier(agentSpec),
        resources: jobResources(agentSpec),
      },
      (job) => runPickerJob(agentSpec, { ctx, job, dir, seed: 4 }),
      { dir, mirror: null },
    );
    const { text } = outcome.result as AgentJobResult;
    expect(text).toContain("**Uses up:** cabbage, spinach.");
  });
});
