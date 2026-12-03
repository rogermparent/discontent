// @vitest-environment node
//
// 57d: a follow-up to an online run searches again (Dd1) — on a stand-in
// model, never a real one (D5). Pinned: which follow-ups route online
// (`followUpIntent`, `intentAtStart`, `settleIntent`, `startAgentRun`), the
// conversation read from the job store (`onlineChain`), the follow-up's ask
// read beside the earlier one and settled in code (`mergeFollowRead`,
// Dd2–Dd4), the pages shown before left out (Dd5), the plan's call ids
// counted on (Dd6), and the whole run end to end through `runAgentJob`: a
// fresh `online` outcome, its held imports, none of the earlier picks. The
// pages and the web search are served on 127.0.0.1, as
// `curatorIntents.test.ts` serves them. 53b's self-approval on a follow-up
// (Dd7) is pinned in `curatorAutoApprove.test.ts`.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import { startAgentRun } from "../websites/recipe-website/editor/controller/agent/runs";
import {
  FOLLOW_UP_ONLINE_WHY,
  ONLINE_NO_SEARCH,
  followUpIntent,
  intentAtStart,
  type AgentIntentChoice,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import { settleIntent } from "../websites/recipe-website/editor/controller/agent/intents/classify";
import {
  FOLLOW_CONSTRAINTS_MAX,
  dishHead,
  followReadUser,
  followSubject,
  followUpCount,
  heldImportsIn,
  liftsEarlier,
  mergeFollowRead,
  mergeShown,
  onlineChain,
  planCallsIn,
  type OnlineFollowUp,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineFollow";
import {
  onlineAnswer,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import { NO_JOB } from "../websites/recipe-website/editor/controller/jobs/context";
import { transcriptPath } from "../websites/recipe-website/editor/controller/jobs/store";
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
import type {
  ChatToolsRequest,
  ChatToolsResult,
} from "../websites/recipe-website/editor/controller/llm/tools";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";
import {
  mustTexts,
  toggledWishKind,
  type Wish,
} from "../websites/recipe-website/editor/controller/agent/wishes";

const MODEL_URL = "http://model.test:11434";

/* ------------------------------------------------------------------ */
/* Which follow-ups search again                                       */
/* ------------------------------------------------------------------ */

describe("which follow-ups search again (Dd1)", () => {
  it("takes online when asked or after an online run, and leaves the rest to Db2", () => {
    expect(followUpIntent("online", false)).toEqual({
      id: "online",
      by: "asked",
    });
    for (const asked of [undefined, "auto"] as const) {
      expect(followUpIntent(asked, true)).toEqual({
        id: "online",
        by: "follow-up",
        why: FOLLOW_UP_ONLINE_WHY,
      });
      expect(followUpIntent(asked, false)).toBeUndefined();
    }
    /* `any` asks for the loop by name; the rest are refused at the start. */
    expect(followUpIntent("any", true)).toBeUndefined();
    expect(followUpIntent("plan", true)).toBeUndefined();
  });

  it("says so in the start answer, falling back where there is no web search", () => {
    const ask = "I'd like ones that make the dough";
    expect(
      intentAtStart(undefined, ask, {
        followUp: true,
        search: true,
        followsOnline: true,
      }),
    ).toEqual({
      intent: { id: "online", by: "follow-up", why: FOLLOW_UP_ONLINE_WHY },
    });
    expect(
      intentAtStart("online", ask, { followUp: true, search: false }),
    ).toEqual({
      intent: { id: "online", by: "asked", fellBack: ONLINE_NO_SEARCH },
    });
    /* A follow-up to anything else: the loop, as before (Db2). */
    expect(
      intentAtStart(undefined, ask, {
        followUp: true,
        search: true,
        followsOnline: false,
      }),
    ).toEqual({});
    expect(
      intentAtStart("any", ask, {
        followUp: true,
        search: true,
        followsOnline: true,
      }),
    ).toEqual({ intent: { id: "any", by: "asked" } });
  });

  it("settles the same in the job, before the rules", async () => {
    const chat = vi.fn(async (): Promise<ChatJsonResult> => {
      throw new Error("no classify call on a follow-up");
    });
    const config = {
      url: MODEL_URL,
      model: "qwen3.5:9b",
      api: "ollama" as const,
    };
    const options = { config, job: NO_JOB, chat, followUp: true };
    expect(
      await settleIntent(undefined, "ones made in the oven", {
        ...options,
        followsOnline: true,
      }),
    ).toMatchObject({ id: "online", by: "follow-up" });
    expect(
      await settleIntent("auto", "ones made in the oven", {
        ...options,
        followsOnline: false,
      }),
    ).toMatchObject({ id: "any", by: "default" });
    expect(
      await settleIntent(undefined, "ones made in the oven", options),
    ).toBeUndefined();
    expect(chat).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* The conversation, from the job store                                */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;
const servers: Server[] = [];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "onlinefollow-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "onlinefollow-content-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  vi.stubEnv("RECIPE_POLITE_GAP_MS", "0");
  setFetchGuardTesting({ allowHosts: ["127.0.0.1"] });
});

afterEach(async () => {
  setFetchGuardTesting(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise((resolve) => server.close(resolve))),
  );
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

/** A run's id: a ULID-shaped name, `n` from 1 to 9. */
const jobId = (n: number) => `01JD57D000000000000000000${n}`;

/** An agent run's meta in the job store, as `runJob` would leave it. */
async function meta(
  n: number,
  {
    prompt,
    continues,
    intent,
    outcome,
    asked,
    stored = true,
  }: {
    prompt: string;
    continues?: number;
    intent?: Record<string, unknown>;
    outcome?: Record<string, unknown>;
    /** The spec's intent, as the request named it. */
    asked?: string;
    /** `false`: a run that failed or was cancelled, with no `result`. */
    stored?: boolean;
  },
) {
  await writeFile(
    join(dir, `${jobId(n)}.meta.json`),
    JSON.stringify({
      id: jobId(n),
      kind: "agent",
      label: `ask: ${prompt}`,
      status: stored ? "done" : "failed",
      spec: {
        kind: "agent",
        contentDirectory,
        prompt,
        ...(continues ? { continues: jobId(continues) } : {}),
        ...(asked ? { intent: asked } : {}),
      },
      ...(stored
        ? {
            result: {
              text: "done",
              stopReason: "done",
              ...(intent ? { intent } : {}),
              ...(outcome ? { outcome } : {}),
            },
          }
        : {}),
    }),
  );
}

const online = (urls: string[], extra: Record<string, unknown> = {}) => ({
  kind: "online",
  subject: "pizza dough pinwheels",
  count: 3,
  proposed: urls.map((url, index) => ({
    url,
    name: `Pinwheels ${index + 1}`,
    slug: `pinwheels-${index + 1}`,
  })),
  close: [],
  had: [],
  ...extra,
});

describe("the online conversation a follow-up continues (onlineChain)", () => {
  const FIRST =
    "Find a new recipe for a pizza dough pinwheel, maybe with greens";

  it("reads the first ask, the newest read and every page shown", async () => {
    await meta(1, {
      prompt: FIRST,
      intent: { id: "online", by: "asked" },
      outcome: online(["https://a.test/1", "https://b.test/2/"], {
        constraints: ["includes greens"],
      }),
    });
    expect(await onlineChain(dir, jobId(1))).toEqual({
      first: FIRST,
      read: {
        subject: "pizza dough pinwheels",
        count: 3,
        constraints: ["includes greens"],
        /* 58d: as Wish objects too — a first search's, nice. */
        wishList: [
          expect.objectContaining({
            text: "includes greens",
            kind: "nice",
            by: "ask",
            about: "ingredient",
          }),
        ],
      },
      shown: [
        { url: "https://a.test/1", name: "Pinwheels 1", slug: "pinwheels-1" },
        { url: "https://b.test/2/", name: "Pinwheels 2", slug: "pinwheels-2" },
      ],
      jobs: [jobId(1)],
    });
    /* A follow-up that searched again: its read is the newest, and its
     * picks join the earlier ones (a page shown twice, once). */
    await meta(2, {
      prompt: "ones that make the dough",
      continues: 1,
      intent: { id: "online", by: "follow-up" },
      outcome: online(["https://c.test/3", "https://b.test/2"], {
        constraints: ["makes the dough", "includes greens"],
      }),
    });
    const chain = await onlineChain(dir, jobId(2));
    expect(chain?.first).toBe(FIRST);
    expect(chain?.read?.constraints).toEqual([
      "makes the dough",
      "includes greens",
    ]);
    expect(chain?.shown.map((item) => item.url)).toEqual([
      "https://a.test/1",
      "https://b.test/2/",
      "https://c.test/3",
    ]);
    expect(chain?.jobs).toEqual([jobId(2), jobId(1)]);
  });

  it("carries the newest run's wishes, and the pages left out for missing one (57e review)", async () => {
    await meta(1, {
      prompt: FIRST,
      intent: { id: "online", by: "asked" },
      outcome: online(["https://a.test/1"]),
    });
    await meta(2, {
      prompt: "ones that make the dough",
      continues: 1,
      intent: { id: "online", by: "follow-up" },
      outcome: online(["https://c.test/3"], {
        constraints: ["makes the dough"],
        wishes: ["makes the dough"],
        unfit: [
          {
            url: "https://d.test/4",
            name: "Pinwheels 4",
            misses: ["makes the dough"],
            judged: true,
          },
        ],
      }),
    });
    const chain = await onlineChain(dir, jobId(2));
    expect(chain?.read?.wishes).toEqual(["makes the dough"]);
    expect(chain?.leftOut).toEqual([
      { url: "https://d.test/4", name: "Pinwheels 4" },
    ]);
    /* Not counted as shown: no card, not in "the N shown before". */
    expect(chain?.shown.map((item) => item.url)).toEqual([
      "https://a.test/1",
      "https://c.test/3",
    ]);
    /* A first ask has neither. */
    const one = await onlineChain(dir, jobId(1));
    expect(one?.read?.wishes).toBeUndefined();
    expect(one?.leftOut).toBeUndefined();
  });

  it("passes over a follow-up that only carried it on (Roger's chain, before 57d)", async () => {
    await meta(1, {
      prompt: FIRST,
      intent: { id: "online", by: "asked" },
      outcome: online(["https://a.test/1"]),
    });
    /* 01M8TAW55MCBNQ0FTC6M06V7N2: no intent of its own, the open loop. */
    await meta(2, { prompt: "ones that make the dough", continues: 1 });
    /* …or Db2's loop, when it said `auto`. */
    await meta(3, {
      prompt: "and with spinach",
      continues: 2,
      intent: {
        id: "any",
        by: "default",
        why: "a follow-up continues the conversation",
      },
    });
    for (const n of [2, 3]) {
      expect((await onlineChain(dir, jobId(n)))?.first).toBe(FIRST);
    }
    expect((await onlineChain(dir, jobId(3)))?.jobs).toEqual([
      jobId(3),
      jobId(2),
      jobId(1),
    ]);
  });

  it("walks no further than its first online ask (review 5)", async () => {
    /* A loop conversation, then `online` asked by name on a follow-up,
     * then a loop follow-up: the loop runs before the online ask held
     * imports of another conversation. */
    await meta(1, {
      prompt: "tag my soups as winter",
      intent: { id: "organize", by: "rules" },
    });
    await meta(2, { prompt: "and import a stew", continues: 1 });
    await meta(3, {
      prompt: FIRST,
      continues: 2,
      intent: { id: "online", by: "asked" },
      outcome: online(["https://a.test/1"]),
    });
    await meta(4, { prompt: "ones that make the dough", continues: 3 });
    const chain = await onlineChain(dir, jobId(4));
    expect(chain?.first).toBe(FIRST);
    expect(chain?.jobs).toEqual([jobId(4), jobId(3)]);
  });

  it("reads a run that stored no result by its transcript, or its spec (review 6)", async () => {
    /* Cancelled while it searched: asked for `online` by name. */
    await meta(1, { prompt: FIRST, asked: "online", stored: false });
    expect(await onlineChain(dir, jobId(1))).toEqual({
      first: FIRST,
      shown: [],
      jobs: [jobId(1)],
    });
    /* Failed after guessing online: its transcript's start says so. */
    await meta(2, { prompt: FIRST, asked: "auto", stored: false });
    await writeFile(
      transcriptPath(dir, jobId(2)),
      `${JSON.stringify({
        t: "2026-12-02T10:00:00.000Z",
        type: "start",
        job: jobId(2),
        model: "qwen3.5:9b",
        api: "ollama",
        tools: [],
        intent: { id: "online", by: "rules" },
      })}\n`,
    );
    expect((await onlineChain(dir, jobId(2)))?.first).toBe(FIRST);
    /* A follow-up to one, carried on with no result of its own either. */
    await meta(3, {
      prompt: "ones that make the dough",
      continues: 2,
      stored: false,
    });
    expect((await onlineChain(dir, jobId(3)))?.jobs).toEqual([
      jobId(3),
      jobId(2),
    ]);
    /* Stopped with nothing to say what it was: no online conversation. */
    await meta(4, { prompt: FIRST, asked: "auto", stored: false });
    await meta(5, { prompt: "tag my soups", asked: "organize", stored: false });
    for (const n of [4, 5]) {
      expect(await onlineChain(dir, jobId(n)), `run ${n}`).toBeUndefined();
    }
  });

  it("is no online conversation when the first run that decided was not online", async () => {
    /* Organize, then a follow-up. */
    await meta(1, {
      prompt: "tag my soups as winter",
      intent: { id: "organize", by: "rules" },
    });
    await meta(2, { prompt: "and the stews", continues: 1 });
    /* Online, then a follow-up that asked for the loop by name. */
    await meta(3, {
      prompt: FIRST,
      intent: { id: "online", by: "asked" },
      outcome: online(["https://a.test/1"]),
    });
    await meta(4, {
      prompt: "import the first",
      continues: 3,
      intent: { id: "any", by: "asked" },
    });
    /* Online that fell back to the loop (no web search), and a compound
     * ask whose intent guessed online. */
    await meta(5, {
      prompt: FIRST,
      intent: { id: "online", by: "asked", fellBack: ONLINE_NO_SEARCH },
    });
    await meta(6, {
      prompt: FIRST,
      intent: { id: "online", by: "rules" },
      outcome: { kind: "parts", parts: [] },
    });
    for (const n of [1, 2, 4, 5, 6]) {
      expect(await onlineChain(dir, jobId(n)), `run ${n}`).toBeUndefined();
    }
    /* A run that is not there, or no ULID. */
    expect(await onlineChain(dir, jobId(9))).toBeUndefined();
    expect(await onlineChain(dir, "x")).toBeUndefined();
  });
});

describe("the conversation's transcript (Dd5, Dd6)", () => {
  const record = (job: string, message: unknown) =>
    ({
      t: "2026-12-02T10:00:00.000Z",
      type: "message",
      job,
      message,
    }) as unknown as TranscriptRecord;
  const records = [
    record("A", {
      role: "assistant",
      text: "",
      toolCalls: [
        {
          id: "call_plan_17",
          name: "recipe_import",
          input: { url: "https://a.test/1" },
        },
      ],
    }),
    record("A", {
      role: "tool",
      toolCallId: "call_plan_17",
      name: "recipe_import",
      content: "{}",
      held: { url: "https://a.test/1", name: "One", slug: "one" },
    }),
    /* A loop follow-up's own import: its id is the model's. */
    record("B", {
      role: "assistant",
      text: "",
      toolCalls: [
        {
          id: "toolu_01",
          name: "recipe_import",
          input: { url: "https://b.test/2" },
        },
        { id: "call_plan_3", name: "page_inspect", input: { url: "x" } },
      ],
    }),
    record("B", {
      role: "tool",
      toolCallId: "toolu_01",
      name: "recipe_import",
      content: "{}",
      held: { name: "Two" },
    }),
    /* A read, not held: never "shown". */
    record("B", {
      role: "tool",
      toolCallId: "call_plan_3",
      name: "page_inspect",
      content: "{}",
    }),
  ];

  it("finds every held import, a loop's too", () => {
    expect(heldImportsIn(records)).toEqual([
      { url: "https://a.test/1", name: "One", slug: "one" },
      { url: "https://b.test/2", name: "Two" },
    ]);
    /* Joined with an outcome's picks, a page once (by its source key). */
    expect(
      mergeShown(
        [{ url: "https://a.test/1/", name: "One" }],
        heldImportsIn(records),
      ).map((item) => item.url),
    ).toEqual(["https://a.test/1/", "https://b.test/2"]);
  });

  it("keeps to the runs the conversation walked (review 5)", () => {
    expect(heldImportsIn(records, new Set(["B"]))).toEqual([
      { url: "https://b.test/2", name: "Two" },
    ]);
    expect(heldImportsIn(records, new Set())).toEqual([]);
  });

  it("counts a plan's calls on from the highest", () => {
    expect(planCallsIn(records)).toBe(17);
    expect(planCallsIn([])).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* The follow-up's ask, read with the earlier one                      */
/* ------------------------------------------------------------------ */

describe("the follow-up's read, settled in code (Dd2–Dd4)", () => {
  const follow: OnlineFollowUp = {
    first:
      "Find a new recipe for a pizza dough pinwheel that I can integrate a quick spicy mayo dressing I made into the filling of, maybe with greens",
    read: {
      subject: "pizza dough pinwheels",
      count: 3,
      constraints: ["filling includes spicy mayo dressing", "includes greens"],
    },
    shown: [],
  };
  const ROGER =
    "I'd like ones that have you make the pizza dough, not ones that just have pizza dough as an ingredient";

  it("labels the earlier ask, its read and the follow-up, each on its own line", () => {
    const user = followReadUser(follow, ROGER);
    expect(user.split("\n")).toEqual([
      `Earlier ask: ${follow.first}`,
      "Read as: the dish “pizza dough pinwheels”, 3 recipes, each must meet: filling includes spicy mayo dressing; includes greens",
      `Follow-up: ${ROGER}`,
    ]);
  });

  it("keeps the earlier dish and count, and puts the follow-up's wishes first", () => {
    const merged = mergeFollowRead(
      {
        subject: "pizza dough",
        count: 5,
        constraints: [
          "makes the pizza dough from scratch",
          "not store-bought dough",
          "Includes greens",
        ],
      },
      follow,
      ROGER,
    );
    expect(merged).toEqual({
      subject: "pizza dough pinwheels",
      count: 3,
      constraints: [
        "makes the pizza dough from scratch",
        "not store-bought dough",
        "Includes greens",
        "filling includes spicy mayo dressing",
      ],
      added: ["makes the pizza dough from scratch", "not store-bought dough"],
      wishes: ["makes the pizza dough from scratch", "not store-bought dough"],
      newDish: false,
    });
  });

  it("takes the follow-up's own count", () => {
    for (const [words, count] of [
      ["2 more like that", 2],
      ["five more please", 5],
      ["give me 4 recipes with spinach", 4],
      ["ones with spinach", 3],
    ] as const) {
      expect(
        mergeFollowRead(
          { subject: "pinwheels", count: 7, constraints: [] },
          follow,
          words,
        ).count,
        words,
      ).toBe(count);
    }
    expect(followUpCount("and two others")).toBe(2);
    expect(followUpCount("two more ideas")).toBe(2);
    expect(followUpCount("more like that")).toBeUndefined();
  });

  it("takes the read's count when the follow-up says that number (review 1)", () => {
    for (const words of ["only 2 please", "just two", "give me 2"]) {
      expect(
        mergeFollowRead(
          { subject: "pinwheels", count: 2, constraints: [] },
          follow,
          words,
        ).count,
        words,
      ).toBe(2);
    }
    /* A number the follow-up never says is the model's: the earlier 3. */
    expect(
      mergeFollowRead(
        { subject: "pinwheels", count: 2, constraints: [] },
        follow,
        "ones with spinach",
      ).count,
    ).toBe(3);
  });

  it("reads no count from a number that counts something else (review 2)", () => {
    for (const words of [
      "ones with two different cheeses",
      "one more vegetable in the filling",
    ]) {
      expect(followUpCount(words), words).toBeUndefined();
      expect(
        mergeFollowRead(
          { subject: "pinwheels", count: 3, constraints: [] },
          follow,
          words,
        ).count,
        words,
      ).toBe(3);
    }
  });

  it("sets the earlier wishes aside when the follow-up says “instead” (review 3)", () => {
    const pepperoni: OnlineFollowUp = {
      ...follow,
      read: { ...follow.read!, constraints: ["filling includes pepperoni"] },
    };
    expect(
      mergeFollowRead(
        {
          subject: "pizza dough pinwheels",
          count: 3,
          constraints: ["vegetarian"],
        },
        pepperoni,
        "something vegetarian instead",
      ),
    ).toEqual({
      subject: "pizza dough pinwheels",
      count: 3,
      constraints: ["vegetarian"],
      added: ["vegetarian"],
      wishes: ["vegetarian"],
      newDish: false,
    });
    /* A read that failed sets nothing aside. */
    expect(
      mergeFollowRead(undefined, pepperoni, "something vegetarian instead")
        .constraints,
    ).toEqual(["filling includes pepperoni"]);
    for (const words of [
      "rather than pepperoni, mushrooms",
      "I don't want them spicy anymore",
      "forget the greens",
    ]) {
      expect(liftsEarlier(words), words).toBe(true);
    }
    expect(liftsEarlier(ROGER)).toBe(false);
  });

  it("changes the dish only when the follow-up names another, dropping the old dish's wishes", () => {
    const calzones = mergeFollowRead(
      { subject: "calzones", count: 3, constraints: ["with spinach"] },
      follow,
      "actually, find me calzones instead",
    );
    expect(calzones).toMatchObject({
      subject: "calzones",
      newDish: true,
      constraints: ["with spinach"],
    });
    /* A dish the follow-up never names is the model's drift: kept. */
    expect(followSubject("pizza dough pinwheels", "stromboli", ROGER)).toBe(
      "pizza dough pinwheels",
    );
    expect(followSubject(undefined, "stromboli", "stromboli")).toBe(
      "stromboli",
    );
    expect(followSubject("pinwheels", undefined, "x")).toBe("pinwheels");
  });

  it("tells a new dish by its head noun, not a shared word (review 4)", () => {
    expect(dishHead("pizza dough pinwheels with greens")).toBe("pinwheel");
    expect(dishHead("pizza rolls")).toBe("roll");
    /* A dish that shares "pizza" with the earlier one, named. */
    expect(
      followSubject(
        "pizza dough pinwheels",
        "pizza rolls",
        "pizza rolls instead",
      ),
    ).toBe("pizza rolls");
    /* The earlier dish narrowed or a part of it: kept. */
    for (const said of [
      "homemade dough",
      "pizza dough",
      "pizza dough pinwheels with homemade dough",
      "spinach pinwheels",
    ]) {
      expect(
        followSubject("pizza dough pinwheels", said, "with homemade dough"),
        said,
      ).toBe("pizza dough pinwheels");
    }
  });

  it("keeps the earlier read when the read fails, and bounds the constraints", () => {
    expect(mergeFollowRead(undefined, follow, ROGER)).toEqual({
      subject: "pizza dough pinwheels",
      count: 3,
      constraints: follow.read!.constraints,
      added: [],
      wishes: [],
      newDish: false,
    });
    const many = mergeFollowRead(
      {
        subject: "pinwheels",
        count: 3,
        constraints: ["a", "b", "c", "d", "e"],
      },
      {
        ...follow,
        read: { ...follow.read!, constraints: ["f", "g", "h"] },
      },
      "x",
    );
    /* At most four from the read, then the earlier ones, to the cap. */
    expect(many.constraints).toEqual(["a", "b", "c", "d", "f", "g"]);
    expect(many.constraints).toHaveLength(FOLLOW_CONSTRAINTS_MAX);
  });

  it("carries the wishes earlier follow-ups added, unless set aside (57e review)", () => {
    const dough: OnlineFollowUp = {
      ...follow,
      read: {
        ...follow.read!,
        constraints: ["makes the dough from scratch", "includes greens"],
        wishes: ["makes the dough from scratch"],
      },
    };
    /* "2 more" adds none of its own: the earlier follow-up's still binds,
     * the first ask's ("includes greens") does not. */
    expect(
      mergeFollowRead(
        { subject: "pizza dough pinwheels", count: 2, constraints: [] },
        dough,
        "2 more",
      ),
    ).toMatchObject({
      constraints: ["makes the dough from scratch", "includes greens"],
      added: [],
      wishes: ["makes the dough from scratch"],
    });
    /* Reworded by the read, it binds as the read put it. */
    expect(
      mergeFollowRead(
        {
          subject: "pizza dough pinwheels",
          count: 2,
          constraints: ["Makes the dough from scratch!"],
        },
        dough,
        "2 more",
      ).wishes,
    ).toEqual(["Makes the dough from scratch!"]);
    /* A failed read keeps it too. */
    expect(mergeFollowRead(undefined, dough, "2 more").wishes).toEqual([
      "makes the dough from scratch",
    ]);
    /* "… instead" and a new dish set it aside with the rest. */
    expect(
      mergeFollowRead(
        {
          subject: "pizza dough pinwheels",
          count: 3,
          constraints: ["vegetarian"],
        },
        dough,
        "something vegetarian instead",
      ).wishes,
    ).toEqual(["vegetarian"]);
    expect(
      mergeFollowRead(
        { subject: "calzones", count: 3, constraints: [] },
        dough,
        "calzones instead",
      ).wishes,
    ).toEqual([]);
  });

  it("says it searched again, and what it left out", () => {
    const outcome: OnlineOutcome = {
      kind: "online",
      subject: "pizza dough pinwheels",
      count: 3,
      proposed: [],
      close: [],
      had: [],
      followUp: {
        after: follow.first,
        shown: [
          { url: "https://a.test/1", name: "One" },
          { url: "https://b.test/2", name: "Two" },
        ],
      },
    };
    expect(onlineAnswer(outcome, [], [], true).split("\n")).toEqual([
      "Searched again, leaving out the 2 recipes shown before.",
      "",
      "I found no other new “pizza dough pinwheels” recipes to import.",
      "",
      "**Heads up:** I found 0 of the 3 you asked for that you don't already have.",
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* End to end                                                          */
/* ------------------------------------------------------------------ */

const PORK = ["4 lb pork shoulder", "1 tbsp salt", "1 cup sauce"];

/** A JSON-LD recipe page. */
function recipePage(name: string, ingredients: string[] = PORK): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    description: `${name}, done well.`,
    recipeYield: "6 servings",
    totalTime: "PT4H",
    recipeIngredient: ingredients,
    recipeInstructions: [
      { "@type": "HowToStep", text: "Season the pork." },
      { "@type": "HowToStep", text: "Cook it low and slow, then shred." },
    ],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** One server a site (several sites on loopback), a page at `/<name>`; its URL. */
async function site(
  name: string,
  title: string,
  ingredients?: string[],
): Promise<string> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== `/${name}`) {
      response.writeHead(404).end("not found");
      return;
    }
    response
      .writeHead(200, { "content-type": "text/html" })
      .end(recipePage(title, ingredients));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}`;
}

/** SearXNG's stand-in: every open-web query answers `pages`; the queries asked. */
async function searxng(pages: { title: string; url: string }[]) {
  const queries: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const q = url.searchParams.get("q") ?? "";
    queries.push(q);
    const results = q.includes("site:") ? [] : pages;
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        results: results.map((row) => ({ ...row, content: "pork" })),
      }),
    );
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv(
    "RECIPE_SEARCH_URL",
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  );
  return queries;
}

/** The stand-in's answers by schema name; the requests it saw. */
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

/** The loop's stand-in: one answer, no tools; the requests it saw. */
function standInLoop(text = "Done in the loop.") {
  const requests: ChatToolsRequest[] = [];
  const model = async (request: ChatToolsRequest): Promise<ChatToolsResult> => {
    requests.push(request);
    return {
      message: { role: "assistant", text, toolCalls: [] },
      usage: {
        inputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        webSearchRequests: 0,
        webFetchRequests: 0,
      },
      stop: "end",
      durationMs: 1,
    } as ChatToolsResult;
  };
  return { model, requests };
}

async function run(
  prompt: string,
  intent: AgentIntentChoice | undefined,
  standIn: NonNullable<Parameters<typeof runAgentJob>[1]["standIn"]>,
  extra: Partial<AgentJobSpec> = {},
): Promise<{
  job: string;
  result: AgentJobResult;
  records: TranscriptRecord[];
}> {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    ...(intent ? { intent } : {}),
    ...extra,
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
        /* Never the real settings: no preferred site. */
        standIn: { preferredSites: [], ...standIn },
      }),
    { dir, mirror: null },
  );
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  return {
    job: outcome.job,
    result: outcome.result as AgentJobResult,
    records: transcriptRecords(text),
  };
}

/** The URLs a run's own `tool` calls named. */
function urlsCalled(records: TranscriptRecord[], job: string, tool: string) {
  return historyOf(records.filter((record) => record.job === job)).flatMap(
    (message) =>
      message.role === "assistant"
        ? message.toolCalls
            .filter((call) => call.name === tool)
            .map((call) => (call.input as { url: string }).url)
        : [],
  );
}

describe("a follow-up to an online run, end to end", () => {
  const ASK = "3 pulled pork recipes I don't already have";

  /** 57e: the last two pages' ingredient lines may be given. */
  async function fivePages(
    lines: { sandwiches?: string[]; smoked?: string[] } = {},
  ) {
    const pages = {
      carolina: await site("carolina", "Carolina Pulled Pork"),
      oven: await site("oven", "Oven Pulled Pork Shoulder"),
      tacos: await site("tacos", "Pulled Pork Tacos"),
      sandwiches: await site(
        "sandwiches",
        "Oven Pulled Pork Sandwiches",
        lines.sandwiches,
      ),
      smoked: await site("smoked", "Smoked Pulled Pork Butt", lines.smoked),
    };
    const queries = await searxng([
      { title: "Carolina Pulled Pork", url: pages.carolina },
      { title: "Oven Pulled Pork Shoulder", url: pages.oven },
      { title: "Pulled Pork Tacos", url: pages.tacos },
      { title: "Oven Pulled Pork Sandwiches", url: pages.sandwiches },
      { title: "Smoked Pulled Pork Butt", url: pages.smoked },
    ]);
    /* A recipe of yours, so the index exists (F30), close to none of them. */
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    return { pages, queries };
  }

  it("searches again: the earlier ask read beside it, a new selection, its own held imports", async () => {
    const { pages, queries } = await fivePages();
    const first = await run(ASK, "auto", {
      chat: standInChat({
        intent_online_ask: {
          subject: "pulled pork",
          count: 3,
          constraints: [],
        },
        intent_online_pick: {
          picks: [
            { n: 1, why: "a vinegar sauce" },
            { n: 2, why: "an overnight oven method" },
            { n: 3, why: "a taco night" },
          ],
        },
      }).chat,
    });
    const earlier = (first.result.outcome as OnlineOutcome).proposed.map(
      (item) => item.url,
    );
    expect(earlier).toEqual([pages.carolina, pages.oven, pages.tacos]);
    const asked = queries.length;

    /* As the page sends a follow-up: its words and the run, no intent. */
    const { chat, calls } = standInChat({
      intent_online_follow: {
        subject: "oven pulled pork",
        count: 3,
        constraints: ["made in the oven"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "oven-braised", meets: ["A"] },
          /* 57e: a pick that misses the follow-up's wish is left out
           * (pinned in "a follow-up's picks meet its wish" below). */
          { n: 2, why: "smoked, then finished in the oven", meets: ["A"] },
        ],
      },
    });
    const ROGER = "I'd like ones made in the oven";
    const { job, result, records } = await run(
      ROGER,
      undefined,
      { chat },
      { continues: first.job },
    );
    expect(result.stopReason).toBe("done");
    expect(result.intent).toEqual({
      id: "online",
      by: "follow-up",
      why: FOLLOW_UP_ONLINE_WHY,
    });
    expect(
      records.find((record) => record.type === "start" && record.job === job),
    ).toMatchObject({ intent: { id: "online", by: "follow-up" } });

    /* One read of both asks, labelled; the pick sees both on one line. */
    expect(calls.map((call) => call.schemaName)).toEqual([
      "intent_online_follow",
      "intent_online_pick",
    ]);
    expect(calls[0].user.split("\n")).toEqual([
      `Earlier ask: ${ASK}`,
      "Read as: the dish “pulled pork”, 3 recipes",
      `Follow-up: ${ROGER}`,
    ]);
    expect(calls[1].user).toContain(`Ask: ${ASK} — then: ${ROGER}\n`);
    expect(calls[1].user).toContain("A. made in the oven");
    /* The earlier dish kept (the read only narrowed it); the queries carry
     * the follow-up's wish. */
    expect(queries.slice(asked)).toContain("pulled pork recipe oven");

    /* A new selection: the earlier picks never read, never held again. */
    for (const url of earlier) {
      expect(urlsCalled(records, job, "page_inspect")).not.toContain(url);
      expect(urlsCalled(records, job, "recipe_import")).not.toContain(url);
    }
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome).toMatchObject({
      kind: "online",
      subject: "pulled pork",
      count: 3,
      constraints: ["made in the oven"],
      followUp: { after: ASK },
    });
    expect(outcome.followUp?.shown.map((item) => item.url)).toEqual(earlier);
    expect(outcome.proposed.map((item) => item.url)).toEqual([
      pages.sandwiches,
      pages.smoked,
    ]);
    expect(outcome.proposed[0]).toMatchObject({
      meets: ["made in the oven"],
      misses: [],
    });
    expect(result.text.split("\n")[0]).toBe(
      "Searched again, leaving out the 3 recipes shown before.",
    );

    /* Its imports held, each its own call: the plan counted on from the
     * first run's call ids (Dd6). */
    const held = heldCalls(records);
    const own = held.filter((call) => call.job === job);
    expect(own.map((call) => (call.input as { url: string }).url)).toEqual([
      pages.sandwiches,
      pages.smoked,
    ]);
    expect(held.filter((call) => call.job === first.job)).toHaveLength(3);
    expect(new Set(held.map((call) => call.id)).size).toBe(5);
    for (const call of own) {
      expect(call.id).toMatch(/^call_plan_\d+$/);
      expect(call.held.url).toBeDefined();
    }
  });

  it("a follow-up to a follow-up that searched again searches again, leaving out both", async () => {
    const { pages } = await fivePages();
    /* No number in the words: the read's 2 stands. */
    const TWO = "pulled pork recipes I don't already have";
    const first = await run(TWO, "online", {
      chat: standInChat({
        intent_online_ask: {
          subject: "pulled pork",
          count: 2,
          constraints: [],
        },
        intent_online_pick: {
          picks: [
            { n: 1, why: "a" },
            { n: 2, why: "b" },
          ],
        },
      }).chat,
    });
    const second = await run(
      "2 more",
      undefined,
      {
        chat: standInChat({
          intent_online_follow: {
            subject: "pulled pork",
            count: 2,
            constraints: [],
          },
          intent_online_pick: {
            picks: [
              { n: 1, why: "c" },
              { n: 2, why: "d" },
            ],
          },
        }).chat,
      },
      { continues: first.job },
    );
    expect((second.result.outcome as OnlineOutcome).proposed).toHaveLength(2);
    const third = await run(
      "and one more",
      undefined,
      {
        chat: standInChat({
          intent_online_follow: {
            subject: "pulled pork",
            count: 1,
            constraints: [],
          },
        }).chat,
      },
      { continues: second.job },
    );
    expect(third.result.intent).toMatchObject({ by: "follow-up" });
    const outcome = third.result.outcome as OnlineOutcome;
    expect(outcome.followUp?.shown.map((item) => item.url)).toEqual([
      pages.carolina,
      pages.oven,
      pages.tacos,
      pages.sandwiches,
    ]);
    expect(outcome.followUp?.after).toBe(TWO);
    /* Only the fifth page is left. */
    expect(outcome.proposed.map((item) => item.url)).toEqual([pages.smoked]);
  });

  it("a follow-up to a loop run, or one that asks for the loop, continues the loop", async () => {
    await fivePages();
    const loop = standInLoop();
    const organize = await run("tag my soups as winter", "auto", {
      model: loop.model,
    });
    expect(organize.result.intent).toMatchObject({ id: "organize" });
    const next = standInLoop("More tags.");
    const followUp = await run(
      "and the stews",
      undefined,
      { model: next.model },
      { continues: organize.job },
    );
    expect(next.requests).toHaveLength(1);
    expect(followUp.result.intent).toBeUndefined();
    expect(followUp.result.outcome).toBeUndefined();

    /* After an online run, `any` keeps the loop. */
    const first = await run(ASK, "online", {
      chat: standInChat({
        intent_online_ask: {
          subject: "pulled pork",
          count: 3,
          constraints: [],
        },
        intent_online_pick: { picks: [{ n: 1, why: "a" }] },
      }).chat,
    });
    const anyLoop = standInLoop("As you like.");
    const asked = await run(
      "import the first",
      "any",
      { model: anyLoop.model },
      { continues: first.job },
    );
    expect(anyLoop.requests).toHaveLength(1);
    expect(asked.result.intent).toEqual({ id: "any", by: "asked" });
    expect(asked.result.outcome).toBeUndefined();
  });

  it("takes online by name on a follow-up, and refuses another intent", async () => {
    /* 58e2: `plan` continues a whole-day plan, so `mine` is the refused one. */
    const refused = await startAgentRun(ctx, {
      prompt: "more",
      runId: "x",
      intent: "mine",
    }).catch((error: unknown) => error);
    expect(String((refused as Error).message)).toMatch(
      /follow-up continues the conversation/,
    );
    /* `online` passes the check (and then finds no run "x"). */
    const taken = await startAgentRun(ctx, {
      prompt: "more",
      runId: "x",
      intent: "online",
    }).catch((error: unknown) => error);
    expect(taken).toBeInstanceOf(Error);
    expect(String((taken as Error).message)).not.toMatch(
      /follow-up continues the conversation/,
    );
  });

  /* 57e: w03's case v — a follow-up held a pick its own judge said missed
   * both of the follow-up's wishes. */
  describe("a follow-up's picks meet its wish (57e)", () => {
    const OVEN = "I'd like ones made in the oven";

    /** The first ask: carolina, oven and tacos picked, with `constraints`. */
    async function firstRun(constraints: string[] = []) {
      return run(ASK, "auto", {
        chat: standInChat({
          intent_online_ask: { subject: "pulled pork", count: 3, constraints },
          intent_online_pick: {
            picks: [
              { n: 1, why: "a vinegar sauce", meets: ["A"] },
              { n: 2, why: "an overnight oven method", meets: [] },
              { n: 3, why: "a taco night", meets: [] },
            ],
          },
        }).chat,
      });
    }

    /** A follow-up to `parent`, read with `constraints`, and its picks. */
    async function followUp(
      parent: string,
      prompt: string,
      constraints: string[],
      picks: unknown[],
      count = 3,
    ) {
      return run(
        prompt,
        undefined,
        {
          chat: standInChat({
            intent_online_follow: {
              subject: "pulled pork",
              count,
              constraints,
            },
            intent_online_pick: { picks },
          }).chat,
        },
        { continues: parent },
      );
    }

    const ownHeld = (records: TranscriptRecord[], job: string) =>
      heldCalls(records)
        .filter((call) => call.job === job)
        .map((call) => (call.input as { url: string }).url);

    it("holds only the pick that meets it, and names the shortfall (De1, De2, De4)", async () => {
      const { pages } = await fivePages();
      const first = await firstRun();
      const { job, result, records } = await followUp(
        first.job,
        OVEN,
        ["made in the oven"],
        [
          { n: 1, why: "oven-braised", meets: ["A"] },
          { n: 2, why: "smoked", meets: [] },
        ],
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(mustTexts(outcome.wishes)).toEqual(["made in the oven"]);
      /* 58d: the follow-up's own wish, a proposal the run used. */
      expect(outcome.wishes).toEqual([
        expect.objectContaining({
          text: "made in the oven",
          kind: "must",
          by: "follow-up",
          state: "proposed-add",
        }),
      ]);
      expect(outcome.proposed.map((item) => item.url)).toEqual([
        pages.sandwiches,
      ]);
      expect(outcome.unfit).toEqual([
        {
          url: pages.smoked,
          name: "Smoked Pulled Pork Butt",
          misses: ["made in the oven"],
          judged: true,
        },
      ]);
      expect(ownHeld(records, job)).toEqual([pages.sandwiches]);
      expect(result.text).toContain(
        "**Heads up:** Only 1 of the pages I read meets what your follow-up asks (“made in the oven”); I left out 1 that doesn't.",
      );
      expect(result.text).not.toContain("I found 1 of the 3");
      /* 57e review: the noun goes with the 3. */
      expect(result.text).toContain(
        "1 of 3 new “pulled pork” recipes, held for your OK:",
      );
      expect(result.text).toContain(
        "\n**Left out: not what your follow-up asks**\n",
      );
      expect(result.text).toMatch(
        /\n- \[Smoked Pulled Pork Butt\]\([^)]*\/smoked\) — [^\n]*: misses “made in the oven”\n/,
      );
    });

    it("leaves out a backfill page whose lines don't show the wish (De3)", async () => {
      const { pages } = await fivePages({
        sandwiches: [...PORK, "6 slices bacon"],
      });
      const first = await firstRun();
      /* The pick judges only the first page: the second is backfill. */
      const { job, result, records } = await followUp(
        first.job,
        "I'd like ones with bacon",
        ["includes bacon"],
        [{ n: 1, why: "bacon on top", meets: ["A"] }],
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(outcome.proposed.map((item) => item.url)).toEqual([
        pages.sandwiches,
      ]);
      expect(outcome.unfit).toEqual([
        {
          url: pages.smoked,
          name: "Smoked Pulled Pork Butt",
          misses: ["includes bacon"],
        },
      ]);
      expect(ownHeld(records, job)).toEqual([pages.sandwiches]);
      expect(result.text).toMatch(
        /\n- \[Smoked Pulled Pork Butt\]\([^)]*\) — [^\n]*: its page doesn't show “includes bacon”\n/,
      );
    });

    it("holds a backfill page whose lines show the wish (De3)", async () => {
      const { pages } = await fivePages({
        sandwiches: [...PORK, "6 slices bacon"],
        smoked: [...PORK, "4 oz thick-cut bacon"],
      });
      const first = await firstRun();
      const { job, result, records } = await followUp(
        first.job,
        "I'd like ones with bacon",
        ["includes bacon"],
        [{ n: 1, why: "bacon on top", meets: ["A"] }],
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(outcome.proposed.map((item) => item.url)).toEqual([
        pages.sandwiches,
        pages.smoked,
      ]);
      expect(outcome.unfit).toBeUndefined();
      expect(ownHeld(records, job)).toEqual([pages.sandwiches, pages.smoked]);
    });

    it("holds nothing when none fits, and says what it read and why (De2, De4)", async () => {
      const { pages } = await fivePages();
      const first = await firstRun();
      const { job, result, records } = await followUp(
        first.job,
        OVEN,
        ["made in the oven"],
        [
          { n: 1, why: "sandwiches", meets: [] },
          { n: 2, why: "smoked", meets: [] },
        ],
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(outcome.proposed).toEqual([]);
      expect(outcome.unfit?.map((item) => item.url)).toEqual([
        pages.sandwiches,
        pages.smoked,
      ]);
      expect(ownHeld(records, job)).toEqual([]);
      const lines = result.text.split("\n");
      expect(lines.slice(0, 3)).toEqual([
        "Searched again, leaving out the 3 recipes shown before.",
        "",
        "**Left out: not what your follow-up asks**",
      ]);
      expect(lines[3]).toMatch(
        /^- \[Oven Pulled Pork Sandwiches\]\([^)]*\/sandwiches\) — .*: misses “made in the oven”$/,
      );
      expect(lines[4]).toMatch(
        /^- \[Smoked Pulled Pork Butt\]\([^)]*\/smoked\) — .*: misses “made in the oven”$/,
      );
      expect(result.text).toContain(
        "**Heads up:** None of the 2 pages I read meets what your follow-up asks (“made in the oven”), so I held nothing rather than a recipe that misses it.",
      );
      /* Said once (review): the heads-up, not the opener too. */
      expect(result.text.split("None of the").length).toBe(2);
      expect(result.text).not.toContain("I found no other new");
      expect(result.text).not.toContain("I found 0 of the 3");
    });

    it("keeps a first search's close pick, and an earlier wish the follow-up repeats (De1)", async () => {
      const { pages } = await fivePages();
      const first = await firstRun(["made in the oven"]);
      const ask = first.result.outcome as OnlineOutcome;
      /* A first search is unchanged (53e): a pick that misses is offered,
       * marked. */
      expect(ask.proposed.map((item) => item.url)).toEqual([
        pages.carolina,
        pages.oven,
        pages.tacos,
      ]);
      expect(ask.proposed[1]).toMatchObject({
        meets: [],
        misses: ["made in the oven"],
      });
      /* 58d (Dd1): a first search's wish is nice: weighed, not required. */
      expect(ask.wishes?.map((wish) => [wish.text, wish.kind])).toEqual([
        ["made in the oven", "nice"],
      ]);
      expect(mustTexts(ask.wishes)).toEqual([]);
      expect(ask.unfit).toBeUndefined();

      /* "2 more" adds no wish of its own: the earlier one is weighed as
       * before, a miss still offered. */
      const { result } = await followUp(
        first.job,
        "2 more",
        ["made in the oven"],
        [
          { n: 1, why: "sandwiches", meets: ["A"] },
          { n: 2, why: "smoked", meets: [] },
        ],
        2,
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(mustTexts(outcome.wishes)).toEqual([]);
      expect(outcome.wishes?.[0]?.state).toBeUndefined();
      expect(outcome.unfit).toBeUndefined();
      expect(outcome.proposed.map((item) => item.url)).toEqual([
        pages.sandwiches,
        pages.smoked,
      ]);
      expect(outcome.proposed[1]).toMatchObject({
        misses: ["made in the oven"],
      });
    });

    /** A page that reads once, then is gone: its dry run fails. */
    async function onceSite(name: string, title: string): Promise<string> {
      let hits = 0;
      const server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        if (url.pathname !== `/${name}` || hits++ > 0) {
          response.writeHead(404).end("not found");
          return;
        }
        response
          .writeHead(200, { "content-type": "text/html" })
          .end(recipePage(title));
      });
      servers.push(server);
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}`;
    }

    /** Three pages for the first ask; the search answers `rows` as they grow. */
    async function growingSearch() {
      const pages = {
        carolina: await site("carolina", "Carolina Pulled Pork"),
        oven: await site("oven", "Oven Pulled Pork Shoulder"),
        tacos: await site("tacos", "Pulled Pork Tacos"),
      };
      const rows = [
        { title: "Carolina Pulled Pork", url: pages.carolina },
        { title: "Oven Pulled Pork Shoulder", url: pages.oven },
        { title: "Pulled Pork Tacos", url: pages.tacos },
      ];
      await searxng(rows);
      await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
      return { pages, rows };
    }

    it("keeps holding a follow-up's wish on the next follow-up, and never rereads a page left out (review)", async () => {
      const { pages } = await fivePages();
      const first = await firstRun();
      /* Case v's shape: the follow-up holds the fit, leaves out the miss. */
      const second = await followUp(
        first.job,
        OVEN,
        ["made in the oven"],
        [
          { n: 1, why: "oven-braised", meets: ["A"] },
          { n: 2, why: "smoked", meets: [] },
        ],
      );
      expect(
        (second.result.outcome as OnlineOutcome).proposed.map(
          (item) => item.url,
        ),
      ).toEqual([pages.sandwiches]);
      /* Two new pages turn up for "2 more". */
      const cider = await site("cider", "Cider Braised Pork Butt");
      const carnitas = await site("carnitas", "Dutch Oven Carnitas");
      const rows = [
        { title: "Cider Braised Pork Butt", url: cider },
        { title: "Dutch Oven Carnitas", url: carnitas },
      ];
      await searxng([
        { title: "Carolina Pulled Pork", url: pages.carolina },
        { title: "Oven Pulled Pork Shoulder", url: pages.oven },
        { title: "Pulled Pork Tacos", url: pages.tacos },
        { title: "Oven Pulled Pork Sandwiches", url: pages.sandwiches },
        { title: "Smoked Pulled Pork Butt", url: pages.smoked },
        ...rows,
      ]);
      /* "2 more" adds no wish; the read repeats the earlier one. */
      const { job, result, records } = await followUp(
        second.job,
        "2 more",
        ["made in the oven"],
        [
          { n: 1, why: "cider", meets: [] },
          { n: 2, why: "carnitas", meets: ["A"] },
        ],
        2,
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(mustTexts(outcome.wishes)).toEqual(["made in the oven"]);
      /* 58d: carried from the earlier follow-up — no longer a proposal. */
      expect(outcome.wishes?.[0]?.state).toBeUndefined();
      expect(outcome.proposed.map((item) => item.url)).toEqual([carnitas]);
      expect(outcome.unfit?.map((item) => item.url)).toEqual([cider]);
      expect(ownHeld(records, job)).toEqual([carnitas]);
      /* The page the follow-up left out is never read again, nor counted
       * as shown. */
      expect(urlsCalled(records, job, "page_inspect")).not.toContain(
        pages.smoked,
      );
      expect(outcome.followUp?.shown.map((item) => item.url)).toEqual([
        pages.carolina,
        pages.oven,
        pages.tacos,
        pages.sandwiches,
      ]);
    });

    it("says how many miss, not “none meets”, when a page that fits would not import (review)", async () => {
      const { rows } = await growingSearch();
      const first = await firstRun();
      expect((first.result.outcome as OnlineOutcome).proposed).toHaveLength(3);
      const sandwiches = await onceSite(
        "sandwiches",
        "Oven Pulled Pork Sandwiches",
      );
      const smoked = await site("smoked", "Smoked Pulled Pork Butt");
      rows.push(
        { title: "Oven Pulled Pork Sandwiches", url: sandwiches },
        { title: "Smoked Pulled Pork Butt", url: smoked },
      );
      const { job, result, records } = await followUp(
        first.job,
        OVEN,
        ["made in the oven"],
        [
          { n: 1, why: "oven-braised", meets: ["A"] },
          { n: 2, why: "smoked", meets: [] },
        ],
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(outcome.proposed).toEqual([]);
      expect(outcome.unfit?.map((item) => item.url)).toEqual([smoked]);
      expect(outcome.notImported).toBe(1);
      expect(ownHeld(records, job)).toEqual([]);
      expect(result.text).not.toContain("None of the");
      expect(result.text).not.toContain("The one page I read");
      expect(result.text).toContain(
        "1 of the pages I read misses what your follow-up asks (“made in the oven”), so I left it out.",
      );
      expect(result.text).toContain("would not import");
    });
  });

  /* 58d (D11): wishes as Wish objects — given as written, or proposed. */
  describe("wishes as chips (58d)", () => {
    const wish = (
      text: string,
      kind: Wish["kind"],
      extra: Partial<Wish> = {},
    ) => ({ text, kind, ...extra });

    it("a run given its wishes uses them as written: no wish read from the words, a must one binding a first search (Dd4)", async () => {
      /* Two wishes: two open-web searches, with no gap between them here. */
      vi.stubEnv("RECIPE_SEARCH_GAP_MS", "0");
      const { pages, queries } = await fivePages();
      const { chat, calls } = standInChat({
        /* The read's own constraints are not used: the chips are. */
        intent_online_ask: {
          subject: "pulled pork",
          count: 3,
          constraints: ["smoked over hickory"],
        },
        intent_online_pick: {
          picks: [
            { n: 1, why: "a vinegar sauce", meets: ["A", "B"] },
            { n: 2, why: "an overnight oven method", meets: ["B"] },
            { n: 3, why: "a taco night", meets: ["A"] },
          ],
        },
      });
      const { job, result, records } = await run(
        ASK,
        "online",
        { chat },
        {
          wishes: [
            {
              id: "w1",
              text: "made in the oven",
              kind: "must",
              about: "other",
              by: "you",
            },
            {
              id: "w2",
              text: "no dairy",
              kind: "nice",
              about: "diet",
              by: "ask",
            },
          ],
        },
      );
      expect(result.stopReason).toBe("done");
      /* The subject and count still read; the pick sees the chips alone. */
      expect(calls.map((call) => call.schemaName)).toEqual([
        "intent_online_ask",
        "intent_online_pick",
      ]);
      expect(calls[1].user).toContain("A. made in the oven");
      expect(calls[1].user).toContain("B. no dairy");
      expect(calls[1].user).not.toContain("hickory");
      /* Searched with the chips' words, never the read's. */
      expect(queries.some((query) => query.includes("hickory"))).toBe(false);
      expect(queries).toContain("pulled pork oven recipe");
      const outcome = result.outcome as OnlineOutcome;
      expect(outcome.wishesGiven).toBe(true);
      expect(
        outcome.wishes?.map((item) => [item.text, item.kind, item.by]),
      ).toEqual([
        ["made in the oven", "must", "you"],
        ["no dairy", "nice", "ask"],
      ]);
      /* Code read the wish again, whatever the client said. */
      expect(outcome.wishes?.[1]).toMatchObject({
        about: "diet",
        value: { op: "not", item: "dairy" },
      });
      /* Must binds a first search too: a page the pick says misses it is
       * left out, and so is an unjudged one whose lines can't show it (57e's
       * De3); nice may be missed (the third pick misses "no dairy" and is
       * held, marked). */
      expect(outcome.proposed.map((item) => item.url)).toEqual([
        pages.carolina,
        pages.tacos,
      ]);
      expect(outcome.proposed[1]).toMatchObject({
        meets: ["made in the oven"],
        misses: ["no dairy"],
      });
      expect(outcome.unfit?.map((item) => item.url)).toEqual([
        pages.oven,
        pages.sandwiches,
        pages.smoked,
      ]);
      expect(result.text).toContain(
        "**Left out: misses what you marked must**",
      );
      expect(result.text).toContain(
        "**Heads up:** Only 2 of the pages I read meet what you marked must (“made in the oven”); I left out 3 that don't.",
      );
      const held = heldCalls(records).filter((call) => call.job === job);
      expect(held.map((call) => (call.input as { url: string }).url)).toEqual([
        pages.carolina,
        pages.tacos,
      ]);
      /* Stored on the run, for its follow-ups. */
      expect(
        (await onlineChain(dir, job))?.read?.wishList?.map((item) => item.text),
      ).toEqual(["made in the oven", "no dairy"]);
    });

    it("a run given no wishes at all reads none: an empty list is as written", async () => {
      const { queries } = await fivePages();
      const { chat, calls } = standInChat({
        intent_online_ask: {
          subject: "pulled pork",
          count: 2,
          constraints: ["smoked over hickory"],
        },
        intent_online_pick: {
          picks: [
            { n: 1, why: "a" },
            { n: 2, why: "b" },
          ],
        },
      });
      const { result } = await run(ASK, "online", { chat }, { wishes: [] });
      const outcome = result.outcome as OnlineOutcome;
      expect(outcome.wishes).toEqual([]);
      expect(outcome.constraints).toBeUndefined();
      expect(calls.every((call) => !call.user.includes("hickory"))).toBe(true);
      expect(queries.some((query) => query.includes("hickory"))).toBe(false);
    });

    it("a follow-up's changes are proposals: added must, the earlier ones dropped by “instead” (Dd3)", async () => {
      await fivePages();
      const first = await run(ASK, "auto", {
        chat: standInChat({
          intent_online_ask: {
            subject: "pulled pork",
            count: 3,
            constraints: ["no dairy"],
          },
          intent_online_pick: {
            picks: [
              { n: 1, why: "a", meets: ["A"] },
              { n: 2, why: "b", meets: ["A"] },
              { n: 3, why: "c", meets: ["A"] },
            ],
          },
        }).chat,
      });
      const { result } = await run(
        "something smoked instead",
        undefined,
        {
          chat: standInChat({
            intent_online_follow: {
              subject: "pulled pork",
              count: 3,
              constraints: ["smoked"],
            },
            intent_online_pick: {
              picks: [{ n: 1, why: "smoked", meets: ["A"] }],
            },
          }).chat,
        },
        { continues: first.job },
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(
        outcome.wishes?.map((item) => [item.text, item.kind, item.state]),
      ).toEqual([
        ["smoked", "must", "proposed-add"],
        ["no dairy", "nice", "proposed-drop"],
      ]);
      /* The run used only what it did not drop. */
      expect(outcome.constraints).toEqual(["smoked"]);
    });

    it("a follow-up given wishes searches again with them as written, the earlier picks still left out", async () => {
      const { pages } = await fivePages();
      const first = await run(ASK, "auto", {
        chat: standInChat({
          intent_online_ask: {
            subject: "pulled pork",
            count: 3,
            constraints: [],
          },
          intent_online_pick: {
            picks: [
              { n: 1, why: "a" },
              { n: 2, why: "b" },
              { n: 3, why: "c" },
            ],
          },
        }).chat,
      });
      const { chat, calls } = standInChat({
        intent_online_follow: {
          subject: "pulled pork",
          count: 2,
          constraints: ["smoked over hickory"],
        },
        intent_online_pick: {
          picks: [
            { n: 1, why: "oven", meets: ["A"] },
            { n: 2, why: "smoked", meets: ["A"] },
          ],
        },
      });
      const { result } = await run(
        "only 2, made in the oven",
        "online",
        { chat },
        {
          continues: first.job,
          wishes: [
            wish("made in the oven", "must", {
              id: "w1",
              about: "other",
              by: "follow-up",
            }),
          ] as Wish[],
        },
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(outcome.followUp?.shown.map((item) => item.url)).toEqual([
        pages.carolina,
        pages.oven,
        pages.tacos,
      ]);
      expect(calls[1].user).toContain("A. made in the oven");
      expect(calls[1].user).not.toContain("hickory");
      expect(
        outcome.wishes?.map((item) => [item.text, item.kind, item.state]),
      ).toEqual([["made in the oven", "must", undefined]]);
      expect(outcome.wishesGiven).toBe(true);
      expect(outcome.count).toBe(2);
    });

    it("a nutrient number the person unticked stays nice on a typed follow-up (58h review)", async () => {
      /* A wish's own search beside the dish's: no gap between them here. */
      vi.stubEnv("RECIPE_SEARCH_GAP_MS", "0");
      await fivePages();
      const PROTEIN = "at least 25 g protein a serving";
      /* The first search reads the floor as a must (Dh1). */
      const first = await run(ASK, "online", {
        chat: standInChat({
          intent_online_ask: {
            subject: "pulled pork",
            count: 3,
            constraints: [PROTEIN],
          },
          intent_online_pick: {
            picks: [
              { n: 1, why: "a", meets: ["A"] },
              { n: 2, why: "b", meets: ["A"] },
              { n: 3, why: "c", meets: ["A"] },
            ],
          },
        }).chat,
      });
      const [read] = (first.result.outcome as OnlineOutcome).wishes ?? [];
      expect(read).toMatchObject({ text: PROTEIN, kind: "must", by: "ask" });
      /* The person unticks Must, and runs again with the chips. */
      const unticked = toggledWishKind(read);
      expect(unticked).toMatchObject({ kind: "nice", by: "you" });
      const again = await run(
        ASK,
        "online",
        {
          chat: standInChat({
            intent_online_ask: {
              subject: "pulled pork",
              count: 3,
              constraints: [],
            },
            intent_online_pick: {
              picks: [{ n: 1, why: "a" }],
            },
          }).chat,
        },
        { wishes: [unticked] },
      );
      expect(
        (again.result.outcome as OnlineOutcome).wishes?.map((item) => [
          item.text,
          item.kind,
          item.by,
        ]),
      ).toEqual([[PROTEIN, "nice", "you"]]);
      /* A typed follow-up reads its own words; the person's chip stays
       * nice — no reading lifts it back to must. */
      const { result } = await run(
        "only smoked ones",
        undefined,
        {
          chat: standInChat({
            intent_online_follow: {
              subject: "pulled pork",
              count: 3,
              constraints: ["smoked"],
            },
            intent_online_pick: {
              picks: [{ n: 1, why: "smoked", meets: ["A"] }],
            },
          }).chat,
        },
        { continues: again.job },
      );
      const outcome = result.outcome as OnlineOutcome;
      expect(
        outcome.wishes
          ?.filter((item) => item.text === PROTEIN)
          .map((item) => [item.kind, item.by]),
      ).toEqual([["nice", "you"]]);
      expect(mustTexts(outcome.wishes ?? [])).not.toContain(PROTEIN);
    });

    it("refuses wishes without intent online, or wishes it can't check (Dd5)", async () => {
      const without = await startAgentRun(ctx, {
        prompt: "3 pulled pork recipes",
        intent: "auto",
        wishes: [{ text: "no dairy", kind: "must" }],
      }).catch((error: unknown) => error);
      expect(String((without as Error).message)).toMatch(
        /wishes go with a search online/,
      );
      for (const [wishes, words] of [
        [{ text: "no dairy", kind: "must" }, /a list/],
        [[{ text: "no dairy", kind: "maybe" }], /kind is "must" or "nice"/],
        [[{ text: "x".repeat(81), kind: "must" }], /81 characters/],
        [
          Array.from({ length: 13 }, (_, n) => ({
            text: `wish ${n}`,
            kind: "nice",
          })),
          /13 wishes/,
        ],
        [[{ text: "no dairy", kind: "must", html: "<b>" }], /unknown key/],
      ] as const) {
        const refused = await startAgentRun(ctx, {
          prompt: "3 pulled pork recipes",
          intent: "online",
          wishes,
        }).catch((error: unknown) => error);
        expect(String((refused as Error).message)).toMatch(words);
      }
    });
  });
});
