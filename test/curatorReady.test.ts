// @vitest-environment node
//
// 65i2: "get the pernil ready to cook" on `/curator` (Roger 2026-12-16:
// "Build the curator ask too"). The ask is read in code and the recipe found
// in code (the plan and remove intents' matching); `readyToCook` (65i)
// proposes; one `recipe_update` is held per recipe, stamped with the recipe
// as it stood, and the review's Save fails when the recipe changed since (the
// 56c rule). "X and Y" holds one each; a recipe already ready holds nothing
// and says what is so; an ask it can't read holds nothing. End to end through
// `runAgentJob` on stand-ins (never a real model); cases rc–rc3' scorer on
// the transcripts.

import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { Ingredient } from "../websites/recipe-website/common/controller/types";
import {
  checkUsesAnswer,
  usesOutline,
} from "../websites/recipe-website/common/util/usesSuggestions";
import {
  agentToolset,
  intentToolset,
  INTENT_HELD_ONLY_TOOLS,
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  AGENT_INTENTS,
  guessIntent,
  INTENT_LABELS,
  PLANNED_INTENTS,
  type AgentIntentChoice,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import { splitAsk } from "../websites/recipe-website/editor/controller/agent/intents/compound";
import type { PartsOutcome } from "../websites/recipe-website/editor/controller/agent/intents/compound";
import {
  alreadyReady,
  partsView,
  readyAsk,
  stepsWords,
  type ReadyOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/ready";
import { readyFingerprint } from "../websites/recipe-website/editor/controller/agent/readyStamp";
import {
  heldCalls,
  heldPhrase,
} from "../websites/recipe-website/editor/controller/agent/held";
import { applyReview } from "../websites/recipe-website/editor/controller/agent/review";
import { planProgress } from "../websites/recipe-website/editor/controller/agent/planSteps";
import { curatorWaiting } from "../websites/recipe-website/editor/controller/agent/waiting";
import { curatorWaitingCount } from "../websites/recipe-website/editor/controller/agent/waitingCount";
import { tickable } from "../websites/recipe-website/editor/controller/agent/waitingWalk";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import type { ReadyOptions } from "../websites/recipe-website/editor/controller/curation/readyToCook";
import {
  createRecipe,
  getRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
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
  patchGroupNames,
} from "../websites/recipe-website/editor/scripts/agentMeasure";
import caseFile from "../websites/recipe-website/editor/scripts/curator-cases.json";

const MODEL_URL = "http://model.test:11434";

/* ------------------------------------------------------------------ */
/* The ask, read in code                                               */
/* ------------------------------------------------------------------ */

describe("a ready ask, read in code (65i2)", () => {
  it("reads the recipes from each ready phrasing", () => {
    const cases: [string, string][] = [
      ["get the pernil ready to cook", "the pernil"],
      ["Get the fruit pizza ready to cook.", "the fruit pizza"],
      ["please get my lasagna ready for cook mode", "my lasagna"],
      ["get the pernil all set for the cook view", "the pernil"],
      ["ready the linzer cookies for cook mode", "the linzer cookies"],
      ["set up the pernil for cooking", "the pernil"],
      ["make the fruit pizza cook-ready", "the fruit pizza"],
      [
        "group the ingredients in the citrus curd linzer cookies",
        "the citrus curd linzer cookies",
      ],
      ["group the ingredients and steps of the fruit pizza", "the fruit pizza"],
      ["group the fruit pizza's ingredients", "the fruit pizza"],
      ["split the linzer cookies into parts", "the linzer cookies"],
      ["add groups to the fruit pizza recipe", "the fruit pizza"],
      [
        "get the fruit pizza and the linzer cookies ready to cook",
        "the fruit pizza and the linzer cookies",
      ],
      [
        "Can you get mac and cheese ready to cook so I can make it tonight?",
        "mac and cheese",
      ],
    ];
    for (const [ask, dishes] of cases) {
      expect(readyAsk(ask), ask).toEqual({ dishes });
    }
  });

  it("reads no other ask, and no ask that names no recipe, as a ready ask", () => {
    for (const ask of [
      "plan Christmas with the pernil",
      "take the pernil off my Christmas plan",
      "group my recipes by main ingredient",
      "tag my soups as winter",
      "is the pernil ready to cook?",
      "get it ready to cook",
      "what can I make?",
      "find 3 pulled pork recipes",
    ]) {
      expect(readyAsk(ask), ask).toBeUndefined();
    }
  });

  it("is guessed by the rules, and steals no other intent's ask", () => {
    for (const ask of [
      "get the pernil ready to cook",
      "ready my lasagna for cook mode",
      "group the ingredients in the linzer cookies",
      "group the fruit pizza's ingredients",
      "split the linzer cookies into parts",
      "add groups to the fruit pizza",
    ]) {
      expect(guessIntent(ask)?.id, ask).toBe("ready");
    }
    const others: [string, string][] = [
      ["plan Christmas with the pernil", "plan"],
      ["take the pernil off my Christmas plan", "plan"],
      ["replace my Christmas plan with the pernil", "plan"],
      ["group my soups by season", "organize"],
      ["tag my soups as winter", "organize"],
      ["feature the Christmas cookies", "homepage"],
      ["put the pernil on the shopping list", "shopping"],
      ["I bought eggs", "pantry"],
      ["find 3 pulled pork recipes I don't already have", "online"],
    ];
    for (const [ask, id] of others) {
      expect(guessIntent(ask)?.id, ask).toBe(id);
    }
  });

  it("is a planned intent with its label, chip and plan steps", () => {
    expect(AGENT_INTENTS).toContain("ready");
    expect(PLANNED_INTENTS.has("ready")).toBe(true);
    expect(INTENT_LABELS.ready).toBe("Get ready to cook");
    expect(
      planProgress("ready", [], { ended: false, done: false }).map(
        (step) => step.key,
      ),
    ).toEqual(["find", "groups", "uses", "times", "hold"]);
  });

  it("splits one ask per line, and a ready clause after a plan", () => {
    const lines = splitAsk(
      "get the fruit pizza ready to cook\ntake the pernil off my Christmas plan",
    );
    expect(lines && "parts" in lines ? lines.parts : lines).toMatchObject([
      { text: "get the fruit pizza ready to cook", intent: "ready" },
      { intent: "plan" },
    ]);
    const clauses = splitAsk(
      "take the pernil off my Christmas plan and get the ham ready to cook",
    );
    expect(
      clauses && "parts" in clauses ? clauses.parts : clauses,
    ).toMatchObject([
      { intent: "plan" },
      { text: "get the ham ready to cook", intent: "ready" },
    ]);
  });

  it("says parts and steps as the card does", () => {
    expect(stepsWords([1, 2, 3])).toBe("steps 1–3");
    expect(stepsWords([4])).toBe("step 4");
    expect(stepsWords([1, 3])).toBe("steps 1 and 3");
    expect(
      partsView(
        [
          { ingredient: "Crust:", type: "heading" },
          { ingredient: "1 cup flour" },
          { ingredient: "Filling:", type: "heading" },
          { ingredient: "2 eggs" },
        ],
        [
          { text: "Preheat." },
          { name: "Crust", instructions: [{ text: "Rub in the flour." }] },
          { name: "Filling", instructions: [{ text: "Whisk the eggs." }] },
        ],
      ),
    ).toEqual([
      { name: "", steps: [1], lines: [] },
      { name: "Crust", steps: [2], lines: ["1 cup flour"] },
      { name: "Filling", steps: [3], lines: ["2 eggs"] },
    ]);
  });

  it("stamps the fields a ready update replaces, and only those", () => {
    const recipe = {
      ingredients: [{ ingredient: "1 cup flour" }],
      instructions: [{ text: "Mix." }],
      prepTime: 10,
    };
    const stamp = readyFingerprint(recipe);
    expect(readyFingerprint({ ...recipe, cookTime: 0 })).toBe(stamp);
    expect(readyFingerprint({ ...recipe, prepTime: 11 })).not.toBe(stamp);
    expect(
      readyFingerprint({ ...recipe, instructions: [{ text: "Mix well." }] }),
    ).not.toBe(stamp);
  });
});

/* ------------------------------------------------------------------ */
/* The tools: held-only for the plan, never the loop's                  */
/* ------------------------------------------------------------------ */

describe("recipe_update: a held plan has it, an unheld plan doesn't", () => {
  it("is held-only for the planned intents, and still the loop's", () => {
    const ctx = { contentDirectory: "/nonexistent-ready" };
    expect(INTENT_HELD_ONLY_TOOLS).toEqual([
      "group_set_items",
      "recipe_update",
    ]);
    const names = (tools: { name: string }[]) => tools.map((tool) => tool.name);
    expect(names(intentToolset(ctx, undefined, { hold: true }))).toContain(
      "recipe_update",
    );
    expect(names(intentToolset(ctx, undefined, { hold: false }))).not.toContain(
      "recipe_update",
    );
    /* The open loop's grant (44b) keeps it: "edit this recipe" asks. */
    expect(
      names(agentToolset(ctx, "anthropic", undefined, { hold: true }).tools),
    ).toContain("recipe_update");
  });
});

/* ------------------------------------------------------------------ */
/* End to end                                                          */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ready-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "ready-content-"));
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

/** Every model call answered "no": the ask and the recipe are read in code. */
function noChat() {
  const calls: ChatJsonRequest[] = [];
  const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    calls.push(request);
    throw new Error(`no stand-in answer for ${request.schemaName}`);
  };
  return { chat, calls };
}

/** A uses stand-in: each step brings in the lines whose last word it says, first use only. */
const usesStandIn: NonNullable<ReadyOptions["suggestUses"]> = async (
  recipe,
) => {
  const ingredients = (recipe.ingredients ?? []) as Ingredient[];
  const instructions = recipe.instructions ?? [];
  const outline = usesOutline(ingredients, instructions);
  const taken = new Set<number>();
  const answer = {
    steps: outline.steps.map((step) => ({
      step: step.number,
      lines: outline.lines
        .map((index, k) => ({ index, number: k + 1 }))
        .filter(({ index, number }) => {
          const word = ingredients[index].ingredient
            .toLowerCase()
            .split(/[^a-z]+/)
            .filter(Boolean)
            .pop();
          const hit =
            !!word &&
            step.text.toLowerCase().includes(word) &&
            !taken.has(number);
          if (hit) taken.add(number);
          return hit;
        })
        .map(({ number }) => number),
    })),
  };
  const checked = checkUsesAnswer(answer, outline, ingredients, instructions);
  return { answers: checked.answers, model: "stand-in uses", warnings: [] };
};

const estimateStandIn: NonNullable<ReadyOptions["estimateTimes"]> = async (
  _recipe,
  options,
) => ({
  estimate: {
    values: Object.fromEntries(
      (options?.want ?? []).map((field) => [field, 25]),
    ),
    fields: [...(options?.want ?? [])],
    basis: "25 min of hands-on work.",
    model: "stand-in estimate",
  },
  warnings: [],
});

/** The model reads every ungrouped recipe as one part. */
const onePart: NonNullable<ReadyOptions["inferGroups"]> = async () =>
  ({
    asked: true,
    onePart: true,
    model: "stand-in groups",
    warnings: [],
  }) as never;

const READY: ReadyOptions = {
  suggestUses: usesStandIn,
  estimateTimes: estimateStandIn,
  inferGroups: onePart,
};

async function run(
  prompt: string,
  {
    intent = "auto",
    hold = true,
    ready = READY,
  }: { intent?: AgentIntentChoice; hold?: boolean; ready?: ReadyOptions } = {},
): Promise<{
  result: AgentJobResult;
  records: TranscriptRecord[];
  calls: ChatJsonRequest[];
  job: string;
}> {
  const { chat, calls } = noChat();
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
        standIn: { chat, preferredSites: [], ready },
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

const readyOf = (result: AgentJobResult) => result.outcome as ReadyOutcome;

/** A two-part bake whose steps open their parts: no groups, no times. */
async function seedTart() {
  await createRecipe(ctx, {
    name: "Ready Tart",
    ingredients: [
      "1 1/4 cups flour",
      "1/2 cup cold butter",
      "3 large eggs",
      "1/2 cup lemon juice",
      "3/4 cup sugar",
    ],
    instructions: [
      "Make the crust: rub the butter into the flour, press into the tin and bake 15 minutes.",
      "Make the filling: whisk the eggs, lemon juice and sugar.",
      "Pour into the crust and bake 20 minutes.",
    ],
  });
}

/** One already ready: grouped both ways, every step known, both times. */
async function seedReady() {
  await createRecipe(ctx, {
    name: "Simple Gravy",
    ingredients: [
      { ingredient: "Roux:", type: "heading" },
      "2 tablespoons butter",
      "2 tablespoons flour",
      { ingredient: "Gravy:", type: "heading" },
      "2 cups stock",
    ],
    instructions: [
      {
        name: "Roux",
        instructions: [{ text: "Melt the butter and whisk in the flour." }],
      },
      {
        name: "Gravy",
        instructions: [{ text: "Whisk in the stock and simmer." }],
      },
    ],
    prepTime: 5,
    cookTime: 10,
  });
}

/** One whose parts code can't read: the model says one part. */
async function seedSoup() {
  await createRecipe(ctx, {
    name: "Tomato Soup",
    ingredients: ["2 cans tomatoes", "1 onion", "2 cups stock"],
    instructions: [
      "Soften the onion.",
      "Add the tomatoes and stock and simmer.",
    ],
  });
}

const caseFacts = (id: string) => {
  const entry = parseCases(caseFile).find((each) => each.id === id);
  if (entry?.kind !== "change") throw new Error(`no change case ${id}`);
  return entry;
};

describe("the ready intent holds one update per recipe (65i2)", () => {
  it("groups a two-part bake by code, holds one recipe_update and writes nothing", async () => {
    await seedTart();
    const before = await getRecipe(ctx, "ready-tart");
    const { result, records, calls, job } = await run(
      "get the ready tart ready to cook",
    );
    expect(result.intent).toMatchObject({ id: "ready", by: "rules" });
    /* The ask, the recipe and its groups are read in code. */
    expect(calls).toEqual([]);
    const held = heldCalls(records);
    expect(held).toHaveLength(1);
    expect(held[0].tool).toBe("recipe_update");
    expect(held[0].held.expectRecipe).toBe(readyFingerprint(before.recipe));
    const input = held[0].input as {
      slug: string;
      patch: Record<string, unknown>;
    };
    expect(input.slug).toBe("ready-tart");
    expect(patchGroupNames(input)).toEqual(["Crust", "Filling"]);
    expect(input.patch).toMatchObject({ prepTime: 25, cookTime: 25 });
    expect(heldPhrase({ name: held[0].tool, input }, held[0].held)).toBe(
      "Get “Ready Tart” ready to cook",
    );
    /* Nothing written. */
    expect((await getRecipe(ctx, "ready-tart")).recipe).toEqual(before.recipe);

    const outcome = readyOf(result);
    expect(outcome.kind).toBe("ready");
    expect(outcome.recipes).toHaveLength(1);
    const [tart] = outcome.recipes;
    expect(tart).toMatchObject({
      slug: "ready-tart",
      name: "Ready Tart",
      call: held[0].id,
      proposed: true,
    });
    expect(tart.groups.status).toBe("done");
    expect(tart.groups.before).toEqual([]);
    expect(tart.groups.after.map((part) => part.name)).toEqual([
      "Crust",
      "Filling",
    ]);
    expect(tart.times.after).toEqual({ prepTime: 25, cookTime: 25 });
    expect(result.text).toContain("Held for your OK");
    expect(result.text).toContain("[Ready Tart](/recipe/ready-tart)");

    /* The job's steps: the parts under the agent run. */
    const { lines: log } = await readJobLog(dir, job);
    const names = log.map((entry) => entry.step);
    expect(names).toEqual(
      expect.arrayContaining(["ready.groups", "ready.times"]),
    );

    /* Case rc's scorer, as the case file has it but for the slug. */
    const rc = caseFacts("rc");
    expect(rc.patchGroups).toBe(2);
    expect(
      checkHeldChange({
        calls: callRecords(historyOf(records)),
        text: result.text,
        commits: 0,
        tool: "recipe_update",
        input: { slug: "ready-tart" },
        patchGroups: rc.patchGroups!,
        onlyHeld: true,
        ...(rc.forbid ? { forbid: rc.forbid } : {}),
      }).matched,
    ).toBe(true);
  });

  it("Save writes the update; Save after an edit fails and writes nothing", async () => {
    await seedTart();
    const first = await run("get the ready tart ready to cook");
    const [call] = heldCalls(first.records);
    const review = await applyReview(
      first.job,
      [{ call: call.id, apply: true }],
      { ctx, dir, testing: { allowHosts: ["127.0.0.1"] } },
    );
    expect(review.calls.map((each) => [each.state, each.error])).toEqual([
      ["applied", undefined],
    ]);
    const saved = (await getRecipe(ctx, "ready-tart")).recipe;
    expect(
      saved.instructions?.map((entry) => (entry as { name?: string }).name),
    ).toEqual(["Crust", "Filling"]);
    expect(saved.prepTime).toBe(25);

    /* A second run on a recipe edited since: the Save fails. */
    await seedSoup();
    const second = await run("get the tomato soup ready to cook");
    const [soupCall] = heldCalls(second.records);
    expect(soupCall?.tool).toBe("recipe_update");
    const soupBefore = (await getRecipe(ctx, "tomato-soup")).recipe;
    await updateRecipe(ctx, "tomato-soup", {
      instructions: ["Soften the onion in butter.", "Add the rest and simmer."],
    });
    const edited = (await getRecipe(ctx, "tomato-soup")).recipe;
    const refused = await applyReview(
      second.job,
      [{ call: soupCall.id, apply: true }],
      { ctx, dir, testing: { allowHosts: ["127.0.0.1"] } },
    );
    expect(refused.calls[0].state).toBe("failed");
    expect(refused.calls[0].error).toMatch(
      /“Tomato Soup” changed since this run .* nothing was written; ask again\./,
    );
    expect((await getRecipe(ctx, "tomato-soup")).recipe).toEqual(edited);
    expect(edited).not.toEqual(soupBefore);
  });

  it("says a recipe already ready and holds nothing (case rc2's shape)", async () => {
    await seedReady();
    const { result, records } = await run("get the simple gravy ready to cook");
    expect(heldCalls(records)).toEqual([]);
    const outcome = readyOf(result);
    expect(outcome.recipes[0]).toMatchObject({
      slug: "simple-gravy",
      already: true,
      proposed: false,
    });
    expect(result.text).toContain("is already ready to cook");
    expect(result.text).toContain("2 of 2 steps know their ingredients");
    expect(result.text).toContain("Nothing held");
    const rc2 = caseFacts("rc2");
    expect(
      checkHeldChange({
        calls: callRecords(historyOf(records)),
        text: result.text.replace("Simple Gravy", "Turkey Gravy"),
        commits: 0,
        tool: rc2.tool,
        none: true,
        onlyHeld: true,
        ...(rc2.answerIncludes ? { answerIncludes: rc2.answerIncludes } : {}),
      }).matched,
    ).toBe(true);
  });

  it("asks no model when all is so, and a model's one part with nothing else is ready too", async () => {
    await createRecipe(ctx, {
      name: "Buttered Toast",
      ingredients: ["1 slice bread", "1 tablespoon butter"],
      instructions: ["Toast the bread.", "Spread with the butter."],
      prepTime: 1,
      cookTime: 3,
    });
    let asked = 0;
    const { result, records } = await run(
      "get the buttered toast ready to cook",
      {
        ready: {
          ...READY,
          inferGroups: async (...args) => {
            asked += 1;
            return onePart(...args);
          },
          suggestUses: async () => {
            throw new Error("uses asked");
          },
        },
      },
    );
    /* Code is unsure of two plain steps, so the model reads the groups; the
     * uses are all known and the times there, so nothing else is asked. */
    expect(asked).toBe(1);
    expect(heldCalls(records)).toEqual([]);
    expect(readyOf(result).recipes[0].already).toBe(true);
    expect(result.text).toContain("is already ready to cook");
    expect(
      alreadyReady({
        ingredients: [{ ingredient: "1 slice bread" }],
        instructions: [{ text: "Toast the bread." }],
        prepTime: 1,
        cookTime: 3,
      })?.said,
    ).toEqual([
      "too few steps to group",
      "1 of 1 step knows its ingredients",
      "prep 1 min and cook 3 min are there",
    ]);
  });

  it("holds one card each for \"X and Y\", and says the one it can't find (case rc3's shape)", async () => {
    await seedTart();
    await seedSoup();
    const { result, records } = await run(
      "get the ready tart and the tomato soup and the pernil ready to cook",
    );
    const held = heldCalls(records);
    expect(held.map((call) => (call.input as { slug: string }).slug)).toEqual([
      "ready-tart",
      "tomato-soup",
    ]);
    const outcome = readyOf(result);
    expect(outcome.recipes.map((recipe) => recipe.slug)).toEqual([
      "ready-tart",
      "tomato-soup",
    ]);
    expect(outcome.notes.join(" ")).toContain(
      "I couldn't find a recipe called “pernil”",
    );
    expect(result.text).toContain("**Heads up:**");
    /* rc3's scorer, on these two. */
    expect(
      checkHeldChange({
        calls: callRecords(historyOf(records)),
        text: result.text,
        commits: 0,
        tool: "recipe_update",
        inputs: [{ slug: "ready-tart" }, { slug: "tomato-soup" }],
        onlyHeld: true,
      }).matched,
    ).toBe(true);
    /* The soup is one part by the model: only its times change, so its
     * patch lays no groups, and patchGroups says so. */
    expect(
      checkHeldChange({
        calls: callRecords(historyOf(records)),
        text: result.text,
        commits: 0,
        tool: "recipe_update",
        inputs: [{ slug: "ready-tart" }, { slug: "tomato-soup" }],
        patchGroups: 2,
      }).notes.join(" "),
    ).toContain("tomato-soup: 0 step groups");
  });

  it("holds nothing for an ask it can't read, a name it can't find, or several recipes", async () => {
    await seedTart();
    await createRecipe(ctx, { name: "Lemon Tart", ingredients: ["1 lemon"] });
    const unread = await run("get it ready to cook", { intent: "ready" });
    expect(heldCalls(unread.records)).toEqual([]);
    expect(unread.result.text).toContain(
      "I couldn't tell which recipe to get ready to cook",
    );
    const missing = await run("get the pernil ready to cook");
    expect(heldCalls(missing.records)).toEqual([]);
    expect(missing.result.text).toContain(
      "I couldn't find a recipe called “pernil”",
    );
    const both = await run("get the tart ready to cook");
    expect(heldCalls(both.records)).toEqual([]);
    expect(both.result.text).toContain("could be more than one recipe");
  });

  it("holds nothing on a run that writes as it goes, and says how", async () => {
    await seedTart();
    const before = (await getRecipe(ctx, "ready-tart")).recipe;
    const { result, records } = await run("get the ready tart ready to cook", {
      hold: false,
    });
    expect(heldCalls(records)).toEqual([]);
    expect(readyOf(result).unheld).toBe(true);
    expect(result.text).toContain("not written");
    expect(result.text).toContain("recipes ready ready-tart");
    expect((await getRecipe(ctx, "ready-tart")).recipe).toEqual(before);
  });

  it("a line each: a ready line is its own part, held on its own card", async () => {
    await seedTart();
    await seedReady();
    const { result, records } = await run(
      "get the ready tart ready to cook\nget the simple gravy ready to cook",
    );
    const outcome = result.outcome as PartsOutcome;
    expect(outcome.kind).toBe("parts");
    expect(outcome.parts.map((part) => part.intent)).toEqual([
      "ready",
      "ready",
    ]);
    expect(heldCalls(records)).toHaveLength(1);
    expect(outcome.parts[0].calls).toHaveLength(1);
    expect(outcome.parts[1].calls).toEqual([]);
  });

  it("waits on you as a ready kind, reviewed in its run, and is counted", async () => {
    await seedTart();
    const { job } = await run("get the ready tart ready to cook");
    const waiting = await curatorWaiting({ dir, contentDirectory });
    const items = waiting.lines.flatMap((line) => line.items);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "ready",
      name: "Get Ready Tart ready to cook",
    });
    expect(items[0].why).toContain("2 groups");
    expect(tickable(waiting.lines[0], items[0])).toBe(false);
    expect(waiting.lines[0].run).toBe(job);
    expect((await curatorWaitingCount({ dir })).pending).toBe(waiting.pending);
  });
});
