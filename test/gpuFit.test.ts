// @vitest-environment node
//
// 62b: a local model's load checks free VRAM first. `checkGpuFit` with
// injected probes (fits, loaded already, full, the desktop alone, Ollama's
// own models reclaimable, no counters, a probe that fails, no size known,
// a remote or OpenAI-style server); then the GPU line itself, with `fetch`
// stubbed and the card's counters as files under `RECIPE_DRM_DIR` — Local
// refused with the numbers before anything loads, Auto re-deciding to
// Claude (a second `model.choose` step) or saying it has none, a failed
// probe refusing nothing; and a 61b task run as a job (`runSpec`) whose
// `modelUsed` says Claude answered because the GPU was full. Never a real
// model, never this machine's GPU.

import { mkdir, mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DESKTOP_VRAM_BYTES,
  GPU_FULL_WARNING_KIND,
  GpuFullError,
  LlmError,
  RELOAD_HEADROOM_BYTES,
  chatJson,
  checkGpuFit,
  gpuFullMessage,
  recordModelSize,
  recordedModelSize,
  resetModelSizes,
  type GpuFitProbes,
  type LlmConfig,
  type LoadedModel,
  type VramReading,
} from "../websites/recipe-website/editor/controller/llm/client";
import {
  READ_ONLY_CLAUDE_WHY,
  aiModels,
  chosenOf,
  decisionAfter,
  modelFor,
  type BusyProbes,
} from "../websites/recipe-website/editor/controller/llm/aiModels";
import { decideTaskModel } from "../websites/recipe-website/editor/controller/llm/taskModel";
import { recordLastTaskPick } from "../websites/recipe-website/editor/controller/llm/importModelSetting";
import {
  acquire,
  queueSnapshot,
} from "../websites/recipe-website/editor/controller/jobs/queue";
import {
  chosenModel,
  withChosenModel,
  type ChosenModel,
} from "../websites/recipe-website/editor/controller/llm/agentContext";
import { memoryJobLog } from "../websites/recipe-website/editor/controller/jobs/log";
import { runSpec } from "../websites/recipe-website/editor/controller/jobs/kinds";
import { jobsDirectory } from "../websites/recipe-website/editor/controller/jobs/location";
import { readJobLog } from "../websites/recipe-website/editor/controller/jobs/store";
import { standInChat } from "../websites/recipe-website/editor/playwright/fixtures/llm/standInModel";

const MODEL_URL = "http://127.0.0.1:11434";
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
/** The workstation's card (40a's numbers). */
const TOTAL = 8_573_157_376;
/** qwen3:8b on disk, as `/api/tags` says. */
const WEIGHTS = 5_200_000_000;

const LOCAL: LlmConfig = { url: MODEL_URL, model: "qwen3:8b", api: "ollama" };
const CLAUDE: LlmConfig = {
  url: "https://api.anthropic.com",
  model: "claude-sonnet-5",
  api: "anthropic",
  apiKey: "sk-ant-test",
};

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "gpu-fit-"));
  resetModelSizes();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetModelSizes();
  await rm(dir, { recursive: true, force: true });
});

/** Probes answering `vram` and `loaded`, `/api/tags` saying `weights`; calls counted. */
function probes(
  given: {
    vram?: VramReading | undefined | Error;
    loaded?: LoadedModel[] | undefined | Error;
    weights?: number | undefined;
  } = {},
) {
  /* A key given as `undefined` means "no answer", not the default. */
  const vram =
    "vram" in given
      ? given.vram
      : { usedBytes: 800_000_000, totalBytes: TOTAL };
  const loaded = "loaded" in given ? given.loaded : [];
  const weights = "weights" in given ? given.weights : WEIGHTS;
  const asked = { vram: 0, loaded: 0, weights: 0 };
  const answer = <T>(value: T | Error) =>
    value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
  const fit: GpuFitProbes = {
    vram: () => {
      asked.vram++;
      return answer<VramReading | undefined>(vram);
    },
    loaded: () => {
      asked.loaded++;
      return answer<LoadedModel[] | undefined>(loaded);
    },
    weights: () => {
      asked.weights++;
      return Promise.resolve(weights);
    },
  };
  return { fit, asked };
}

describe("checkGpuFit (62b)", () => {
  it("fits: the card less the desktop holds the model and the headroom", async () => {
    const { fit } = probes();
    expect(await checkGpuFit(LOCAL, { probes: fit, numCtx: 8_192 })).toEqual({
      verdict: "fits",
      fit: {
        model: "qwen3:8b",
        freeBytes: TOTAL - 800_000_000,
        neededBytes: WEIGHTS + RELOAD_HEADROOM_BYTES,
        sizeBytes: WEIGHTS,
        sizeFrom: "weights",
        othersBytes: 800_000_000,
        vramUsed: 800_000_000,
        vramTotal: TOTAL,
        numCtx: 8_192,
      },
    });
  });

  it("already loaded: no check, and no size asked for", async () => {
    const { fit, asked } = probes({
      vram: { usedBytes: 7_000_000_000, totalBytes: TOTAL },
      loaded: [{ name: "qwen3:8b", size: 6_200_000_000, size_vram: 6.2e9 }],
    });
    expect(await checkGpuFit(LOCAL, { probes: fit })).toEqual({
      verdict: "skip",
      why: "loaded",
    });
    expect(asked.weights).toBe(0);
    /* What `/api/ps` listed is remembered for the next load (Db1). */
    expect(recordedModelSize("qwen3:8b")).toBe(6_200_000_000);
    /* `qwen3` is `qwen3:latest`, as Ollama resolves it. */
    expect(
      await checkGpuFit(
        { ...LOCAL, model: "qwen3" },
        {
          probes: probes({
            loaded: [{ name: "qwen3:latest", size: 5e9, size_vram: 5e9 }],
          }).fit,
        },
      ),
    ).toEqual({ verdict: "skip", why: "loaded" });
  });

  it("full: another program holds the card — the numbers, and the message", async () => {
    const { fit } = probes({
      vram: { usedBytes: 5_800_000_000, totalBytes: TOTAL },
    });
    const check = await checkGpuFit(LOCAL, { probes: fit });
    expect(check).toMatchObject({
      verdict: "full",
      fit: {
        freeBytes: TOTAL - 5_800_000_000,
        neededBytes: 6_200_000_000,
        othersBytes: 5_800_000_000,
      },
    });
    if (check.verdict !== "full") throw new Error("not full");
    expect(gpuFullMessage(check.fit)).toBe(
      "GPU has 2.8 GB free (another program holds ~5.8 GB), qwen3:8b needs ~6.2 GB",
    );
  });

  it("the desktop alone never refuses, even where the numbers say no (Db2)", async () => {
    recordModelSize("qwen3:8b", 7_200_000_000, 12_288);
    const { fit } = probes({
      vram: { usedBytes: DESKTOP_VRAM_BYTES, totalBytes: TOTAL },
    });
    expect(
      await checkGpuFit(LOCAL, { probes: fit, numCtx: 12_288 }),
    ).toMatchObject({
      verdict: "desktop",
      fit: {
        sizeBytes: 7_200_000_000,
        sizeFrom: "loaded",
        othersBytes: DESKTOP_VRAM_BYTES,
      },
    });
  });

  it("counts Ollama's own loaded models as room: it evicts an idle one (Db3)", async () => {
    /* The orchestrator's probe: qwen3.5:9b resident at 5.9 GB, the desktop
     * at 0.8 — qwen3:8b would load in its place. */
    const { fit } = probes({
      vram: { usedBytes: 6_700_000_000, totalBytes: TOTAL },
      loaded: [
        { name: "qwen3.5:9b", size: 5_900_000_000, size_vram: 5_900_000_000 },
      ],
    });
    expect(await checkGpuFit(LOCAL, { probes: fit })).toMatchObject({
      verdict: "fits",
      fit: { othersBytes: 800_000_000 },
    });
  });

  it("the size it last loaded at, at this context when seen, beats the weights (Db1)", async () => {
    recordModelSize("qwen3:8b", 5_600_000_000, 4_096);
    recordModelSize("qwen3:8b", 7_200_000_000, 12_288);
    expect(recordedModelSize("qwen3:8b", 4_096)).toBe(5_600_000_000);
    expect(recordedModelSize("qwen3:8b", 12_288)).toBe(7_200_000_000);
    /* An unseen context: the nearest seen below it, never a larger one's. */
    expect(recordedModelSize("qwen3:8b", 8_192)).toBe(5_600_000_000);
    /* No context said: the smallest seen. */
    expect(recordedModelSize("qwen3:8b")).toBe(5_600_000_000);
    const { fit, asked } = probes();
    expect(
      await checkGpuFit(LOCAL, { probes: fit, numCtx: 4_096 }),
    ).toMatchObject({
      verdict: "fits",
      fit: { sizeBytes: 5_600_000_000, sizeFrom: "loaded" },
    });
    expect(asked.weights).toBe(0);
  });

  it("a larger context's size never refuses a smaller load: the weights instead (62b review)", async () => {
    /* A 12 288 import recorded 7.2 GB; a 4 096 one is ~1.2 GB smaller. */
    recordModelSize("qwen3:8b", 7_200_000_000, 12_288);
    expect(recordedModelSize("qwen3:8b", 4_096)).toBeUndefined();
    /* A browser beside the desktop: 7.2 + 1 GB would not fit, 5.2 + 1 does. */
    const { fit, asked } = probes({
      vram: { usedBytes: 1_500_000_000, totalBytes: TOTAL },
    });
    expect(
      await checkGpuFit(LOCAL, { probes: fit, numCtx: 4_096 }),
    ).toMatchObject({
      verdict: "fits",
      fit: { sizeBytes: WEIGHTS, sizeFrom: "weights" },
    });
    expect(asked.weights).toBe(1);
    /* At its own context the recorded size stands, and refuses. */
    expect(
      await checkGpuFit(LOCAL, { probes: fit, numCtx: 12_288 }),
    ).toMatchObject({
      verdict: "full",
      fit: { sizeBytes: 7_200_000_000, sizeFrom: "loaded" },
    });
  });

  it("no counters (the Pi, CI): no check, and Ollama is not asked", async () => {
    const { fit, asked } = probes({ vram: undefined });
    expect(await checkGpuFit(LOCAL, { probes: fit })).toEqual({
      verdict: "skip",
      why: "no-vram",
    });
    expect(asked.loaded).toBe(0);
    const failing = probes({ vram: new Error("EACCES") });
    expect(await checkGpuFit(LOCAL, { probes: failing.fit })).toEqual({
      verdict: "skip",
      why: "no-vram",
    });
  });

  it("a probe that fails refuses nothing: /api/ps unread, or no size known", async () => {
    const full = { usedBytes: 7_000_000_000, totalBytes: TOTAL };
    expect(
      await checkGpuFit(LOCAL, {
        probes: probes({ vram: full, loaded: undefined }).fit,
      }),
    ).toEqual({ verdict: "skip", why: "ps-unread" });
    expect(
      await checkGpuFit(LOCAL, {
        probes: probes({ vram: full, loaded: new Error("ECONNREFUSED") }).fit,
      }),
    ).toEqual({ verdict: "skip", why: "ps-unread" });
    expect(
      await checkGpuFit(LOCAL, {
        probes: probes({ vram: full, weights: undefined }).fit,
      }),
    ).toEqual({ verdict: "skip", why: "size-unknown" });
  });

  it("an OpenAI-style server, or a model on another host: no check", async () => {
    const { fit, asked } = probes();
    expect(
      await checkGpuFit({ ...LOCAL, api: "openai" }, { probes: fit }),
    ).toEqual({ verdict: "skip", why: "not-ollama" });
    expect(
      await checkGpuFit(
        { ...LOCAL, url: "http://gpu.lan:11434" },
        { probes: fit },
      ),
    ).toEqual({ verdict: "skip", why: "remote" });
    expect(asked.vram).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* On the GPU line: fetch stubbed, the card's counters as files          */
/* ------------------------------------------------------------------ */

/** amdgpu's counters at `used` bytes, as `RECIPE_DRM_DIR`. */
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

/** The stand-in Claude: a Messages API body answered from `standInChat`. */
function claudeAnswer(body: {
  model: string;
  system: string;
  messages: { content: string | { type: string; text?: string }[] }[];
}) {
  const content = body.messages[0].content;
  const text =
    typeof content === "string"
      ? content
      : content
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
    usage: { input_tokens: 400, output_tokens: 60 },
  };
}

/**
 * Ollama with nothing loaded (or `loaded`), `/api/tags` listing qwen3:8b
 * at `WEIGHTS`, and the Claude API; `ps: "down"` answers `/api/ps` 500.
 */
function stubServers({
  loaded = [],
  ps = "up",
}: { loaded?: LoadedModel[]; ps?: "up" | "down" } = {}) {
  const calls: ("local" | "claude")[] = [];
  const paths: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const json = (value: unknown, status = 200) =>
        new Response(JSON.stringify(value), {
          status,
          headers: { "content-type": "application/json" },
        });
      if (url === CLAUDE_URL) {
        calls.push("claude");
        return json(claudeAnswer(JSON.parse(String(init?.body))));
      }
      if (!url.startsWith(MODEL_URL)) return json({}, 404);
      const where = new URL(url).pathname;
      paths.push(where);
      if (where === "/api/ps") {
        return ps === "down" ? json({}, 500) : json({ models: loaded });
      }
      if (where === "/api/tags") {
        return json({ models: [{ name: "qwen3:8b", size: WEIGHTS }] });
      }
      if (where === "/api/chat") {
        calls.push("local");
        return json(standInChat(JSON.parse(String(init?.body))));
      }
      return json({}, 404);
    }),
  );
  return { calls, paths };
}

/** One small JSON call on `config`, in a job whose log is kept. */
async function ask(config: LlmConfig = LOCAL) {
  const { log, lines } = memoryJobLog();
  const result = await chatJson({
    system: "Answer as JSON.",
    user: "Say ok.",
    schema: { type: "object" },
    config,
    numCtx: 4_096,
    job: { log },
  });
  return { result, log, lines };
}

/** Auto's local decision, its Claude beside it (or none). */
/** Auto's look at the GPU, answering "free". */
const NOT_BUSY: BusyProbes = {
  processes: async () => [],
  vram: async () => undefined,
  loaded: async () => [],
  gpuQueue: async () => undefined,
  holdsGpu: () => false,
  now: () => 0,
};

async function autoChosen(claude = true): Promise<ChosenModel> {
  const models = aiModels({
    RECIPE_LLM_URL: MODEL_URL,
    ...(claude ? { RECIPE_LLM_CLAUDE_API_KEY: "sk-ant-test" } : {}),
  });
  const decision = await modelFor("grams", "auto", {
    models,
    probes: NOT_BUSY,
  });
  expect(decision).toMatchObject({ use: "local", why: "gpu-free" });
  return chosenOf(decision);
}

describe("a local load on the GPU line (62b)", () => {
  it("Local: refused before anything loads, saying why", async () => {
    await card(5_800_000_000);
    const { calls, paths } = stubServers();
    const refused = ask().catch((error: unknown) => error);
    const error = await refused;
    expect(error).toBeInstanceOf(GpuFullError);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as GpuFullError).kind).toBe("gpu_full");
    expect((error as Error).message).toBe(
      "GPU has 2.8 GB free (another program holds ~5.8 GB), qwen3:8b needs ~6.2 GB",
    );
    expect(calls).toEqual([]);
    /* No load, so no unload: only the two reads. */
    expect(paths).toEqual(["/api/ps", "/api/tags"]);
  });

  it("the step log says what was compared", async () => {
    await card(800_000_000);
    stubServers();
    const { lines } = await ask();
    expect(lines.find((line) => line.step === "llm.gpu-check")).toMatchObject({
      level: "info",
      msg: "7.8 GB free, qwen3:8b needs ~6.2 GB — it fits",
      data: { free: TOTAL - 800_000_000, needed: 6_200_000_000, numCtx: 4_096 },
    });
  });

  it("fits, or already loaded: the call goes ahead", async () => {
    await card(800_000_000);
    const fits = stubServers();
    expect((await ask()).result.api).toBe("ollama");
    expect(fits.calls).toEqual(["local"]);

    await card(7_000_000_000);
    const loaded = stubServers({
      loaded: [{ name: "qwen3:8b", size: 6_200_000_000, size_vram: 6.2e9 }],
    });
    await ask();
    expect(loaded.calls).toEqual(["local"]);
    expect(loaded.paths).not.toContain("/api/tags");
  });

  it("no counters: no check at all, as before 62b", async () => {
    const { calls, paths } = stubServers();
    await ask();
    expect(calls).toEqual(["local"]);
    expect(paths).not.toContain("/api/tags");
  });

  it("an /api/ps that does not answer refuses nothing", async () => {
    await card(7_000_000_000);
    const { calls } = stubServers({ ps: "down" });
    const { lines } = await ask();
    expect(calls).toEqual(["local"]);
    expect(lines.find((line) => line.step === "llm.gpu-check")?.msg).toBe(
      "could not read /api/ps — qwen3:8b loads with no VRAM check",
    );
  });

  it("Auto: re-decides to Claude — a second model.choose step, and the result says so", async () => {
    await card(5_800_000_000);
    const { calls } = stubServers();
    const chosen = await autoChosen();
    const { result, log, lines } = await withChosenModel(chosen, () => ask());
    expect(calls).toEqual(["claude"]);
    expect(result).toMatchObject({
      api: "anthropic",
      model: "claude-sonnet-5",
    });
    const reason =
      "GPU has 2.8 GB free (another program holds ~5.8 GB), qwen3:8b needs ~6.2 GB — reading with Claude";
    expect(
      lines.find((line) => line.step === "model.choose" && line.phase === "end")
        ?.data,
    ).toMatchObject({
      use: "claude",
      model: "claude-sonnet-5",
      why: "gpu-full",
      reason,
      free: TOTAL - 5_800_000_000,
      needed: 6_200_000_000,
    });
    expect(log.surfaced).toEqual([
      "GPU has 2.8 GB free (another program holds ~5.8 GB), qwen3:8b needs ~6.2 GB — read with Claude (claude-sonnet-5) instead",
    ]);
    expect(GPU_FULL_WARNING_KIND).toBe("llm.gpu-full");
    expect(chosen).toMatchObject({
      use: "claude",
      config: { api: "anthropic" },
      switched: { from: "qwen3:8b", reason },
    });
    /* The job's later calls read with Claude at once: no second look. */
    const again = stubServers();
    await withChosenModel(chosen, () => ask());
    expect(again.calls).toEqual(["claude"]);
    expect(again.paths).toEqual([]);
  });

  it("Auto with no Claude key: fails cleanly, and says why", async () => {
    await card(5_800_000_000);
    const { calls } = stubServers();
    const chosen = await autoChosen(false);
    const error = await withChosenModel(chosen, () => ask()).catch(
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as Error).message).toBe(
      "GPU has 2.8 GB free (another program holds ~5.8 GB), qwen3:8b needs ~6.2 GB, and there is no Claude API key here to read with instead",
    );
    expect(calls).toEqual([]);
    expect(chosen.use).toBe("local");
  });

  it("the job's calls waiting on the line stop at the switch, and look at nothing (62b review)", async () => {
    await card(5_800_000_000);
    const { calls, paths } = stubServers();
    const chosen = await autoChosen();
    /* Another job's long local call holds the slot. */
    const other = await acquire("gpu");
    const waiters = async () => (await queueSnapshot("gpu")).waiters.length;
    const first = withChosenModel(chosen, () => ask());
    await vi.waitFor(async () => expect(await waiters()).toBe(1));
    const second = withChosenModel(chosen, () => ask());
    await vi.waitFor(async () => expect(await waiters()).toBe(2));
    await other.release();
    const [a, b] = await Promise.all([first, second]);
    expect(calls).toEqual(["claude", "claude"]);
    expect([a.result.api, b.result.api]).toEqual(["anthropic", "anthropic"]);
    /* One look at the card, by the call that was granted; one switch. */
    expect(paths).toEqual(["/api/ps", "/api/tags"]);
    const switches = (lines: typeof a.lines) =>
      lines.filter(
        (line) => line.step === "model.choose" && line.phase === "end",
      ).length;
    expect(switches(a.lines) + switches(b.lines)).toBe(1);
    expect(
      [...a.lines, ...b.lines].filter((line) => line.step === "llm.gpu-check"),
    ).toHaveLength(1);
    expect(await waiters()).toBe(0);
    /* A call made after the switch never joins the line. */
    const third = stubServers();
    const held = await acquire("gpu");
    await withChosenModel(chosen, () => ask());
    expect(third.calls).toEqual(["claude"]);
    expect(await waiters()).toBe(0);
    await held.release();
  });

  it("a read token's Auto refused by the GPU says so, and never asks Claude (61b Db10)", async () => {
    await card(5_800_000_000);
    const { calls } = stubServers();
    const decision = await decideTaskModel(
      { task: "grams", choice: "auto", noClaude: true },
      {
        env: {
          RECIPE_LLM_URL: MODEL_URL,
          RECIPE_LLM_CLAUDE_API_KEY: "sk-ant-test",
        },
        probes: NOT_BUSY,
      },
    );
    expect(decision).toMatchObject({ use: "local", why: "gpu-free" });
    const chosen = chosenOf(decision!);
    expect(chosen.gpuFull).toEqual({
      noClaudeWhy: READ_ONLY_CLAUDE_WHY,
      task: "grams",
    });
    const error = await withChosenModel(chosen, () => ask()).catch(
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as Error).message).toBe(
      `GPU has 2.8 GB free (another program holds ~5.8 GB), qwen3:8b needs ~6.2 GB, and ${READ_ONLY_CLAUDE_WHY} to read with instead`,
    );
    expect(calls).toEqual([]);
    expect(chosen.use).toBe("local");
    expect(decisionAfter(decision!, chosen)).toBe(decision);
  });

  it("Local chosen: the refusal stands, never Claude", async () => {
    await card(5_800_000_000);
    const { calls } = stubServers();
    const decision = await modelFor("grams", "local", {
      models: aiModels({
        RECIPE_LLM_URL: MODEL_URL,
        RECIPE_LLM_CLAUDE_API_KEY: "sk-ant-test",
      }),
    });
    const chosen = chosenOf(decision);
    expect(chosen.gpuFull).toBeUndefined();
    await expect(withChosenModel(chosen, () => ask())).rejects.toThrow(
      /^GPU has 2\.8 GB free/,
    );
    expect(calls).toEqual([]);
    expect(decisionAfter(decision, chosen)).toBe(decision);
  });

  it("Claude itself is never checked", async () => {
    await card(8_000_000_000);
    const { calls, paths } = stubServers();
    await ask(CLAUDE);
    expect(calls).toEqual(["claude"]);
    expect(paths).toEqual([]);
    expect(chosenModel()).toBeUndefined();
  });
});

describe("a task as a job when the GPU fills between the choice and the load (62b)", () => {
  let settingsDir: string;
  let procDir: string;
  let contentDirectory: string;

  beforeEach(async () => {
    settingsDir = await mkdtemp(join(tmpdir(), "gpu-fit-settings-"));
    procDir = await mkdtemp(join(tmpdir(), "gpu-fit-proc-"));
    contentDirectory = await mkdtemp(join(tmpdir(), "gpu-fit-content-"));
    vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
    vi.stubEnv("RECIPE_PROC_DIR", procDir);
    vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
    vi.stubEnv("RECIPE_LLM_API", "");
    vi.stubEnv("RECIPE_LLM_MODEL", "");
    vi.stubEnv("RECIPE_LLM_EDIT_MODEL", "");
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-ant-test");
    vi.stubEnv("RECIPE_LLM_CLAUDE_MODEL", "");
  });

  afterEach(async () => {
    for (const where of [settingsDir, procDir, contentDirectory]) {
      await rm(where, { recursive: true, force: true });
    }
  });

  it("grams under Auto: chosen locally, read with Claude, and modelUsed says why", async () => {
    /* Others at 2.1 GB: under Auto's 2 GiB rule (2.147 GB), so the choice
     * is local — but qwen3:8b, last seen loaded at 5.6 GB (4 096, the
     * smallest step, so at or below whatever grams asks), and the headroom
     * no longer fit beside them. */
    recordModelSize("qwen3:8b", 5_600_000_000, 4_096);
    await card(2_100_000_000);
    /* 65d: Auto tries the last pick first — Local here, so 61b's rule. */
    await recordLastTaskPick("local");
    const { calls } = stubServers();
    const result = await runSpec({
      kind: "grams",
      contentDirectory,
      slug: "pancakes",
      lines: [{ line: 1, text: "2 eggs" }],
    });
    expect(calls).toEqual(["claude"]);
    expect(result.modelUsed).toMatchObject({
      use: "claude",
      model: "claude-sonnet-5",
      choice: "auto",
      why: "gpu-full",
      reason:
        "GPU has 6.5 GB free (another program holds ~2.1 GB), qwen3:8b needs ~6.6 GB — reading with Claude",
    });
    const { lines } = await readJobLog(jobsDirectory(), result.job!);
    const choices = lines.filter(
      (line) => line.step === "model.choose" && line.phase === "end",
    );
    expect(choices.map((line) => line.data)).toMatchObject([
      { use: "local", why: "last-pick" },
      { use: "claude", why: "gpu-full" },
    ]);
  });
});
