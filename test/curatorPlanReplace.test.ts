// @vitest-environment node
//
// 56c: "replace my Christmas plan with …" (Roger's 54 b01). The replace ask
// is read in code; the plan is found as 55c finds one; the new list is built
// as a new plan is (`buildPlan`); and two held choices come out — Replace
// (one `group_set_items` the plan's code built) and Save as a new plan (the
// `group_create`) — of which a review saves one at most. The open loop still
// has no `group_set_items` (54b, D4). End to end through `runAgentJob` on a
// stand-in model (never a real one, D5); case t's scorer on the transcripts.

import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  agentToolset,
  intentToolset,
  INTENT_HELD_ONLY_TOOLS,
  INTENT_PLAN_TOOLS,
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  guessIntent,
  type AgentIntentChoice,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import type { ChangesOutcome } from "../websites/recipe-website/editor/controller/agent/intents/lists";
import type { PlanOutcome } from "../websites/recipe-website/editor/controller/agent/intents/plan";
import {
  diffWords,
  planDiff,
} from "../websites/recipe-website/editor/controller/agent/intents/planDiff";
import { removalAsk } from "../websites/recipe-website/editor/controller/agent/intents/planRemove";
import {
  replaceAsk,
  rowsNow,
} from "../websites/recipe-website/editor/controller/agent/intents/planReplace";
import {
  alternativePairs,
  heldCalls,
  heldPhrase,
} from "../websites/recipe-website/editor/controller/agent/held";
import { applyReview } from "../websites/recipe-website/editor/controller/agent/review";
import { AGENT_LOOP_HELD_BACK } from "../websites/recipe-website/editor/controller/agent/tools/names";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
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
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import type {
  ChatJsonRequest,
  ChatJsonResult,
} from "../websites/recipe-website/editor/controller/llm/client";
import {
  emptyUsage,
  type ChatToolsResult,
} from "../websites/recipe-website/editor/controller/llm/tools";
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

describe("a replace ask, read in code (56c)", () => {
  it("reads the plan and the new list from each replace phrasing", () => {
    const cases: [string, { plan: string; list: string }][] = [
      [
        "replace my Christmas plan with the pernil and a dessert",
        { plan: "my christmas plan", list: "the pernil and a dessert" },
      ],
      [
        "Please replace the Christmas menu with the pernil, a side and a pie.",
        { plan: "the christmas menu", list: "the pernil, a side and a pie" },
      ],
      [
        "redo the Thanksgiving plan as a vegetarian menu for 6",
        { plan: "the thanksgiving plan", list: "a vegetarian menu for 6" },
      ],
      [
        "swap out my Christmas plan for the pernil and two sides",
        { plan: "my christmas plan", list: "the pernil and two sides" },
      ],
      [
        "swap my Christmas plan out for the ham",
        { plan: "my christmas plan", list: "the ham" },
      ],
      [
        "start the Christmas plan over with the pernil",
        { plan: "the christmas plan", list: "the pernil" },
      ],
      [
        "make my Christmas plan the pernil and a pie instead",
        { plan: "my christmas plan", list: "the pernil and a pie" },
      ],
      [
        "replace this week's plan with five vegetarian dinners",
        { plan: "this week's plan", list: "five vegetarian dinners" },
      ],
      [
        "replace everything on my soup and salad plan with the chili",
        { plan: "my soup and salad plan", list: "the chili" },
      ],
      [
        "replace the plan for Christmas with the pernil",
        { plan: "the plan for christmas", list: "the pernil" },
      ],
      [
        "Can you replace my Christmas plan with the pernil instead?",
        { plan: "my christmas plan", list: "the pernil" },
      ],
    ];
    for (const [ask, read] of cases) {
      expect(replaceAsk(ask), ask).toEqual(read);
    }
  });

  it("reads no plain plan ask, and no dish swap, as a replace", () => {
    for (const ask of [
      "plan Christmas with the pernil",
      "plan Christmas like last year's plan",
      "Plan Christmas from its menu as a meal plan tagged christmas; we're making the pernil for 6, plus a breakfast and a dessert",
      "replace the pernil on my Christmas plan with the ham",
      "replace the pernil with the ham in my Christmas plan",
      "swap the pernil for the ham",
      "swap the pernil on my plan for the ham",
      "make a plan for Christmas instead",
      "take the pernil off my Christmas plan",
      "replace my Christmas plan",
      "what should replace the turkey on my Thanksgiving plan?",
    ]) {
      expect(replaceAsk(ask), ask).toBeUndefined();
    }
  });

  it("is a plan's ask by the rules, and no removal (55c runs first)", () => {
    for (const ask of [
      "replace my Christmas plan with the pernil and a dessert",
      "redo the Thanksgiving plan as a vegetarian menu for 6",
      "swap out my Christmas plan for the pernil",
      "start the Christmas plan over with the pernil",
      "make my Christmas plan the pernil and a pie instead",
    ]) {
      expect(guessIntent(ask)?.id, ask).toBe("plan");
      expect(removalAsk(ask), ask).toBeUndefined();
    }
  });

  it("marks each dish kept, added or dropped, by slug and kind", () => {
    const diff = planDiff(
      [
        { slug: "gingerbread-cookies" },
        { slug: "sugar-cookies" },
        { slug: "cookies", sub: true },
      ],
      [{ slug: "pernil" }, { slug: "sugar-cookies" }, { slug: "cookies" }],
    );
    expect(diff).toEqual({
      before: ["dropped", "kept", "dropped"],
      after: ["added", "kept", "added"],
      kept: 1,
      added: 2,
      dropped: 2,
    });
    expect(diffWords(diff)).toBe("1 kept, 2 added, 2 dropped");
    expect(diffWords({ kept: 0, added: 0, dropped: 0 })).toBe(
      "nothing changes",
    );
  });

  it("reads a plan's rows now from group_get, labels, scales and missing kept", () => {
    expect(
      rowsNow({
        items: [
          { recipe: "pernil", name: "Pernil", label: "Main", scale: "2" },
          { recipe: "ghost", label: "Wed", missing: true },
          { group: "cookie-plate", name: "Cookie Plate" },
          { note: "no slug" },
        ],
      }),
    ).toEqual([
      { slug: "pernil", name: "Pernil", label: "Main", scale: "2" },
      { slug: "ghost", name: "ghost", label: "Wed", missing: true },
      { slug: "cookie-plate", name: "Cookie Plate", sub: true },
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* The tools: held-only for the plan, never the loop's (D4)            */
/* ------------------------------------------------------------------ */

describe("group_set_items: the plan's code may hold it, the loop never has it (D4)", () => {
  let contentDirectory: string;
  beforeEach(async () => {
    contentDirectory = await mkdtemp(join(tmpdir(), "plan-replace-tools-"));
  });
  afterEach(async () => {
    await closeCachedEnvironments();
    await rm(contentDirectory, { recursive: true, force: true });
  });

  it("is in a held plan's tools, not an unheld one's, and in no loop's", () => {
    const ctx = { contentDirectory };
    expect(INTENT_HELD_ONLY_TOOLS).toEqual(["group_set_items"]);
    for (const name of AGENT_LOOP_HELD_BACK) {
      expect(INTENT_PLAN_TOOLS as readonly string[]).not.toContain(name);
    }
    const names = (tools: { name: string }[]) => tools.map((tool) => tool.name);
    expect(names(intentToolset(ctx, undefined, { hold: true }))).toContain(
      "group_set_items",
    );
    expect(names(intentToolset(ctx, undefined, { hold: false }))).not.toContain(
      "group_set_items",
    );
    for (const api of ["anthropic", "ollama"] as const) {
      for (const hold of [true, false]) {
        expect(
          names(agentToolset(ctx, api, undefined, { hold }).tools),
          `${api} hold=${hold}`,
        ).not.toContain("group_set_items");
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* End to end                                                          */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "plan-replace-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "plan-replace-content-"));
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

/** The plan read's answer: the dishes named, nothing else. */
const readOf = (...dishes: string[]) => ({
  intent_plan_ask: {
    name: "",
    holiday: "",
    servings: 0,
    dishes: dishes.map((name) => ({ name, servings: 0, course: "" })),
    courses: [],
    count: 0,
    subject: "",
  },
});

async function run(
  prompt: string,
  answers: Record<string, unknown> = {},
  {
    intent = "auto",
    hold = true,
    model,
  }: {
    intent?: AgentIntentChoice;
    hold?: boolean;
    model?: NonNullable<Parameters<typeof runAgentJob>[1]["standIn"]>["model"];
  } = {},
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
    ...(hold ? { hold: true } : {}),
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
        standIn: { chat, preferredSites: [], ...(model ? { model } : {}) },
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

const planOf = (result: AgentJobResult) =>
  result.outcome as PlanOutcome | undefined;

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
}

/** Christmas Baking, the real repo's shape: cookies, no pernil. */
async function christmasBaking() {
  await createGroup(ctx, {
    name: "Christmas Baking",
    kind: "meal-plan",
    items: [
      "my-favorite-spritz-cookies:Cookie",
      "gingerbread-cookies:Cookie",
      "double-chocolate-crinkle-cookies:Cookie",
    ],
    tags: ["christmas"],
    date: 2_000,
  });
}

const groupCount = async () => (await listGroups(ctx, { limit: 100 })).total;
const itemsOf = async (slug: string) =>
  (await getGroup(ctx, slug)).items.map((item) => item.recipe);

/** Case t's facts, as the case file has them. */
const caseT = () => {
  const entry = parseCases(caseFile).find((each) => each.id === "t");
  if (entry?.kind !== "change") throw new Error("no change case t");
  const { tool, input, forbid, answerIncludes, alsoHeld, onlyHeld } = entry;
  return {
    tool,
    ...(input ? { input } : {}),
    ...(forbid ? { forbid } : {}),
    ...(answerIncludes ? { answerIncludes } : {}),
    ...(alsoHeld ? { alsoHeld } : {}),
    ...(onlyHeld ? { onlyHeld } : {}),
  };
};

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

describe("the plan intent replaces a named plan, held two ways (56c)", () => {
  it("holds Replace and Save as a new plan, built in code, and writes nothing (case t)", async () => {
    await seed();
    await christmasBaking();
    const before = await groupCount();
    const { result, records, calls } = await run(
      "replace my Christmas plan with the pernil",
      readOf("the pernil"),
    );
    expect(result.intent).toMatchObject({ id: "plan", by: "rules" });
    /* The ask and the plan are read in code; only the new list's read
     * asks the model, on the new list's words, not the replace verb. */
    expect(calls.map((call) => call.schemaName)).toEqual(["intent_plan_ask"]);
    expect(calls[0].user).toBe("Plan christmas: the pernil");

    const heldNow = heldCalls(records);
    expect(heldNow.map(({ tool, input }) => ({ tool, input }))).toEqual([
      {
        tool: "group_set_items",
        input: {
          group: "christmas-baking",
          items: [{ recipe: "pernil", label: "Dish" }],
        },
      },
      {
        tool: "group_create",
        input: {
          group: {
            name: "Christmas Baking (new)",
            slug: "christmas-baking-new",
            kind: "meal-plan",
            items: [{ recipe: "pernil", label: "Dish" }],
          },
        },
      },
    ]);
    /* The two are alternatives: the create names the set_items. */
    expect(heldNow[1].held.alternativeTo).toBe(heldNow[0].id);
    expect(heldNow[0].held.alternativeTo).toBeUndefined();
    expect(alternativePairs(heldNow)).toEqual(
      new Map([
        [heldNow[0].id, heldNow[1].id],
        [heldNow[1].id, heldNow[0].id],
      ]),
    );
    expect(
      heldPhrase(
        { name: heldNow[0].tool, input: heldNow[0].input },
        heldNow[0].held,
      ),
    ).toBe("Replace the dishes of the plan christmas-baking");

    const outcome = planOf(result)!;
    expect(outcome).toMatchObject({
      kind: "plan",
      name: "Christmas Baking (new)",
      slug: "christmas-baking-new",
      proposed: true,
      items: [{ slug: "pernil", label: "Dish" }],
      replaces: {
        slug: "christmas-baking",
        name: "Christmas Baking",
        how: "words",
        before: COOKIES.map((name) => ({ name, label: "Cookie" })),
        call: heldNow[0].id,
        createCall: heldNow[1].id,
      },
    });

    /* The answer: named first, the plan exists, nothing changed, the buttons. */
    const lines = result.text.split("\n");
    expect(lines[0]).toBe(
      "I took “christmas” to be the plan [Christmas Baking](/group/christmas-baking).",
    );
    expect(result.text).toContain(
      "[Christmas Baking](/group/christmas-baking) is already a meal plan, so nothing has changed yet",
    );
    expect(result.text).toContain("1 added, 3 dropped");
    expect(result.text).toContain(
      "- **Replace Christmas Baking** sets its dishes to the new list. Its name, date and tags stay as they are.",
    );
    expect(result.text).toContain(
      "- **Save as a new plan** makes “Christmas Baking (new)” beside it, and leaves Christmas Baking as it is.",
    );
    expect(result.text).toContain("- **Skip** changes nothing.");

    /* Held: nothing written, no plan made. */
    expect(await itemsOf("christmas-baking")).toEqual([
      "my-favorite-spritz-cookies",
      "gingerbread-cookies",
      "double-chocolate-crinkle-cookies",
    ]);
    expect(await groupCount()).toBe(before);
    expect(score(records, result, caseT())).toMatchObject({ matched: true });
  });

  it("Replace: the review runs the held group_set_items and skips the new plan", async () => {
    await seed();
    await christmasBaking();
    const before = await groupCount();
    const { records, job } = await run(
      "replace my Christmas plan with the pernil",
      readOf("the pernil"),
    );
    const [set, create] = heldCalls(records);
    const review = await applyReview(
      job,
      [
        { call: set.id, apply: true },
        { call: create.id, apply: false },
      ],
      { ctx, dir, testing: { allowHosts: ["127.0.0.1"] } },
    );
    expect(
      review.calls.map((call) => [call.tool, call.state, call.error]),
    ).toEqual([
      ["group_set_items", "applied", undefined],
      ["group_create", "discarded", undefined],
    ]);
    expect(await itemsOf("christmas-baking")).toEqual(["pernil"]);
    /* Its name, date and tags stay as they were. */
    const plan = await getGroup(ctx, "christmas-baking");
    expect(plan.group).toMatchObject({
      name: "Christmas Baking",
      tags: ["christmas"],
      date: 2_000,
    });
    expect(await groupCount()).toBe(before);
  });

  it("Save as a new plan: the review makes the group and leaves the old one as it was", async () => {
    await seed();
    await christmasBaking();
    const before = await groupCount();
    const { records, job } = await run(
      "swap out my Christmas plan for the pernil",
      readOf("the pernil"),
    );
    const [set, create] = heldCalls(records);
    const review = await applyReview(
      job,
      [
        { call: set.id, apply: false },
        { call: create.id, apply: true },
      ],
      { ctx, dir, testing: { allowHosts: ["127.0.0.1"] } },
    );
    expect(review.calls.map((call) => [call.tool, call.state])).toEqual([
      ["group_set_items", "discarded"],
      ["group_create", "applied"],
    ]);
    expect(await groupCount()).toBe(before + 1);
    expect(await itemsOf("christmas-baking-new")).toEqual(["pernil"]);
    expect(await itemsOf("christmas-baking")).toEqual([
      "my-favorite-spritz-cookies",
      "gingerbread-cookies",
      "double-chocolate-crinkle-cookies",
    ]);
  });

  it("never saves both: one Save with both is refused whole, and the second after the first", async () => {
    await seed();
    await christmasBaking();
    const before = await groupCount();
    const { records, job } = await run(
      "replace my Christmas plan with the pernil",
      readOf("the pernil"),
    );
    const [set, create] = heldCalls(records);
    const options = { ctx, dir, testing: { allowHosts: ["127.0.0.1"] } };
    await expect(
      applyReview(
        job,
        [
          { call: set.id, apply: true },
          { call: create.id, apply: true },
        ],
        options,
      ),
    ).rejects.toThrow(/two choices for one change: save one of them/);
    /* Nothing ran. */
    expect(await itemsOf("christmas-baking")).toHaveLength(3);
    expect(await groupCount()).toBe(before);
    /* Replace alone, then the new plan: refused. */
    await applyReview(job, [{ call: set.id, apply: true }], options);
    await expect(
      applyReview(job, [{ call: create.id, apply: true }], options),
    ).rejects.toThrow(/two choices for one change/);
    expect(await groupCount()).toBe(before);
    /* Skipping the other is still fine. */
    const review = await applyReview(
      job,
      [{ call: create.id, apply: false }],
      options,
    );
    expect(review.calls.map((call) => call.state)).toEqual([
      "applied",
      "discarded",
    ]);
  });

  it("makes an ordinary new plan when no plan has that name, and says so", async () => {
    await seed();
    await christmasBaking();
    const { result, records } = await run(
      "replace my Easter plan with the pernil",
      readOf("the pernil"),
    );
    expect(held(records).map((call) => call.tool)).toEqual(["group_create"]);
    expect(planOf(result)).toMatchObject({ kind: "plan", proposed: true });
    expect(planOf(result)?.replaces).toBeUndefined();
    expect(result.text.split("\n")[0]).toBe(
      "I couldn't find a meal plan called “easter”, so there was nothing to replace: this is a new plan instead.",
    );
    expect(result.text).toContain("A meal plan, held for your OK");
  });

  it("holds nothing, and names them, when the name could be several plans", async () => {
    await seed();
    await createGroup(ctx, {
      name: "Christmas Eve",
      kind: "meal-plan",
      items: ["pernil"],
    });
    await createGroup(ctx, {
      name: "Christmas Day",
      kind: "meal-plan",
      items: ["roast-turkey"],
    });
    const before = await groupCount();
    const { result, records, calls } = await run(
      "replace my Christmas plan with the pernil",
      readOf("the pernil"),
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(result.outcome).toMatchObject({ kind: "plan", changes: [] });
    expect(result.text).toContain("“christmas” could be more than one plan:");
    expect(result.text).toContain("[Christmas Eve](/group/christmas-eve)");
    expect(result.text).toContain("[Christmas Day](/group/christmas-day)");
    expect(result.text).toContain("I changed nothing and made no plan");
    expect(await groupCount()).toBe(before);
    expect((result.outcome as ChangesOutcome).changes).toEqual([]);
  });

  it("holds nothing on a run that writes as it goes (the CLI), and says why", async () => {
    await seed();
    await christmasBaking();
    const before = await groupCount();
    const { result, records } = await run(
      "replace my Christmas plan with the pernil",
      readOf("the pernil"),
      { hold: false },
    );
    expect(
      records.filter(
        (record) =>
          record.type === "message" &&
          record.message.role === "assistant" &&
          record.message.toolCalls.some((call) =>
            ["group_set_items", "group_create"].includes(call.name),
          ),
      ),
    ).toEqual([]);
    expect(result.text).toContain(
      "replacing a plan waits for your OK on the curator page",
    );
    expect(planOf(result)?.replaces?.call).toBeUndefined();
    expect(await itemsOf("christmas-baking")).toHaveLength(3);
    expect(await groupCount()).toBe(before);
  });

  it("still makes a plain plan for “plan Christmas with the pernil”", async () => {
    await seed();
    await christmasBaking();
    const { result, records } = await run(
      "plan Christmas with the pernil",
      readOf("the pernil"),
    );
    expect(held(records).map((call) => call.tool)).toEqual(["group_create"]);
    expect(planOf(result)?.replaces).toBeUndefined();
  });

  it("the open loop can't call group_set_items: it isn't offered, and a call is refused", async () => {
    await seed();
    await christmasBaking();
    const scripted: ChatToolsResult[] = [
      {
        message: {
          role: "assistant",
          text: "",
          toolCalls: [
            {
              id: "m1",
              name: "group_set_items",
              input: { group: "christmas-baking", items: ["pernil"] },
            },
          ],
        },
        stop: "tool_use",
        usage: emptyUsage(),
        model: "scripted",
        api: "ollama",
        durationMs: 1,
      },
      {
        message: { role: "assistant", text: "done", toolCalls: [] },
        stop: "end",
        usage: emptyUsage(),
        model: "scripted",
        api: "ollama",
        durationMs: 1,
      },
    ];
    let turn = 0;
    const offered: string[][] = [];
    const { records } = await run(
      "replace my Christmas plan with the pernil",
      {},
      {
        intent: "any",
        model: async (request) => {
          offered.push(request.tools.map((tool) => tool.name));
          return scripted[turn++];
        },
      },
    );
    expect(offered[0]).not.toContain("group_set_items");
    const start = records.find((record) => record.type === "start");
    expect(start && "tools" in start ? start.tools : []).not.toContain(
      "group_set_items",
    );
    /* The call answered an error, held nothing, wrote nothing. */
    const answer = historyOf(records).find(
      (message) => message.role === "tool" && message.toolCallId === "m1",
    );
    expect(answer).toMatchObject({ role: "tool", isError: true });
    expect(heldCalls(records)).toEqual([]);
    expect(await itemsOf("christmas-baking")).toHaveLength(3);
  });
});

describe("the case file's case t", () => {
  it("parses t as a change case: one group_set_items, one group_create, nothing else", () => {
    const t = parseCases(caseFile).find((each) => each.id === "t");
    expect(t).toMatchObject({
      kind: "change",
      ask: "replace my Christmas plan with the pernil and a dessert",
      tool: "group_set_items",
      input: { group: "christmas-baking" },
      alsoHeld: ["group_create"],
      onlyHeld: true,
    });
  });
});
