// @vitest-environment node
//
// 61a: an import's model, end to end with stand-ins (never a real model) —
// the form's pasted-text import as a job (`runSpec`), read with the local
// model or the Claude API as asked, as Settings says, or as Auto decides
// with the GPU busy; the `model.choose` step; a Claude reading's tokens and
// cost on its step and the job's meta. Then Settings' "AI model for
// imports" (validated on the server), and `model` on every surface that
// takes it: the import body, the inspect route, the CLI's `--model`, the
// MCP tools' schemas, and the local model's condensed tool view.

import { mkdir, mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { auth } from "./stub_auth.js";

/* The inspect route's sign-in, stood in as `importRoute.test.ts` does. */
vi.mock("recipe-editor/controller/apiContext", () => ({
  requireCurationContext: async () => ({ contentDirectory: "unused" }),
}));
import { runSpec } from "../websites/recipe-website/editor/controller/jobs/kinds";
import { jobsDirectory } from "../websites/recipe-website/editor/controller/jobs/location";
import {
  readJobLog,
  listJobIds,
  readJobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import { claudeSpend } from "../websites/recipe-website/editor/controller/jobs/views";
import { aiModels } from "../websites/recipe-website/editor/controller/llm/aiModels";
import {
  importModelProblem,
  readImportModelSetting,
  writeImportModelSetting,
} from "../websites/recipe-website/editor/controller/llm/importModelSetting";
import { ImportRequestSchema } from "../websites/recipe-website/editor/controller/curation/importRequest";
import { ImportListOptionsSchema } from "../websites/recipe-website/editor/controller/curation/importList";
import { modelOption } from "../websites/recipe-website/editor/cli/commands/types";
import { recipeToolDefinitions } from "../websites/recipe-website/editor/mcp/registry";
import { LOCAL_TOOL_TEXT } from "../websites/recipe-website/editor/controller/agent/tools/local";
import type { CuratorBackend } from "../websites/recipe-website/editor/cli/backend/types";
import { saveImportModelAction } from "../websites/recipe-website/editor/src/app/(editor)/(settings)/settings/tools/importModelActions";
import { standInChat } from "../websites/recipe-website/editor/playwright/fixtures/llm/standInModel";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import { runSpecInline } from "../websites/recipe-website/editor/controller/jobs/kinds";
import { boardJob } from "../websites/recipe-website/editor/controller/jobs/views";
import { IntentRun } from "../websites/recipe-website/editor/controller/agent/intents/runner";
import {
  CLASSIFY_SYSTEM,
  settleIntent,
} from "../websites/recipe-website/editor/controller/agent/intents/classify";
import { chatJson } from "../websites/recipe-website/editor/controller/llm/client";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";

const MODEL_URL = "http://127.0.0.1:11434";
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
/* What the stand-in Claude reports for each call. */
const IN_TOKENS = 1_200;
const OUT_TOKENS = 300;
/* claude-sonnet-5 at $2 / $10 per million (cost.ts). */
const CALL_USD = (IN_TOKENS * 2 + OUT_TOKENS * 10) / 1_000_000;

const SCONES = [
  "Model Scones",
  "2 cups flour",
  "3/4 cup cream",
  "1 tbsp sugar",
  "",
  "Stir everything together. Bake at 425°F for 15 minutes.",
].join("\n");

let calls: ("local" | "claude")[];
let settingsDir: string;
let procDir: string;

/** The stand-in Claude: a Messages API body answered from `standInChat`. */
function claudeAnswer(body: {
  model: string;
  system: string;
  messages: { content: { type: string; text?: string }[] }[];
}) {
  const text = body.messages[0].content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
  const answer = standInChat({
    model: body.model,
    messages: [
      { role: "system", content: body.system },
      { role: "user", content: text },
    ],
  }) as { message: { content: string } };
  return {
    type: "message",
    role: "assistant",
    model: body.model,
    content: [{ type: "text", text: answer.message.content }],
    stop_reason: "end_turn",
    usage: { input_tokens: IN_TOKENS, output_tokens: OUT_TOKENS },
  };
}

function stubModels() {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const json = (value: unknown) =>
        new Response(JSON.stringify(value), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      if (url === `${MODEL_URL}/api/chat`) {
        calls.push("local");
        return json(standInChat(JSON.parse(String(init?.body))));
      }
      if (url === CLAUDE_URL) {
        calls.push("claude");
        return json(claudeAnswer(JSON.parse(String(init?.body))));
      }
      if (url.startsWith(MODEL_URL)) return json({ models: [] });
      return new Response("not here", { status: 404 });
    }),
  );
}

/** A `/proc` with one process of `comm`, running. */
async function running(comm: string) {
  await mkdir(join(procDir, "4242"), { recursive: true });
  await writeFile(join(procDir, "4242", "stat"), `4242 (${comm}) R 1 1 1 0 -1`);
}

async function stepData(job: string, step: string) {
  const { lines } = await readJobLog(jobsDirectory(), job);
  return lines.find((line) => line.step === step && line.phase === "end");
}

beforeEach(async () => {
  settingsDir = await mkdtemp(join(tmpdir(), "import-model-settings-"));
  procDir = await mkdtemp(join(tmpdir(), "import-model-proc-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
  vi.stubEnv("RECIPE_PROC_DIR", procDir);
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-ant-test");
  vi.stubEnv("RECIPE_LLM_CLAUDE_MODEL", "");
  stubModels();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  auth.mockReset();
  await rm(settingsDir, { recursive: true, force: true });
  await rm(procDir, { recursive: true, force: true });
});

describe("an import's model, end to end with stand-ins", () => {
  it("`model: claude` reads with Claude: one step says so, the cost is on the step and the meta", async () => {
    const result = await runSpec({
      kind: "form-text",
      text: SCONES,
      model: "claude",
    });
    expect(result.recipe?.name).toBe("Model Scones");
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => call === "claude")).toBe(true);

    expect((await stepData(result.job, "model.choose"))?.data).toMatchObject({
      task: "import",
      choice: "claude",
      from: "request",
      use: "claude",
      model: "claude-sonnet-5",
      why: "chosen",
    });
    expect((await stepData(result.job, "llm.extract"))?.data).toMatchObject({
      model: "claude-sonnet-5",
      promptTokens: IN_TOKENS,
      outputTokens: OUT_TOKENS,
      costEstimateUsd: CALL_USD,
    });
    const meta = await readJobMeta(jobsDirectory(), result.job);
    expect(meta?.claude).toEqual({
      calls: calls.length,
      inputTokens: IN_TOKENS * calls.length,
      outputTokens: OUT_TOKENS * calls.length,
      costEstimateUsd:
        Math.round(CALL_USD * calls.length * 1_000_000) / 1_000_000,
    });
    /* Settings' spend line adds it up. */
    expect((await claudeSpend()).usd).toBeGreaterThanOrEqual(
      meta!.claude!.costEstimateUsd!,
    );
    /* Never the key, in the log or the meta. */
    const { lines } = await readJobLog(jobsDirectory(), result.job);
    expect(JSON.stringify([lines, meta])).not.toContain("sk-ant-test");
  });

  it("`model: local` reads with the local model, whatever else is set up", async () => {
    const result = await runSpec({
      kind: "form-text",
      text: SCONES,
      model: "local",
    });
    expect(result.recipe?.name).toBe("Model Scones");
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => call === "local")).toBe(true);
    expect((await stepData(result.job, "model.choose"))?.data).toMatchObject({
      use: "local",
      model: "qwen3:8b",
      why: "chosen",
    });
    expect((await readJobMeta(jobsDirectory(), result.job))?.claude).toBe(
      undefined,
    );
  });

  it("no `model`: Settings' default — Auto, the GPU free, reads locally", async () => {
    const result = await runSpec({ kind: "form-text", text: SCONES });
    expect(calls.every((call) => call === "local")).toBe(true);
    expect((await stepData(result.job, "model.choose"))?.data).toMatchObject({
      choice: "auto",
      from: "settings",
      use: "local",
      why: "gpu-free",
    });
  });

  it("Auto with the transcription lane running reads with Claude, and says why", async () => {
    await running("parakeet-cli");
    const result = await runSpec({ kind: "form-text", text: SCONES });
    expect(result.recipe?.name).toBe("Model Scones");
    expect(calls.every((call) => call === "claude")).toBe(true);
    expect((await stepData(result.job, "model.choose"))?.data).toMatchObject({
      choice: "auto",
      use: "claude",
      why: "gpu-busy",
      busy: "transcription",
      reason:
        "GPU busy: the transcription lane is running (parakeet-cli) — reading with Claude",
    });
  });

  it("a read token's page is never read with Claude: not Auto's, not Settings', not a Claude-only editor's (Db10)", async () => {
    await running("parakeet-cli");
    const before = await listJobIds(jobsDirectory());
    const inspect = () =>
      runSpec({
        kind: "inspect",
        url: "http://127.0.0.1:9/nothing-here",
        noClaude: true,
      }).catch(() => undefined);
    await inspect();
    await writeImportModelSetting("claude", aiModels());
    await inspect();
    vi.stubEnv("RECIPE_LLM_URL", "");
    await inspect();
    expect(calls).not.toContain("claude");
    const ran = (await listJobIds(jobsDirectory())).filter(
      (id) => !before.includes(id),
    );
    const used = await Promise.all(
      ran.map(async (id) => (await stepData(id, "model.choose"))?.data?.use),
    );
    expect(used.sort()).toEqual(["local", "local", "none"]);
  });

  it("Settings' Local is what an import with no `model` reads with, busy or not", async () => {
    await writeImportModelSetting("local", aiModels());
    await running("parakeet-cli");
    const result = await runSpec({ kind: "form-text", text: SCONES });
    expect(calls.every((call) => call === "local")).toBe(true);
    expect((await stepData(result.job, "model.choose"))?.data).toMatchObject({
      choice: "local",
      from: "settings",
      use: "local",
    });
  });

  it("an explicit `model` this editor can't use fails the job as usage, before any model call", async () => {
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    await expect(
      runSpec({ kind: "form-text", text: SCONES, model: "claude" }),
    ).rejects.toMatchObject({
      code: "usage",
      message: expect.stringContaining("RECIPE_LLM_CLAUDE_API_KEY"),
    });
    expect(calls).toEqual([]);
  });

  it("no model at all here and none asked: no step, as before 61a", async () => {
    vi.stubEnv("RECIPE_LLM_URL", "");
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    const result = await runSpec({ kind: "form-text", text: SCONES });
    expect(await stepData(result.job, "model.choose")).toBeUndefined();
    expect(calls).toEqual([]);
  });
});

describe("a curator run on Claude: each call counted once (61a review)", () => {
  const PLAN_SYSTEM = "61a review: a plan's schema-bound call.";

  /* The plan's call answers `{"ok": true}`; the classify call an intent;
   * the import's the stand-in's own answer. */
  function stubClaudeRun() {
    const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url !== CLAUDE_URL) {
        return url.startsWith(MODEL_URL)
          ? new Response(JSON.stringify({ models: [] }), {
              status: 200,
              headers: { "content-type": "application/json" },
            })
          : new Response("not here", { status: 404 });
      }
      const body = JSON.parse(String(init?.body));
      const answered =
        body.system === PLAN_SYSTEM
          ? { ok: true }
          : body.system === CLASSIFY_SYSTEM
            ? { intent: "mine", why: "a few words" }
            : undefined;
      calls.push("claude");
      const reply = answered
        ? {
            type: "message",
            role: "assistant",
            model: body.model,
            content: [{ type: "text", text: JSON.stringify(answered) }],
            stop_reason: "end_turn",
            usage: { input_tokens: IN_TOKENS, output_tokens: OUT_TOKENS },
          }
        : claudeAnswer(body);
      return new Response(JSON.stringify(reply), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  it("the run's plan and classify calls land in its usage, its import on meta.claude — /jobs adds them once", async () => {
    stubClaudeRun();
    const claude = aiModels().claude.config!;
    const outcome = await runJob(
      { kind: "agent", label: "61a review", spec: {}, tier: "interactive" },
      async (job) => {
        /* An ask no rule reads (`guessAsk`): one classify call. */
        const ask = "something cozy for a rainy evening";
        const classified = { calls: 0, usd: 0 };
        await settleIntent("auto", ask, {
          config: claude,
          job,
          chat: chatJson,
          onUsage: ({ promptTokens = 0, outputTokens = 0 }) => {
            classified.calls += 1;
            classified.usd +=
              (promptTokens * 2 + outputTokens * 10) / 1_000_000;
          },
        });
        const run = new IntentRun({
          ctx: { contentDirectory: "unused" } as CurationContext,
          prompt: ask,
          config: claude,
          job,
          tools: [],
          hold: true,
          onMessage: () => {},
          onTurn: () => {},
        });
        try {
          expect(
            await run.json("plan", {
              system: PLAN_SYSTEM,
              user: "one plan call",
              schema: { type: "object" },
              schemaName: "plan",
            }),
          ).toEqual({ ok: true });
        } finally {
          run.close();
        }
        const before = calls.length;
        const imported = await runSpecInline(
          { kind: "form-text", text: SCONES, model: "claude" },
          { job },
        );
        return {
          imported,
          importCalls: calls.length - before,
          classified,
          usage: {
            ...run.usage,
            costEstimateUsd:
              Math.round(
                ((run.usage.costEstimateUsd ?? 0) + classified.usd) * 1_000_000,
              ) / 1_000_000,
          },
        };
      },
      { mirror: null },
    );
    const { imported, importCalls, classified, usage } = outcome.result;
    expect(imported.recipe?.name).toBe("Model Scones");
    expect(importCalls).toBeGreaterThan(0);
    /* The classify call ran on Claude (no rule settled the ask). */
    expect(classified.calls).toBe(1);
    /* The plan's one call, in the run's usage. */
    expect(usage).toMatchObject({
      inputTokens: IN_TOKENS,
      outputTokens: OUT_TOKENS,
    });
    /* meta.claude holds the import's calls only — not the plan's, not the
     * classify call. */
    const meta = await readJobMeta(jobsDirectory(), outcome.job);
    expect(meta?.claude).toEqual({
      calls: importCalls,
      inputTokens: IN_TOKENS * importCalls,
      outputTokens: OUT_TOKENS * importCalls,
      costEstimateUsd:
        Math.round(CALL_USD * importCalls * 1_000_000) / 1_000_000,
    });
    /* /jobs adds the run's usage (plan + classify) and the import's calls:
     * every Claude call made, each once. */
    const every = calls.length;
    expect(every).toBe(importCalls + 2);
    expect(boardJob({ ...meta!, result: { usage } }).costUsd).toBeCloseTo(
      CALL_USD * every,
      6,
    );
  });
});

describe("Settings › Tools: AI model for imports", () => {
  it("reads Auto when nothing (or nothing valid) is saved", async () => {
    expect(await readImportModelSetting()).toBe("auto");
    await writeFile(
      join(settingsDir, "settings.json"),
      JSON.stringify({ importModel: "gpt-5" }),
    );
    expect(await readImportModelSetting()).toBe("auto");
    await writeFile(join(settingsDir, "settings.json"), "{not json");
    expect(await readImportModelSetting()).toBe("auto");
  });

  it("saves a choice that is set up here, and refuses one that is not, or no choice", async () => {
    expect(await writeImportModelSetting("claude", aiModels())).toBe("claude");
    expect(await readImportModelSetting()).toBe("claude");

    const noKey = aiModels({ RECIPE_LLM_URL: MODEL_URL });
    await expect(
      writeImportModelSetting("claude", noKey),
    ).rejects.toMatchObject({
      code: "validation",
      message:
        "Claude can't be the default: no Claude API key in this editor (RECIPE_LLM_CLAUDE_API_KEY in editor/.env).",
    });
    const pi = aiModels({
      RECIPE_LLM_API: "anthropic",
      RECIPE_LLM_API_KEY: "sk-ant-pi",
    });
    expect(importModelProblem("local", pi)).toMatch(
      /^Local can't be the default/,
    );
    expect(importModelProblem("auto", aiModels({}))).toBeUndefined();
    expect(importModelProblem("gpt", aiModels())).toBe(
      "The AI model for imports is Auto, Local, Claude (auto, local, claude).",
    );
    /* The refused writes left the saved choice alone. */
    expect(await readImportModelSetting()).toBe("claude");
  });

  it("the Save action: signed in, checked on the server", async () => {
    auth.mockResolvedValue(null);
    expect(await saveImportModelAction("local")).toMatchObject({
      ok: false,
      message: "Authentication required",
    });
    auth.mockResolvedValue({ user: { email: "owner@example.com" } });
    expect(await saveImportModelAction("local")).toEqual({
      ok: true,
      choice: "local",
      message: "Saved: imports read with Local unless one asks otherwise.",
    });
    expect(await saveImportModelAction({ choice: "claude" })).toMatchObject({
      ok: false,
    });
    expect(await readImportModelSetting()).toBe("local");
  });
});

describe("`model` on every surface", () => {
  it("the import body takes it with a url, text or photos; nothing else", () => {
    for (const source of [
      { url: "https://example.com/pie" },
      { text: "2 cups flour" },
      { photos: ["card.jpg"] },
    ]) {
      expect(
        ImportRequestSchema.safeParse({ ...source, model: "claude" }).success,
      ).toBe(true);
    }
    expect(
      ImportRequestSchema.safeParse({
        url: "https://example.com/pie",
        model: "gpt",
      }).success,
    ).toBe(false);
    expect(
      ImportListOptionsSchema.safeParse({ all: true, model: "local" }).success,
    ).toBe(true);
    expect(
      ImportListOptionsSchema.safeParse({ all: true, model: "fast" }).success,
    ).toBe(false);
  });

  it("the CLI's --model takes auto, local or claude", () => {
    expect(modelOption({})).toBeUndefined();
    expect(modelOption({ model: "claude" })).toBe("claude");
    expect(() => modelOption({ model: "gpt" })).toThrow(
      '--model takes auto, local, claude — not "gpt".',
    );
  });

  it("the MCP tools recipe_import, page_inspect and recipe_import_list take it, strictly; no new tool", () => {
    const tools = recipeToolDefinitions({} as CuratorBackend);
    expect(tools).toHaveLength(59);
    for (const [name, base] of [
      ["recipe_import", { url: "https://example.com/pie" }],
      ["page_inspect", { url: "https://example.com/pie" }],
      ["recipe_import_list", { url: "https://example.com/list", all: true }],
    ] as const) {
      const tool = tools.find((candidate) => candidate.name === name)!;
      expect(
        tool.inputSchema.safeParse({ ...base, model: "auto" }).success,
        name,
      ).toBe(true);
      expect(
        tool.inputSchema.safeParse({ ...base, model: "gemini" }).success,
        name,
      ).toBe(false);
      expect(tool.description, name).toContain("`model`");
    }
  });

  it("the local model's view leaves `model` out, and refuses it sent anyway", () => {
    for (const name of ["recipe_import", "page_inspect"] as const) {
      expect(LOCAL_TOOL_TEXT[name]?.omit).toContain("model");
      expect(LOCAL_TOOL_TEXT[name]?.refuse).toContainEqual({ arg: "model" });
    }
  });

  it("the inspect route refuses a bad one and puts a good one in the job's spec", async () => {
    const { POST } =
      await import("../websites/recipe-website/editor/src/app/api/inspect/route");
    const post = (body: unknown) =>
      POST(
        new Request("http://localhost/api/inspect", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    const refused = await post({
      url: "https://example.com/pie",
      model: "gpt",
    });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.code).toBe("validation");

    /* `llm: "off"`: nothing reads, so nothing is chosen — the spec keeps it. */
    const read = await post({
      url: "https://example.com/pie",
      llm: "off",
      model: "local",
    });
    /* The page answers 404 here: a result or an error, the job is named. */
    const body = (await read.json()) as {
      job?: string;
      error?: { job?: string };
    };
    const job = (body.job ?? body.error?.job)!;
    expect(job).toMatch(/^[0-9A-Z]{26}$/);
    expect((await readJobMeta(jobsDirectory(), job))?.spec).toMatchObject({
      kind: "inspect",
      llm: "off",
      model: "local",
    });
    expect(await stepData(job, "model.choose")).toBeUndefined();
  });
});
