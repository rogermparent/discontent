// @vitest-environment node
//
// "Put them on my list" after a plan, and "replace my shopping list with …"
// shown before and after. Both are read in code; the runs here use a stand-in
// model, never a real one, on a content repository of their own.

import { readTrackRecord } from "../websites/recipe-website/editor/controller/agent/trackRecord";
import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit } from "simple-git";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  guessAsk,
  guessIntent,
  intentAtStart,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import {
  listDiff,
  listDiffWords,
} from "../websites/recipe-website/editor/controller/agent/intents/listDiff";
import {
  listFollowAsk,
  listRefAsk,
  listRefTail,
  replaceListAsk,
} from "../websites/recipe-website/editor/controller/agent/intents/listRef";
import type { ShoppingOutcome } from "../websites/recipe-website/editor/controller/agent/intents/shopping";
import { splitAsk } from "../websites/recipe-website/editor/controller/agent/intents/compound";
import {
  applyReview,
  curatorReview,
} from "../websites/recipe-website/editor/controller/agent/review";
import {
  readTranscriptText,
  transcriptRecords,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createGroup } from "../websites/recipe-website/editor/controller/curation/groups";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  addToShopping,
  patchShopping,
  plansOnLists,
  readShoppingItems,
  readShoppingLists,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import type { ChatJsonRequest } from "../websites/recipe-website/editor/controller/llm/client";

describe("asks for the list that name nothing of their own", () => {
  it("reads “them” and the list", () => {
    for (const [ask, read] of [
      ["put them on my list", { them: "them" }],
      ["Now put them on my shopping list, please.", { them: "them" }],
      ["add it to the grocery list", { them: "it" }],
      ["add that plan to my shopping list", { them: "that plan" }],
      ["put the whole plan on the list", { them: "the whole plan" }],
      ["put all of those on my list", { them: "all of those" }],
      ["put the ingredients for these on my list", { them: "these" }],
      ["add everything I need for them to my shopping list", { them: "them" }],
      [
        "put them on my Thanksgiving list",
        { them: "them", list: "thanksgiving" },
      ],
      ["shop for these", { them: "these" }],
      ["make me a shopping list for that plan", { them: "that plan" }],
    ] as const) {
      expect(listRefAsk(ask), ask).toEqual(read);
    }
  });

  it("leaves an ask that names something to the list's own reading", () => {
    for (const ask of [
      "put the pernil on the shopping list",
      "put this week's plan on the shopping list",
      "put the Christmas plan on my list",
      "take them off my list",
      "add eggs to it",
      "put them on the homepage",
      "plan three dinners",
      "add these: eggs, milk to my list",
    ]) {
      expect(listRefAsk(ask), ask).toBeUndefined();
    }
  });

  it("splits an ask that ends by putting what it made on the list", () => {
    expect(
      listRefTail("Plan three dinners and put them on my shopping list"),
    ).toEqual({
      head: "Plan three dinners",
      tail: "put them on my shopping list",
    });
    const split = splitAsk(
      "plan a menu with the pernil and the rolls, then put it on my list",
    );
    expect(split && "parts" in split && split.parts).toMatchObject([
      { text: "plan a menu with the pernil and the rolls", intent: "plan" },
      { text: "put it on my list", intent: "shopping", back: true },
    ]);
    /* The whole ask is still the plan's, not the list's. */
    expect(
      guessAsk("Plan three dinners and put them on my shopping list")?.id,
    ).toBe("plan");
    /* Nothing before it that gives anything: read as before. */
    expect(splitAsk("I bought eggs and put them on my list")).toBeUndefined();
  });

  it("is the shopping list's as a follow-up, whatever came before", () => {
    const at = (prompt: string, followsOnline: boolean) =>
      intentAtStart("auto", prompt, {
        followUp: true,
        search: true,
        followsOnline,
        followsPlan: !followsOnline,
      }).intent;
    for (const online of [true, false]) {
      expect(at("put them on my list", online)).toMatchObject({
        id: "shopping",
        by: "follow-up",
      });
    }
    expect(at("swap Tuesday's dinner", false)?.id).toBe("plan");
    expect(at("two more", true)?.id).toBe("online");
    expect(listFollowAsk("replace my list with that plan")).toBe(true);
    expect(listFollowAsk("replace my list with the pernil")).toBe(false);
  });
});

describe("replacing a whole list, read in code", () => {
  it("reads the list and what goes on it", () => {
    for (const [ask, read] of [
      [
        "replace my shopping list with the pernil's ingredients",
        { what: "the pernil's ingredients" },
      ],
      [
        "Replace everything on my list with this week's plan, please",
        { what: "this week's plan" },
      ],
      [
        "swap out my shopping list for the Christmas plan",
        { what: "the christmas plan" },
      ],
      [
        "clear my shopping list and put the pernil on it",
        { what: "the pernil" },
      ],
      [
        "start my shopping list over with the pernil and paper towels",
        { what: "the pernil and paper towels" },
      ],
      [
        "replace my Thanksgiving list with the pernil",
        { list: "thanksgiving", what: "the pernil" },
      ],
    ] as const) {
      expect(replaceListAsk(ask), ask).toEqual(read);
    }
    for (const ask of [
      "replace the eggs on my list with tofu",
      "replace my Christmas plan with the pernil",
      "clear my shopping list",
      "replace my list of favorites with new ones",
      "put the pernil on my list",
    ]) {
      expect(replaceListAsk(ask), ask).toBeUndefined();
    }
  });

  it("is the list's by the rules, even with a menu or “new” in it", () => {
    for (const ask of [
      "replace my shopping list with the new recipes plan",
      "replace my shopping list with the Christmas menu",
      "replace my list with the pernil",
    ]) {
      expect(guessIntent(ask)?.id, ask).toBe("shopping");
    }
    expect(
      guessIntent("replace my guest list with the pernil"),
    ).toBeUndefined();
  });

  it("marks each row, pairing one ingredient's amounts", () => {
    const row = (key: string, text: string) => ({ key, text });
    const diff = listDiff(
      [row("egg", "2 eggs"), row("milk", "1 cup milk"), row("rice", "rice")],
      [row("egg", "3 eggs"), row("rice", "rice"), row("pork", "4 lb pork")],
    );
    expect(diff.before.map((each) => each.change)).toEqual([
      "amount",
      "dropped",
      "kept",
    ]);
    expect(diff.after.map((each) => each.change)).toEqual([
      "amount",
      "kept",
      "added",
    ]);
    expect(listDiffWords(diff)).toBe(
      "1 new, 1 gone, 1 with another amount, 1 the same",
    );
  });
});

describe("run on a stand-in model", () => {
  let dir: string;
  let contentDirectory: string;
  let ctx: CurationContext;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "put-on-list-jobs-"));
    contentDirectory = await mkdtemp(join(tmpdir(), "put-on-list-"));
    ctx = { contentDirectory };
    const git = simpleGit(contentDirectory);
    await git.init();
    await git.addConfig("user.name", "Test");
    await git.addConfig("user.email", "test@example.com");
    vi.stubEnv("RECIPE_JOBS_DIR", dir);
    vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
    vi.stubEnv("RECIPE_LLM_API", "");
    vi.stubEnv("RECIPE_LLM_URL", "http://model.test:11434");
    vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
    vi.stubEnv("RECIPE_AGENT_MODEL", "");
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    vi.stubEnv("RECIPE_SEARCH_URL", "");
    await createRecipe(ctx, {
      name: "Pernil",
      ingredients: ["8 pounds pork shoulder", "10 cloves garlic"],
    });
    await createRecipe(ctx, {
      name: "Sugar Cookies",
      ingredients: ["3 cups flour", "2 eggs"],
    });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await closeCachedEnvironments();
    await rm(dir, { recursive: true, force: true });
    await rm(contentDirectory, { recursive: true, force: true });
  });

  /** The plan read's answer: the dishes named, nothing else. */
  const planRead = (...dishes: string[]) => ({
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
    { continues, hold = true }: { continues?: string; hold?: boolean } = {},
  ) {
    const asked: string[] = [];
    const spec: AgentJobSpec = {
      kind: "agent",
      contentDirectory,
      prompt,
      ...(hold ? { hold: true } : {}),
      intent: "auto",
      ...(continues ? { continues } : {}),
    };
    const ended = await runJob(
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
          standIn: {
            chat: async (request: ChatJsonRequest) => {
              asked.push(request.schemaName ?? "");
              if (!(request.schemaName! in answers)) {
                throw new Error(`no stand-in answer for ${request.schemaName}`);
              }
              return {
                data: answers[request.schemaName!],
                model: "qwen3.5:9b",
                durationMs: 1,
              };
            },
            preferredSites: [],
          },
        }),
      { dir, mirror: null },
    );
    const result = ended.result as AgentJobResult;
    const text = (await readTranscriptText(dir, ended.job)) ?? "";
    return {
      job: ended.job,
      result,
      asked,
      held: heldCalls(transcriptRecords(text)).filter(
        (call) => call.job === ended.job,
      ),
    };
  }

  const review = (job: string) =>
    curatorReview(job, { dir, contentDirectory, renameTaken: false });
  const save = (
    job: string,
    ...decisions: { call: string; apply: boolean; name?: string }[]
  ) => applyReview(job, decisions, { ctx, dir, renameTaken: false });
  const onList = async (list?: string) =>
    (await readShoppingItems(list ? { ...ctx, shoppingList: list } : ctx)).map(
      (item) => item.text,
    );
  const commits = async () => (await simpleGit(contentDirectory).log()).total;

  it("holds a plan and its place on the list, and saves them in order", async () => {
    const { job, result, held } = await run(
      "plan a dinner with the pernil and the sugar cookies\nput them on my shopping list",
      planRead("pernil", "sugar cookies"),
    );
    expect(held.map((call) => call.tool)).toEqual([
      "group_create",
      "shopping_add",
    ]);
    const [plan, add] = held;
    expect(add.held.afterPlan).toEqual({ call: plan.id });
    expect(result.text).toContain("once the plan is saved");

    /* The list's card waits for the plan's, and says for which. */
    const before = await review(job);
    expect(before.calls[1].waitsFor?.call).toBe(plan.id);
    await expect(save(job, { call: add.id, apply: true })).rejects.toThrow(
      /Save the plan .* first/,
    );
    expect(await onList()).toEqual([]);

    /* Saved under another name: the list takes the plan as it was saved. */
    const named = await save(job, {
      call: plan.id,
      apply: true,
      name: "Sunday dinner",
    });
    expect(named.calls[1].waitsFor).toBeUndefined();
    const after = await save(job, { call: add.id, apply: true });
    expect(after.calls[1].state).toBe("applied");
    expect(await onList()).toEqual([
      "8 pounds pork shoulder",
      "10 cloves garlic",
      "3 cups flour",
      "2 eggs",
    ]);
    expect(await plansOnLists(ctx)).toEqual({
      "sunday-dinner": "Main list",
    });
    /* R34: the Saves are counted: a plan renamed first, a list kept. */
    expect(
      (await readTrackRecord(dir)).months.map(({ kinds }) => kinds),
    ).toEqual([{ plans: { changed: 1 }, shopping: { kept: 1 } }]);
  });

  it("saves both at once, the plan first", async () => {
    const { job, held } = await run(
      "plan a dinner with the pernil and put it on my list",
      planRead("pernil"),
    );
    const saved = await save(
      job,
      ...held.map((call) => ({ call: call.id, apply: true })),
    );
    expect(saved.calls.map((call) => call.state)).toEqual([
      "applied",
      "applied",
    ]);
    expect(await onList()).toHaveLength(2);
  });

  it("adds nothing twice when the plan went on from its own page first", async () => {
    const { job, held } = await run(
      "plan a dinner with the pernil and put it on my list",
      planRead("pernil"),
    );
    const [plan, add] = held;
    const saved = await save(job, { call: plan.id, apply: true, name: "Pork" });
    expect(saved.calls[0].state).toBe("applied");
    await addToShopping(ctx, { group: "pork" });
    const before = await onList();
    const after = await save(job, { call: add.id, apply: true });
    expect(after.calls[1].state).toBe("failed");
    expect(after.calls[1].error).toContain("already on that list");
    expect(await onList()).toEqual(before);
  });

  it("adds the plan a follow-up points back at, once, with no model call", async () => {
    const first = await run(
      "plan a dinner with the pernil",
      planRead("pernil"),
    );
    const waiting = await run(
      "put them on my list",
      {},
      { continues: first.job },
    );
    expect(waiting.result.intent).toMatchObject({ id: "shopping" });
    expect(waiting.asked).toEqual([]);
    expect(waiting.held[0].held.afterPlan).toEqual({ call: first.held[0].id });

    await save(waiting.job, { call: first.held[0].id, apply: true });
    await save(waiting.job, { call: waiting.held[0].id, apply: true });
    expect(await onList()).toHaveLength(2);

    /* Saved and on the list by now: said, never added twice. */
    const again = await run(
      "add that plan to my shopping list",
      {},
      { continues: waiting.job },
    );
    expect(again.held).toEqual([]);
    expect(again.result.text).toContain("already on the list");
  });

  it("holds nothing for “them” with nothing before it", async () => {
    const { held, result, asked } = await run("put them on my shopping list");
    expect(held).toEqual([]);
    expect(asked).toEqual([]);
    expect(result.text).toContain("I couldn't tell what “them” is");
  });

  it("shows the list before and after, and replaces it in one commit", async () => {
    await addToShopping(ctx, { items: ["1 egg", "paper towels"] });
    const { job, held, result, asked } = await run(
      "replace my shopping list with the sugar cookies' ingredients and paper towels",
    );
    expect(asked).toEqual([]);
    const outcome = result.outcome as ShoppingOutcome;
    expect(outcome.replacesList).toMatchObject({
      name: "Shopping list",
      from: ["Sugar Cookies", "paper towels"],
    });
    const diff = listDiff(
      outcome.replacesList!.before,
      outcome.replacesList!.after,
    );
    expect(diff.counts).toEqual({ kept: 1, amount: 1, dropped: 0, added: 1 });
    expect(await onList()).toEqual(["1 egg", "paper towels"]);
    expect(held.map((call) => call.tool)).toEqual([
      "shopping_replace",
      "shopping_list_new",
    ]);
    /* Two choices for one change. */
    await expect(
      save(job, ...held.map((call) => ({ call: call.id, apply: true }))),
    ).rejects.toThrow(/two choices for one change/);

    const count = await commits();
    const saved = await save(
      job,
      { call: held[0].id, apply: true },
      { call: held[1].id, apply: false },
    );
    expect(saved.calls.map((call) => call.state)).toEqual([
      "applied",
      "discarded",
    ]);
    expect(await onList()).toEqual(["3 cups flour", "2 eggs", "paper towels"]);
    expect(await commits()).toBe(count + 1);
  });

  it("leaves a list changed since alone, and can save the lines as a new list", async () => {
    await addToShopping(ctx, { items: ["milk"] });
    const { job, held } = await run("replace my shopping list with the pernil");
    await addToShopping(ctx, { items: ["bread"] });
    const failed = await save(job, { call: held[0].id, apply: true });
    expect(failed.calls[0]).toMatchObject({ state: "failed" });
    expect(failed.calls[0].error).toContain("changed since");
    expect(await onList()).toEqual(["milk", "bread"]);

    const made = await save(job, { call: held[1].id, apply: true });
    expect(made.calls[1].state).toBe("applied");
    expect(await onList()).toEqual(["milk", "bread"]);
    const list = (await readShoppingLists(ctx)).find((each) => !each.main)!;
    expect(list.name).toBe("Pernil");
    expect(await onList(list.id)).toHaveLength(2);
  });

  it("replaces with a plan, and with nothing it can't find", async () => {
    await createGroup(ctx, {
      name: "Christmas",
      kind: "meal-plan",
      items: ["pernil", "sugar-cookies"],
    });
    await addToShopping(ctx, { items: ["milk"] });
    const plan = await run("replace my shopping list with the Christmas plan");
    expect(plan.held[0].input).toMatchObject({
      sources: [{ group: "christmas" }],
    });
    for (const ask of [
      "replace my shopping list with the Easter plan",
      "replace my shopping list with the brisket's ingredients",
      "replace my Easter shopping list with the pernil",
      "replace my shopping list with them",
    ]) {
      const { held, result } = await run(ask);
      expect(held, ask).toEqual([]);
      expect(result.text, ask).toMatch(/changed nothing/);
    }
  });

  it("only adds when the list is empty, and writes nothing on a run that writes as it goes", async () => {
    const empty = await run("replace my shopping list with the pernil");
    expect(empty.held.map((call) => call.tool)).toEqual(["shopping_add"]);
    await addToShopping(ctx, { items: ["milk"] });
    const unheld = await run(
      "replace my shopping list with the pernil",
      {},
      { hold: false },
    );
    expect(unheld.result.text).toContain("changed nothing");
    expect(await onList()).toEqual(["milk"]);
    const [item] = await readShoppingItems(ctx);
    await patchShopping(ctx, { check: [item.id] });
    const ticked = await run("replace my shopping list with the pernil");
    expect(
      (ticked.result.outcome as ShoppingOutcome).replacesList?.before,
    ).toEqual([{ key: "milk", text: "milk", checked: true }]);
  });
});
