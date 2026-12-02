// @vitest-environment node
//
// 57c (Roger's 56 c02, "Maybe prompt for a name pre-filled with a
// suggestion?"): a held new plan (`group_create`) is saved under the name
// the person gives in the card's name field. `applyReview` checks the name
// — never trusting the client — trims it, bounds it (`PLAN_NAME_MAX`), keeps
// the suggestion for a blank one, refuses the name of a plan you have (Dc6,
// 409), and saves the plan at a slug that follows
// the name and is free at apply time, so it never overwrites a group; the
// review says where it went (`savedAs`). A held plan comes from 56c's
// replace ask, run end to end through `runAgentJob` on a stand-in model
// (never a real one, D5): it holds Replace (`group_set_items`) and Save as a
// new plan (`group_create` "Christmas Baking (new)").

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
  decisionsNote,
  heldCalls,
  PLAN_NAME_MAX,
  savedPlan,
  type HeldCall,
  type HeldDecision,
} from "../websites/recipe-website/editor/controller/agent/held";
import {
  applyReview,
  curatorReview,
} from "../websites/recipe-website/editor/controller/agent/review";
import { newPlanName } from "../websites/recipe-website/editor/controller/agent/intents/planReplace";
import { readDecisions } from "../websites/recipe-website/editor/controller/agent/reviewStore";
import {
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
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";

const MODEL_URL = "http://model.test:11434";
const ASK = "replace my Christmas plan with the pernil";
const SUGGESTED = {
  name: "Christmas Baking (new)",
  slug: "christmas-baking-new",
};

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "plan-name-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "plan-name-content-"));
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

/** The stand-in's one answer: the plan read names the pernil. */
function standInChat() {
  return async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    if (request.schemaName !== "intent_plan_ask") {
      throw new Error(`no stand-in answer for ${request.schemaName}`);
    }
    return {
      data: {
        name: "",
        holiday: "",
        servings: 0,
        dishes: [{ name: "the pernil", servings: 0, course: "" }],
        courses: [],
        count: 0,
        subject: "",
      },
      model: "qwen3.5:9b",
      durationMs: 2,
      promptTokens: 50,
      outputTokens: 10,
    };
  };
}

async function seed() {
  for (const name of [
    "Pernil (Puerto Rican Roast Pork)",
    "Gingerbread Cookies",
    "Sugar Cookies",
  ]) {
    await createRecipe(ctx, {
      name,
      ...(name.startsWith("Pernil") ? { slug: "pernil" } : {}),
      ingredients: ["1 cup something"],
    });
  }
  await createGroup(ctx, {
    name: "Christmas Baking",
    kind: "meal-plan",
    items: ["gingerbread-cookies:Cookie", "sugar-cookies:Cookie"],
    tags: ["christmas"],
    date: 2_000,
  });
}

/** The replace ask, held: Replace and Save as a new plan. */
async function holdPlan(): Promise<{
  job: string;
  set: HeldCall;
  create: HeldCall;
  records: TranscriptRecord[];
}> {
  await seed();
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt: ASK,
    hold: true,
    intent: "auto",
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
        standIn: { chat: standInChat(), preferredSites: [] },
      }),
    { dir, mirror: null },
  );
  expect((outcome.result as AgentJobResult).outcome).toMatchObject({
    kind: "plan",
    ...SUGGESTED,
  });
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  const records = transcriptRecords(text);
  const [set, create] = heldCalls(records);
  expect(set.tool).toBe("group_set_items");
  expect(create.tool).toBe("group_create");
  expect(create.input).toMatchObject({ group: SUGGESTED });
  return { job: outcome.job, set, create, records };
}

const options = () => ({
  ctx,
  dir,
  testing: { allowHosts: ["127.0.0.1"] },
});

const slugs = async () =>
  (await listGroups(ctx, { limit: 100 })).groups
    .map((group) => group.slug)
    .sort();

describe("a new plan named before it is saved (57c)", () => {
  it("saves the plan under the name given, at a slug from that name", async () => {
    const { job, set, create, records } = await holdPlan();
    const review = await applyReview(
      job,
      [
        { call: set.id, apply: false },
        { call: create.id, apply: true, name: "  Pernil   Night " },
      ],
      options(),
    );
    const saved = review.calls.find((call) => call.id === create.id)!;
    expect(saved.state).toBe("applied");
    expect(saved.savedAs).toEqual({
      name: "Pernil Night",
      slug: "pernil-night",
    });
    /* Said by the name it was saved under; its input stays the held one. */
    expect(saved.phrase).toBe("Make the plan “Pernil Night”");
    expect(saved.input).toMatchObject({ group: SUGGESTED });

    const made = await getGroup(ctx, "pernil-night");
    expect(made.group.name).toBe("Pernil Night");
    expect(made.items.map((item) => item.recipe)).toEqual(["pernil"]);
    expect(await slugs()).toEqual(["christmas-baking", "pernil-night"]);

    /* Read again, as a reopened run reads it. */
    const again = await curatorReview(job, { dir, contentDirectory });
    expect(again.calls.find((call) => call.id === create.id)?.savedAs).toEqual({
      name: "Pernil Night",
      slug: "pernil-night",
    });
    /* A follow-up's model hears where it went. */
    const calls = heldCalls(records);
    const note = decisionsNote(calls, await readDecisions(dir, calls));
    expect(note).toContain(
      "approved and written as the plan “Pernil Night” (slug pernil-night)",
    );
  });

  it("keeps the suggestion for a blank name", async () => {
    const { job, set, create } = await holdPlan();
    const review = await applyReview(
      job,
      [
        { call: set.id, apply: false },
        { call: create.id, apply: true, name: "   " },
      ],
      options(),
    );
    const saved = review.calls.find((call) => call.id === create.id)!;
    expect(saved.state).toBe("applied");
    expect(saved.savedAs).toEqual(SUGGESTED);
    expect((await getGroup(ctx, SUGGESTED.slug)).group.name).toBe(
      SUGGESTED.name,
    );
  });

  it("saves the suggestion as held when the name is unchanged, recording no other input", async () => {
    const { job, create } = await holdPlan();
    await applyReview(
      job,
      [{ call: create.id, apply: true, name: SUGGESTED.name }],
      options(),
    );
    const decision = (await readDecisions(dir, [create])).get(create.id);
    expect(decision?.state).toBe("applied");
    expect(decision?.input).toBeUndefined();
    expect(savedPlan(create, decision)).toEqual(SUGGESTED);
  });

  it("refuses the name of a plan you have (Dc6), folded, before anything runs — 409", async () => {
    const { job, create } = await holdPlan();
    const before = await slugs();
    for (const name of ["Christmas Baking", "  christmas BAKING "]) {
      const refused = applyReview(
        job,
        [{ call: create.id, apply: true, name }],
        options(),
      );
      await expect(refused).rejects.toThrow(
        "You already have a plan called “Christmas Baking”; pick another name.",
      );
      await expect(refused).rejects.toMatchObject({
        code: "slug_conflict",
        details: { groups: ["christmas-baking"] },
      });
    }
    /* A blank name keeps the suggestion — refused too once a plan has it. */
    await createGroup(ctx, {
      name: SUGGESTED.name,
      kind: "meal-plan",
      items: ["sugar-cookies"],
    });
    await expect(
      applyReview(
        job,
        [{ call: create.id, apply: true, name: " " }],
        options(),
      ),
    ).rejects.toThrow(`a plan called “${SUGGESTED.name}”`);
    expect(await slugs()).toEqual([...before, SUGGESTED.slug].sort());
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls.map((call) => call.state)).toEqual([
      "pending",
      "pending",
    ]);
  });

  it("drops invisible format characters and turns control characters into spaces", async () => {
    const { job, create } = await holdPlan();
    const review = await applyReview(
      job,
      [
        {
          call: create.id,
          apply: true,
          name: "​Pernil‍\tNight‮\u0007Feast﻿",
        },
      ],
      options(),
    );
    expect(review.calls.find((call) => call.id === create.id)?.savedAs).toEqual(
      { name: "Pernil Night Feast", slug: "pernil-night-feast" },
    );
  });

  it("keeps the suggestion for a name of invisible characters only", async () => {
    const { job, create } = await holdPlan();
    const review = await applyReview(
      job,
      [{ call: create.id, apply: true, name: "​⁠‎" }],
      options(),
    );
    expect(review.calls.find((call) => call.id === create.id)?.savedAs).toEqual(
      SUGGESTED,
    );
  });

  it("never overwrites a plan: a taken slug is suffixed and the plan there is untouched", async () => {
    const { job, create } = await holdPlan();
    /* Another name, but the existing plan's slug. */
    const review = await applyReview(
      job,
      [{ call: create.id, apply: true, name: "Christmas Baking." }],
      options(),
    );
    const saved = review.calls.find((call) => call.id === create.id)!;
    expect(saved.state).toBe("applied");
    expect(saved.savedAs).toEqual({
      name: "Christmas Baking.",
      slug: "christmas-baking-2",
    });
    const old = await getGroup(ctx, "christmas-baking");
    expect(old.group).toMatchObject({
      name: "Christmas Baking",
      tags: ["christmas"],
      date: 2_000,
    });
    expect(old.items.map((item) => item.recipe)).toEqual([
      "gingerbread-cookies",
      "sugar-cookies",
    ]);
    expect(
      (await getGroup(ctx, "christmas-baking-2")).items.map(
        (item) => item.recipe,
      ),
    ).toEqual(["pernil"]);
  });

  it("finds the slug free at apply time, not when the plan was held", async () => {
    const { job, create } = await holdPlan();
    /* Between the run and the Save, a plan takes the name's slug. */
    await createGroup(ctx, {
      name: "Pernil Night!",
      kind: "meal-plan",
      items: ["sugar-cookies"],
    });
    const review = await applyReview(
      job,
      [{ call: create.id, apply: true, name: "Pernil Night" }],
      options(),
    );
    expect(review.calls.find((call) => call.id === create.id)?.savedAs).toEqual(
      { name: "Pernil Night", slug: "pernil-night-2" },
    );
    expect(
      (await getGroup(ctx, "pernil-night")).items.map((item) => item.recipe),
    ).toEqual(["sugar-cookies"]);
  });

  it("refuses a name on any other call, on a skip, too long, or not text — before anything runs", async () => {
    const { job, set, create } = await holdPlan();
    const before = await slugs();
    await expect(
      applyReview(
        job,
        [{ call: set.id, apply: true, name: "Pernil Night" }],
        options(),
      ),
    ).rejects.toThrow(/Only a new plan is named before it is saved/);
    await expect(
      applyReview(
        job,
        [{ call: create.id, apply: false, name: "Pernil Night" }],
        options(),
      ),
    ).rejects.toThrow(/A name is given only when/);
    await expect(
      applyReview(
        job,
        [{ call: create.id, apply: true, name: "x".repeat(PLAN_NAME_MAX + 1) }],
        options(),
      ),
    ).rejects.toThrow(`${PLAN_NAME_MAX} characters or fewer`);
    await expect(
      applyReview(
        job,
        [{ call: create.id, apply: true, name: 42 as unknown as string }],
        options(),
      ),
    ).rejects.toThrow(/A plan's name is text/);
    /* A refusal in one decision stops the whole Save (48b review). */
    await expect(
      applyReview(
        job,
        [
          { call: set.id, apply: false },
          { call: create.id, apply: true, name: "x".repeat(PLAN_NAME_MAX + 1) },
        ],
        options(),
      ),
    ).rejects.toThrow(/characters or fewer/);
    expect(await slugs()).toEqual(before);
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls.map((call) => call.state)).toEqual([
      "pending",
      "pending",
    ]);
    /* Exactly the bound is fine (surrounding spaces trimmed first). */
    const long = "y".repeat(PLAN_NAME_MAX);
    const saved = await applyReview(
      job,
      [{ call: create.id, apply: true, name: ` ${long} ` }],
      options(),
    );
    expect(saved.calls.find((call) => call.id === create.id)?.savedAs).toEqual({
      name: long,
      slug: long,
    });
  });
});

describe("the suggestion fits the name field (57c review 1)", () => {
  it("shortens a long plan's name so “ (new)” still shows within the bound", () => {
    expect(newPlanName("Christmas Baking")).toBe("Christmas Baking (new)");
    const long = newPlanName(`Christmas ${"really ".repeat(20)}big dinner`);
    expect(long.length).toBeLessThanOrEqual(PLAN_NAME_MAX);
    expect(long.endsWith("… (new)")).toBe(true);
    expect(long.startsWith("Christmas really")).toBe(true);
  });
});

describe("savedPlan and decisionsNote (57c)", () => {
  const call: HeldCall = {
    id: "call_1",
    job: "01JD57C0000000000000000001",
    tool: "group_create",
    input: { group: { name: "Sunday", slug: "sunday", kind: "meal-plan" } },
    held: {},
    t: "2026-12-02T00:00:00.000Z",
  };
  const applied = (extra: Partial<HeldDecision> = {}): HeldDecision => ({
    state: "applied",
    at: 1,
    ...extra,
  });

  it("reads where an applied new plan went, and nothing else", () => {
    expect(savedPlan(call, applied())).toEqual({
      name: "Sunday",
      slug: "sunday",
    });
    expect(
      savedPlan(
        call,
        applied({
          input: { group: { name: "Lazy Sunday", slug: "lazy-sunday" } },
          summary: { commits: 1, groups: ["lazy-sunday"] },
        }),
      ),
    ).toEqual({ name: "Lazy Sunday", slug: "lazy-sunday" });
    expect(savedPlan(call, undefined)).toBeUndefined();
    expect(savedPlan(call, { state: "discarded", at: 1 })).toBeUndefined();
    expect(
      savedPlan({ ...call, tool: "group_set_items" }, applied()),
    ).toBeUndefined();
  });

  it("tells a follow-up the name only when the person changed it", () => {
    expect(decisionsNote([call], new Map([[call.id, applied()]]))).toContain(
      "(call call_1): approved and written.",
    );
    expect(
      decisionsNote(
        [call],
        new Map([
          [
            call.id,
            applied({
              input: { group: { name: "Lazy Sunday", slug: "lazy-sunday" } },
            }),
          ],
        ]),
      ),
    ).toContain(
      "(call call_1): approved and written as the plan “Lazy Sunday” (slug lazy-sunday).",
    );
  });
});
