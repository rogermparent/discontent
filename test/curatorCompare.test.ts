// @vitest-environment node
//
// "Compare my millionaire shortbreads", end to end through `runAgentJob` on a
// stand-in model (never a real one): an ask in words finds the set and stops;
// the recipes given are compared. Pinned: no tool is called and nothing is
// held, a big set is asked about in parts, a sentence that doesn't check never
// reaches the result, and with no answer at all the code's comparison stands.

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
import type { CompareOutcome } from "../websites/recipe-website/editor/controller/agent/intents/compare";
import {
  AGENT_INTENTS,
  INTENT_LABELS,
  PLANNED_INTENTS,
  guessIntent,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import { planProgress } from "../websites/recipe-website/editor/controller/agent/planSteps";
import { checkCompare } from "../websites/recipe-website/editor/controller/agent/compareGiven";
import { startAgentRun } from "../websites/recipe-website/editor/controller/agent/runs";
import {
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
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
import { checkCompared } from "../websites/recipe-website/editor/scripts/agentMeasure";
import { NOT_SHORTBREADS, SHORTBREADS } from "./support/shortbreads";

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "compare-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "compare-content-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", "http://model.test:11434");
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

async function seed(recipes = { ...SHORTBREADS, ...NOT_SHORTBREADS }) {
  for (const [slug, { date: _, ...recipe }] of Object.entries(recipes)) {
    await createRecipe(ctx, { ...recipe, slug } as never);
  }
}

type Answers = Partial<Record<string, (request: ChatJsonRequest) => unknown>>;

/** What the stand-in answers by schema; none is a model that can't. */
async function run(
  prompt: string,
  answers: Answers = {},
  given: Partial<AgentJobSpec> = {},
) {
  const calls: ChatJsonRequest[] = [];
  const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    calls.push(request);
    const answer = answers[request.schemaName ?? ""];
    if (!answer) throw new Error(`no answer for ${request.schemaName}`);
    return { data: answer(request), model: "qwen3.5:9b", durationMs: 1 };
  };
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    intent: "auto",
    ...given,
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
        standIn: { chat, preferredSites: [] },
      }),
    { dir, mirror: null },
  );
  const result = outcome.result as AgentJobResult;
  const records = transcriptRecords(
    (await readTranscriptText(dir, outcome.job)) ?? "",
  );
  return {
    result,
    outcome: result.outcome as CompareOutcome,
    records,
    calls,
    lines: (await readJobLog(dir, outcome.job))?.lines ?? [],
  };
}

const toolCalls = (records: readonly TranscriptRecord[]) =>
  records.flatMap((record) =>
    record.type === "message" && record.message.role === "assistant"
      ? (record.message.toolCalls ?? [])
      : [],
  );

const ASK =
  "I'd like to compare all millionaire shortbread recipes we have, highlighting the differences";
const NAMES = () => ({
  names: ["caramel shortbread", "caramel slice", "cookies", "twix bars"],
});

/** The judge's answer: every recipe it is shown is a version but these. */
const judging =
  (no: readonly string[]) =>
  (request: ChatJsonRequest): unknown => {
    const slugs = [
      ...new Set(
        [...Object.keys(SHORTBREADS), ...Object.keys(NOT_SHORTBREADS)].filter(
          (slug) => request.user.includes(slug),
        ),
      ),
    ];
    return {
      verdicts: slugs.map((slug) => ({
        slug,
        verdict: no.includes(slug) ? "no" : "fit",
        why: no.includes(slug)
          ? "It is a lemon cookie."
          : "Shortbread, caramel, chocolate.",
      })),
    };
  };

describe("an ask to compare is one, whoever reads it", () => {
  it("is guessed from its words, and takes no other kind's ask", () => {
    for (const ask of [
      ASK,
      "compare my brownies",
      "what's the difference between the pernil and the pulled pork?",
      "how do my chocolate chip cookies differ",
    ]) {
      expect(guessIntent(ask)?.id, ask).toBe("compare");
    }
    for (const ask of [
      "find 3 pulled pork recipes I don't already have",
      "plan 5 dinners",
      "tag my soups as winter",
      "which of my recipes are quick",
      "what's the difference between baking soda and baking powder?",
    ]) {
      expect(guessIntent(ask)?.id, ask).not.toBe("compare");
    }
    expect(AGENT_INTENTS).toContain("compare");
    expect(PLANNED_INTENTS.has("compare")).toBe(true);
    expect(INTENT_LABELS.compare).toBe("Compare recipes");
  });

  it("checks the recipes it is given before it starts", async () => {
    expect(checkCompare(["a", " b ", "a"])).toEqual({
      ok: true,
      slugs: ["a", "b"],
    });
    for (const bad of [
      ["a"],
      "a,b",
      [],
      ["a", "../b"],
      ["a", 2],
      Array.from({ length: 25 }, (_, at) => `r${at}`),
    ]) {
      expect(checkCompare(bad).ok, String(bad)).toBe(false);
    }
    const refused = await startAgentRun(ctx, {
      prompt: "Compare these",
      intent: "mine",
      compare: ["a", "b"],
    } as never).catch((error: unknown) => error);
    expect(JSON.stringify(refused) + String(refused)).toMatch(/compare goes/);
  });
});

describe("finding the set", () => {
  it("stops at the set, says why each is there, and compares nothing", async () => {
    await seed();
    const { result, outcome, records, calls } = await run(ASK, {
      compare_names: NAMES,
      recipe_judge: judging(["lemon-shortbread-cookies"]),
    });
    expect(result.stopReason).toBe("done");
    expect(outcome.subject).toBe("millionaire shortbread");
    expect(outcome.result).toBeUndefined();
    /* "Cookies" names no dish. */
    expect(outcome.otherNames).toEqual([
      "caramel shortbread",
      "caramel slice",
      "twix bars",
    ]);
    const ticked = outcome.found!.filter((each) => each.ticked);
    expect(new Set(ticked.map(({ slug }) => slug))).toEqual(
      new Set(Object.keys(SHORTBREADS)),
    );
    for (const { why } of outcome.found!) expect(why).toMatch(/\S.*\.$/);
    expect(outcome.found!.filter((each) => !each.ticked)).toEqual([
      expect.objectContaining({
        slug: "lemon-shortbread-cookies",
        why: expect.stringContaining("But: It is a lemon cookie."),
      }),
    ]);
    expect(result.text).toContain("Nothing is compared until you say");
    expect(toolCalls(records)).toEqual([]);
    expect(calls.map(({ schemaName }) => schemaName)).not.toContain(
      "compare_each",
    );
  });

  it("still finds them by name when the model can't answer", async () => {
    await seed();
    const { outcome } = await run(ASK);
    const ticked = outcome.found!.filter((each) => each.ticked);
    expect(ticked.map(({ slug }) => slug)).toEqual(
      expect.arrayContaining([
        "millionaires-shortbread",
        "easy-millionaire-shortbread",
        "brown-butter-millionaires-shortbread",
      ]),
    );
    expect(ticked.map(({ slug }) => slug)).not.toContain(
      "lemon-shortbread-cookies",
    );
  });

  it("says so when there is none", async () => {
    await seed(NOT_SHORTBREADS);
    const { result, outcome } = await run("compare my pumpkin pies", {
      compare_names: () => ({ names: [] }),
    });
    expect(outcome.found).toEqual([]);
    expect(result.text).toBe("None of your recipes looks like pumpkin pies.");
  });

  it("goes straight to comparing recipes named one by one", async () => {
    await seed();
    const { outcome } = await run(
      "compare the chicken soup and the lemon shortbread cookies",
    );
    expect(outcome.result?.sides.map(({ slug }) => slug)).toEqual([
      "chicken-soup",
      "lemon-shortbread-cookies",
    ]);
  });
});

const ALL = Object.keys(SHORTBREADS);
const given = (compare = ALL): Partial<AgentJobSpec> => ({
  intent: "compare",
  compare,
});

/** One true sentence a record, on its first line; and one made-up number. */
const eachAnswer = (request: ChatJsonRequest) => ({
  records: [...request.user.matchAll(/^## (R\d+):/gm)].map(([, record]) => ({
    record,
    claims: [
      { text: "It has a base of its own.", lines: ["i2"] },
      { text: "It has 99% more of everything.", lines: ["i2"] },
    ],
  })),
});

describe("comparing the recipes given", () => {
  it("compares them in parts, and holds and changes nothing", async () => {
    await seed();
    const { result, outcome, records, calls, lines } = await run(
      "Compare millionaire shortbread",
      {
        compare_each: eachAnswer,
        compare_overall: () => ({
          shared: [
            {
              text: "All 6 are a baked base with caramel and chocolate.",
              lines: ["R1.i2"],
            },
          ],
          ways: [],
        }),
      },
      given(),
    );
    expect(result.stopReason).toBe("done");
    expect(outcome.found).toBeUndefined();
    const { sides, apart, shared, unexplained } = outcome.result!;
    expect(sides.map(({ slug }) => slug)).toEqual(ALL);
    expect(unexplained).toBeUndefined();
    /* Six recipes, four at a time on a local model. */
    const names = calls.map(({ schemaName }) => schemaName);
    expect(names).toEqual(["compare_each", "compare_each", "compare_overall"]);
    /* Each with the sentence that checks, never the one that doesn't. */
    for (const slug of ALL) {
      expect(apart[slug]).toEqual([
        {
          text: "It has a base of its own.",
          lines: [{ slug, line: "i2" }],
        },
      ]);
    }
    expect(shared).toHaveLength(1);
    expect(result.text).not.toContain("99%");
    expect(result.text).toContain(
      "**The odd one out:** [Salted Caramel Millionaire Bars](/recipe/salted-caramel-millionaire-bars).",
    );
    expect(JSON.stringify(lines)).toContain("that didn't check");
    expect(toolCalls(records)).toEqual([]);
    /* Its steps, live on the page. */
    expect(
      planProgress("compare", lines, { ended: true, done: true }).map(
        ({ key }) => key,
      ),
    ).toEqual(expect.arrayContaining(["read", "each", "overall"]));
  });

  it("gives the model the differences worked out, within its room", async () => {
    await seed();
    const { calls } = await run(
      "Compare millionaire shortbread",
      { compare_each: eachAnswer },
      given(),
    );
    const [first] = calls;
    expect(first.user).toContain("35% more butter");
    /* 12,288 tokens is all a local model is given: well inside it. */
    for (const { user, system } of calls) {
      expect((user.length + system.length) / 3).toBeLessThan(12_288 * 0.75);
    }
  });

  it("stands on its own when the model can't explain", async () => {
    await seed();
    const { result, outcome } = await run(
      "Compare millionaire shortbread",
      {},
      given(),
    );
    expect(result.stopReason).toBe("done");
    expect(outcome.result?.unexplained).toMatch(/worked out by itself/);
    expect(outcome.result?.apart).toEqual({});
    expect(result.text).toContain("no sweetened condensed milk");
  });

  it("leaves out one that is gone, and says so", async () => {
    await seed();
    const { outcome } = await run(
      "Compare these 3 recipes",
      { compare_each: eachAnswer },
      given([ALL[0], "gone-since", ALL[1]]),
    );
    expect(outcome.subject).toBe("");
    expect(outcome.result?.sides).toHaveLength(2);
    expect(outcome.result?.missing).toEqual(["gone-since"]);
  });

  it("keeps only the steps it quotes, so a big set stays small", async () => {
    await seed();
    const { outcome } = await run("Compare these", {}, given());
    for (const side of outcome.result!.sides) {
      expect(side.lines.some(({ id }) => id.startsWith("i"))).toBe(true);
    }
    expect(JSON.stringify(outcome).length).toBeLessThan(60_000);
  });
});

describe("the comparison's case, scored", () => {
  const side = (slug: string) => ({ slug });
  const claim = { text: "It is baked.", lines: [{ slug: "a", line: "s1" }] };
  const good = {
    subject: "brownies",
    minFound: 2,
    found: {
      subject: "Brownies",
      found: [
        { slug: "a", why: "Its name says so.", ticked: true },
        { slug: "b", why: "Its name says so.", ticked: true },
        { slug: "c", why: "It could be.", ticked: false },
      ],
    },
    compared: {
      result: { sides: [side("a"), side("b")], apart: { a: [claim] } },
    },
    calls: [],
    commits: 0,
  };

  it("passes a set found and explained, and nothing written", () => {
    expect(checkCompared(good)).toEqual({ matched: true, notes: [] });
  });

  it("fails one too small, unexplained, or that wrote", () => {
    expect(checkCompared({ ...good, minFound: 3 }).matched).toBe(false);
    expect(checkCompared({ ...good, commits: 1 }).matched).toBe(false);
    expect(checkCompared({ ...good, compared: undefined }).notes).toContain(
      "nothing was compared",
    );
    expect(
      checkCompared({
        ...good,
        compared: { result: { ...good.compared.result, apart: {} } },
      }).notes,
    ).toEqual(["only 0 of 2 explained"]);
  });
});
