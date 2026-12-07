// @vitest-environment node
//
// 62i: "Continue with Claude" when a local curator run stops on a full GPU.
// The curator's loop on the local model is refused by 62b's fit check (the
// card's counters as files under `RECIPE_DRM_DIR`, Ollama's `/api/ps` and
// `/api/tags` stubbed with sizes): the run ends `error` with `gpuFull`, its
// end record and step log say so, and its view offers `continueWith:
// "claude"` — only where Claude is set up and never to a read-only token.
// The pick-up (`pickUp: true`) runs the same ask on Claude with the stopped
// run as its parent, its ask once in what Claude is sent, its writes held,
// never touching the local model (58h). A plan's model call stops the plan
// on a full GPU rather than going on without it. The CLI's hint line, and
// `--run <id> --claude` with no ask. Never a real model: `fetch` stubbed,
// KEY a made-up string.
//
// 62i review: a local conversation's own `web_search` goes to Claude as
// text, never as a client call beside Claude's server tool of that name;
// one pick-up per stopped run, another only after one that stopped on an
// error (said beside the button); a read token's pick-up is 403 and starts
// nothing.

import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

/* `after()` outside Next (the route's test, as agentRoute.test.ts): each
 * task kept, so a test can await the run. */
const { afterTasks } = vi.hoisted(() => ({
  afterTasks: [] as Promise<unknown>[],
}));
vi.mock("next/server", () => ({
  after: (task: unknown) => {
    afterTasks.push(
      typeof task === "function"
        ? Promise.resolve().then(task as () => unknown)
        : (task as Promise<unknown>),
    );
  },
}));

const { POST: startRoute } =
  await import("../websites/recipe-website/editor/src/app/api/agent/route");

import { main } from "../websites/recipe-website/editor/cli/index";
import { agentPickUpLine } from "../websites/recipe-website/editor/cli/commands/agent";
import {
  continueOffer,
  getAgentRunView,
  startAgentRun,
  stoppedOnFullGpu,
} from "../websites/recipe-website/editor/controller/agent/runs";
import {
  curatorModels,
  withoutUnansweredAsk,
  type AgentJobResult,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  buildConversation,
  stopWords,
} from "../websites/recipe-website/editor/controller/agent/conversation";
import {
  readTranscript,
  type TranscriptEnd,
  type TranscriptStart,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import { IntentRun } from "../websites/recipe-website/editor/controller/agent/intents/runner";
import {
  GpuFullError,
  LlmError,
  resetModelSizes,
  type GpuFit,
} from "../websites/recipe-website/editor/controller/llm/client";
import { READ_ONLY_CLAUDE_WHY } from "../websites/recipe-website/editor/controller/llm/aiModels";
import { memoryJobLog } from "../websites/recipe-website/editor/controller/jobs/log";
import {
  listJobs,
  readJobLog,
  readJobMeta,
  type JobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import type {
  AgentMessage,
  ToolSpec,
} from "../websites/recipe-website/editor/controller/agent/types";
import { claudeToolsBody } from "../websites/recipe-website/editor/controller/llm/tools";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { auth } from "./stub_auth.js";

/** Not a real key: a made-up string shaped like one. */
const KEY = "sk-ant-test-0000-not-a-real-key-62i";
const MODEL_URL = "http://127.0.0.1:11434";
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
/** The workstation's card (40a's numbers). */
const TOTAL = 8_573_157_376;
/** qwen3:8b on disk, as `/api/tags` says. */
const WEIGHTS = 5_200_000_000;
const ASK = "a warming soup for tonight";

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "curator-pick-up-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "curator-pick-up-content-"));
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_API_KEY", "");
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3:8b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", KEY);
  vi.stubEnv("RECIPE_LLM_CLAUDE_MODEL", "claude-sonnet-5");
  vi.stubEnv("RECIPE_AGENT_MAX_COST_USD", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  vi.stubEnv("RECIPE_JOBS_FOLLOW_MS", "20");
  resetModelSizes();
  ctx = { contentDirectory };
  afterTasks.length = 0;
});

afterEach(async () => {
  await Promise.all(afterTasks);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetModelSizes();
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

/** amdgpu's counters at `used` bytes, as `RECIPE_DRM_DIR` (62b's seam). */
async function card(used: number) {
  const drm = join(dir, "drm");
  await mkdir(join(drm, "card0", "device"), { recursive: true });
  await writeFile(
    join(drm, "card0", "device", "mem_info_vram_used"),
    `${used}\n`,
  );
  await writeFile(
    join(drm, "card0", "device", "mem_info_vram_total"),
    `${TOTAL}\n`,
  );
  vi.stubEnv("RECIPE_DRM_DIR", drm);
}

interface ClaudeBody {
  model: string;
  messages: { role: string; content: Record<string, unknown>[] }[];
}

/**
 * Ollama with nothing loaded and qwen3:8b at `WEIGHTS` on disk — its
 * `/api/chat` must never be asked — and the Claude API, answering words.
 */
function stubServers({
  claudeFails = 0,
}: {
  /** 62i review: the first N Messages API calls answer 400 (not retried). */
  claudeFails?: number;
} = {}) {
  const ollama: string[] = [];
  const claude: ClaudeBody[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const json = (value: unknown, status = 200) =>
        new Response(JSON.stringify(value), {
          status,
          headers: { "content-type": "application/json" },
        });
      if (url === CLAUDE_URL) {
        claude.push(JSON.parse(String(init?.body)) as ClaudeBody);
        if (claude.length <= claudeFails) {
          return json(
            {
              type: "error",
              error: {
                type: "invalid_request_error",
                message: "the stand-in refused this one",
              },
            },
            400,
          );
        }
        return json({
          id: `msg_${claude.length}`,
          type: "message",
          role: "assistant",
          model: "claude-sonnet-5",
          content: [
            { type: "text", text: "Try the [Lentil Soup](/recipe/x)." },
          ],
          stop_reason: "end_turn",
          usage: { input_tokens: 1000, output_tokens: 40 },
        });
      }
      if (!url.startsWith(MODEL_URL)) return json({}, 404);
      const where = new URL(url).pathname;
      ollama.push(where);
      if (where === "/api/ps") return json({ models: [] });
      if (where === "/api/tags") {
        return json({ models: [{ name: "qwen3:8b", size: WEIGHTS }] });
      }
      throw new Error(`the local model was asked: ${where}`);
    }),
  );
  return { ollama, claude };
}

/** The curator's open loop on qwen, refused at its first load: the stopped run. */
async function stoppedRun(): Promise<string> {
  await card(5_800_000_000);
  const started = await startAgentRun(ctx, {
    prompt: ASK,
    intent: "any",
    hold: true,
  });
  await started.done;
  return started.job;
}

const FIT: GpuFit = {
  model: "qwen3:8b",
  freeBytes: 2_800_000_000,
  neededBytes: 6_200_000_000,
  sizeBytes: 5_200_000_000,
  sizeFrom: "weights",
  othersBytes: 5_800_000_000,
  vramUsed: 5_800_000_000,
  vramTotal: TOTAL,
};

/** A run's meta as the store has it, for `continueOffer`. */
function meta(result: Partial<AgentJobResult>, status = "failed"): JobMeta {
  return {
    id: "01KPICKUP00000000000000000",
    kind: "agent",
    status,
    result,
  } as unknown as JobMeta;
}

describe("a local curator run that stops on a full GPU (62i)", () => {
  it("ends `error` with gpuFull, said in its end record and its step log", async () => {
    const { ollama, claude } = stubServers();
    const job = await stoppedRun();

    const result = (await readJobMeta(dir, job))?.result as AgentJobResult;
    expect(result).toMatchObject({
      stopReason: "error",
      gpuFull: true,
      api: "ollama",
      model: "qwen3:8b",
    });
    expect(result.error).toContain("GPU has 2.8 GB free");
    /* Nothing loaded and nothing went to Claude: only the fit check's reads. */
    expect(
      ollama.every((path) => path === "/api/ps" || path === "/api/tags"),
    ).toBe(true);
    expect(claude).toEqual([]);

    const { records } = await readTranscript(dir, job);
    const end = records.find((record) => record.type === "end") as
      TranscriptEnd | undefined;
    expect(end).toMatchObject({ stop: "error", gpuFull: true });
    expect(stopWords(end)).toMatch(/^Stopped: GPU full — GPU has 2\.8 GB free/);

    const { lines } = await readJobLog(dir, job);
    const line = lines.find((each) => each.step === "agent.gpu-full");
    expect(line?.level).toBe("warn");
    expect(line?.msg).toBe(
      `stopped: GPU full — continue with Claude? (Continue with Claude on /curator, or recipes agent --run ${job} --claude)`,
    );
  });

  it("its view offers Continue with Claude — only with Claude here, never to a read-only token", async () => {
    stubServers();
    const job = await stoppedRun();

    expect(await getAgentRunView(job)).toMatchObject({
      continueWith: "claude",
    });
    expect(await getAgentRunView(job, { scope: "write" })).toMatchObject({
      continueWith: "claude",
    });
    const read = await getAgentRunView(job, { scope: "read" });
    expect(read.continueWith).toBeUndefined();
    expect(read.noContinueWhy).toContain(READ_ONLY_CLAUDE_WHY.slice(2));

    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    const none = await getAgentRunView(job);
    expect(none.continueWith).toBeUndefined();
    expect(none.noContinueWhy).toContain("no Claude API key");
  });

  it("`continueOffer` is for a stopped full-GPU run on a local model alone", () => {
    const models = curatorModels();
    expect(models.claude).toBeDefined();
    const full = meta({ stopReason: "error", gpuFull: true, api: "ollama" });
    expect(stoppedOnFullGpu(full)).toBe(true);
    expect(continueOffer(full, { models })).toEqual({ continueWith: "claude" });
    expect(continueOffer(full, { models, scope: "read" })).toEqual({
      noContinueWhy: expect.stringContaining("read-only API token"),
    });
    expect(
      continueOffer(full, { models: { ...models, claude: undefined } }),
    ).toEqual({ noContinueWhy: expect.stringContaining("no Claude API key") });
    /* Any other ending, a run still going, or one on Claude: nothing. */
    for (const other of [
      meta({ stopReason: "error", api: "ollama" }),
      meta({ stopReason: "done", api: "ollama" }),
      meta({ stopReason: "error", gpuFull: true, api: "anthropic" }),
      meta({ stopReason: "error", gpuFull: true, api: "ollama" }, "running"),
    ]) {
      expect(continueOffer(other, { models })).toEqual({});
    }
  });
});

describe("Continue with Claude: the pick-up (62i)", () => {
  it("asks the same on Claude with the stopped run as its parent, the ask sent once, writes held, no local model", async () => {
    const { ollama, claude } = stubServers();
    const stopped = await stoppedRun();
    const asked = ollama.length;

    const started = await startAgentRun(ctx, {
      prompt: "",
      runId: stopped,
      pickUp: true,
      model: "claude",
    });
    expect(started.continues).toBe(stopped);
    await started.done;

    const picked = await readJobMeta(dir, started.job);
    expect(picked?.spec).toMatchObject({
      kind: "agent",
      prompt: ASK,
      continues: stopped,
      model: "claude",
      intent: "any",
      /* Held as the stopped run held them (D7): nothing is written. */
      hold: true,
      pickUp: {},
    });
    const result = picked?.result as AgentJobResult;
    expect(result).toMatchObject({
      stopReason: "done",
      api: "anthropic",
      model: "claude-sonnet-5",
      continues: stopped,
      /* The run's cost cap as usual (46d). */
      maxCostUsd: 1,
    });
    expect(result.gpuFull).toBeUndefined();
    /* 58h: a Claude run never loads (or reads) the local model. */
    expect(ollama.length).toBe(asked);

    /* What Claude was sent: the ask once, not the stopped run's and again. */
    expect(claude).toHaveLength(1);
    const sent = claude[0].messages.flatMap((message) =>
      message.content
        .filter((block) => block.type === "text")
        .map((block) => String(block.text)),
    );
    expect(sent.filter((text) => text === ASK)).toHaveLength(1);

    /* The transcript is the whole conversation: the stopped run, then this. */
    const { records } = await readTranscript(dir, started.job);
    const starts = records.filter(
      (record): record is TranscriptStart => record.type === "start",
    );
    expect(starts.map((start) => [start.job, start.pickUp])).toEqual([
      [stopped, undefined],
      [started.job, true],
    ]);
    const conversation = buildConversation(records, { live: false });
    const asks = conversation.items.filter((item) => item.kind === "user");
    expect(asks.map((item) => [item.text, item.pickUp])).toEqual([
      [ASK, undefined],
      [ASK, true],
    ]);

    /* The Claude run offers none, and once picked up nor does the stopped
     * run: it names the run that continued it. */
    expect((await getAgentRunView(started.job)).continueWith).toBeUndefined();
    const after = await getAgentRunView(stopped);
    expect(after.continueWith).toBeUndefined();
    expect(after.noContinueWhy).toBe(
      `Continued with Claude in run ${started.job}.`,
    );
  });

  it("refuses a run that didn't stop on a full GPU, another model, another ask, or an intent of its own", async () => {
    stubServers();
    const stopped = await stoppedRun();
    const done = await startAgentRun(ctx, {
      prompt: "",
      runId: stopped,
      pickUp: true,
    });
    await done.done;

    await expect(
      startAgentRun(ctx, { prompt: "", runId: done.job, pickUp: true }),
    ).rejects.toMatchObject({
      code: "usage",
      message: expect.stringContaining("didn't stop on a full GPU"),
    });
    await expect(
      startAgentRun(ctx, {
        prompt: "",
        runId: stopped,
        pickUp: true,
        model: "local",
      }),
    ).rejects.toMatchObject({ code: "usage" });
    await expect(
      startAgentRun(ctx, {
        prompt: "something else",
        runId: stopped,
        pickUp: true,
      }),
    ).rejects.toMatchObject({
      code: "usage",
      message: expect.stringContaining("asks what run"),
    });
    await expect(
      startAgentRun(ctx, {
        prompt: "",
        runId: stopped,
        pickUp: true,
        intent: "online",
      }),
    ).rejects.toMatchObject({ code: "usage" });
    await expect(
      startAgentRun(ctx, { prompt: "", pickUp: true }),
    ).rejects.toMatchObject({ code: "usage" });
  });

  it("a follow-up's model: claude moves a local conversation to Claude", async () => {
    const { claude } = stubServers();
    const stopped = await stoppedRun();
    const started = await startAgentRun(ctx, {
      prompt: "and a stew",
      runId: stopped,
      model: "claude",
    });
    await started.done;
    const picked = await readJobMeta(dir, started.job);
    expect(picked?.spec).toMatchObject({
      prompt: "and a stew",
      continues: stopped,
      model: "claude",
    });
    expect(picked?.spec).not.toHaveProperty("pickUp");
    expect((picked?.result as AgentJobResult).api).toBe("anthropic");
    expect(claude).toHaveLength(1);
  });

  it("keeps the history whole unless its last message is the unanswered ask", () => {
    const ask = { role: "user" as const, text: ASK };
    const answer = {
      role: "assistant" as const,
      text: "Soup.",
      toolCalls: [],
    };
    expect(withoutUnansweredAsk([ask], ASK)).toEqual([]);
    expect(withoutUnansweredAsk([ask, answer], ASK)).toEqual([ask, answer]);
    expect(withoutUnansweredAsk([ask], "another ask")).toEqual([ask]);
  });
});

describe("one pick-up per stopped run (62i review)", () => {
  it("refuses a second pick-up once one has run: 409 job_live, naming it", async () => {
    const { claude } = stubServers();
    const stopped = await stoppedRun();
    const first = await startAgentRun(ctx, {
      prompt: "",
      runId: stopped,
      pickUp: true,
    });
    await first.done;

    await expect(
      startAgentRun(ctx, { prompt: "", runId: stopped, pickUp: true }),
    ).rejects.toMatchObject({
      code: "job_live",
      job: first.job,
      message: expect.stringContaining(
        `already continued with Claude in run ${first.job}`,
      ),
    });
    /* Nothing more was started or sent. */
    expect((await listJobs(dir)).map((meta) => meta.id).sort()).toEqual(
      [stopped, first.job].sort(),
    );
    expect(claude).toHaveLength(1);
  });

  it("after a pick-up that stopped on an error, offers the button again, says why, and picks up again", async () => {
    const { claude } = stubServers({ claudeFails: 1 });
    const stopped = await stoppedRun();
    const failed = await startAgentRun(ctx, {
      prompt: "",
      runId: stopped,
      pickUp: true,
    });
    await failed.done;
    const failedMeta = await readJobMeta(dir, failed.job);
    expect(failedMeta?.result).toMatchObject({
      stopReason: "error",
      api: "anthropic",
    });

    const view = await getAgentRunView(stopped);
    expect(view.continueWith).toBe("claude");
    expect(view.noContinueWhy).toBeUndefined();
    expect(view.continueNote).toMatch(
      new RegExp(
        `^The Claude run \\(${failed.job}\\) stopped: .*the stand-in refused this one.* — try again\\.$`,
      ),
    );
    /* A read-only token still gets no button, and no note. */
    const read = await getAgentRunView(stopped, { scope: "read" });
    expect(read.continueWith).toBeUndefined();
    expect(read.continueNote).toBeUndefined();

    const again = await startAgentRun(ctx, {
      prompt: "",
      runId: stopped,
      pickUp: true,
    });
    expect(again.continues).toBe(stopped);
    await again.done;
    expect((await readJobMeta(dir, again.job))?.result).toMatchObject({
      stopReason: "done",
      api: "anthropic",
    });
    expect(claude).toHaveLength(2);
    /* Now picked up: no third. */
    expect(await getAgentRunView(stopped)).toMatchObject({
      noContinueWhy: `Continued with Claude in run ${again.job}.`,
    });
    expect((await getAgentRunView(stopped)).continueWith).toBeUndefined();
    await expect(
      startAgentRun(ctx, { prompt: "", runId: stopped, pickUp: true }),
    ).rejects.toMatchObject({ code: "job_live", job: again.job });
  });

  it("says an earlier pick-up's error in the CLI's hint too", () => {
    expect(
      agentPickUpLine({
        job: "01KRUN",
        continueWith: "claude",
        continueNote:
          "The Claude run (01KPICK) stopped: overloaded — try again.",
      }),
    ).toBe(
      "stopped: GPU full — The Claude run (01KPICK) stopped: overloaded — try again. continue with Claude: recipes agent --run 01KRUN --claude",
    );
  });
});

describe("POST /api/agent pickUp (62i review)", () => {
  const EDITOR = "admin@nextmail.com";

  function post(body: unknown, token?: string) {
    return startRoute(
      new Request("http://editor/api/agent", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      }),
    );
  }

  it("a read token is 403 and starts nothing; a session's is 202, and a second 409", async () => {
    const { claude } = stubServers();
    const stopped = await stoppedRun();
    await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
    const read = await addTokenToUser(contentDirectory, EDITOR, "pick-read", {
      scope: "read",
    });

    auth.mockReset();
    auth.mockResolvedValue(null);
    const refused = await post(
      { prompt: "", runId: stopped, pickUp: true },
      read,
    );
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe("forbidden");
    expect((await listJobs(dir)).map((meta) => meta.id)).toEqual([stopped]);
    expect(afterTasks).toHaveLength(0);
    expect(claude).toEqual([]);

    auth.mockResolvedValue({ user: { email: EDITOR } });
    const accepted = await post({ prompt: "", runId: stopped, pickUp: true });
    expect(accepted.status).toBe(202);
    const started = (await accepted.json()) as { job: string };
    await Promise.all(afterTasks);
    expect((await readJobMeta(dir, started.job))?.spec).toMatchObject({
      continues: stopped,
      model: "claude",
      pickUp: {},
    });

    const second = await post({ prompt: "", runId: stopped, pickUp: true });
    expect(second.status).toBe(409);
    expect((await second.json()).error.code).toBe("job_live");
    expect(claude).toHaveLength(1);
  });
});

describe("a local conversation moved to Claude (62i review)", () => {
  const RECIPE_SEARCH: ToolSpec = {
    name: "recipe_search",
    description: "Search the recipes.",
    inputSchema: { type: "object", properties: {} },
  } as ToolSpec;
  const WEB_FETCH: ToolSpec = {
    name: "web_fetch",
    description: "Read a page.",
    inputSchema: { type: "object", properties: {} },
  } as ToolSpec;
  /** qwen's turns: its own (SearXNG) web_search, a recipe search, a page read. */
  const LOCAL: AgentMessage[] = [
    { role: "user", text: ASK },
    {
      role: "assistant",
      text: "",
      toolCalls: [
        { id: "call_0", name: "web_search", input: { query: "lentil soup" } },
        { id: "call_1", name: "recipe_search", input: { query: "soup" } },
      ],
    },
    {
      role: "tool",
      toolCallId: "call_0",
      name: "web_search",
      content: '[{"title":"Red Lentil Soup","url":"https://example.com/s"}]',
    },
    {
      role: "tool",
      toolCallId: "call_1",
      name: "recipe_search",
      content: '{"recipes":[]}',
    },
    {
      role: "assistant",
      text: "",
      toolCalls: [
        {
          id: "call_2",
          name: "web_fetch",
          input: { url: "https://example.com/s" },
        },
      ],
    },
    {
      role: "tool",
      toolCallId: "call_2",
      name: "web_fetch",
      content: "Red lentil soup: lentils, onion, cumin.",
    },
    { role: "assistant", text: "Try the red lentil soup.", toolCalls: [] },
    { role: "user", text: "more like that" },
  ];
  const CLAUDE = {
    url: "https://api.anthropic.com",
    model: "claude-sonnet-5",
    api: "anthropic" as const,
    apiKey: KEY,
  };

  type Block = Record<string, unknown>;
  const blocks = (body: ReturnType<typeof claudeToolsBody>) =>
    (body.messages as { role: string; content: Block[] }[]).flatMap((message) =>
      message.content.map((block) => ({ ...block, role: message.role })),
    );

  it("sends its own web_search as text beside Claude's server tool, and its other calls as calls", () => {
    const body = claudeToolsBody(
      {
        system: "s",
        messages: LOCAL,
        tools: [RECIPE_SEARCH, WEB_FETCH],
        serverTools: [{ kind: "web_search" }],
      },
      CLAUDE,
    );
    const sent = blocks(body);
    const uses = sent.filter((block) => block.type === "tool_use");
    /* No client call named as a server tool this request declares. */
    expect(uses.map((block) => block.name)).toEqual([
      "recipe_search",
      "web_fetch",
    ]);
    expect(
      sent
        .filter((block) => block.type === "tool_result")
        .map((block) => block.tool_use_id),
    ).toEqual(["call_1", "call_2"]);
    /* The search, and what it found, as text. */
    const texts = sent
      .filter((block) => block.type === "text")
      .map((block) => String(block.text));
    expect(texts).toContainEqual(
      expect.stringMatching(
        /local model: called its own web_search with \{"query":"lentil soup"\}/,
      ),
    );
    expect(texts).toContainEqual(
      expect.stringContaining(
        '(The local model\'s web_search returned:)\n[{"title":"Red Lentil Soup"',
      ),
    );
    /* Each turn's results come first in their message (the API's rule),
     * every one answering a call in the turn before. */
    const wire = body.messages as { role: string; content: Block[] }[];
    wire.forEach((message, index) => {
      if (message.role !== "user") return;
      const kinds = message.content.map((block) => block.type);
      const firstText = kinds.indexOf("text");
      if (firstText >= 0) {
        expect(kinds.slice(firstText)).not.toContain("tool_result");
      }
      const ids = new Set(
        (wire[index - 1]?.content ?? [])
          .filter((block) => block.type === "tool_use")
          .map((block) => block.id),
      );
      for (const block of message.content) {
        if (block.type === "tool_result") {
          expect(ids.has(block.tool_use_id)).toBe(true);
        }
      }
    });
    expect(wire[1].content[0]).toMatchObject({ type: "text" });
    expect(wire[2].content.map((block) => block.type)).toEqual([
      "tool_result",
      "text",
    ]);
  });

  it("flattens whichever server tools the request declares, and nothing without one", () => {
    const both = blocks(
      claudeToolsBody(
        {
          system: "s",
          messages: LOCAL,
          tools: [RECIPE_SEARCH],
          serverTools: [{ kind: "web_search" }, { kind: "web_fetch" }],
        },
        CLAUDE,
      ),
    );
    expect(
      both.filter((block) => block.type === "tool_use").map((b) => b.name),
    ).toEqual(["recipe_search"]);
    const none = blocks(
      claudeToolsBody(
        {
          system: "s",
          messages: LOCAL,
          tools: [RECIPE_SEARCH, WEB_FETCH],
        },
        CLAUDE,
      ),
    );
    expect(
      none.filter((block) => block.type === "tool_use").map((b) => b.name),
    ).toEqual(["web_search", "recipe_search", "web_fetch"]);
  });
});

describe("a plan's model call on a full GPU (62i)", () => {
  it("stops the plan instead of going on without the model", async () => {
    const { log } = memoryJobLog();
    const run = (chat: () => Promise<never>) =>
      new IntentRun({
        ctx: { contentDirectory: "unused" } as CurationContext,
        prompt: ASK,
        config: { url: MODEL_URL, model: "qwen3:8b", api: "ollama" },
        job: { log, tier: "interactive" },
        tools: [],
        hold: true,
        chat,
        onMessage: () => {},
        onTurn: () => {},
      });
    const request = {
      system: "Answer as JSON.",
      user: "Read the ask.",
      schema: { type: "object" },
      schemaName: "plan",
    };
    const full = run(async () => {
      throw new GpuFullError(FIT);
    });
    try {
      await expect(full.json("plan", request)).rejects.toBeInstanceOf(
        GpuFullError,
      );
    } finally {
      full.close();
    }
    /* Any other failed call is still a problem the plan goes on past. */
    const other = run(async () => {
      throw new LlmError("timeout", "the model took too long");
    });
    try {
      expect(await other.json("plan", request)).toBeUndefined();
    } finally {
      other.close();
    }
  });
});

describe("recipes agent (62i)", () => {
  function captureStdout(): { text: () => string } {
    const chunks: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation(((
      chunk: string | Uint8Array,
    ) => {
      chunks.push(String(chunk));
      return true;
    }) as typeof process.stdout.write);
    vi.spyOn(process.stderr, "write").mockImplementation(
      (() => true) as typeof process.stderr.write,
    );
    return { text: () => chunks.join("") };
  }

  it("says how to pick a stopped run up, or why it can't", () => {
    expect(agentPickUpLine({ job: "01KRUN", continueWith: "claude" })).toBe(
      "stopped: GPU full — continue with Claude: recipes agent --run 01KRUN --claude",
    );
    expect(
      agentPickUpLine({ job: "01KRUN", noContinueWhy: "No Claude here." }),
    ).toBe("stopped: GPU full — No Claude here.");
    expect(agentPickUpLine({ job: "01KRUN" })).toBeUndefined();
  });

  it("prints the hint under a stopped run, and --run <id> --claude with no ask picks it up", async () => {
    stubServers();
    await card(5_800_000_000);
    const out = captureStdout();
    expect(
      await main([
        "agent",
        ASK,
        "--intent",
        "any",
        "--hold",
        "--content-dir",
        contentDirectory,
      ]),
    ).toBe(1);
    const printed = out.text();
    const job = /run (\S+) \(qwen3:8b\)/.exec(printed)?.[1];
    expect(job).toBeDefined();
    expect(printed).toContain(
      `stopped: GPU full — continue with Claude: recipes agent --run ${job} --claude`,
    );

    const picked = captureStdout();
    expect(
      await main([
        "agent",
        "--run",
        job!,
        "--claude",
        "--json",
        "--content-dir",
        contentDirectory,
      ]),
    ).toBe(0);
    const outcome = JSON.parse(picked.text().trim());
    expect(outcome).toMatchObject({
      status: "done",
      stopReason: "done",
      api: "anthropic",
      continues: job,
      hold: true,
    });
    const spec = (await readJobMeta(dir, outcome.job))?.spec;
    expect(spec).toMatchObject({ prompt: ASK, pickUp: {}, model: "claude" });
    /* The stopped run's transcript stays as it was. */
    expect(
      (await readFile(join(dir, `${job}.transcript.jsonl`), "utf8")).length,
    ).toBeGreaterThan(0);
  });
});
