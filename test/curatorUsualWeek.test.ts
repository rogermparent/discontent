// @vitest-environment node
//
// "Your usual week" end to end: a plan run (`runAgentJob`, a stand-in model)
// and the no-model picker (`runPickerJob`) on a small book, the follow-up
// that keeps it, the saved setting beside My days, and case w10's scorer.

import { mkdtemp, readFile, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { startingSpec } from "../websites/recipe-website/editor/controller/agent/askComposer";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import type { PlanOutcome } from "../websites/recipe-website/editor/controller/agent/intents/plan";
import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import { readMyDays } from "../websites/recipe-website/editor/controller/agent/myDays";
import { runPickerJob } from "../websites/recipe-website/editor/controller/agent/pickerRun";
import {
  readTranscriptText,
  transcriptRecords,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import {
  readUsualWeek,
  usualFits,
  writeUsualWeek,
} from "../websites/recipe-website/editor/controller/agent/usualWeek";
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
import { usualWeekNotes } from "../websites/recipe-website/editor/scripts/agentMeasure";
import type { UsualWeek } from "../websites/recipe-website/common/util/usualWeek";

let dir: string;
let contentDirectory: string;
let settings: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "usual-week-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "usual-week-content-"));
  settings = await mkdtemp(join(tmpdir(), "usual-week-settings-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("SETTINGS_DIRECTORY", settings);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", "http://model.test:11434");
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeCachedEnvironments();
  for (const each of [dir, contentDirectory, settings]) {
    await rm(each, { recursive: true, force: true });
  }
});

const BOOK: [string, string[], string[], number?][] = [
  ["Beef Bowls", ["main", "beef"], ["500 g ground beef", "300 g rice"], 40],
  ["Roast Chicken", ["main", "chicken"], ["800 g chicken breast"], 90],
  ["Chicken Rice", ["main", "chicken"], ["600 g chicken breast"], 60],
  ["Tomato Pork", ["main", "pork"], ["500 g ground pork", "400 g tomato"], 70],
  ["Turkey Bake", ["main", "turkey"], ["600 g ground turkey"], 80],
  ["Salmon Dinner", ["main", "seafood"], ["600 g salmon"], 35],
  ["Street Tacos", ["main", "beef"], ["500 g ground beef"], 50],
  ["Cheese Pizza", ["pizza"], ["400 g flour", "200 g mozzarella"], 95],
];

async function seed() {
  for (const [name, tags, ingredients, totalTime] of BOOK) {
    await createRecipe(ctx, {
      name,
      tags,
      ingredients,
      recipeYield: "4 servings",
      totalTime,
    });
  }
}

const USUAL: UsualWeek = {
  tue: "tacos",
  wed: "pizza",
  thu: "leftovers",
  fri: "fish",
  sat: "eating out",
};

/** The model: nothing beyond the words; every dish passes a judge but `no`. */
const chat =
  (no: readonly string[] = [], judged: string[] = []) =>
  async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    const slugs = [...request.user.matchAll(/^## (\S+)$/gm)].map(
      (match) => match[1],
    );
    judged.push(...slugs);
    return {
      data:
        request.schemaName === "recipe_judge"
          ? {
              verdicts: slugs.map((slug) => ({
                slug,
                why: "read",
                verdict: no.includes(slug) ? "no" : "fit",
              })),
            }
          : { wishes: [], dishes: [], component: "" },
      model: "qwen3.5:9b",
      durationMs: 1,
      promptTokens: 1,
      outputTokens: 1,
    };
  };

async function ask(
  prompt: string,
  usualWeek: UsualWeek | undefined,
  extra: Partial<AgentJobSpec> = {},
  model = chat(),
) {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    intent: "plan",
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
        standIn: {
          preferredSites: [],
          chat: model,
          ...(usualWeek ? { usualWeek } : {}),
        },
      }),
    { dir, mirror: null },
  );
  const result = outcome.result as AgentJobResult;
  /* A follow-up's transcript opens with the run before it. */
  const held = heldCalls(
    transcriptRecords((await readTranscriptText(dir, outcome.job)) ?? ""),
  ).at(-1);
  const group = (held?.input as { group?: Record<string, unknown> })?.group;
  return {
    job: outcome.job,
    result,
    plan: result.outcome as PlanOutcome,
    group,
    items: (group?.items ?? []) as Record<string, unknown>[],
  };
}

/** A saved plan is published with its date: it must never say who is out. */
const saysOut = (group: Record<string, unknown> | undefined) => {
  expect(group).toBeDefined();
  return (
    "description" in group! ||
    /eating|\bout\b|usual/i.test(JSON.stringify(group))
  );
};

const on = (items: Record<string, unknown>[], day: number) =>
  items.filter((item) => item.day === day && item.meal === "dinner");

describe("a plan run on your usual week", () => {
  it("plans each weekday's dinner by its line, and says so", async () => {
    await seed();
    /* A week starts on its Monday. */
    const { result, plan, group, items } = await ask(
      "Plan my week: just dinners, for 2",
      USUAL,
    );
    expect(result.stopReason).toBe("done");
    expect(on(items, 2)[0].recipe).toBe("street-tacos");
    expect(on(items, 3)[0].recipe).toBe("cheese-pizza");
    expect(on(items, 4)[0]).toHaveProperty("from");
    expect(on(items, 5)[0].recipe).toBe("salmon-dinner");
    expect(on(items, 6)).toEqual([]);
    expect(on(items, 7)).not.toEqual([]);
    expect(plan.days!.days).toHaveLength(7);
    expect(plan.days!.days[5]).toMatchObject({
      weekday: "Sat",
      out: ["dinner"],
    });
    expect(saysOut(group)).toBe(false);
    expect(result.text).toContain("**Your usual week:**");
    expect(result.text).toContain("- Tue, tacos: Street Tacos.");
    expect(result.text).toContain("- Sat, eating out: nothing to cook.");
    expect(result.text).toContain("- Dinner: eating out");
    expect(result.text).toContain("Say “ignore my usual week”");
    /* Case w10's scorer passes it, and catches a dinner on the night out. */
    expect(usualWeekNotes(plan, items, USUAL)).toEqual([]);
    expect(
      usualWeekNotes(plan, [...items, { day: 6, meal: "dinner" }], USUAL),
    ).toEqual(["sat is out, but has a dinner"]);
    expect(usualWeekNotes(plan, items, { mon: "soup" })).toHaveLength(1);
  });

  it("plans as before with none saved, and when the ask says to ignore it", async () => {
    await seed();
    for (const [words, week] of [
      ["Plan my week: just dinners, for 2", undefined],
      ["Plan my week: just dinners, for 2, ignore my usual week", USUAL],
    ] as const) {
      const { result, plan, items } = await ask(words, week);
      expect(plan.days!.usual).toBeUndefined();
      expect(on(items, 6)).not.toEqual([]);
      expect(result.text).not.toContain("usual week:");
    }
  });

  it("holds a diet over a night, and says the night wasn't met", async () => {
    await seed();
    const judged: string[] = [];
    const { plan, items } = await ask(
      "Plan my week: just dinners, dairy-free",
      USUAL,
      {},
      chat(["cheese-pizza"], judged),
    );
    expect(judged).toContain("cheese-pizza");
    expect(items.some((item) => item.recipe === "cheese-pizza")).toBe(false);
    expect(
      plan.days!.usual!.find((night) => night.weekday === "Wed"),
    ).toMatchObject({ how: "short" });
    expect(
      plan.days!.usual!.find((night) => night.weekday === "Tue"),
    ).toMatchObject({ how: "met", dish: "Street Tacos" });
  });

  it("keeps the week through a follow-up", async () => {
    await seed();
    const first = await ask("Plan my week: just dinners, for 2", USUAL);
    const { result, plan, group, items } = await ask(
      "swap Monday's dinner",
      USUAL,
      {
        continues: first.job,
        intent: "auto",
      },
    );
    expect(result.stopReason).toBe("done");
    expect(items.filter((item) => item.recipe === "cheese-pizza")).toHaveLength(
      1,
    );
    expect(on(items, 1)[0].recipe).not.toBe(on(first.items, 1)[0].recipe);
    expect(on(items, 6)).toEqual([]);
    expect(on(items, 2)[0].recipe).toBe("street-tacos");
    expect(saysOut(group)).toBe(false);
    expect(plan.days!.usual!.map((night) => night.how)).toEqual([
      "met",
      "met",
      "met",
      "met",
      "out",
    ]);
    /* A swap of a usual night with nothing else to fit it says so. */
    const swapped = await ask("swap Tuesday's dinner", USUAL, {
      continues: first.job,
      intent: "auto",
    });
    expect(on(swapped.items, 2)[0].recipe).not.toBe("street-tacos");
    expect(swapped.plan.days!.usual![0]).toMatchObject({
      weekday: "Tue",
      how: "short",
    });
  });
});

describe("the picker, with no model, on your usual week", () => {
  async function pick(count: number, usualWeek: UsualWeek, seedNumber = 3) {
    const spec: AgentJobSpec = {
      kind: "agent",
      contentDirectory,
      prompt: "x",
      hold: true,
      picker: true,
      built: { ...startingSpec(2), count, people: 2 },
    };
    const outcome = await runJob(
      {
        kind: "agent",
        label: "pick",
        spec,
        tier: jobTier(spec),
        resources: jobResources(spec),
      },
      (job) =>
        runPickerJob(spec, { ctx, job, dir, seed: seedNumber, usualWeek }),
      { dir, mirror: null },
    );
    const [held] = heldCalls(
      transcriptRecords((await readTranscriptText(dir, outcome.job)) ?? ""),
    );
    const result = outcome.result as AgentJobResult;
    const group = (held?.input as { group?: Record<string, unknown> })?.group;
    const items = (group?.items ?? []) as Record<string, unknown>[];
    return {
      result,
      group,
      items,
      by: Object.fromEntries(
        items.map((item) => [String(item.label).slice(0, 3), item]),
      ),
    };
  }

  it("labels each dinner by its weekday, on its line", async () => {
    await seed();
    for (const seedNumber of [1, 2, 3, 4]) {
      const { result, group, by, items } = await pick(7, USUAL, seedNumber);
      expect(result.stopReason).toBe("done");
      /* Seven nights: one out, one of leftovers — unless Thursday is
       * tomorrow, with nothing before it to eat again. */
      expect(by.Tue.recipe).toBe("street-tacos");
      expect(by.Wed.recipe).toBe("cheese-pizza");
      expect(by.Fri.recipe).toBe("salmon-dinner");
      expect(by.Sat).toBeUndefined();
      const again = by.Thu === undefined;
      expect(items).toHaveLength(again ? 5 : 6);
      expect(items.filter((item) => item.note === "4 servings")).toHaveLength(
        again ? 1 : 0,
      );
      expect(saysOut(group)).toBe(false);
      expect(result.text).toContain("- Fri, fish: Salmon Dinner.");
    }
  });

  it("picks as before with none saved, and says when every night is out", async () => {
    await seed();
    const plain = await pick(3, {});
    expect(plain.items.map((item) => item.label)).toEqual([
      "Dinner 1",
      "Dinner 2",
      "Dinner 3",
    ]);
    expect(plain.result.text).not.toContain("usual week");
    const out = await pick(
      2,
      Object.fromEntries(
        ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((day) => [
          day,
          "eating out",
        ]),
      ),
    );
    expect(out.items).toEqual([]);
    expect(out.result.text).toContain("nothing to cook");
  });
});

describe("the saved week", () => {
  it("is checked, kept beside My days, and forgotten when blank", async () => {
    expect(await readUsualWeek()).toEqual({});
    await writeUsualWeek({ fri: " Fish ", mon: "" });
    expect(await readUsualWeek()).toEqual({ fri: "Fish" });
    await expect(writeUsualWeek({ fri: "something" })).rejects.toThrow(
      /Friday/,
    );
    const file = join(settings, "settings.json");
    const saved = JSON.parse(await readFile(file, "utf8"));
    expect(saved).toEqual({ usualWeek: { fri: "Fish" } });
    /* Not a field of My days: an editor from before it still reads those. */
    expect((await readMyDays()).saved).toBe(false);
    await writeFile(file, JSON.stringify({ usualWeek: { fri: 5 } }));
    expect(await readUsualWeek()).toEqual({});
    await writeUsualWeek({});
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({});
  });

  it("counts the recipes each dish night fits", async () => {
    await seed();
    expect(await usualFits(ctx, { ...USUAL, mon: "sushi" })).toEqual({
      mon: 0,
      tue: 1,
      wed: 1,
      fri: 1,
    });
  });
});
