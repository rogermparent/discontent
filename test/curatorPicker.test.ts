// @vitest-environment node
//
// 68s (Roger's f02): with no model set up, the `/curator` builder's week
// of dinners runs through 67b's no-AI picker — on the server, as an agent
// run with `picker` — and holds its plan as one `group_create`, the same
// held plan a model's plan run makes: nothing is written until the review
// applies it. No model is configured here at all; none is called.

import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  PICKER_FOLLOW_UP,
  PICKER_LEAD,
  composeAsk,
  pickerTakes,
  startingSpec,
  type AskSpec,
} from "../websites/recipe-website/editor/controller/agent/askComposer";
import { curatorSetup } from "../websites/recipe-website/editor/controller/agent/curator";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  agentAvailable,
  type AgentJobResult,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  PICKER_MODEL,
  pickerKindLine,
  pickerPlanName,
  pickerShortfall,
} from "../websites/recipe-website/editor/controller/agent/pickerRun";
import { applyReview } from "../websites/recipe-website/editor/controller/agent/review";
import { startAgentRun } from "../websites/recipe-website/editor/controller/agent/runs";
import {
  readTranscriptText,
  transcriptRecords,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  getGroup,
  listGroups,
} from "../websites/recipe-website/editor/controller/curation/groups";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import { createTerm } from "../websites/recipe-website/editor/controller/curation/terms";
import { readJobMeta } from "../websites/recipe-website/editor/controller/jobs/store";

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "picker-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "picker-content-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  /* No model of any kind. */
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_API_KEY", "");
  vi.stubEnv("RECIPE_LLM_URL", "");
  vi.stubEnv("RECIPE_LLM_MODEL", "");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  /* Any fetch is a failure: the picker reads the book, nothing else. */
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: unknown) => {
      throw new Error(`no fetch expected: ${String(input)}`);
    }),
  );
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

/**
 * Six dinners (two of them fish; the same egg rolls as counted pieces and as
 * servings; a lasagna as a whole pan) and a dessert that is no dinner.
 */
async function seed() {
  for (const term of [
    { label: "Course" },
    { label: "Mains", slug: "main", parent: "course" },
    { label: "Desserts", slug: "dessert", parent: "course" },
  ]) {
    await createTerm(ctx, term);
  }
  for (const recipe of [
    {
      name: "Lemon Salmon",
      slug: "lemon-salmon",
      tags: ["main", "seafood"],
      recipeYield: "4 servings",
      totalTime: 30,
    },
    {
      name: "Shrimp Tacos",
      slug: "shrimp-tacos",
      tags: ["main", "seafood"],
      recipeYield: "2 servings",
      totalTime: 25,
    },
    {
      name: "Black Bean Chili",
      slug: "black-bean-chili",
      tags: ["main", "beans"],
      recipeYield: "8 servings",
      totalTime: 60,
    },
    {
      /* Counted pieces: never cut under one batch (f03's floor). */
      name: "Egg Rolls",
      slug: "egg-rolls",
      tags: ["main", "pork"],
      recipeYield: "24 egg rolls",
      totalTime: 70,
    },
    {
      /* The same dish written as servings: it cuts. */
      name: "Baked Egg Rolls",
      slug: "baked-egg-rolls",
      tags: ["main", "pork"],
      recipeYield: "Serves 12",
      totalTime: 50,
    },
    {
      /* A whole pan (an estimate of 12): it cuts too (68s review). */
      name: "Lasagna",
      slug: "lasagna",
      tags: ["main"],
      recipeYield: "1 9x13-inch pan",
      totalTime: 90,
    },
    {
      name: "Sugar Cookies",
      slug: "sugar-cookies",
      tags: ["dessert"],
      recipeYield: "36 cookies",
    },
  ]) {
    await createRecipe(ctx, { ...recipe, ingredients: ["1 cup something"] });
  }
}

function week(change: Partial<AskSpec> = {}): AskSpec {
  return { ...startingSpec(2), ...change };
}

/** The panel's Start: its ask, `plan`, and the choices as `built`. */
async function pick(built: AskSpec) {
  const { prompt, intent } = composeAsk(built);
  const started = await startAgentRun(ctx, { prompt, intent, built }, { dir });
  await started.done;
  const meta = await readJobMeta(dir, started.job);
  const records = transcriptRecords(
    (await readTranscriptText(dir, started.job)) ?? "",
  );
  return {
    started,
    meta,
    result: meta?.result as AgentJobResult,
    records,
    held: heldCalls(records),
  };
}

describe("no model: the curator builder's picker (68s, f02)", () => {
  it("is what the page and the route see as no model", () => {
    expect(curatorSetup()).toBeUndefined();
    expect(agentAvailable()).toBe(false);
  });

  it("holds a week of dinners as one group_create, writing nothing", async () => {
    await seed();
    const { started, meta, result, records, held } = await pick(
      week({ count: 6, people: 2 }),
    );
    expect(started.intent).toEqual({ id: "plan", by: "asked" });
    expect(meta).toMatchObject({ kind: "agent", status: "done" });
    expect(meta?.spec).toMatchObject({ picker: true, hold: true });
    expect(result).toMatchObject({
      stopReason: "done",
      model: PICKER_MODEL,
      turns: 0,
      hold: true,
      intent: { id: "plan", by: "asked" },
      outcome: { kind: "plan", name: "6 dinners for 2", proposed: true },
    });
    expect(result.usage.inputTokens).toBe(0);
    expect(result.text.startsWith(PICKER_LEAD)).toBe(true);

    /* The start record says picker; the one held call is the plan. */
    expect(records[0]).toMatchObject({
      type: "start",
      model: PICKER_MODEL,
      picker: true,
      hold: true,
      tools: ["group_create"],
    });
    expect(held.map((call) => call.tool)).toEqual(["group_create"]);
    const group = (
      held[0]!.input as {
        group: {
          name: string;
          slug: string;
          kind: string;
          items: {
            recipe: string;
            label: string;
            scale?: string;
            note?: string;
          }[];
        };
      }
    ).group;
    expect(group).toMatchObject({
      name: "6 dinners for 2",
      slug: "6-dinners-for-2",
      kind: "meal-plan",
    });
    /* Six dinners, never the dessert, labelled in order. */
    expect(group.items.map((item) => item.recipe).sort()).toEqual([
      "baked-egg-rolls",
      "black-bean-chili",
      "egg-rolls",
      "lasagna",
      "lemon-salmon",
      "shrimp-tacos",
    ]);
    expect(group.items.map((item) => item.label)).toEqual([
      "Dinner 1",
      "Dinner 2",
      "Dinner 3",
      "Dinner 4",
      "Dinner 5",
      "Dinner 6",
    ]);
    const scaleOf = (slug: string) =>
      group.items.find((item) => item.recipe === slug)?.scale;
    /* The one rule (f03): 2 of 4 → ½, 2 of 2 → as written, 2 of 8 → ¼;
     * 24 egg rolls for 2 → one batch (counted pieces never under 1×), the
     * same dish "Serves 12" → ⅙, and a 9x13 pan (about 12) → ⅙. */
    expect(scaleOf("lemon-salmon")).toBe("1/2");
    expect(scaleOf("shrimp-tacos")).toBeUndefined();
    expect(scaleOf("black-bean-chili")).toBe("1/4");
    expect(scaleOf("egg-rolls")).toBeUndefined();
    expect(scaleOf("baked-egg-rolls")).toBe("1/6");
    expect(scaleOf("lasagna")).toBe("1/6");
    expect(group.items.every((item) => item.note === "2 servings")).toBe(true);

    /* Held: no plan until the review applies it. */
    expect((await listGroups(ctx, { limit: 10 })).groups).toEqual([]);
    const review = await applyReview(
      started.job,
      [{ call: held[0]!.id, apply: true }],
      { ctx, dir },
    );
    expect(review.calls[0]).toMatchObject({ state: "applied" });
    const saved = await getGroup(ctx, "6-dinners-for-2");
    expect(saved.group.name).toBe("6 dinners for 2");
    expect(saved.items).toHaveLength(6);
    /* Nothing short: no shortfall line. */
    expect(result.text).not.toMatch(/\d+ of \d+: only/);
  });

  it("names the plan by what it holds and says the shortfall", async () => {
    await seed();
    const { result, held } = await pick(week({ count: 7, people: 2 }));
    expect(result.outcome).toMatchObject({ name: "6 dinners for 2" });
    expect(
      (held[0]!.input as { group: { name: string; items: unknown[] } }).group,
    ).toMatchObject({ name: "6 dinners for 2" });
    expect(result.text).toContain("6 of 7: only 6 fit.");
  });

  it("refuses a follow-up to a picker run, with a model or without", async () => {
    await seed();
    const { started } = await pick(week({ count: 2 }));
    const followUp = { prompt: "and a soup", runId: started.job };
    await expect(startAgentRun(ctx, followUp, { dir })).rejects.toThrow(
      PICKER_FOLLOW_UP,
    );
    /* A model set up since: still no conversation to go on with, and no
     * model inherited from it — nothing is asked. */
    vi.stubEnv("RECIPE_LLM_URL", "http://model.test:11434");
    vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
    expect(agentAvailable()).toBe(true);
    await expect(startAgentRun(ctx, followUp, { dir })).rejects.toThrow(
      PICKER_FOLLOW_UP,
    );
    await expect(
      startAgentRun(ctx, { ...followUp, intent: "plan" }, { dir }),
    ).rejects.toThrow(PICKER_FOLLOW_UP);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("holds a kind's quota and says how it went", async () => {
    await seed();
    const { result, held } = await pick(
      week({ count: 2, people: 2, kinds: ["fish twice"] }),
    );
    const items = (held[0]!.input as { group: { items: { recipe: string }[] } })
      .group.items;
    expect(items.map((item) => item.recipe).sort()).toEqual([
      "lemon-salmon",
      "shrimp-tacos",
    ]);
    expect(result.text).toContain(
      "**You asked for:** fish twice: 2 of 2 dinners.",
    );
  });

  it("says when the book has no dinner, holding nothing", async () => {
    await createRecipe(ctx, {
      name: "Sugar Cookies",
      tags: ["dessert"],
      ingredients: ["1 cup sugar"],
    });
    await createTerm(ctx, { label: "Course" });
    await createTerm(ctx, {
      label: "Desserts",
      slug: "dessert",
      parent: "course",
    });
    const { result, held } = await pick(week());
    expect(held).toEqual([]);
    expect(result.outcome).toMatchObject({ kind: "plan", proposed: false });
    expect(result.text).toContain("I found no dinner in your recipes to pick");
  });

  it("takes only the panel's week of dinners; anything else still needs a model", async () => {
    await seed();
    const refused = /No model is configured for the agent/;
    /* A typed ask, with no built. */
    await expect(
      startAgentRun(ctx, { prompt: "plan my week", intent: "plan" }, { dir }),
    ).rejects.toThrow(refused);
    /* Whole days, online, tonight. */
    for (const built of [
      week({ what: "days", count: 3 }),
      week({ what: "dishes", count: 3 }),
      week({ what: "tonight" }),
    ] as AskSpec[]) {
      expect(pickerTakes(built)).toBe(false);
      const { prompt, intent } = composeAsk(built);
      await expect(
        startAgentRun(ctx, { prompt, intent, built }, { dir }),
      ).rejects.toThrow(refused);
    }
    /* A week with an ask that is not the one it composes. */
    await expect(
      startAgentRun(
        ctx,
        {
          prompt: "Plan 5 dinners this week, all pork",
          intent: "plan",
          built: week(),
        },
        { dir },
      ),
    ).rejects.toThrow(/built goes with the ask it composes/);
    /* A follow-up or a pick-up. */
    await expect(
      startAgentRun(
        ctx,
        {
          ...composeAsk(week()),
          built: week(),
          runId: "01ABCDEFGHJKMNPQRSTVWXYZ00",
        },
        { dir },
      ),
    ).rejects.toThrow(refused);
  });

  it("names its plan and its kinds plainly", () => {
    expect(pickerPlanName(1, 4)).toBe("1 dinner for 4");
    expect(pickerPlanName(5, 2)).toBe("5 dinners for 2");
    expect(pickerShortfall(3, 5)).toBe("3 of 5: only 3 fit.");
    expect(
      pickerKindLine({
        kind: "fish twice",
        needs: 2,
        met: 1,
        ok: false,
        over: false,
      }),
    ).toBe("fish twice: 1 of 2 dinners (short: the book has too few)");
    expect(
      pickerKindLine({
        kind: "lots of greens",
        met: 0,
        ok: false,
        over: false,
      }),
    ).toBe("lots of greens: in none (the book has none to pick)");
  });
});
