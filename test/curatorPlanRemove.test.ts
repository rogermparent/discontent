// @vitest-environment node
//
// 55c: "take the pernil off my Christmas plan" — the plan intent's remove
// path. The ask is read in code, the plan and the dish are found in code,
// and exactly one `group_remove_item` is held; when either can't be found,
// or the dish could be more than one, nothing is held and the answer says
// what was found. A removal ask never makes a plan, and a plan ask still
// does. End to end through `runAgentJob` on a stand-in model (never a real
// one, D3); case q's scorer is checked on the same transcripts.

import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  runAgentJob,
  INTENT_PLAN_TOOLS,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  guessIntent,
  type AgentIntentChoice,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import type { ChangesOutcome } from "../websites/recipe-website/editor/controller/agent/intents/lists";
import {
  REMOVAL_UNCLEAR,
  dishOnPlan,
  looksLikeRemoval,
  plansNamed,
  removalAsk,
} from "../websites/recipe-website/editor/controller/agent/intents/planRemove";
import { AGENT_LOOP_HELD_BACK } from "../websites/recipe-website/editor/controller/agent/tools/names";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import { planProgress } from "../websites/recipe-website/editor/controller/agent/planSteps";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import { createTerm } from "../websites/recipe-website/editor/controller/curation/terms";
import {
  createGroup,
  getGroup,
  listGroups,
} from "../websites/recipe-website/editor/controller/curation/groups";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { readJobLog } from "../websites/recipe-website/editor/controller/jobs/store";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import type {
  ChatJsonRequest,
  ChatJsonResult,
} from "../websites/recipe-website/editor/controller/llm/client";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";
import {
  callRecords,
  checkHeldChange,
  parseCases,
} from "../websites/recipe-website/editor/scripts/agentMeasure";
import caseFile from "../websites/recipe-website/editor/scripts/curator-cases.json";

const MODEL_URL = "http://model.test:11434";

/* ------------------------------------------------------------------ */
/* The ask, read in code                                               */
/* ------------------------------------------------------------------ */

describe("a removal ask, read in code", () => {
  it("reads the dish and the plan from a whole-ask removal", () => {
    const cases: [string, { dish: string; plan: string; rest?: string }][] = [
      [
        "take the pernil off my Christmas plan",
        { dish: "pernil", plan: "my christmas plan" },
      ],
      [
        "Take the pernil off of the Christmas plan, please.",
        { dish: "pernil", plan: "the christmas plan" },
      ],
      [
        "please remove the pernil from this week's plan",
        { dish: "pernil", plan: "this week's plan" },
      ],
      [
        "drop the gingerbread cookies from the meal plan for Christmas",
        { dish: "gingerbread cookies", plan: "the meal plan for christmas" },
      ],
      [
        "Can you take the pernil out of my Christmas menu?",
        { dish: "pernil", plan: "my christmas menu" },
      ],
      [
        "remove the pernil from the Christmas plan and add the ham",
        { dish: "pernil", plan: "the christmas plan", rest: "and add the ham" },
      ],
      /* Review 1: phrasings that fell through to a new plan. */
      [
        "take off the pernil from my Christmas plan",
        { dish: "pernil", plan: "my christmas plan" },
      ],
      [
        "remove the pernil on my Christmas plan",
        { dish: "pernil", plan: "my christmas plan" },
      ],
      [
        "get rid of the pernil on my Christmas plan",
        { dish: "pernil", plan: "my christmas plan" },
      ],
      [
        "I don't want the pernil on my Christmas plan",
        { dish: "pernil", plan: "my christmas plan" },
      ],
      /* Review 2: any clause after the plan is the rest. */
      [
        "take the turkey out of the Thanksgiving menu and give me a plan for 8",
        {
          dish: "turkey",
          plan: "the thanksgiving menu",
          rest: "and give me a plan for 8",
        },
      ],
      [
        "remove the pernil from the Christmas plan and then remove the ham",
        {
          dish: "pernil",
          plan: "the christmas plan",
          rest: "and then remove the ham",
        },
      ],
      /* An "and" before the plan's word is its own name. */
      [
        "drop the pernil from my soup and salad plan",
        { dish: "pernil", plan: "my soup and salad plan" },
      ],
      /* "From" before "in": "the chicken in mushroom sauce" is the dish. */
      [
        "remove the chicken in mushroom sauce from my plan",
        { dish: "chicken in mushroom sauce", plan: "my plan" },
      ],
    ];
    for (const [ask, read] of cases) {
      expect(removalAsk(ask), ask).toEqual(read);
    }
  });

  it("reads no plan ask as a removal (conservative)", () => {
    for (const ask of [
      "plan Christmas with the pernil",
      "Plan Christmas from its menu as a meal plan tagged christmas; we're making the pernil for 6, plus a breakfast and a dessert",
      "plan Christmas without the pernil",
      "take dishes from the Thanksgiving menu and make a plan",
      "make a plan from the Thanksgiving menu",
      "what should we make for Christmas Eve?",
      "plan dinners for next week, but take it easy on the pork",
      "take the pernil",
    ]) {
      expect(removalAsk(ask), ask).toBeUndefined();
    }
  });

  it("knows a removal it can't read, and never a plan ask, as one (review 1's backstop)", () => {
    for (const ask of [
      "I really don't want the pernil anywhere near my Christmas plan",
      "the pernil has to come off, remove it from the plan",
      "Christmas plan: take that pernil thing off",
    ]) {
      expect(removalAsk(ask), ask).toBeUndefined();
      expect(looksLikeRemoval(ask), ask).toBe(true);
    }
    for (const ask of [
      "plan Christmas with the pernil",
      "Plan Christmas from its menu as a meal plan tagged christmas; we're making the pernil for 6, plus a breakfast and a dessert",
      "Plan Thanksgiving from its menu as a meal plan tagged thanksgiving; we bring 2 servings of the cranberry curd tart plus a simple side",
      "plan Christmas without the pernil",
      "take dishes from the Thanksgiving menu and make a plan",
      "plan dinners for next week, but take it easy on the pork",
      "plan a take-out night menu",
      "plan a menu for a drop-in party",
    ]) {
      expect(looksLikeRemoval(ask), ask).toBe(false);
    }
  });

  it("is a plan's ask by the rules (54c), so the plan intent reads it", () => {
    for (const ask of [
      "take the pernil off my Christmas plan",
      "remove the pernil from this week's plan",
      "drop the gingerbread cookies from the Christmas menu",
    ]) {
      expect(guessIntent(ask)?.id, ask).toBe("plan");
    }
  });

  it("gives the plan intent group_get and group_remove_item, never a held-back tool", () => {
    expect(INTENT_PLAN_TOOLS).toContain("group_get");
    expect(INTENT_PLAN_TOOLS).toContain("group_remove_item");
    for (const name of AGENT_LOOP_HELD_BACK) {
      expect(INTENT_PLAN_TOOLS as readonly string[]).not.toContain(name);
    }
  });

  it("finds the dish among a plan's rows: by slug, by name, or says it's ambiguous", () => {
    const rows = [
      { slug: "pernil", name: "Pernil (Puerto Rican Roast Pork)", sub: false },
      { slug: "gingerbread-cookies", name: "Gingerbread Cookies", sub: false },
      { slug: "sugar-cookies", name: "Sugar Cookies", sub: false },
    ];
    expect(dishOnPlan("pernil", rows)).toEqual({ row: rows[0] });
    expect(dishOnPlan("puerto rican roast pork", rows)).toEqual({
      row: rows[0],
    });
    expect(dishOnPlan("gingerbread cookie", rows)).toEqual({ row: rows[1] });
    expect(dishOnPlan("cookies", rows)).toMatchObject({
      ambiguous: expect.arrayContaining([rows[1], rows[2]]),
    });
    expect(dishOnPlan("ham", rows)).toBeUndefined();
    /* Review 4: a recipe and a nested plan of one slug. */
    const both = [
      { slug: "cookies", name: "Cookies", sub: false },
      { slug: "cookies", name: "Cookie Plate", sub: true },
    ];
    expect(dishOnPlan("cookies", both)).toEqual({ ambiguous: both });
  });

  it("names a plan by its name, its words, or a holiday's alias", () => {
    const groups = [
      {
        type: "group" as const,
        slug: "christmas-baking",
        name: "Christmas Baking",
        names: ["Christmas Baking", "christmas-baking"],
        tags: ["christmas"],
      },
      {
        type: "group" as const,
        slug: "holiday-dinner",
        name: "Holiday Dinner",
        names: ["Holiday Dinner", "holiday-dinner"],
        tags: ["christmas"],
      },
      {
        type: "group" as const,
        slug: "thanksgiving",
        name: "Thanksgiving",
        names: ["Thanksgiving", "thanksgiving"],
      },
    ];
    const bank = { recipes: [], terms: [], groups };
    const holidays = [
      { slug: "christmas", label: "Christmas", aliases: ["xmas"] },
      { slug: "thanksgiving", label: "Thanksgiving" },
    ];
    const slugs = (name: string) =>
      plansNamed(name, bank, holidays).map((plan) => plan.slug);
    expect(slugs("thanksgiving")).toEqual(["thanksgiving"]);
    expect(slugs("christmas")).toEqual(["christmas-baking", "holiday-dinner"]);
    expect(slugs("xmas")).toEqual(["christmas-baking", "holiday-dinner"]);
    expect(slugs("christmas baking")).toEqual(["christmas-baking"]);
    expect(slugs("easter")).toEqual([]);
    /* How each was found, for the answer's first sentence (review 3). */
    expect(
      plansNamed("christmas", bank, holidays).map((plan) => [
        plan.slug,
        plan.how,
        plan.holiday,
      ]),
    ).toEqual([
      ["christmas-baking", "words", undefined],
      ["holiday-dinner", "holiday", "Christmas"],
    ]);
    expect(slugs("christmas dinner")).toEqual([
      "christmas-baking",
      "holiday-dinner",
    ]);
    /* Review 2: words beyond the holiday's and a plan's are no holiday plan. */
    expect(slugs("thanksgiving menu and give me a plan for 8")).toEqual([]);
    expect(slugs("christmas cookie swap")).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* End to end                                                          */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "plan-remove-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "plan-remove-content-"));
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

/** The stand-in's answers by schema name; a missing one is a failed call. */
function standInChat(answers: Record<string, unknown>) {
  const calls: ChatJsonRequest[] = [];
  const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    calls.push(request);
    if (!(request.schemaName! in answers)) {
      throw new Error(`no stand-in answer for ${request.schemaName}`);
    }
    return {
      data: answers[request.schemaName!],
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
  intent: AgentIntentChoice = "auto",
  answers: Record<string, unknown> = {},
): Promise<{
  result: AgentJobResult;
  records: TranscriptRecord[];
  calls: ChatJsonRequest[];
  job: string;
}> {
  const { chat, calls } = standInChat(answers);
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    intent,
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
        standIn: { chat, preferredSites: [] },
      }),
    { dir, mirror: null },
  );
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  return {
    result: outcome.result as AgentJobResult,
    records: transcriptRecords(text),
    calls,
    job: outcome.job,
  };
}

/** The held calls, as the review reads them: tool and input. */
const held = (records: TranscriptRecord[]) =>
  heldCalls(records).map(({ tool, input }) => ({ tool, input }));

const changesOf = (result: AgentJobResult) =>
  result.outcome as ChangesOutcome | undefined;

/** The scorer's view of a run, as `agent-measure.ts` scores a case. */
const score = (
  records: TranscriptRecord[],
  result: AgentJobResult,
  facts: Omit<
    Parameters<typeof checkHeldChange>[0],
    "calls" | "text" | "commits"
  >,
) =>
  checkHeldChange({
    calls: callRecords(historyOf(records)),
    text: result.text,
    commits: 0,
    ...facts,
  });

/** Case q's and q2's facts, as the case file has them. */
const caseFacts = (id: string) => {
  const entry = parseCases(caseFile).find((each) => each.id === id);
  if (entry?.kind !== "change") throw new Error(`no change case ${id}`);
  const { tool, input, none, forbid, answerIncludes } = entry;
  return {
    tool,
    ...(input ? { input } : {}),
    ...(none ? { none } : {}),
    ...(forbid ? { forbid } : {}),
    ...(answerIncludes ? { answerIncludes } : {}),
  };
};

const COOKIES = [
  "My Favorite Spritz Cookies",
  "Gingerbread Cookies",
  "Double Chocolate Crinkle Cookies",
];

async function seed() {
  for (const name of [
    "Pernil (Puerto Rican Roast Pork)",
    ...COOKIES,
    "Sugar Cookies",
    "Roast Turkey",
  ]) {
    await createRecipe(ctx, {
      name,
      ...(name.startsWith("Pernil") ? { slug: "pernil" } : {}),
      ingredients: ["1 cup something"],
    });
  }
  await createGroup(ctx, {
    name: "Thanksgiving",
    kind: "meal-plan",
    items: ["roast-turkey"],
    tags: ["thanksgiving"],
    date: 1_000,
  });
}

/** Christmas Baking, the real repo's shape: cookies, no pernil. */
async function christmasBaking() {
  await createGroup(ctx, {
    name: "Christmas Baking",
    kind: "meal-plan",
    items: [
      "my-favorite-spritz-cookies",
      "gingerbread-cookies",
      "double-chocolate-crinkle-cookies",
    ],
    tags: ["christmas"],
    date: 2_000,
  });
}

const groupCount = async () => (await listGroups(ctx, { limit: 100 })).total;

describe("the plan intent takes a dish off a named plan (55c)", () => {
  it("holds one group_remove_item for the pernil on the Christmas plan", async () => {
    await seed();
    await createGroup(ctx, {
      name: "Christmas Dinner",
      kind: "meal-plan",
      items: ["pernil", "gingerbread-cookies"],
      tags: ["christmas"],
      date: 3_000,
    });
    const before = await groupCount();
    const { result, records, calls, job } = await run(
      "take the pernil off my Christmas plan",
    );
    expect(result.intent).toMatchObject({ id: "plan", by: "rules" });
    /* Read in code: no model call at all. */
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([
      {
        tool: "group_remove_item",
        input: { group: "christmas-dinner", recipe: "pernil" },
      },
    ]);
    const outcome = changesOf(result)!;
    expect(outcome).toMatchObject({
      kind: "plan",
      target: { type: "group", slug: "christmas-dinner" },
      changes: [
        {
          tool: "group_remove_item",
          words:
            "Take Pernil (Puerto Rican Roast Pork) off the plan “Christmas Dinner”",
          items: ["Pernil (Puerto Rican Roast Pork)"],
          href: "/group/christmas-dinner",
          proposed: true,
        },
      ],
    });
    expect(outcome.changes[0].call).toBe(heldCalls(records)[0].id);
    expect(result.text).toContain("Held for your OK:");
    /* Review 3: found by its name's words, so named first. */
    expect(result.text.split("\n")[0]).toBe(
      "I took “christmas” to be the plan [Christmas Dinner](/group/christmas-dinner).",
    );
    /* Held: nothing written, and no plan made. */
    expect(
      (await getGroup(ctx, "christmas-dinner")).items.map(
        (item) => item.recipe,
      ),
    ).toEqual(["pernil", "gingerbread-cookies"]);
    expect(await groupCount()).toBe(before);
    /* The scorer's change kind passes it, as q2's shape. */
    expect(
      score(records, result, {
        tool: "group_remove_item",
        input: { group: "christmas-dinner", recipe: "pernil" },
        forbid: ["group_create", "group_set_items", "group_add_item"],
      }),
    ).toMatchObject({ matched: true });
    /* /curator's live steps: the remove path's two show, done. */
    const { lines } = await readJobLog(dir, job);
    const steps = planProgress("plan", lines, { ended: true, done: true });
    expect(
      steps
        .filter((step) => step.key === "named" || step.key === "remove")
        .map((step) => [step.key, step.state]),
    ).toEqual([
      ["named", "done"],
      ["remove", "done"],
    ]);
  });

  it("takes the dish off the one Christmas plan that has it", async () => {
    await seed();
    await christmasBaking();
    await createGroup(ctx, {
      name: "Christmas Dinner",
      kind: "meal-plan",
      items: ["pernil"],
      tags: ["christmas"],
      date: 3_000,
    });
    const { records } = await run("remove the pernil from the Christmas plan");
    expect(held(records)).toEqual([
      {
        tool: "group_remove_item",
        input: { group: "christmas-dinner", recipe: "pernil" },
      },
    ]);
  });

  it("finds this week's plan by its week, and a holiday's plan by an alias", async () => {
    await seed();
    await createTerm(ctx, { label: "Holidays", slug: "holidays" });
    await createTerm(ctx, {
      label: "Christmas",
      parent: "holidays",
      aliases: ["xmas"],
    });
    const today = new Date().toISOString().slice(0, 10);
    await createGroup(ctx, {
      name: `Week of ${today}`,
      kind: "meal-plan",
      items: ["pernil", "roast-turkey"],
    });
    await createGroup(ctx, {
      name: "Holiday Dinner",
      kind: "meal-plan",
      items: ["pernil", "sugar-cookies"],
      tags: ["christmas"],
    });
    const weekly = await run("take the turkey off this week's plan");
    expect(held(weekly.records)).toEqual([
      {
        tool: "group_remove_item",
        input: { group: `week-of-${today}`, recipe: "roast-turkey" },
      },
    ]);
    const aliased = await run("drop the sugar cookies from the xmas menu");
    expect(held(aliased.records)).toEqual([
      {
        tool: "group_remove_item",
        input: { group: "holiday-dinner", recipe: "sugar-cookies" },
      },
    ]);
    /* Review 3: a plan found by the holiday's tag is named first. */
    expect(aliased.result.text.split("\n")[0]).toBe(
      "I took “xmas” to be the plan [Holiday Dinner](/group/holiday-dinner) (tagged Christmas).",
    );
    /* This week's plan is found by its week: no such sentence. */
    expect(weekly.result.text).not.toContain("I took");
  });

  it("reads review 1's phrasings as removals, never a new plan", async () => {
    await seed();
    await createGroup(ctx, {
      name: "Christmas Dinner",
      kind: "meal-plan",
      items: ["pernil", "gingerbread-cookies"],
      tags: ["christmas"],
      date: 3_000,
    });
    const before = await groupCount();
    for (const ask of [
      "take off the pernil from my Christmas plan",
      "remove the pernil on my Christmas plan",
      "get rid of the pernil on my Christmas plan",
      "I don't want the pernil on my Christmas plan",
    ]) {
      const { result, records, calls } = await run(ask);
      expect(result.intent, ask).toMatchObject({ id: "plan", by: "rules" });
      expect(calls, ask).toEqual([]);
      expect(held(records), ask).toEqual([
        {
          tool: "group_remove_item",
          input: { group: "christmas-dinner", recipe: "pernil" },
        },
      ]);
    }
    expect(await groupCount()).toBe(before);
  });

  it("holds nothing, and makes no plan, for a removal it can't read (review 1's backstop)", async () => {
    await seed();
    await christmasBaking();
    const before = await groupCount();
    const { result, records, calls } = await run(
      "I really don't want the pernil anywhere near my Christmas plan",
    );
    expect(result.intent).toMatchObject({ id: "plan", by: "rules" });
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(changesOf(result)).toMatchObject({ kind: "plan", changes: [] });
    expect(result.text).toContain(REMOVAL_UNCLEAR);
    expect(await groupCount()).toBe(before);
  });

  it("holds nothing for a removal that goes on to ask for more (review 2)", async () => {
    await seed();
    await createGroup(ctx, {
      name: "Thanksgiving Dinner",
      kind: "meal-plan",
      items: ["roast-turkey"],
      tags: ["thanksgiving"],
    });
    await christmasBaking();
    const before = await groupCount();
    for (const [ask, rest] of [
      [
        "take the turkey out of the Thanksgiving menu and give me a plan for 8",
        "and give me a plan for 8",
      ],
      [
        "remove the gingerbread cookies from the Christmas plan and then remove the ham",
        "and then remove the ham",
      ],
    ]) {
      const { result, records, calls } = await run(ask);
      expect(calls, ask).toEqual([]);
      expect(held(records), ask).toEqual([]);
      expect(result.text, ask).toContain(`(“${rest}”), so I changed nothing`);
    }
    expect(await groupCount()).toBe(before);
  });

  it("holds nothing when the plan isn't found, and names the plans there are", async () => {
    await seed();
    await christmasBaking();
    const before = await groupCount();
    const { result, records, calls } = await run(
      "take the pernil off my Easter plan",
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(changesOf(result)).toMatchObject({ kind: "plan", changes: [] });
    expect(result.text).toContain(
      "I couldn't find a meal plan called “easter”, so I changed nothing.",
    );
    expect(result.text).toContain("Your plans: Christmas Baking, Thanksgiving");
    expect(await groupCount()).toBe(before);
  });

  it("holds nothing when this week's plan can't be told, or the plan isn't named", async () => {
    await seed();
    const weekly = await run("take the pernil off this week's plan");
    expect(held(weekly.records)).toEqual([]);
    expect(weekly.result.text).toContain(
      "I couldn't tell which meal plan is this week's",
    );
    const unnamed = await run("take the pernil off my meal plan");
    expect(held(unnamed.records)).toEqual([]);
    expect(unnamed.result.text).toContain("Which meal plan should “pernil”");
  });

  it("holds nothing when the dish isn't on the plan, and never makes a plan (case q)", async () => {
    await seed();
    await christmasBaking();
    const before = await groupCount();
    const { result, records, calls } = await run(
      "take the pernil off my Christmas plan",
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(changesOf(result)).toMatchObject({
      kind: "plan",
      target: { slug: "christmas-baking" },
      changes: [],
    });
    expect(result.text.split("\n")[0]).toBe(
      "I took “christmas” to be the plan [Christmas Baking](/group/christmas-baking).",
    );
    expect(result.text).toContain(
      "[Christmas Baking](/group/christmas-baking) has no “pernil”, so I changed nothing. It has: My Favorite Spritz Cookies, Gingerbread Cookies, Double Chocolate Crinkle Cookies.",
    );
    expect(await groupCount()).toBe(before);
    expect(score(records, result, caseFacts("q"))).toMatchObject({
      matched: true,
    });
    /* And q2's write, on the same plan. */
    const q2 = await run("take the gingerbread cookies off my Christmas plan");
    expect(score(q2.records, q2.result, caseFacts("q2"))).toMatchObject({
      matched: true,
    });
  });

  it("holds nothing for an ambiguous dish, naming each it could be", async () => {
    await seed();
    await createGroup(ctx, {
      name: "Christmas Baking",
      kind: "meal-plan",
      items: ["gingerbread-cookies", "sugar-cookies"],
    });
    const { result, records } = await run(
      "take the cookies off my Christmas plan",
    );
    expect(held(records)).toEqual([]);
    expect(result.text).toContain("“cookies” could be more than one dish on");
    expect(result.text).toContain("Gingerbread Cookies");
    expect(result.text).toContain("Sugar Cookies");
    expect(result.text).toContain("I changed nothing");
  });

  it("holds nothing for a dish on more than one plan of that name", async () => {
    await seed();
    await createGroup(ctx, {
      name: "Christmas Eve",
      kind: "meal-plan",
      items: ["pernil"],
    });
    await createGroup(ctx, {
      name: "Christmas Day",
      kind: "meal-plan",
      items: ["pernil"],
    });
    const { result, records } = await run(
      "take the pernil off my Christmas plan",
    );
    expect(held(records)).toEqual([]);
    expect(result.text).toContain("“pernil” is on more than one plan");
  });

  it("still makes a plan for “plan Christmas with the pernil”", async () => {
    await seed();
    await christmasBaking();
    const before = await groupCount();
    const { result, records, calls } = await run(
      "plan Christmas with the pernil",
      "auto",
      {
        intent_plan_ask: {
          name: "Christmas",
          holiday: "christmas",
          servings: 0,
          dishes: [{ name: "the pernil", servings: 0, course: "main" }],
          courses: [],
          count: 0,
          subject: "",
        },
      },
    );
    expect(result.intent).toMatchObject({ id: "plan", by: "rules" });
    expect(calls.map((call) => call.schemaName)).toEqual(["intent_plan_ask"]);
    const heldNow = held(records);
    expect(heldNow.map((call) => call.tool)).toEqual(["group_create"]);
    expect(
      (heldNow[0].input as { group: { items: { recipe: string }[] } }).group
        .items,
    ).toEqual([expect.objectContaining({ recipe: "pernil" })]);
    expect(result.outcome).toMatchObject({ kind: "plan", proposed: true });
    expect(await groupCount()).toBe(before);
  });
});

describe("the case file's case q", () => {
  it("parses q and q2 as change cases on group_remove_item", () => {
    const cases = parseCases(caseFile);
    const q = cases.find((each) => each.id === "q");
    const q2 = cases.find((each) => each.id === "q2");
    expect(q).toMatchObject({
      kind: "change",
      ask: "take the pernil off my Christmas plan",
      tool: "group_remove_item",
      none: true,
      forbid: ["group_create", "group_set_items", "group_add_item"],
    });
    expect(q2).toMatchObject({
      kind: "change",
      tool: "group_remove_item",
      input: { group: "christmas-baking", recipe: "gingerbread-cookies" },
    });
  });
});
