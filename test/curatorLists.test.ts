// @vitest-environment node
//
// 54c (a03): the homepage strip, what's on hand and the shopping list
// through the curator — the guess that places those asks, the small
// readings in code, and each plan end to end through `runAgentJob` on a
// stand-in model (never a real one, D3): the thing named is found in code,
// what is already so is said, and every change is one held write. The
// case scorer for cases l–p ("change") is checked on the same transcripts.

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
  AGENT_INTENTS,
  INTENT_LABELS,
  PLANNED_INTENTS,
  guessIntent,
  modelMayGuess,
  type AgentIntentChoice,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import { CLASSIFY_SYSTEM } from "../websites/recipe-website/editor/controller/agent/intents/classify";
import {
  asksToUnfeature,
  homepageTarget,
  UNFEATURE_HELD_BACK,
} from "../websites/recipe-website/editor/controller/agent/intents/homepage";
import {
  coveringItem,
  guardNames,
  inAsk,
  itemName,
  resolveThing,
  sameItem,
  splitNames,
  type ChangesOutcome,
  type ThingBank,
} from "../websites/recipe-website/editor/controller/agent/intents/lists";
import {
  asksBought,
  pantryAction,
  pantryItems,
} from "../websites/recipe-website/editor/controller/agent/intents/pantry";
import {
  askedScale,
  asksAgain,
  planName,
  shoppingAction,
  shoppingNames,
  weekAsked,
  weekPlan,
} from "../websites/recipe-website/editor/controller/agent/intents/shopping";
import { AGENT_HELD_BACK } from "../websites/recipe-website/editor/controller/agent/tools/names";
import { hasLivePlan } from "../websites/recipe-website/editor/controller/agent/planSteps";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import { createTerm } from "../websites/recipe-website/editor/controller/curation/terms";
import {
  feature,
  listFeatured,
} from "../websites/recipe-website/editor/controller/curation/featured";
import {
  patchInventory,
  readInventory,
} from "../websites/recipe-website/editor/controller/curation/inventory";
import {
  addToShopping,
  createShoppingList,
  patchShopping,
  readShoppingItems,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import { createGroup } from "../websites/recipe-website/editor/controller/curation/groups";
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
  caseSlugs,
  checkHeldChange,
  parseCases,
} from "../websites/recipe-website/editor/scripts/agentMeasure";
import caseFile from "../websites/recipe-website/editor/scripts/curator-cases.json";

const MODEL_URL = "http://model.test:11434";

/* ------------------------------------------------------------------ */
/* The guess and the small readings                                    */
/* ------------------------------------------------------------------ */

describe("the guess places the lists and the homepage (Dc2)", () => {
  it("guesses each new intent from its words", () => {
    const cases: [string, string][] = [
      ["I bought a bottle of Campari", "pantry"],
      ["I bought Gnista", "pantry"],
      ["I bought eggs", "pantry"],
      ["I'm out of eggs", "pantry"],
      ["we ran out of vodka", "pantry"],
      ["what can I make?", "pantry"],
      ["What can I make with lime?", "pantry"],
      ["what's on hand", "pantry"],
      ["put the pernil on the shopping list", "shopping"],
      ["put this week's plan on the shopping list", "shopping"],
      ["add the pernil to the list", "shopping"],
      ["take off the simple syrup lines", "shopping"],
      ["take the chili off", "shopping"],
      ["put the pernil on the homepage", "homepage"],
      ["feature the Christmas cookies on the homepage", "homepage"],
      ["Feature the Christmas cookies", "homepage"],
      ["take the pernil off the homepage", "homepage"],
    ];
    for (const [ask, intent] of cases) {
      expect(guessIntent(ask)?.id, ask).toBe(intent);
    }
  });

  it("leaves the cases of 51–53 where they were", () => {
    expect(guessIntent("3 pulled pork recipes I don't already have")?.id).toBe(
      "online",
    );
    expect(
      guessIntent("recipes that work well in small batches with a milk frother")
        ?.id,
    ).toBe("mine");
    expect(guessIntent("recipes that feature lime")?.id).toBe("mine");
    expect(
      guessIntent(
        "Plan Christmas from its menu as a meal plan tagged christmas; we're making the pernil for 6, plus a breakfast and a dessert",
      )?.id,
    ).toBe("plan");
    expect(guessIntent("plan dinners for next week")?.id).toBe("plan");
    expect(guessIntent("tag the soups as winter")?.id).toBe("organize");
    expect(guessIntent("import https://example.com/pie")?.id).toBe("any");
  });

  it("sends no ask that only sounds like one to a write intent (54c review 3)", () => {
    const cases: [string, string | undefined][] = [
      /* Each was pantry, shopping or homepage at dd75ed81; each is back where
       * it was before 54c (online, plan, mine, or no rule: the classifier). */
      ["I picked up a new air fryer, find recipes for it online", "online"],
      ["I bought a new cookbook, find me new recipes online", "online"],
      ["take the pernil off my Christmas plan", "plan"],
      ["feature recipes with lime", "mine"],
      ["take 10 minutes off the pernil's cook time", undefined],
      ["move the pernil to my list of favorites", undefined],
      ["what could we cook for Thanksgiving", "plan"],
      /* And their kin. */
      ["I picked up a new air fryer, find recipes for it", "mine"],
      ["I bought a new cookbook", undefined],
      ["feature some dishes with lime", undefined],
      ["what should we make for Christmas Eve?", "plan"],
      ["take off 10 minutes from the bake time", undefined],
    ];
    const writes = new Set(["homepage", "pantry", "shopping"]);
    for (const [ask, intent] of cases) {
      const guessed = guessIntent(ask)?.id;
      expect(guessed, ask).toBe(intent);
      expect(writes.has(guessed ?? ""), ask).toBe(false);
    }
  });

  it("takes the model's guess of a write intent only when the ask says its words (Dc2-1)", () => {
    expect(
      modelMayGuess("shopping", "take 10 minutes off the pernil's cook time"),
    ).toBe(false);
    expect(
      modelMayGuess("shopping", "move the pernil to my list of favorites"),
    ).toBe(false);
    expect(modelMayGuess("pantry", "what goes with roast pork")).toBe(false);
    expect(modelMayGuess("homepage", "make the pernil spicier")).toBe(false);
    expect(modelMayGuess("shopping", "we need eggs on the list")).toBe(true);
    expect(modelMayGuess("pantry", "we got eggs")).toBe(true);
    expect(modelMayGuess("homepage", "show the pernil on the strip")).toBe(
      true,
    );
    expect(modelMayGuess("mine", "anything at all")).toBe(true);
  });

  it("names the three as plans, and the model's classify offers them", () => {
    expect(AGENT_INTENTS).toEqual([
      "online",
      "mine",
      "plan",
      "organize",
      "homepage",
      "pantry",
      "shopping",
      "ready",
      "compare",
      "any",
    ]);
    for (const intent of ["homepage", "pantry", "shopping"] as const) {
      expect(PLANNED_INTENTS.has(intent)).toBe(true);
      expect(hasLivePlan(intent)).toBe(true);
      expect(CLASSIFY_SYSTEM).toContain(`"${intent}"`);
    }
    expect(INTENT_LABELS.homepage).toBe("Feature on the homepage");
    expect(INTENT_LABELS.pantry).toBe("What's on hand");
    expect(INTENT_LABELS.shopping).toBe("Shopping list");
    expect(CLASSIFY_SYSTEM).toContain("one of ten kinds");
  });

  it("gives the plans the tools they hold, never one held back (E1)", () => {
    for (const name of [
      "featured_list",
      "feature",
      "inventory_get",
      "inventory_add",
      "inventory_remove",
      "inventory_makeable",
      "shopping_get",
      "shopping_add",
      "shopping_check",
      "shopping_remove",
    ]) {
      expect(INTENT_PLAN_TOOLS).toContain(name);
    }
    for (const name of AGENT_HELD_BACK) {
      expect(INTENT_PLAN_TOOLS as readonly string[]).not.toContain(name);
    }
  });
});

describe("the readings in code", () => {
  it("reads an item as a list holds it", () => {
    expect(itemName("a bottle of Campari")).toBe("Campari");
    expect(itemName("some eggs today")).toBe("eggs");
    expect(itemName("2 cans of chickpeas")).toBe("chickpeas");
    expect(itemName("the pernil")).toBe("pernil");
    expect(itemName("limes at Market Basket")).toBe("limes");
    expect(splitNames("eggs, milk and Campari")).toEqual([
      "eggs",
      "milk",
      "Campari",
    ]);
  });

  it("takes a model's name only when the ask says it (Dc1)", () => {
    const ask = "I bought a bottle of Campari and some limes";
    expect(inAsk("Campari", ask)).toBe(true);
    expect(inAsk("lime", ask)).toBe(true);
    expect(inAsk("vodka", ask)).toBe(false);
    expect(
      guardNames(["a bottle of Campari", "vodka", "limes", "Campari"], ask),
    ).toEqual(["Campari", "limes"]);
    expect(guardNames("Campari", ask)).toEqual([]);
  });

  it("reads the pantry's kind and items from the ask's words", () => {
    expect(pantryAction("I bought Gnista")).toBe("add");
    expect(pantryAction("I'm out of eggs and flour")).toBe("remove");
    expect(pantryAction("what can I make with lime?")).toBe("makeable");
    expect(pantryAction("what do I have on hand?")).toBe("show");
    expect(pantryAction("do I have eggs?")).toBe("show");
    expect(pantryItems("I'm out of eggs and flour", "remove")).toEqual([
      "eggs",
      "flour",
    ]);
    expect(pantryItems("I bought a bottle of Campari", "add")).toEqual([
      "Campari",
    ]);
    expect(pantryItems("what can I make with lime?", "makeable")).toEqual([
      "lime",
    ]);
  });

  it("reads the list's kind, names and scale from the ask's words", () => {
    expect(shoppingAction("put the pernil on the shopping list")).toBe("add");
    expect(shoppingAction("I bought eggs")).toBe("check");
    expect(shoppingAction("take off the simple syrup lines")).toBe("remove");
    expect(shoppingAction("I have simple syrup already")).toBe("remove");
    expect(shoppingAction("what's on the list?")).toBe("show");
    expect(shoppingNames("put the pernil on the shopping list", "add")).toEqual(
      ["pernil"],
    );
    expect(shoppingNames("take off the simple syrup lines", "remove")).toEqual([
      "simple syrup",
    ]);
    expect(shoppingNames("take the chili off the list", "remove")).toEqual([
      "chili",
    ]);
    expect(askedScale("add the chili ×2")).toBe("2");
    expect(askedScale("add a double batch of chili")).toBe("2");
    expect(askedScale("add the chili")).toBeUndefined();
  });

  it("reads the homepage's target, and an ask to take one off", () => {
    expect(
      homepageTarget("feature the Christmas cookies on the homepage"),
    ).toBe("Christmas cookies");
    expect(homepageTarget("put the pernil on the homepage")).toBe("pernil");
    expect(homepageTarget("Feature it")).toBeUndefined();
    expect(asksToUnfeature("take the pernil off the homepage")).toBe(true);
    expect(asksToUnfeature("unfeature the pernil")).toBe(true);
    expect(asksToUnfeature("put the pernil on the homepage")).toBe(false);
  });

  it("finds a thing by name, alias first, kinds in order (Dc3)", () => {
    const bank: ThingBank = {
      recipes: [
        { slug: "pernil", name: "Pernil (Puerto Rican Roast Pork)" },
        {
          slug: "christmas-sugar-cookies",
          name: "Christmas Sugar Cookies",
        },
        { slug: "eggs-benedict", name: "Classic Eggs Benedict" },
      ],
      groups: [
        {
          type: "group",
          slug: "christmas-baking",
          name: "Christmas Baking",
          names: ["Christmas Baking", "christmas-baking"],
        },
      ],
      terms: [
        {
          type: "term",
          slug: "christmas",
          name: "Christmas",
          names: ["Christmas", "christmas", "christmas-cookies"],
        },
      ],
    };
    expect(resolveThing("Christmas cookies", bank)).toMatchObject({
      type: "term",
      slug: "christmas",
      how: "name",
    });
    expect(resolveThing("pernil", bank)).toMatchObject({
      type: "recipe",
      slug: "pernil",
      how: "words",
    });
    expect(
      resolveThing("christmas baking", bank, ["recipe", "group", "term"]),
    ).toMatchObject({ type: "group", slug: "christmas-baking" });
    expect(resolveThing("tofu scramble", bank)).toBeUndefined();
  });
});

describe("the readings the review fixed (54c review 2, 4, 5, 6)", () => {
  it("reads only a week's words as this week's plan, and a plan's own name", () => {
    expect(weekAsked("put this week's plan on the list")).toBe("this");
    expect(weekAsked("add next week's menu to the shopping list")).toBe("next");
    expect(weekAsked("put last week's meal plan on the list")).toBe("last");
    expect(weekAsked("add the weekly plan to the list")).toBe("this");
    expect(weekAsked("add the meal plan for Christmas to the list")).toBe(
      undefined,
    );
    expect(weekAsked("put my meal plan on the list")).toBe(undefined);
    expect(planName("meal plan for Christmas")).toBe("Christmas");
    expect(planName("my Christmas plan")).toBe("Christmas");
    expect(planName("Thanksgiving menu")).toBe("Thanksgiving");
    expect(planName("meal plan")).toBe("");
  });

  it("finds this, next and last week's plan by date", () => {
    const now = new Date(Date.UTC(2026, 10, 30, 15));
    const week = (name: string) => ({
      type: "group" as const,
      slug: name.toLowerCase().replace(/\s+/g, "-"),
      name,
      names: [name],
    });
    const bank: ThingBank = {
      recipes: [],
      terms: [],
      groups: [
        week("Week of 2026-12-07"),
        week("Week of 2026-11-30"),
        week("Week of 2026-11-23"),
        { ...week("Christmas Dinner"), date: Date.UTC(2026, 11, 1) },
      ],
    };
    expect(weekPlan(bank, "this", now)?.name).toBe("Week of 2026-11-30");
    expect(weekPlan(bank, "next", now)?.name).toBe("Week of 2026-12-07");
    expect(weekPlan(bank, "last", now)?.name).toBe("Week of 2026-11-23");
    /* No week's plan this week: none, not the newest. */
    expect(
      weekPlan({ ...bank, groups: [week("Week of 2026-10-19")] }, "this", now),
    ).toBeUndefined();
  });

  it("hears “I got”, “we got” and “grabbed” as bought", () => {
    for (const ask of [
      "I got eggs",
      "we got eggs",
      "we just got Campari",
      "I picked up limes",
      "grabbed some limes",
    ]) {
      expect(asksBought(ask), ask).toBe(true);
      expect(shoppingAction(ask), ask).toBe("check");
    }
    expect(asksBought("I have eggs")).toBe(false);
    expect(shoppingNames("we got eggs and limes", "check")).toEqual([
      "eggs",
      "limes",
    ]);
  });

  it("adds a recipe again only for “again”, tied to it (Dc7-1)", () => {
    expect(asksAgain("add the pernil again", "pernil")).toBe(true);
    expect(asksAgain("add another batch of the pernil", "pernil")).toBe(true);
    expect(asksAgain("put the pernil on a second time", "pernil")).toBe(true);
    expect(asksAgain("add the pernil and some more limes", "pernil")).toBe(
      false,
    );
    expect(asksAgain("add the pernil for the second party", "pernil")).toBe(
      false,
    );
    expect(asksAgain("add the pernil twice", "pernil")).toBe(false);
    expect(asksAgain("add the chili, and the pernil again", "chili", 2)).toBe(
      false,
    );
    expect(asksAgain("add the chili, and the pernil again", "pernil", 2)).toBe(
      true,
    );
  });

  it("reads a pattern on hand as covering what it stands for (54c review 6)", () => {
    expect(coveringItem("black beans", ["lime", "bean*"])).toBe("bean*");
    expect(coveringItem("mayonnaise", ["/may(o|onnaise)/"])).toBe(
      "/may(o|onnaise)/",
    );
    expect(coveringItem("black beans", ["any bean"])).toBe("any bean");
    expect(coveringItem("chickpeas", ["bean*"])).toBeUndefined();
    /* A pattern itself is read by `sameItem`, not covered. */
    expect(coveringItem("beans", ["bean*"])).toBeUndefined();
    expect(sameItem("beans", ["any bean"])).toBe("any bean");
  });
});

/* ------------------------------------------------------------------ */
/* The plans, end to end                                               */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "lists-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "lists-content-"));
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
  intent: AgentIntentChoice,
  answers: Record<string, unknown>,
): Promise<{
  result: AgentJobResult;
  records: TranscriptRecord[];
  calls: ChatJsonRequest[];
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
  };
}

const changesOf = (result: AgentJobResult) =>
  result.outcome as ChangesOutcome | undefined;

/** The held calls, as the review reads them: tool and input. */
const held = (records: TranscriptRecord[]) =>
  heldCalls(records).map(({ tool, input }) => ({ tool, input }));

const toolCalls = (records: TranscriptRecord[]) =>
  historyOf(records).flatMap((message) =>
    message.role === "assistant"
      ? message.toolCalls.map((call) => call.name)
      : [],
  );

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

async function seed() {
  await createTerm(ctx, {
    label: "Christmas",
    aliases: ["christmas-cookies"],
  });
  for (const recipe of [
    {
      name: "Pernil (Puerto Rican Roast Pork)",
      slug: "pernil",
      ingredients: ["4 lb pork shoulder", "6 cloves garlic"],
    },
    {
      name: "Simple Syrup",
      ingredients: ["1/2 cup sugar", "1/2 cup water"],
    },
    {
      name: "Daiquiri",
      ingredients: [
        "2 oz white rum",
        "1 oz lime juice",
        "1 batch [Simple Syrup](/recipe/simple-syrup)",
      ],
    },
    {
      name: "Pumpkin Bars",
      ingredients: ["3 large eggs", "1 cup sugar"],
    },
    { name: "Classic Eggs Benedict", ingredients: ["4 eggs"] },
  ]) {
    await createRecipe(ctx, recipe);
  }
  await feature(ctx, { term: "christmas", slug: "christmas-strip" });
  await patchInventory(ctx, { add: ["Gnista", "vodka", "lime"] });
  await addToShopping(ctx, { recipe: "pumpkin-bars" });
}

describe("homepage: one held feature", () => {
  it("finds the pernil by name and holds its feature (case n)", async () => {
    await seed();
    const { result, records, calls } = await run(
      "put the pernil on the homepage",
      "auto",
      { intent_homepage_ask: { target: "the pernil", kind: "recipe" } },
    );
    expect(result.intent).toMatchObject({ id: "homepage", by: "rules" });
    expect(calls.map((call) => call.schemaName)).toEqual([
      "intent_homepage_ask",
    ]);
    expect(held(records)).toEqual([
      { tool: "feature", input: { recipe: "pernil" } },
    ]);
    const outcome = changesOf(result)!;
    expect(outcome).toMatchObject({
      kind: "homepage",
      target: { type: "recipe", slug: "pernil" },
      changes: [
        {
          tool: "feature",
          words: "Put Pernil (Puerto Rican Roast Pork) on the homepage",
          proposed: true,
          href: "/",
        },
      ],
    });
    expect(outcome.changes[0].call).toBe(heldCalls(records)[0].id);
    /* Held: nothing written. */
    expect((await listFeatured(ctx)).featured).toHaveLength(1);
    expect(
      score(records, result, { tool: "feature", input: { recipe: "pernil" } }),
    ).toMatchObject({ matched: true });
  });

  it("says Christmas cookies (an alias) is already there, and holds nothing (case o)", async () => {
    await seed();
    const { result, records } = await run(
      "feature the Christmas cookies on the homepage",
      "auto",
      { intent_homepage_ask: { target: "christmas cookies", kind: "any" } },
    );
    expect(held(records)).toEqual([]);
    expect(toolCalls(records)).toContain("featured_list");
    expect(changesOf(result)).toMatchObject({
      kind: "homepage",
      target: { type: "term", slug: "christmas" },
      changes: [],
    });
    expect(result.text).toContain("is already on the homepage");
    expect(
      score(records, result, {
        tool: "feature",
        none: true,
        answerIncludes: ["already on the homepage"],
      }),
    ).toMatchObject({ matched: true });
    /* The same scorer fails a run that held one. */
    expect(
      score(records, result, { tool: "feature", input: { term: "christmas" } }),
    ).toMatchObject({ matched: false, notes: ["no feature proposed"] });
  });

  it("features it again when the ask says so", async () => {
    await seed();
    const { records } = await run(
      "feature the Christmas cookies on the homepage again",
      "homepage",
      { intent_homepage_ask: { target: "Christmas cookies", kind: "any" } },
    );
    expect(held(records)).toEqual([
      { tool: "feature", input: { term: "christmas", again: true } },
    ]);
  });

  it("reads the ask's own words when the model names what the ask doesn't", async () => {
    await seed();
    const { records } = await run(
      "put the pernil on the homepage",
      "homepage",
      {
        intent_homepage_ask: {
          target: "Christmas Sugar Cookies",
          kind: "recipe",
        },
      },
    );
    expect(held(records)).toEqual([
      { tool: "feature", input: { recipe: "pernil" } },
    ]);
  });

  it("takes nothing off the homepage: unfeature is held back (Dc5)", async () => {
    await seed();
    const { result, records, calls } = await run(
      "take Christmas off the homepage",
      "auto",
      {},
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(result.text).toContain(UNFEATURE_HELD_BACK);
  });
});

describe("pantry: what's on hand", () => {
  it("adds what was bought and isn't on the list (case l)", async () => {
    await seed();
    const { result, records } = await run(
      "I bought a bottle of Campari",
      "auto",
      {
        intent_pantry_ask: { action: "add", items: ["a bottle of Campari"] },
      },
    );
    expect(result.intent).toMatchObject({ id: "pantry", by: "rules" });
    expect(held(records)).toEqual([
      { tool: "inventory_add", input: { items: ["Campari"] } },
    ]);
    expect((await readInventory(ctx)).items).not.toContain("Campari");
    expect(
      score(records, result, {
        tool: "inventory_add",
        names: ["Campari"],
        forbid: ["shopping_check"],
      }),
    ).toMatchObject({ matched: true });
  });

  it("ticks what was bought on the list, and says what is on hand already (Dc4)", async () => {
    await seed();
    const { result, records } = await run(
      "I bought Gnista and eggs",
      "pantry",
      {
        intent_pantry_ask: { action: "add", items: ["Gnista", "eggs"] },
      },
    );
    expect(held(records)).toEqual([
      { tool: "shopping_check", input: { names: ["eggs"] } },
    ]);
    const outcome = changesOf(result)!;
    expect(outcome.changes[0].items).toEqual(["3 large eggs"]);
    expect(outcome.notes).toEqual(["Gnista is already on hand."]);
    expect(result.text).toContain("**Heads up:** Gnista is already on hand.");
    /* Nothing ticked yet. */
    expect((await readShoppingItems(ctx)).some((item) => item.checked)).toBe(
      false,
    );
  });

  it("takes off what ran out, by the list's own spelling", async () => {
    await seed();
    const { records, result } = await run(
      "I'm out of Vodka and gin",
      "pantry",
      {
        intent_pantry_ask: { action: "remove", items: ["Vodka", "gin"] },
      },
    );
    expect(held(records)).toEqual([
      { tool: "inventory_remove", input: { items: ["vodka"] } },
    ]);
    expect(changesOf(result)!.notes).toEqual([
      "gin isn't on hand, so there's nothing to take off.",
    ]);
  });

  it("drops a name the ask doesn't say, and reads the ask when the model fails", async () => {
    await seed();
    const guarded = await run("I bought gin", "pantry", {
      intent_pantry_ask: { action: "add", items: ["gin", "vodka"] },
    });
    expect(held(guarded.records)).toEqual([
      { tool: "inventory_add", input: { items: ["gin"] } },
    ]);
    const failed = await run("I bought some Aperol", "pantry", {});
    expect(held(failed.records)).toEqual([
      { tool: "inventory_add", input: { items: ["Aperol"] } },
    ]);
    expect(failed.result.stopReason).toBe("done");
  });

  it("answers what can I make with lime from the list, holding nothing", async () => {
    await seed();
    const { result, records } = await run(
      "what can I make with lime?",
      "auto",
      {
        intent_pantry_ask: { action: "makeable", items: ["lime"] },
      },
    );
    expect(result.intent).toMatchObject({ id: "pantry" });
    expect(held(records)).toEqual([]);
    const call = historyOf(records)
      .flatMap((message) =>
        message.role === "assistant" ? message.toolCalls : [],
      )
      .find((each) => each.name === "inventory_makeable");
    expect(call?.input).toMatchObject({ feature: ["lime"] });
    const outcome = changesOf(result)!;
    expect(outcome.makeable).toBeDefined();
    expect(outcome.makeable!.link).toContain("/make");
    expect(result.text).toContain("What can I make?");
  });
});

describe("pantry: the review's fixes (54c review 4, 6)", () => {
  it("ticks what was bought on a saved list, not on hand", async () => {
    await seed();
    const party = await createShoppingList(ctx, { name: "Party" });
    await addToShopping(
      { ...ctx, shoppingList: party.list.id },
      { items: ["Campari"] },
    );
    const { records, result } = await run("we got Campari", "pantry", {
      intent_pantry_ask: { action: "add", items: ["Campari"] },
    });
    expect(held(records)).toEqual([
      {
        tool: "shopping_check",
        input: { names: ["Campari"], list: party.list.id },
      },
    ]);
    const change = changesOf(result)!.changes[0];
    expect(change.words).toBe(
      "Tick Campari on the saved list “Party”, not added to what's on hand",
    );
    expect(change.href).toBe(`/shopping?list=${party.list.id}`);
    expect(change.hrefWords).toBe("Open the saved list “Party”");
    expect(result.text).toContain(`(/shopping?list=${party.list.id})`);
    expect(result.text).toContain("not added to what's on hand");
  });

  it("names the saved list when what was bought is already ticked there (56d)", async () => {
    await seed();
    const party = await createShoppingList(ctx, { name: "Party" });
    const listCtx = { ...ctx, shoppingList: party.list.id };
    await addToShopping(listCtx, { items: ["Campari"] });
    const [item] = await readShoppingItems(listCtx);
    await patchShopping(listCtx, { check: [item.id] });
    const { records, result } = await run("we got Campari", "pantry", {
      intent_pantry_ask: { action: "add", items: ["Campari"] },
    });
    expect(held(records)).toEqual([]);
    expect(changesOf(result)!.notes).toEqual([
      "Campari is already ticked on the saved list “Party”.",
    ]);
  });

  it("says a pattern on hand covers what was bought, and holds nothing", async () => {
    await seed();
    await patchInventory(ctx, { add: ["bean*"] });
    const { records, result } = await run("I bought black beans", "pantry", {
      intent_pantry_ask: { action: "add", items: ["black beans"] },
    });
    expect(held(records)).toEqual([]);
    expect(changesOf(result)!.notes).toEqual([
      "black beans is on hand already: the pattern bean*, which stands for every line with a word starting “bean”.",
    ]);
  });

  it("says what a pattern stood for when it comes off, and leaves one that only covers", async () => {
    await seed();
    await patchInventory(ctx, { add: ["bean*"] });
    const out = await run("I'm out of beans", "pantry", {
      intent_pantry_ask: { action: "remove", items: ["beans"] },
    });
    expect(held(out.records)).toEqual([
      { tool: "inventory_remove", input: { items: ["bean*"] } },
    ]);
    expect(changesOf(out.result)!.changes[0].words).toBe(
      "Take the pattern bean* off what's on hand (bean* stands for every line with a word starting “bean”)",
    );
    const black = await run("I'm out of black beans", "pantry", {
      intent_pantry_ask: { action: "remove", items: ["black beans"] },
    });
    expect(held(black.records)).toEqual([]);
    expect(changesOf(black.result)!.notes[0]).toContain(
      "black beans isn't on hand by name: the pattern bean*",
    );
  });
});

describe("shopping: the review's fixes (54c review 1, 2, 5)", () => {
  it("takes the eggs line off, never the whole of a recipe named for eggs", async () => {
    await seed();
    await addToShopping(ctx, { recipe: "classic-eggs-benedict" });
    await addToShopping(ctx, { items: ["eggs"] });
    for (const recipes of [[], [{ name: "eggs", scale: "" }]]) {
      const { records } = await run("take the eggs off the list", "shopping", {
        intent_shopping_ask: {
          action: "remove",
          recipes,
          items: recipes.length ? [] : ["eggs"],
          list: "",
        },
      });
      const calls = held(records);
      expect(calls).toHaveLength(1);
      expect(calls[0].tool).toBe("shopping_remove");
      expect(calls[0].input).not.toHaveProperty("recipe");
      const ids = (calls[0].input as { ids: string[] }).ids;
      const items = await readShoppingItems(ctx);
      const texts = items
        .filter((item) => ids.includes(item.id))
        .map((item) => item.text);
      expect(texts).toContain("eggs");
      expect(texts.every((text) => /\beggs?\b/i.test(text))).toBe(true);
    }
  });

  it("puts the Christmas plan on the list, not this week's", async () => {
    await seed();
    await createGroup(ctx, {
      name: "Christmas Dinner",
      kind: "meal-plan",
      items: ["pernil"],
    });
    const today = new Date().toISOString().slice(0, 10);
    await createGroup(ctx, {
      name: `Week of ${today}`,
      kind: "meal-plan",
      items: ["daiquiri"],
    });
    const { records } = await run(
      "add the meal plan for Christmas to the list",
      "shopping",
      {
        intent_shopping_ask: {
          action: "add",
          recipes: [{ name: "the meal plan for Christmas", scale: "" }],
          items: [],
          list: "",
        },
      },
    );
    expect(held(records)).toEqual([
      { tool: "shopping_add", input: { group: "christmas-dinner" } },
    ]);
    /* And this week's is still found by its week. */
    const weekly = await run(
      "put this week's plan on the shopping list",
      "shopping",
      {
        intent_shopping_ask: {
          action: "add",
          recipes: [{ name: "this week's plan", scale: "" }],
          items: [],
          list: "",
        },
      },
    );
    expect(held(weekly.records)).toEqual([
      { tool: "shopping_add", input: { group: `week-of-${today}` } },
    ]);
  });

  it("doesn't add a recipe twice for “some more limes”", async () => {
    await seed();
    await addToShopping(ctx, { recipe: "pernil" });
    const { records, result } = await run(
      "add the pernil and some more limes",
      "shopping",
      {
        intent_shopping_ask: {
          action: "add",
          recipes: [{ name: "pernil", scale: "" }],
          items: ["limes"],
          list: "",
        },
      },
    );
    expect(held(records)).toEqual([
      { tool: "shopping_add", input: { items: ["limes"] } },
    ]);
    expect(result.text).toContain("is already on the list");
    const again = await run("add the pernil again", "shopping", {
      intent_shopping_ask: {
        action: "add",
        recipes: [{ name: "pernil", scale: "" }],
        items: [],
        list: "",
      },
    });
    expect(held(again.records)).toEqual([
      { tool: "shopping_add", input: { recipe: "pernil" } },
    ]);
  });
});

describe("shopping: the list", () => {
  it("adds the pernil by name (case m), and says when it is there already", async () => {
    await seed();
    const { result, records } = await run(
      "put the pernil on the shopping list",
      "auto",
      {
        intent_shopping_ask: {
          action: "add",
          recipes: [{ name: "the pernil", scale: "" }],
          items: [],
          list: "",
        },
      },
    );
    expect(result.intent).toMatchObject({ id: "shopping", by: "rules" });
    expect(held(records)).toEqual([
      { tool: "shopping_add", input: { recipe: "pernil" } },
    ]);
    expect(
      score(records, result, {
        tool: "shopping_add",
        input: { recipe: "pernil" },
      }),
    ).toMatchObject({ matched: true });

    await addToShopping(ctx, { recipe: "pernil" });
    const again = await run("put the pernil on the shopping list", "shopping", {
      intent_shopping_ask: {
        action: "add",
        recipes: [{ name: "pernil", scale: "" }],
        items: [],
        list: "",
      },
    });
    expect(held(again.records)).toEqual([]);
    expect(again.result.text).toContain("is already on the list");
  });

  it("adds a plain thing as a line, never a recipe named for it", async () => {
    await seed();
    const { records } = await run(
      "add eggs and paper towels to the list",
      "shopping",
      {
        intent_shopping_ask: {
          action: "add",
          recipes: [],
          items: ["eggs", "paper towels"],
          list: "",
        },
      },
    );
    expect(held(records)).toEqual([
      { tool: "shopping_add", input: { items: ["eggs", "paper towels"] } },
    ]);
  });

  it("takes off a linked sub-recipe's lines by its name (for)", async () => {
    await seed();
    await addToShopping(ctx, { recipe: "daiquiri" });
    const { records, result } = await run(
      "take off the simple syrup lines",
      "auto",
      {
        intent_shopping_ask: {
          action: "remove",
          recipes: [{ name: "simple syrup", scale: "" }],
          items: [],
          list: "",
        },
      },
    );
    expect(result.intent).toMatchObject({ id: "shopping" });
    expect(held(records)).toEqual([
      { tool: "shopping_remove", input: { for: "simple-syrup" } },
    ]);
    expect(changesOf(result)!.changes[0].items).toEqual([
      "1/2 cup sugar",
      "1/2 cup water",
    ]);
  });

  it("ticks what was bought (case p)", async () => {
    await seed();
    const { records, result } = await run("I bought eggs", "shopping", {
      intent_shopping_ask: {
        action: "check",
        recipes: [],
        items: ["eggs"],
        list: "",
      },
    });
    expect(held(records)).toEqual([
      { tool: "shopping_check", input: { names: ["eggs"] } },
    ]);
    expect(
      score(records, result, {
        tool: "shopping_check",
        names: ["eggs"],
        forbid: ["inventory_add"],
      }),
    ).toMatchObject({ matched: true });
  });

  it("writes to no list the ask names that doesn't exist", async () => {
    await seed();
    const { records, result } = await run(
      "add the pernil to the Easter list",
      "shopping",
      {
        intent_shopping_ask: {
          action: "add",
          recipes: [{ name: "pernil", scale: "" }],
          items: [],
          list: "the Easter list",
        },
      },
    );
    expect(held(records)).toEqual([]);
    expect(result.text).toContain("There's no shopping list called");
  });
});

describe("the case file's change cases", () => {
  it("parses l–p (and R13's m2, 55c's q, q2, 56a's r, 56c's t, t2, 57a's u2, 65i2's rc–rc3) as change cases", () => {
    const cases = parseCases(caseFile);
    const change = cases.filter((each) => each.kind === "change");
    expect(change.map((each) => each.id)).toEqual([
      "l",
      "m",
      "m2",
      "n",
      "o",
      "p",
      "q",
      "q2",
      "r",
      "t",
      "t2",
      "u2",
      "rc",
      "rc2",
      "rc3",
    ]);
    expect(() =>
      parseCases({
        cases: [
          {
            id: "x",
            kind: "change",
            ask: "a",
            tool: "feature",
            none: true,
            input: { recipe: "a" },
          },
        ],
      }),
    ).toThrow("none takes no input or names");
    expect(() =>
      parseCases({ cases: [{ id: "x", kind: "change", ask: "a" }] }),
    ).toThrow("tool is missing");
    /* 56a: `inputs`, a list of objects, and not with `input`. */
    const inputsCase = (extra: Record<string, unknown>) =>
      parseCases({
        cases: [
          { id: "x", kind: "change", ask: "a", tool: "feature", ...extra },
        ],
      });
    expect(() => inputsCase({ inputs: [] })).toThrow(
      "inputs takes a list of objects",
    );
    expect(() => inputsCase({ inputs: ["a"] })).toThrow(
      "inputs takes a list of objects",
    );
    expect(() =>
      inputsCase({ inputs: [{ recipe: "a" }], input: { recipe: "a" } }),
    ).toThrow("input or inputs, not both");
    expect(() => inputsCase({ inputs: [{ recipe: "a" }], none: true })).toThrow(
      "none takes no input or names",
    );
    expect(
      caseSlugs(inputsCase({ inputs: [{ recipe: "a" }, { recipe: "b" }] })[0]),
    ).toEqual(["a", "b"]);
  });
});
