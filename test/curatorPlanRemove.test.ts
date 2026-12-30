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
  andWords,
  copyNamed,
  withoutCopyWords,
  dishList,
  dishOnPlan,
  dishesOnPlan,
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
import {
  applyReview,
  curatorReview,
} from "../websites/recipe-website/editor/controller/agent/review";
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
import { LINZER_INGREDIENTS } from "./fixtures/linzer";

/* Each run commits to a real repository, which a busy machine takes over 5 s
 * to do. A run past its time goes on writing under the next test. */
vi.setConfig({ testTimeout: 30_000 });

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
  const { tool, input, inputs, none, forbid, answerIncludes } = entry;
  return {
    tool,
    ...(input ? { input } : {}),
    ...(inputs ? { inputs } : {}),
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

  /* 56b: an ask that goes on with an ask of its own is split into parts
   * (curatorCompound.test.ts); one whose rest the split can't read still
   * holds nothing (Dc2-2), and says what it couldn't read. */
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
        "take the turkey out of the Thanksgiving menu and add the ham",
        "and add the ham",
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
      ask: "take the pernil off my Christmas Baking plan",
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

/* ------------------------------------------------------------------ */
/* 56a: several dishes in one ask                                       */
/* ------------------------------------------------------------------ */

describe("several dishes in one removal, read in code (56a)", () => {
  it("reads a dish list as the dish, never as an ask that goes on", () => {
    const cases: [string, { dish: string; plan: string }][] = [
      [
        "take the turkey and the stuffing off the Thanksgiving plan",
        { dish: "turkey and the stuffing", plan: "the thanksgiving plan" },
      ],
      [
        "remove the rolls, the gravy and the pie from Christmas",
        { dish: "rolls, the gravy and the pie", plan: "christmas" },
      ],
      [
        "take the turkey, stuffing, and rolls off the Thanksgiving menu",
        { dish: "turkey, stuffing, and rolls", plan: "the thanksgiving menu" },
      ],
      [
        "drop the turkey & the gravy from my Thanksgiving plan",
        { dish: "turkey & the gravy", plan: "my thanksgiving plan" },
      ],
    ];
    for (const [ask, read] of cases) {
      /* No `rest`: the "and" is the list's, not a clause after the plan. */
      expect(removalAsk(ask), ask).toEqual(read);
    }
    /* Dc2-2 as 55c has it: a clause after the plan is still the rest. */
    expect(
      removalAsk(
        "take the turkey and the stuffing off the Thanksgiving menu and give me a plan for 8",
      ),
    ).toEqual({
      dish: "turkey and the stuffing",
      plan: "the thanksgiving menu",
      rest: "and give me a plan for 8",
    });
  });

  it("splits a list at commas, an Oxford comma, and an “and”, “&” or “plus” before a dish's own article", () => {
    expect(dishList("turkey and the stuffing")).toEqual([
      ["turkey"],
      ["stuffing"],
    ]);
    expect(dishList("rolls, the gravy and the pie")).toEqual([
      ["rolls"],
      ["gravy"],
      ["pie"],
    ]);
    expect(dishList("turkey, stuffing, and rolls")).toEqual([
      ["turkey"],
      ["stuffing"],
      ["rolls"],
    ]);
    /* "X, Y and Z": the last part's "and" is the list's. */
    expect(dishList("turkey, stuffing and rolls")).toEqual([
      ["turkey"],
      ["stuffing"],
      ["rolls"],
    ]);
    expect(dishList("both the turkey & the gravy plus the pie")).toEqual([
      ["turkey"],
      ["gravy"],
      ["pie"],
    ]);
    expect(dishList("pernil")).toEqual([["pernil"]]);
    /* Review: a bare "and" may be one dish's name — kept together. */
    expect(dishList("fish and chips")).toEqual([["fish", "chips"]]);
    expect(dishList("mac and cheese and the rolls")).toEqual([
      ["mac", "cheese"],
      ["rolls"],
    ]);
    expect(dishList("fish and chips, the rolls")).toEqual([
      ["fish", "chips"],
      ["rolls"],
    ]);
  });

  it("reads each dish against the plan's rows, keeping a whole dish and a run of pieces that is one", () => {
    const rows = [
      { slug: "roast-turkey", name: "Roast Turkey", sub: false },
      { slug: "cornbread-stuffing", name: "Cornbread Stuffing", sub: false },
      { slug: "mac-and-cheese", name: "Mac and Cheese", sub: false },
      { slug: "dinner-rolls", name: "Dinner Rolls", sub: false },
      { slug: "sugar-cookies", name: "Sugar Cookies", sub: false },
      { slug: "gingerbread-cookies", name: "Gingerbread Cookies", sub: false },
    ];
    const read = (dish: string) =>
      dishesOnPlan(dish, rows).map(({ dish: named, found }) => [
        named,
        !found
          ? null
          : "row" in found
            ? found.row.slug
            : found.ambiguous.map((row) => row.slug),
      ]);
    /* One dish, and a whole that is one row: 55c's single reading. */
    expect(read("turkey")).toEqual([["turkey", "roast-turkey"]]);
    expect(read("mac and cheese")).toEqual([
      ["mac and cheese", "mac-and-cheese"],
    ]);
    /* Two and three dishes. */
    expect(read("turkey and the stuffing")).toEqual([
      ["turkey", "roast-turkey"],
      ["stuffing", "cornbread-stuffing"],
    ]);
    expect(read("turkey, stuffing, and rolls")).toEqual([
      ["turkey", "roast-turkey"],
      ["stuffing", "cornbread-stuffing"],
      ["rolls", "dinner-rolls"],
    ]);
    /* A run of "and" pieces that is one row stays one dish. */
    expect(read("mac and cheese and the rolls")).toEqual([
      ["mac and cheese", "mac-and-cheese"],
      ["rolls", "dinner-rolls"],
    ]);
    /* Not there, and could be more than one: each read as it is. */
    expect(read("turkey, the pernil and the cookies")).toEqual([
      ["turkey", "roast-turkey"],
      ["pernil", null],
      ["cookies", ["sugar-cookies", "gingerbread-cookies"]],
    ]);
    /* With bare "and"s, a cover by exact names only. */
    expect(read("mac and cheese and dinner rolls")).toEqual([
      ["mac and cheese", "mac-and-cheese"],
      ["dinner rolls", "dinner-rolls"],
    ]);
  });

  /* 56a review, finding 1: a whole that matches a row loosely never
   * swallows a list. */
  it("never reads a list as one dish the whole matched loosely", () => {
    const row = (slug: string, name: string) => ({ slug, name, sub: false });
    const read = (dish: string, rows: ReturnType<typeof row>[]) =>
      dishesOnPlan(dish, rows).map(({ dish: named, found }) => [
        named,
        !found
          ? null
          : "row" in found
            ? found.row.slug
            : found.ambiguous.map((each) => each.slug),
      ]);
    /* The gravy is named, so "turkey" is the other turkey row. */
    expect(
      read("turkey and the gravy", [
        row("roast-turkey", "Roast Turkey"),
        row("make-ahead-turkey-gravy", "Make-Ahead Turkey Gravy"),
      ]),
    ).toEqual([
      ["turkey", "roast-turkey"],
      ["gravy", "make-ahead-turkey-gravy"],
    ]);
    /* Never Ham and Cheese Rolls for the two: each is said as unclear. */
    expect(
      read("ham and the rolls", [
        row("glazed-ham", "Glazed Ham"),
        row("ham-and-cheese-rolls", "Ham and Cheese Rolls"),
        row("dinner-rolls", "Dinner Rolls"),
      ]),
    ).toEqual([
      ["ham", ["glazed-ham", "ham-and-cheese-rolls"]],
      ["rolls", ["dinner-rolls", "ham-and-cheese-rolls"]],
    ]);
    expect(
      read("turkey and the stuffing", [
        row("roast-turkey", "Roast Turkey"),
        row("turkey-stuffing-bake", "Turkey Stuffing Bake"),
      ]),
    ).toEqual([
      ["turkey", "roast-turkey"],
      ["stuffing", "turkey-stuffing-bake"],
    ]);
    /* An exact name is still one dish, articles or not. */
    expect(
      read("the chicken and the dumplings", [
        row("chicken-and-dumplings", "Chicken and Dumplings"),
        row("roast-chicken", "Roast Chicken"),
      ]),
    ).toEqual([["the chicken and the dumplings", "chicken-and-dumplings"]]);
  });

  /* 56a re-review, finding 1: a row's exact name without the ask's "and"
   * (`nameWords` drops it) never swallows a list. */
  it("never reads a list as one row whose name lacks the list's “and”", () => {
    const row = (slug: string, name: string) => ({ slug, name, sub: false });
    const read = (dish: string, rows: ReturnType<typeof row>[]) =>
      dishesOnPlan(dish, rows).map(({ dish: named, found }) => [
        named,
        !found
          ? null
          : "row" in found
            ? found.row.slug
            : found.ambiguous.map((each) => each.slug),
      ]);
    expect(andWords("the turkey and the gravy")).toBe("turkey and gravy");
    expect(andWords("Turkey Gravy")).toBe("turkey gravy");
    expect(andWords("Chicken & Dumplings")).toBe("chicken and dumpling");
    expect(andWords("turkey, gravy")).toBe("turkey and gravy");
    const gravy = [
      row("roast-turkey", "Roast Turkey"),
      row("turkey-gravy", "Turkey Gravy"),
    ];
    for (const ask of ["the turkey and the gravy", "turkey and the gravy"]) {
      expect(read(ask, gravy)).toEqual([
        ["turkey", "roast-turkey"],
        ["gravy", "turkey-gravy"],
      ]);
    }
    expect(read("turkey, gravy", gravy)).toEqual([
      ["turkey", "roast-turkey"],
      ["gravy", "turkey-gravy"],
    ]);
    expect(
      read("the apple and the pie", [
        row("apple-pie", "Apple Pie"),
        row("baked-apples", "Baked Apples"),
      ]),
    ).toEqual([
      ["apple", "baked-apples"],
      ["pie", "apple-pie"],
    ]);
    /* A bare "and": never the gravy alone (finding 2's rule). */
    expect(read("turkey and gravy", gravy)).toEqual([
      ["turkey and gravy", ["turkey-gravy", "roast-turkey"]],
    ]);
    /* A row whose own name has the "and" is still one dish. */
    const dumplings = [
      row("chicken-and-dumplings", "Chicken & Dumplings"),
      row("roast-chicken", "Roast Chicken"),
    ];
    expect(read("chicken and dumplings", dumplings)).toEqual([
      ["chicken and dumplings", "chicken-and-dumplings"],
    ]);
    expect(read("the chicken and the dumplings", dumplings)).toEqual([
      ["the chicken and the dumplings", "chicken-and-dumplings"],
    ]);
  });

  /* 56a re-review, finding 2: a bare-"and" whole found only loosely, whose
   * pieces find other rows, holds nothing and keeps both readings. */
  it("says both readings when a bare-“and” whole matches loosely and its pieces find other rows", () => {
    const row = (slug: string, name: string) => ({ slug, name, sub: false });
    const read = (dish: string, rows: ReturnType<typeof row>[]) =>
      dishesOnPlan(dish, rows).map(({ dish: named, found, twoWays }) => [
        named,
        !found
          ? null
          : "row" in found
            ? found.row.slug
            : found.ambiguous.map((each) => each.slug),
        twoWays?.map((piece) =>
          !piece.found
            ? null
            : "row" in piece.found
              ? piece.found.row.slug
              : piece.found.ambiguous.map((each) => each.slug),
        ),
      ]);
    expect(
      read("turkey and gravy", [
        row("roast-turkey", "Roast Turkey"),
        row("make-ahead-turkey-gravy", "Make-Ahead Turkey Gravy"),
      ]),
    ).toEqual([
      [
        "turkey and gravy",
        ["make-ahead-turkey-gravy", "roast-turkey"],
        ["roast-turkey", "make-ahead-turkey-gravy"],
      ],
    ]);
    expect(
      read("ham and rolls", [
        row("glazed-ham", "Glazed Ham"),
        row("ham-and-cheese-rolls", "Ham and Cheese Rolls"),
        row("dinner-rolls", "Dinner Rolls"),
      ]),
    ).toEqual([
      [
        "ham and rolls",
        ["ham-and-cheese-rolls", "glazed-ham", "dinner-rolls"],
        [
          ["glazed-ham", "ham-and-cheese-rolls"],
          ["dinner-rolls", "ham-and-cheese-rolls"],
        ],
      ],
    ]);
    expect(
      read("turkey and stuffing", [
        row("roast-turkey", "Roast Turkey"),
        row("turkey-stuffing-bake", "Turkey Stuffing Bake"),
      ]),
    ).toEqual([
      [
        "turkey and stuffing",
        ["turkey-stuffing-bake", "roast-turkey"],
        ["roast-turkey", "turkey-stuffing-bake"],
      ],
    ]);
    /* Pieces that find no other row: the loose whole stays, as 55c read it. */
    expect(
      read("chicken and rice", [
        row("chicken-rice-bowl", "Chicken Rice Bowl"),
        row("green-salad", "Green Salad"),
      ]),
    ).toEqual([["chicken and rice", "chicken-rice-bowl", undefined]]);
    /* Finding 3, kept: two rows that aren't exact names, no loose whole —
     * nothing found, so the answer hints "name each". */
    expect(
      read("turkey and stuffing", [
        row("roast-turkey", "Roast Turkey"),
        row("cornbread-stuffing", "Cornbread Stuffing"),
      ]),
    ).toEqual([["turkey and stuffing", null, undefined]]);
  });

  /* 56a review, finding 2: a dish's own name that isn't on the plan is
   * never split into other dishes; a whole that is several rows stays
   * 55c's answer. */
  it("keeps a dish name with a bare “and” whole, as 55c read it", () => {
    const row = (slug: string, name: string) => ({ slug, name, sub: false });
    const read = (dish: string, rows: ReturnType<typeof row>[]) =>
      dishesOnPlan(dish, rows).map(({ dish: named, found }) => [
        named,
        !found
          ? null
          : "row" in found
            ? found.row.slug
            : found.ambiguous.map((each) => each.slug),
      ]);
    const party = [
      row("fish-tacos", "Fish Tacos"),
      row("chocolate-chip-cookies", "Chocolate Chip Cookies"),
      row("cream-pie", "Cream Pie"),
      row("bread-pudding", "Bread Pudding"),
    ];
    expect(read("fish and chips", party)).toEqual([["fish and chips", null]]);
    expect(read("cookies and cream pie", party)).toEqual([
      ["cookies and cream pie", null],
    ]);
    expect(read("bread and butter pudding", party)).toEqual([
      ["bread and butter pudding", null],
    ]);
    expect(
      read("mac and cheese", [
        row("baked-mac-and-cheese", "Baked Mac and Cheese"),
        row("mac-and-cheese-bites", "Mac and Cheese Bites"),
        row("cheese-board", "Cheese Board"),
      ]),
    ).toEqual([
      ["mac and cheese", ["baked-mac-and-cheese", "mac-and-cheese-bites"]],
    ]);
    /* Each piece by its exact name: then it is two dishes. */
    expect(read("fish tacos and cream pie", party)).toEqual([
      ["fish tacos", "fish-tacos"],
      ["cream pie", "cream-pie"],
    ]);
  });
});

async function thanksgivingDinner() {
  for (const name of ["Cornbread Stuffing", "Dinner Rolls"]) {
    await createRecipe(ctx, { name, ingredients: ["1 cup something"] });
  }
  await createGroup(ctx, {
    name: "Thanksgiving Dinner",
    kind: "meal-plan",
    items: ["roast-turkey", "cornbread-stuffing", "dinner-rolls"],
    tags: ["thanksgiving"],
    date: 4_000,
  });
}

const removing = (group: string, ...recipes: string[]) =>
  recipes.map((recipe) => ({
    tool: "group_remove_item",
    input: { group, recipe },
  }));

const itemsOf = async (slug: string) =>
  (await getGroup(ctx, slug)).items.map((item) => item.recipe);

describe("the plan intent takes several dishes off a plan (56a)", () => {
  it("holds one group_remove_item per dish, two and three, with no model call", async () => {
    await seed();
    await thanksgivingDinner();
    const before = await groupCount();

    const two = await run(
      "take the turkey and the stuffing off the Thanksgiving Dinner plan",
    );
    expect(two.result.intent).toMatchObject({ id: "plan", by: "rules" });
    expect(two.calls).toEqual([]);
    expect(held(two.records)).toEqual(
      removing("thanksgiving-dinner", "roast-turkey", "cornbread-stuffing"),
    );
    const outcome = changesOf(two.result)!;
    expect(outcome).toMatchObject({
      kind: "plan",
      target: { slug: "thanksgiving-dinner" },
      notes: [],
    });
    /* Found by their words, not their names: the words are said. */
    expect(outcome.changes.map((change) => change.words)).toEqual([
      "Take Roast Turkey (you said “turkey”) off the plan “Thanksgiving Dinner”",
      "Take Cornbread Stuffing (you said “stuffing”) off the plan “Thanksgiving Dinner”",
    ]);
    /* Each card's call is its own held call. */
    expect(outcome.changes.map((change) => change.call)).toEqual(
      heldCalls(two.records).map((call) => call.id),
    );
    /* The answer: one line per dish held. */
    expect(two.result.text).toBe(
      [
        "Held for your OK:",
        "- Take Roast Turkey (you said “turkey”) off the plan “Thanksgiving Dinner”.",
        "- Take Cornbread Stuffing (you said “stuffing”) off the plan “Thanksgiving Dinner”.",
      ].join("\n"),
    );

    const three = await run(
      "take the turkey, stuffing, and rolls off the Thanksgiving Dinner menu",
    );
    expect(three.calls).toEqual([]);
    expect(held(three.records)).toEqual(
      removing(
        "thanksgiving-dinner",
        "roast-turkey",
        "cornbread-stuffing",
        "dinner-rolls",
      ),
    );
    /* Held: nothing written, no plan made. */
    expect(await itemsOf("thanksgiving-dinner")).toEqual([
      "roast-turkey",
      "cornbread-stuffing",
      "dinner-rolls",
    ]);
    expect(await groupCount()).toBe(before);
  });

  it("names a dish that isn't on the plan, and one that could be more than one, and still holds the rest", async () => {
    await seed();
    await createGroup(ctx, {
      name: "Christmas Baking",
      kind: "meal-plan",
      items: [
        "gingerbread-cookies",
        "sugar-cookies",
        "my-favorite-spritz-cookies",
      ],
      tags: ["christmas"],
    });
    const { result, records, calls } = await run(
      "remove the spritz cookies, the pernil and the cookies from my Christmas plan",
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual(
      removing("christmas-baking", "my-favorite-spritz-cookies"),
    );
    expect(result.text).toContain(
      /* "My" and "Favorite" are filler, so "spritz cookies" is the row's
         exact name: a sure match, with no "(you said …)". */
      "- Take My Favorite Spritz Cookies off the plan “Christmas Baking”.",
    );
    expect(result.text).toContain(
      "[Christmas Baking](/group/christmas-baking) has no “pernil”, so there was nothing to take off for it. It has: Gingerbread Cookies, Sugar Cookies, My Favorite Spritz Cookies.",
    );
    expect(result.text).toContain(
      "“cookies” could be more than one dish on [Christmas Baking](/group/christmas-baking)",
    );
    expect(result.text).toContain(
      "Name the one to take off; I held nothing for it.",
    );
    /* Found by the name's words: named first, as 55c does. */
    expect(result.text.split("\n")[0]).toBe(
      "I took “christmas” to be the plan [Christmas Baking](/group/christmas-baking).",
    );
  });

  it("holds one removal for a dish named twice", async () => {
    await seed();
    await thanksgivingDinner();
    const { records } = await run(
      "take the turkey, the roast turkey and the stuffing off the Thanksgiving Dinner plan",
    );
    expect(held(records)).toEqual(
      removing("thanksgiving-dinner", "roast-turkey", "cornbread-stuffing"),
    );
  });

  it("holds nothing when none of the dishes is on the plan, and names them", async () => {
    await seed();
    await christmasBaking();
    const { result, records } = await run(
      "take the pernil and the ham off my Christmas plan",
    );
    expect(held(records)).toEqual([]);
    expect(result.text).toContain(
      "[Christmas Baking](/group/christmas-baking) has no “pernil” or “ham”, so I changed nothing.",
    );
  });

  it("of two plans by that name, takes the one with every dish, and asks when neither has them all", async () => {
    await seed();
    await createGroup(ctx, {
      name: "Christmas Eve",
      kind: "meal-plan",
      items: ["pernil", "sugar-cookies"],
    });
    await createGroup(ctx, {
      name: "Christmas Day",
      kind: "meal-plan",
      items: ["pernil", "gingerbread-cookies"],
    });
    const eve = await run(
      "take the pernil and the sugar cookies off my Christmas plan",
    );
    expect(held(eve.records)).toEqual(
      removing("christmas-eve", "pernil", "sugar-cookies"),
    );
    const neither = await run(
      "take the pernil and the ham off my Christmas plan",
    );
    expect(held(neither.records)).toEqual([]);
    expect(neither.result.text).toContain(
      "The dishes you named are on more than one plan called “christmas”",
    );
  });

  /* 56b replaces Dc2-2 here: the dish list is part 1's own, and "give me
   * a plan for 8" is part 2 (curatorCompound.test.ts). */
  it("keeps a dish list whole in part 1 of an ask that goes on (56b)", async () => {
    await seed();
    await thanksgivingDinner();
    const before = await groupCount();
    const { result, records } = await run(
      "take the turkey and the stuffing off the Thanksgiving Dinner menu and give me a plan for 8",
    );
    expect(held(records).slice(0, 2)).toEqual(
      removing("thanksgiving-dinner", "roast-turkey", "cornbread-stuffing"),
    );
    expect(result.outcome).toMatchObject({
      kind: "parts",
      parts: [
        {
          ask: "take the turkey and the stuffing off the Thanksgiving Dinner menu",
          intent: "plan",
        },
        { ask: "give me a plan for 8", intent: "plan" },
      ],
    });
    expect(result.text).not.toContain("That ask does more than");
    expect(await groupCount()).toBe(before);
  });

  it("saves one of three through the review and leaves two pending; a second review saves those", async () => {
    await seed();
    await thanksgivingDinner();
    const { job } = await run(
      "take the turkey, stuffing, and rolls off the Thanksgiving Dinner plan",
    );
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.pending).toBe(3);
    const [turkey, stuffing, rolls] = review.calls.map((call) => call.id);

    const first = await applyReview(job, [{ call: stuffing, apply: true }], {
      ctx,
      dir,
    });
    expect(first.pending).toBe(2);
    expect(first.calls.map((call) => call.state)).toEqual([
      "pending",
      "applied",
      "pending",
    ]);
    expect(await itemsOf("thanksgiving-dinner")).toEqual([
      "roast-turkey",
      "dinner-rolls",
    ]);

    /* "Save all": the two still pending, in one review. */
    const rest = await applyReview(
      job,
      [
        { call: turkey, apply: true },
        { call: rolls, apply: true },
      ],
      { ctx, dir },
    );
    expect(rest.pending).toBe(0);
    expect(rest.calls.map((call) => call.state)).toEqual([
      "applied",
      "applied",
      "applied",
    ]);
    expect(await itemsOf("thanksgiving-dinner")).toEqual([]);
    /* A row decided first is refused if it is sent again. */
    await expect(
      applyReview(job, [{ call: stuffing, apply: true }], { ctx, dir }),
    ).rejects.toThrow(/already reviewed/);
  });

  it("passes case r as the case file has it, on Christmas Baking's shape", async () => {
    await seed();
    await createRecipe(ctx, {
      name: "Snowball Cookies Recipe",
      ingredients: ["1 cup something"],
    });
    await createGroup(ctx, {
      name: "Christmas Baking",
      kind: "meal-plan",
      items: [
        "my-favorite-spritz-cookies",
        "gingerbread-cookies",
        "double-chocolate-crinkle-cookies",
        "snowball-cookies-recipe",
      ],
      tags: ["christmas"],
      date: 2_000,
    });
    const entry = parseCases(caseFile).find((each) => each.id === "r")!;
    expect(entry).toMatchObject({
      kind: "change",
      tool: "group_remove_item",
      inputs: [
        { group: "christmas-baking", recipe: "gingerbread-cookies" },
        { group: "christmas-baking", recipe: "snowball-cookies-recipe" },
      ],
    });
    const { result, records, calls } = await run(entry.ask);
    expect(calls).toEqual([]);
    expect(held(records)).toEqual(
      removing(
        "christmas-baking",
        "gingerbread-cookies",
        "snowball-cookies-recipe",
      ),
    );
    expect(score(records, result, caseFacts("r"))).toMatchObject({
      matched: true,
    });
  });

  /* 56a review, finding 3: `inputs` itself catches a missing, wrong,
   * extra or doubled removal — each answer says "pernil", so only the
   * held calls can fail it. */
  it("scores case r's held calls: one per entry, none missing, wrong, extra or twice", () => {
    const removal = (recipe: string) => ({
      name: "group_remove_item",
      input: { group: "christmas-baking", recipe },
      outcome: "ok" as const,
      answer: { held: true },
    });
    const text =
      "Held for your OK:\n- …\n\n**Heads up:** Christmas Baking has no “pernil”, so there was nothing to take off for it.";
    const check = (recipes: string[]) =>
      checkHeldChange({
        calls: recipes.map(removal),
        text,
        commits: 0,
        ...caseFacts("r"),
      });
    expect(
      check(["gingerbread-cookies", "snowball-cookies-recipe"]),
    ).toMatchObject({ matched: true });
    /* One missing. */
    const missing = check(["gingerbread-cookies"]);
    expect(missing.matched).toBe(false);
    expect(missing.notes.join(" ")).toContain(
      'no group_remove_item holds {"group":"christmas-baking","recipe":"snowball-cookies-recipe"}',
    );
    /* A wrong one in its place. */
    const wrong = check(["gingerbread-cookies", "my-favorite-spritz-cookies"]);
    expect(wrong.matched).toBe(false);
    expect(wrong.notes.join(" ")).toContain("1 other group_remove_item");
    /* One extra. */
    const extra = check([
      "gingerbread-cookies",
      "snowball-cookies-recipe",
      "my-favorite-spritz-cookies",
    ]);
    expect(extra.matched).toBe(false);
    expect(extra.notes.join(" ")).toContain("1 other group_remove_item");
    /* One held twice. */
    const twice = check([
      "gingerbread-cookies",
      "gingerbread-cookies",
      "snowball-cookies-recipe",
    ]);
    expect(twice.matched).toBe(false);
    expect(twice.notes.join(" ")).toContain("(wanted one)");
  });

  /* 56a review, finding 2, end to end: a dish's own name isn't split. */
  it("holds nothing for “fish and chips” when the plan has Fish Tacos and Chocolate Chip Cookies, and says how to name two", async () => {
    for (const name of ["Fish Tacos", "Chocolate Chip Cookies"]) {
      await createRecipe(ctx, { name, ingredients: ["1 cup something"] });
    }
    await createGroup(ctx, {
      name: "Party",
      kind: "meal-plan",
      items: ["fish-tacos", "chocolate-chip-cookies"],
    });
    const { result, records, calls } = await run(
      "take the fish and chips off the Party plan",
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(result.text).toContain(
      "[Party](/group/party) has no “fish and chips”, so I changed nothing. It has: Fish Tacos, Chocolate Chip Cookies. If you meant 2 dishes, name each: “the fish and the chips”.",
    );
    /* Named with their own articles, they are two dishes. */
    const two = await run(
      "take the fish tacos and the chocolate chip cookies off the Party plan",
    );
    expect(held(two.records)).toEqual(
      removing("party", "fish-tacos", "chocolate-chip-cookies"),
    );
  });

  /* 56a re-review, finding 2, end to end: "turkey and gravy" is never the
   * gravy alone, and a list's other dishes are still held. */
  it("holds nothing for “turkey and gravy” that could be one dish or two, and says both", async () => {
    await seed();
    await thanksgivingDinner();
    await createRecipe(ctx, {
      name: "Make-Ahead Turkey Gravy",
      ingredients: ["1 cup something"],
    });
    await createGroup(ctx, {
      name: "Turkey Day",
      kind: "meal-plan",
      items: ["roast-turkey", "make-ahead-turkey-gravy", "dinner-rolls"],
    });
    const note =
      "On [Turkey Day](/group/turkey-day), “turkey and gravy” could be Make-Ahead Turkey Gravy, or 2 dishes: Roast Turkey and Make-Ahead Turkey Gravy. Say which (for 2, name each: “the turkey and the gravy”);";
    const one = await run("take the turkey and gravy off the Turkey Day plan");
    expect(one.calls).toEqual([]);
    expect(held(one.records)).toEqual([]);
    expect(one.result.text).toContain(`${note} I changed nothing.`);

    const list = await run(
      "take the turkey and gravy, and the rolls off the Turkey Day plan",
    );
    expect(held(list.records)).toEqual(removing("turkey-day", "dinner-rolls"));
    expect(list.result.text).toContain(`${note} I held nothing for it.`);

    /* Named each with its article: both held. */
    const both = await run(
      "take the turkey and the gravy off the Turkey Day plan",
    );
    expect(held(both.records)).toEqual(
      removing("turkey-day", "roast-turkey", "make-ahead-turkey-gravy"),
    );
  });
});

/* ------------------------------------------------------------------ */
/* 65k review: one recipe twice on a plan, a batch per pick            */
/* ------------------------------------------------------------------ */

describe("a recipe on a plan twice, told apart by its batch (65k)", () => {
  const NUTS = "almonds-or-pistachios";
  const row = {
    slug: "classic-linzer-cookies",
    name: "Classic Linzer Cookies",
    sub: false,
    copies: [
      { picks: { [NUTS]: "almonds" }, words: ["almond"], called: "almonds" },
      {
        picks: { [NUTS]: "pistachios" },
        words: ["pistachio"],
        called: "pistachios",
      },
    ],
  };

  it("reads the batch from the ask's words, and the dish without them", () => {
    expect(copyNamed(row, "the pistachio linzers")?.called).toBe("pistachios");
    expect(copyNamed(row, "almonds linzer cookies")?.called).toBe("almonds");
    expect(copyNamed(row, "the linzer cookies")).toBeUndefined();
    expect(copyNamed(row, "almond and pistachio linzers")).toBeUndefined();
    expect(withoutCopyWords("pistachio linzers", [row])).toBe("linzers");
    expect(withoutCopyWords("pistachio", [row])).toBe("pistachio");
  });

  async function cookieSwap() {
    await createRecipe(ctx, {
      name: "Classic Linzer Cookies",
      slug: "classic-linzer-cookies",
      ingredients: LINZER_INGREDIENTS,
    });
    await createRecipe(ctx, {
      name: "Gingerbread Cookies",
      ingredients: ["1 cup something"],
    });
    await createGroup(ctx, {
      name: "Cookie Swap",
      kind: "meal-plan",
      items: [
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "almonds" } },
        },
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "pistachios" } },
        },
        { recipe: "gingerbread-cookies" },
      ],
      date: 4_000,
    });
  }

  it("holds the one batch the ask names, with its pick", async () => {
    await cookieSwap();
    const { result, records, calls } = await run(
      "take the pistachio linzers off my Cookie Swap plan",
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([
      {
        tool: "group_remove_item",
        input: {
          group: "cookie-swap",
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "pistachios" } },
        },
      },
    ]);
    expect(changesOf(result)!.changes[0].words).toBe(
      "Take Classic Linzer Cookies (pistachios) (you said “pistachio linzers”) off the plan “Cookie Swap”",
    );
    /* Held, not written: both batches still there. */
    expect(
      (await getGroup(ctx, "cookie-swap")).items.filter(
        (item) => item.recipe === "classic-linzer-cookies",
      ),
    ).toHaveLength(2);
  });

  it("holds nothing when the ask doesn't say which batch, and names them", async () => {
    await cookieSwap();
    const { result, records } = await run(
      "take the linzer cookies off my Cookie Swap plan",
    );
    expect(held(records)).toEqual([]);
    const notes = changesOf(result)!.notes.join(" ");
    expect(notes).toContain(
      "Classic Linzer Cookies 2 times: almonds; pistachios",
    );
    expect(notes).toContain("I held nothing for it");
  });

  it("still takes a dish the plan has once off as before", async () => {
    await cookieSwap();
    const { records } = await run(
      "take the gingerbread cookies off my Cookie Swap plan",
    );
    expect(held(records)).toEqual([
      {
        tool: "group_remove_item",
        input: { group: "cookie-swap", recipe: "gingerbread-cookies" },
      },
    ]);
  });
});
