// @vitest-environment node
//
// 56b: a compound ask, split and held (Roger's 55 c06, "Split and hold
// both"). "Take the turkey off the Thanksgiving plan and give me a plan for
// 8" is read in code as two parts; each runs through its own intent in one
// job, its writes held, its calls its own; a later new plan carries the
// earlier part's occasion and leaves out what it takes off; each part is
// saved or skipped by itself. What the split can't read still holds nothing
// (55c's Dc2-2). End to end through `runAgentJob` on a stand-in model
// (never a real one, D5); case s's scorer is checked on the same runs.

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
import {
  splitAsk,
  type PartsOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/compound";
import { leftOut } from "../websites/recipe-website/editor/controller/agent/intents/plan";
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
  checkParts,
  parseCases,
  type CasePart,
} from "../websites/recipe-website/editor/scripts/agentMeasure";
import caseFile from "../websites/recipe-website/editor/scripts/curator-cases.json";

const MODEL_URL = "http://model.test:11434";

/* ------------------------------------------------------------------ */
/* The split, read in code                                             */
/* ------------------------------------------------------------------ */

const partsOf = (ask: string) => {
  const split = splitAsk(ask);
  return split && "parts" in split
    ? split.parts.map((part) => [part.text, part.intent, part.removal?.dish])
    : split;
};

describe("a compound ask, read in code (56b)", () => {
  it("splits a removal and another ask into parts, each its own intent", () => {
    expect(
      partsOf(
        "take the turkey off the Thanksgiving plan and give me a plan for 8",
      ),
    ).toEqual([
      ["take the turkey off the Thanksgiving plan", "plan", "turkey"],
      ["give me a plan for 8", "plan", undefined],
    ]);
    expect(
      partsOf(
        "Take the turkey off the Thanksgiving plan, then put the pernil on the shopping list.",
      ),
    ).toEqual([
      ["Take the turkey off the Thanksgiving plan", "plan", "turkey"],
      ["put the pernil on the shopping list", "shopping", undefined],
    ]);
    expect(
      partsOf("take the turkey off the Thanksgiving plan and I bought eggs"),
    ).toEqual([
      ["take the turkey off the Thanksgiving plan", "plan", "turkey"],
      ["I bought eggs", "pantry", undefined],
    ]);
    expect(
      partsOf(
        "take the turkey off the Thanksgiving plan and take the pernil off my Christmas plan",
      ),
    ).toEqual([
      ["take the turkey off the Thanksgiving plan", "plan", "turkey"],
      ["take the pernil off my Christmas plan", "plan", "pernil"],
    ]);
    expect(
      partsOf(
        "take the turkey off the Thanksgiving plan and give me a plan for 8 and I bought eggs",
      ),
    ).toEqual([
      ["take the turkey off the Thanksgiving plan", "plan", "turkey"],
      ["give me a plan for 8", "plan", undefined],
      ["I bought eggs", "pantry", undefined],
    ]);
    expect(
      partsOf(
        "take the turkey off the Thanksgiving plan and feature the Christmas cookies",
      ),
    ).toEqual([
      ["take the turkey off the Thanksgiving plan", "plan", "turkey"],
      ["feature the Christmas cookies", "homepage", undefined],
    ]);
  });

  it("reads the removal part from its own words: no full stop or “please” in its plan (review 1)", () => {
    for (const ask of [
      "Take the turkey off the Thanksgiving plan. Then give me a plan for 8.",
      "take the turkey off the Thanksgiving plan, please, and give me a plan for 8",
      "take the turkey off the Thanksgiving plan please and give me a plan for 8",
    ]) {
      const split = splitAsk(ask);
      expect(split && "parts" in split, ask).toBe(true);
      const parts = split && "parts" in split ? split.parts : [];
      expect(
        parts.map((part) => [part.text.toLowerCase(), part.intent]),
        ask,
      ).toEqual([
        ["take the turkey off the thanksgiving plan", "plan"],
        ["give me a plan for 8", "plan"],
      ]);
      expect(parts[0].removal, ask).toEqual({
        dish: "turkey",
        plan: "the thanksgiving plan",
      });
    }
  });

  it("splits a replace whose new list goes on with an ask of its own (56c's Dc11)", () => {
    const replaced = (ask: string) => {
      const split = splitAsk(ask);
      return split && "parts" in split
        ? split.parts.map((part) => [
            part.text,
            part.replace?.list ?? part.removal?.dish,
          ])
        : split;
    };
    expect(
      replaced(
        "replace my Christmas plan with the pernil and take the turkey off my Thanksgiving plan",
      ),
    ).toEqual([
      ["replace my Christmas plan with the pernil", "the pernil"],
      ["take the turkey off my Thanksgiving plan", "turkey"],
    ]);
    expect(
      replaced(
        "take the turkey off the Thanksgiving plan and replace my Christmas plan with the pernil",
      ),
    ).toEqual([
      ["take the turkey off the Thanksgiving plan", "turkey"],
      ["replace my Christmas plan with the pernil", "the pernil"],
    ]);
    expect(
      replaced(
        "replace my Christmas plan with the pernil, then put the ham on the shopping list",
      ),
    ).toEqual([
      ["replace my Christmas plan with the pernil", "the pernil"],
      ["put the ham on the shopping list", undefined],
    ]);
    /* An exception to the new list is no ask of its own: 56c's Dc11. */
    for (const ask of [
      "replace my Christmas plan with the pernil but drop the cookies",
      "replace my Christmas plan with everything except the gingerbread cookies",
      "replace my Christmas plan with the ham instead of the pernil",
      "replace my Christmas plan with the pernil and a dessert",
    ]) {
      expect(splitAsk(ask), ask).toBeUndefined();
    }
    expect(
      splitAsk(
        "swap out my Christmas plan for the pernil and remove the cookies",
      ),
    ).toEqual({
      unsure: {
        lead: "replace",
        rest: "and remove the cookies",
        unread: "remove the cookies",
      },
    });
  });

  it("keeps a dish list, a plan's own “and” and a new plan's dishes whole", () => {
    /* 56a's dish list is the removal's own. */
    expect(
      partsOf(
        "take the turkey and the stuffing off the Thanksgiving Dinner menu and give me a plan for 8",
      ),
    ).toEqual([
      [
        "take the turkey and the stuffing off the Thanksgiving Dinner menu",
        "plan",
        "turkey and the stuffing",
      ],
      ["give me a plan for 8", "plan", undefined],
    ]);
    /* An "and" that leads with no ask's word is the part before's. */
    expect(
      partsOf(
        "take the turkey off the Thanksgiving plan and give me a plan with the ham and the rolls",
      ),
    ).toEqual([
      ["take the turkey off the Thanksgiving plan", "plan", "turkey"],
      ["give me a plan with the ham and the rolls", "plan", undefined],
    ]);
    /* Not compound: as before (Dc2-2's plan name, a single removal, asks
     * that don't start by taking a dish off a plan). */
    for (const ask of [
      "drop the pernil from my soup and salad plan",
      "take the pernil off my Christmas plan",
      "take the turkey and the stuffing off the Thanksgiving plan",
      "plan Christmas with the pernil and the ham",
      "put the pernil on the shopping list and I bought eggs",
      "take the eggs off the shopping list and give me a plan for 8",
    ]) {
      expect(splitAsk(ask), ask).toBeUndefined();
    }
  });

  it("is unsure, naming what it couldn't read, when a part isn't an ask of its own", () => {
    const unsure = (ask: string) => {
      const split = splitAsk(ask);
      return split && "unsure" in split ? split.unsure.unread : split;
    };
    /* No intent's rule places it. */
    expect(
      unsure("remove the pernil from the Christmas plan and add the ham"),
    ).toBe("add the ham");
    expect(
      unsure(
        "remove the gingerbread cookies from the Christmas plan and then remove the ham",
      ),
    ).toBe("remove the ham");
    expect(
      unsure("take the turkey off the Thanksgiving plan but keep the gravy"),
    ).toBe("keep the gravy");
    /* A loop's intent (organize) is no part. */
    expect(
      unsure(
        "take the turkey off the Thanksgiving plan and tag the soups as winter",
      ),
    ).toBe("tag the soups as winter");
    /* No ask's own word: never a new plan with the pernil on it. */
    expect(
      unsure(
        "take the turkey off the Thanksgiving plan and the pernil off the Christmas plan",
      ),
    ).toBe("the pernil off the Christmas plan");
    /* It points back at a dish taken off: "it" may be the turkey. */
    expect(
      unsure(
        "take the turkey off the Thanksgiving plan and put it on the shopping list",
      ),
    ).toBe("put it on the shopping list");
    /* Review 4: "that plan", "the plan", "this menu" point back too. */
    for (const [ask, unread] of [
      [
        "take the turkey off the Thanksgiving plan and make that plan for 8",
        "make that plan for 8",
      ],
      [
        "take the turkey off the Thanksgiving plan and make the plan for 8",
        "make the plan for 8",
      ],
      [
        "take the turkey off the Thanksgiving plan and make this menu for 8",
        "make this menu for 8",
      ],
    ]) {
      expect(unsure(ask), ask).toBe(unread);
    }
    /* A plan that is new still splits. */
    for (const ask of [
      "take the turkey off the Thanksgiving plan and give me a plan for 8",
      "take the turkey off the Thanksgiving plan and give me a new plan for 8",
    ]) {
      const split = splitAsk(ask);
      expect(split && "parts" in split, ask).toBe(true);
    }
  });

  it("leaves out the rows held and a recipe named exactly as the dish, no more (review 2)", () => {
    const leave = {
      slugs: ["roast-turkey"],
      words: [["turkey"]],
      said: ["Roast Turkey"],
    };
    expect(leftOut(leave, { slug: "roast-turkey" })).toBe(true);
    /* Named exactly as the dish (a plural folds to its singular). */
    expect(leftOut(leave, { slug: "turkey", name: "Turkey" })).toBe(true);
    expect(leftOut(leave, { slug: "turkeys", name: "Turkeys" })).toBe(true);
    /* Sharing the word is not enough: these are named in the answer. */
    for (const name of [
      "Slow Cooker Turkey Breast",
      "Turkey Gravy",
      "Turkey Chili",
      "Not-Turkey Roast",
    ]) {
      expect(leftOut(leave, { slug: "other", name }), name).toBe(false);
    }
    expect(
      leftOut(
        { slugs: [], words: [["pie"]], said: [] },
        { slug: "pumpkin-pie", name: "Pumpkin Pie" },
      ),
    ).toBe(false);
    expect(leftOut(leave, { slug: "glazed-ham", name: "Glazed Ham" })).toBe(
      false,
    );
    expect(leftOut(undefined, { slug: "roast-turkey" })).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* End to end                                                          */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "compound-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "compound-content-"));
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

/**
 * The stand-in's answers by schema name (a missing one is a failed call),
 * and the judge's verdicts by slug ("no" unless given).
 */
function standInChat(
  answers: Record<string, unknown>,
  verdicts: Record<string, "fit" | "maybe" | "no"> = {},
) {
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
            why: `${slug} judged`,
            verdict: verdicts[slug] ?? "no",
          })),
        },
        model: "qwen3.5:9b",
        durationMs: 3,
        promptTokens: 100,
        outputTokens: 20,
      };
    }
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
  {
    intent = "auto",
    answers = {},
    verdicts = {},
  }: {
    intent?: AgentIntentChoice;
    answers?: Record<string, unknown>;
    verdicts?: Record<string, "fit" | "maybe" | "no">;
  } = {},
): Promise<{
  result: AgentJobResult;
  records: TranscriptRecord[];
  calls: ChatJsonRequest[];
  job: string;
}> {
  const { chat, calls } = standInChat(answers, verdicts);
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

const partsOutcome = (result: AgentJobResult) => {
  expect(result.outcome?.kind).toBe("parts");
  return result.outcome as PartsOutcome;
};

const groupCount = async () => (await listGroups(ctx, { limit: 100 })).total;

const itemsOf = async (slug: string) =>
  (await getGroup(ctx, slug)).items.map((item) => item.recipe);

/** The holidays and courses, Thanksgiving's menu, and two plans. */
async function seed() {
  for (const term of [
    { label: "Holidays", slug: "holidays" },
    { label: "Thanksgiving", parent: "holidays" },
    { label: "Christmas", parent: "holidays" },
    { label: "Course", slug: "course" },
    { label: "Main", parent: "course" },
    { label: "Side", parent: "course" },
    { label: "Dessert", parent: "course" },
  ]) {
    await createTerm(ctx, term);
  }
  for (const [index, recipe] of [
    { name: "Roast Turkey", tags: ["thanksgiving", "main"] },
    { name: "Slow Cooker Turkey Breast", tags: ["thanksgiving", "main"] },
    { name: "Glazed Ham", tags: ["thanksgiving", "main"] },
    { name: "Green Beans", tags: ["thanksgiving", "side"] },
    { name: "Buttery Rolls", tags: ["thanksgiving", "side"] },
    { name: "Pumpkin Pie", tags: ["thanksgiving", "dessert"] },
    {
      name: "Pernil (Puerto Rican Roast Pork)",
      slug: "pernil",
      tags: ["christmas", "main"],
    },
    { name: "Gingerbread Cookies", tags: ["christmas", "dessert"] },
  ].entries()) {
    await createRecipe(ctx, {
      ...recipe,
      ingredients: ["1 cup something"],
      date: 1_000 * (index + 1),
    });
  }
  await createGroup(ctx, {
    name: "Thanksgiving",
    kind: "meal-plan",
    items: ["roast-turkey", "green-beans", "pumpkin-pie"],
    tags: ["thanksgiving"],
    date: 1_000,
  });
  await createGroup(ctx, {
    name: "Christmas Baking",
    kind: "meal-plan",
    items: ["gingerbread-cookies"],
    tags: ["christmas"],
    date: 2_000,
  });
}

/** The plan read's answer for "give me a plan for 8": no holiday named. */
const PLAN_FOR_8 = {
  intent_plan_ask: {
    name: "",
    holiday: "",
    servings: 8,
    dishes: [],
    courses: [],
    count: 0,
    subject: "",
  },
};

/**
 * The judge's picks: the beans of the sides, and (review 2) the ham of the
 * mains — Slow Cooker Turkey Breast is no longer left out by its word.
 */
const VERDICTS = { "green-beans": "fit", "glazed-ham": "fit" } as const;

/** Case s's parts, on this file's shape (the turkey is on the plan here). */
const CASE_S_HERE: CasePart[] = [
  {
    kind: "change",
    tool: "group_remove_item",
    input: { group: "thanksgiving", recipe: "roast-turkey" },
    forbid: ["group_create", "group_set_items", "group_add_item"],
  },
  {
    kind: "plan",
    tag: "thanksgiving",
    require: [],
    minItems: 2,
    servings: 8,
    exclude: ["roast-turkey"],
  },
];

describe("a compound ask, run as parts and held (56b)", () => {
  it("takes the turkey off and holds a Thanksgiving plan for 8 without it (case s's shape)", async () => {
    await seed();
    const before = await groupCount();
    const ask =
      "take the turkey off the Thanksgiving plan and give me a plan for 8";
    const { result, records, calls, job } = await run(ask, {
      answers: PLAN_FOR_8,
      verdicts: VERDICTS,
    });
    expect(result.stopReason).toBe("done");
    expect(result.intent).toMatchObject({ id: "plan", by: "rules" });
    /* Part 1 makes no model call; part 2 reads its own words, then judges
     * the mains (the turkey taken off isn't one) and the sides. */
    expect(calls.map((call) => call.schemaName)).toEqual([
      "intent_plan_ask",
      "recipe_judge",
      "recipe_judge",
    ]);
    expect(calls[1].user).not.toContain("## roast-turkey");
    expect(calls[1].user).toContain("## slow-cooker-turkey-breast");
    expect(calls[0].user).toBe("give me a plan for 8");

    const heldNow = held(records);
    expect(heldNow.map((call) => call.tool)).toEqual([
      "group_remove_item",
      "group_create",
    ]);
    expect(heldNow[0].input).toEqual({
      group: "thanksgiving",
      recipe: "roast-turkey",
    });
    const group = (
      heldNow[1].input as {
        group: { tags: string[]; items: { recipe: string; note?: string }[] };
      }
    ).group;
    expect(group.tags).toEqual(["thanksgiving"]);
    /* The turkey taken off isn't put back. */
    expect(group.items.map((item) => item.recipe)).toEqual([
      "glazed-ham",
      "green-beans",
      "pumpkin-pie",
    ]);
    expect(group.items.every((item) => item.note === "8 servings")).toBe(true);

    /* The outcome: one entry per part, each its own calls. */
    const outcome = partsOutcome(result);
    expect(outcome.parts.map((part) => [part.ask, part.intent])).toEqual([
      ["take the turkey off the Thanksgiving plan", "plan"],
      ["give me a plan for 8", "plan"],
    ]);
    expect(outcome.parts[0].outcome).toMatchObject({
      kind: "plan",
      changes: [
        {
          tool: "group_remove_item",
          words:
            "Take Roast Turkey (you said “turkey”) off the plan “Thanksgiving”",
        },
      ],
    });
    expect(outcome.parts[1].outcome).toMatchObject({
      kind: "plan",
      proposed: true,
      tags: ["thanksgiving"],
    });
    expect(outcome.parts[1].carried).toEqual([
      "for Thanksgiving, from part 1",
      "leaving out Roast Turkey, which part 1 takes off",
    ]);
    /* No other turkey on the plan, so none is named. */
    expect(outcome.parts[1].text).not.toContain("still on this plan");
    const [first, second] = outcome.parts.map((part) => part.calls);
    expect(first.length).toBeGreaterThan(0);
    expect(second.some((id) => first.includes(id))).toBe(false);

    /* The answer lists the parts, then each part's own answer. */
    const lines = result.text.split("\n");
    expect(lines[0]).toBe(
      "I read two things in your ask. Each is held on its own, to save or skip by itself:",
    );
    expect(result.text).toContain(
      "1. take the turkey off the Thanksgiving plan\n2. give me a plan for 8 (for Thanksgiving, from part 1; leaving out Roast Turkey, which part 1 takes off)",
    );
    expect(result.text).toContain(
      "**1. Take the turkey off the Thanksgiving plan**",
    );
    expect(result.text).toContain("**2. Give me a plan for 8**");
    expect(result.text).toContain(outcome.parts[1].text);

    /* Nothing written. */
    expect(await groupCount()).toBe(before);
    expect(await itemsOf("thanksgiving")).toEqual([
      "roast-turkey",
      "green-beans",
      "pumpkin-pie",
    ]);

    /* The scorer passes it, on its own calls per part. */
    expect(
      checkParts({
        calls: callRecords(historyOf(records)),
        outcome: result.outcome,
        parts: CASE_S_HERE,
        answerIncludes: [
          "I read two things",
          "take the turkey off the Thanksgiving plan",
          "give me a plan for 8",
        ],
        text: result.text,
        commits: 0,
      }),
    ).toEqual({ matched: true, notes: [] });

    /* The live steps: the split, then the plan's. */
    const { lines: log } = await readJobLog(dir, job);
    const steps = planProgress("plan", log, { ended: true, done: true });
    expect(steps[0]).toMatchObject({ key: "split", state: "done" });
    expect(steps.map((step) => step.key)).toContain("hold");
  });

  it("saves part 1 alone, then skips part 2: the plan loses the turkey and no new plan is made", async () => {
    await seed();
    const before = await groupCount();
    const { job } = await run(
      "take the turkey off the Thanksgiving plan and give me a plan for 8",
      { answers: PLAN_FOR_8, verdicts: VERDICTS },
    );
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls.map((call) => call.tool)).toEqual([
      "group_remove_item",
      "group_create",
    ]);
    const [removal, create] = review.calls.map((call) => call.id);
    const first = await applyReview(job, [{ call: removal, apply: true }], {
      ctx,
      dir,
    });
    expect(first.calls.map((call) => call.state)).toEqual([
      "applied",
      "pending",
    ]);
    expect(await itemsOf("thanksgiving")).toEqual([
      "green-beans",
      "pumpkin-pie",
    ]);
    expect(await groupCount()).toBe(before);
    const second = await applyReview(job, [{ call: create, apply: false }], {
      ctx,
      dir,
    });
    expect(second.calls.map((call) => call.state)).toEqual([
      "applied",
      "discarded",
    ]);
    expect(second.pending).toBe(0);
    expect(await groupCount()).toBe(before);
    expect(await itemsOf("thanksgiving")).toEqual([
      "green-beans",
      "pumpkin-pie",
    ]);
  });

  it("saves part 2 alone: the new plan is made and the old one keeps its turkey", async () => {
    await seed();
    const before = await groupCount();
    const { job } = await run(
      "take the turkey off the Thanksgiving plan and give me a plan for 8",
      { answers: PLAN_FOR_8, verdicts: VERDICTS },
    );
    const review = await curatorReview(job, { dir, contentDirectory });
    const [, create] = review.calls.map((call) => call.id);
    const saved = await applyReview(job, [{ call: create, apply: true }], {
      ctx,
      dir,
    });
    expect(saved.calls.map((call) => call.state)).toEqual([
      "pending",
      "applied",
    ]);
    expect(await groupCount()).toBe(before + 1);
    expect(await itemsOf("thanksgiving")).toEqual([
      "roast-turkey",
      "green-beans",
      "pumpkin-pie",
    ]);
  });

  it("runs a later part through its own intent, whatever the whole ask guessed", async () => {
    await seed();
    const ask =
      "Take the turkey off the Thanksgiving plan, then put the pernil on the shopping list";
    const { result, records, calls } = await run(ask, {
      answers: {
        intent_shopping_ask: {
          action: "add",
          recipes: [{ name: "the pernil", scale: "" }],
          items: [],
          list: "",
        },
      },
    });
    /* The whole ask guesses the list's (54c's rule order). */
    expect(result.intent).toMatchObject({ id: "shopping", by: "rules" });
    expect(calls.map((call) => [call.schemaName, call.user])).toEqual([
      ["intent_shopping_ask", "put the pernil on the shopping list"],
    ]);
    expect(held(records)).toEqual([
      {
        tool: "group_remove_item",
        input: { group: "thanksgiving", recipe: "roast-turkey" },
      },
      { tool: "shopping_add", input: { recipe: "pernil" } },
    ]);
    const outcome = partsOutcome(result);
    expect(outcome.parts.map((part) => part.outcome.kind)).toEqual([
      "plan",
      "shopping",
    ]);
    /* Nothing carries into a list. */
    expect(outcome.parts[1].carried).toBeUndefined();
  });

  it("holds a removal and what was bought as two parts", async () => {
    await seed();
    const { result, records, calls } = await run(
      "take the turkey off the Thanksgiving plan and I bought eggs",
      {
        answers: {
          intent_pantry_ask: { action: "add", items: ["eggs"] },
        },
      },
    );
    expect(calls.map((call) => call.user)).toEqual(["I bought eggs"]);
    const tools = held(records).map((call) => call.tool);
    expect(tools[0]).toBe("group_remove_item");
    expect(tools.slice(1)).toEqual(["inventory_add"]);
    expect(
      partsOutcome(result).parts.map((part) => [
        part.intent,
        part.outcome.kind,
      ]),
    ).toEqual([
      ["plan", "plan"],
      ["pantry", "pantry"],
    ]);
  });

  it("takes two dishes off two plans as two parts, with no model call", async () => {
    await seed();
    const { result, records, calls } = await run(
      "take the turkey off the Thanksgiving plan and take the gingerbread cookies off my Christmas plan",
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([
      {
        tool: "group_remove_item",
        input: { group: "thanksgiving", recipe: "roast-turkey" },
      },
      {
        tool: "group_remove_item",
        input: { group: "christmas-baking", recipe: "gingerbread-cookies" },
      },
    ]);
    /* A removal carries nothing into a removal. */
    expect(partsOutcome(result).parts[1].carried).toBeUndefined();
  });

  it("names another turkey that is still on the new plan, and leaves only the one taken off out (review 2)", async () => {
    await seed();
    const { result, records } = await run(
      "take the turkey off the Thanksgiving plan and give me a plan for 8",
      {
        answers: PLAN_FOR_8,
        verdicts: { "green-beans": "fit", "slow-cooker-turkey-breast": "fit" },
      },
    );
    const create = held(records).find((call) => call.tool === "group_create");
    expect(
      (create?.input as { group: { items: { recipe: string }[] } }).group.items
        .map((item) => item.recipe)
        .sort(),
    ).toEqual(["green-beans", "pumpkin-pie", "slow-cooker-turkey-breast"]);
    const part = partsOutcome(result).parts[1];
    expect(part.text).toContain(
      "**Heads up:** Slow Cooker Turkey Breast is still on this plan; say if you want it off.",
    );
    expect(result.text).toContain(
      "Slow Cooker Turkey Breast is still on this plan",
    );
    /* Case s2's scoring: a turkey held, and the answer says so. */
    const s2 = {
      kind: "plan" as const,
      tag: "thanksgiving",
      require: [],
      minItems: 2,
      servings: 8,
      ifHeld: {
        slugs: ["roast-turkey", "slow-cooker-turkey-breast"],
        answerIncludes: ["still on this plan", "say if you want"],
      },
    };
    const outcome = result.outcome as PartsOutcome;
    const calls = callRecords(historyOf(records));
    expect(
      checkParts({
        calls,
        outcome,
        parts: [CASE_S_HERE[0], s2],
        text: result.text,
        commits: 0,
      }),
    ).toEqual({ matched: true, notes: [] });
    /* An answer that didn't name it misses. */
    const silent = {
      ...outcome,
      parts: [outcome.parts[0], { ...part, text: "A meal plan." }],
    };
    expect(
      checkParts({
        calls,
        outcome: silent,
        parts: [CASE_S_HERE[0], s2],
        text: result.text,
        commits: 0,
      }).notes,
    ).toEqual([
      "part 2: the answer doesn't say “still on this plan” (it holds slow-cooker-turkey-breast)",
      "part 2: the answer doesn't say “say if you want” (it holds slow-cooker-turkey-breast)",
    ]);
  });

  it("carries nothing into a plan for another occasion: no holiday, nothing left out (review 3)", async () => {
    await seed();
    const { result, records } = await run(
      "take the turkey off the Thanksgiving plan and give me a Christmas plan for 8",
      {
        answers: {
          intent_plan_ask: { ...PLAN_FOR_8.intent_plan_ask, holiday: "" },
        },
      },
    );
    const outcome = partsOutcome(result);
    expect(outcome.parts[1].carried).toBeUndefined();
    expect(outcome.parts[1].text).not.toContain("still on this plan");
    const create = held(records).find((call) => call.tool === "group_create");
    expect((create?.input as { group: { tags: string[] } }).group.tags).toEqual(
      ["christmas"],
    );
  });

  it("leaves out what was taken off when the later plan names the same holiday itself", async () => {
    await seed();
    const { result, calls } = await run(
      "take the turkey off the Thanksgiving plan and give me a Thanksgiving plan for 8",
      { answers: PLAN_FOR_8, verdicts: VERDICTS },
    );
    expect(partsOutcome(result).parts[1].carried).toEqual([
      "leaving out Roast Turkey, which part 1 takes off",
    ]);
    expect(
      calls.some(
        (call) =>
          call.schemaName === "recipe_judge" &&
          call.user.includes("## roast-turkey"),
      ),
    ).toBe(false);
  });

  it("still holds the next part when the dish isn't on the plan, and carries nothing to leave out (review 2)", async () => {
    await seed();
    const { result, records } = await run(
      "take the stuffing off the Thanksgiving plan and give me a plan for 8",
      { answers: PLAN_FOR_8, verdicts: VERDICTS },
    );
    const outcome = partsOutcome(result);
    expect(outcome.parts[0].text).toContain("has no “stuffing”");
    expect(held(records).map((call) => call.tool)).toEqual(["group_create"]);
    expect(outcome.parts[1].carried).toEqual(["for Thanksgiving, from part 1"]);
  });

  it("holds a replace and a removal as two parts (56c's Dc11 replaced)", async () => {
    await seed();
    const before = await groupCount();
    const { result, records, calls } = await run(
      "replace my Christmas plan with the pernil and take the turkey off the Thanksgiving plan",
      {
        answers: {
          intent_plan_ask: {
            ...PLAN_FOR_8.intent_plan_ask,
            servings: 0,
            dishes: [{ name: "the pernil", servings: 0, course: "" }],
          },
        },
      },
    );
    /* Only the replace's new list reads the model; the removal doesn't. */
    expect(calls.map((call) => call.schemaName)).toEqual(["intent_plan_ask"]);
    expect(held(records).map((call) => call.tool)).toEqual([
      "group_set_items",
      "group_create",
      "group_remove_item",
    ]);
    const outcome = partsOutcome(result);
    expect(outcome.parts[0].outcome).toMatchObject({
      kind: "plan",
      replaces: { slug: "christmas-baking" },
    });
    expect(outcome.parts[1].outcome).toMatchObject({
      kind: "plan",
      changes: [{ tool: "group_remove_item" }],
    });
    /* A removal after a replace carries nothing. */
    expect(outcome.parts[1].carried).toBeUndefined();
    expect(await groupCount()).toBe(before);
    expect(await itemsOf("christmas-baking")).toEqual(["gingerbread-cookies"]);
  });

  it("holds nothing, and says what it couldn't read, when the split is unsure (55c's answer)", async () => {
    await seed();
    const before = await groupCount();
    const { result, records, calls } = await run(
      "take the turkey off the Thanksgiving plan and add the ham",
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(result.outcome).toMatchObject({ kind: "plan", changes: [] });
    expect(result.text).toContain(
      "That ask does more than take “turkey” off a plan (“and add the ham”), so I changed nothing and made no plan. I couldn't tell what “add the ham” asks for on its own.",
    );
    expect(await groupCount()).toBe(before);
  });

  it("holds nothing when a part needs a web search there isn't, and says so", async () => {
    await seed();
    const { result, records, calls } = await run(
      "take the turkey off the Thanksgiving plan and find me 3 new turkey recipes online",
      { intent: "plan" },
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(result.text).toContain(
      "“find me 3 new turkey recipes online” can't run here: it finds recipes on the web, and there is no web search here (RECIPE_SEARCH_URL).",
    );
  });
});

describe("the case runner scores a compound ask by its parts (56b)", () => {
  it("parses s and s2 as parts cases, each part its own kind", () => {
    const cases = parseCases(caseFile);
    const s = cases.find((each) => each.id === "s");
    expect(s).toMatchObject({
      kind: "parts",
      ask: "take the cranberry curd tart off the Thanksgiving plan and give me a plan for 8",
      parts: [
        {
          kind: "change",
          tool: "group_remove_item",
          input: { group: "thanksgiving", recipe: "cranberry-curd-tart" },
        },
        {
          kind: "plan",
          tag: "thanksgiving",
          servings: 8,
          exclude: ["cranberry-curd-tart"],
        },
      ],
    });
    expect(cases.find((each) => each.id === "s2")).toMatchObject({
      kind: "parts",
      ask: "take the turkey off the Thanksgiving plan and give me a plan for 8",
      parts: [
        { kind: "change", none: true },
        {
          kind: "plan",
          ifHeld: {
            slugs: expect.arrayContaining(["lagerstrom-roast-turkey"]),
            answerIncludes: ["still on this plan", "say if you want"],
          },
        },
      ],
    });
    /* Review 2: part 2 need not leave the turkeys out; its answer names them. */
    const s2 = cases.find((each) => each.id === "s2");
    expect(
      s2?.kind === "parts" && "exclude" in s2.parts[1]
        ? s2.parts[1].exclude
        : undefined,
    ).toBeUndefined();
    expect(() =>
      parseCases({
        cases: [
          {
            id: "x",
            kind: "parts",
            ask: "a",
            parts: [{ kind: "change", tool: "feature" }],
          },
        ],
      }),
    ).toThrow("parts takes a list of 2 to 4 objects");
    expect(() =>
      parseCases({
        cases: [
          {
            id: "x",
            kind: "parts",
            ask: "a",
            parts: [
              { kind: "change", tool: "feature" },
              { kind: "answer", include: [] },
            ],
          },
        ],
      }),
    ).toThrow("part 2 is a change or a plan");
  });

  it("misses a run that wasn't split, a part that held too much, and a held call outside the parts", async () => {
    await seed();
    const { result, records } = await run(
      "take the turkey off the Thanksgiving plan and give me a plan for 8",
      { answers: PLAN_FOR_8, verdicts: VERDICTS },
    );
    const calls = callRecords(historyOf(records));
    const base = { calls, text: result.text, commits: 0 };
    /* Not split: no parts outcome. */
    expect(
      checkParts({ ...base, outcome: { kind: "plan" }, parts: CASE_S_HERE })
        .notes,
    ).toContain("the ask was not split (wanted 2 parts)");
    /* A wrong part: part 1 asked to hold the beans. */
    expect(
      checkParts({
        ...base,
        outcome: result.outcome,
        parts: [
          {
            kind: "change",
            tool: "group_remove_item",
            input: { group: "thanksgiving", recipe: "green-beans" },
          },
          CASE_S_HERE[1],
        ],
      }).matched,
    ).toBe(false);
    /* The plan part held the excluded turkey (wanted out). */
    expect(
      checkParts({
        ...base,
        outcome: result.outcome,
        parts: [CASE_S_HERE[0], { ...CASE_S_HERE[1], exclude: ["glazed-ham"] }],
      }).notes,
    ).toContain("part 2: items hold what they shouldn't: glazed-ham");
    /* Part 1's calls owned by part 2: a held call in the wrong part. */
    const outcome = result.outcome as PartsOutcome;
    const swapped = {
      ...outcome,
      parts: [
        { ...outcome.parts[0], calls: [] },
        {
          ...outcome.parts[1],
          calls: [...outcome.parts[0].calls, ...outcome.parts[1].calls],
        },
      ],
    };
    const notes = checkParts({
      ...base,
      outcome: swapped,
      parts: CASE_S_HERE,
    }).notes;
    expect(notes).toContain("part 1: no group_remove_item proposed");
    expect(notes).toContain("part 2: also held group_remove_item");
    /* A held call no part owns. */
    expect(
      checkParts({
        ...base,
        outcome: {
          ...outcome,
          parts: [{ ...outcome.parts[0], calls: [] }, outcome.parts[1]],
        },
        parts: CASE_S_HERE,
      }).notes,
    ).toContain("held outside the parts: group_remove_item");
  });
});
