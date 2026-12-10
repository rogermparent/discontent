// @vitest-environment node
//
// 63e (F11): three readings a local call is refused on, beside 62b's full
// GPU — the transcription lane running (whatever the free VRAM says), a
// load that passed the check and did not land wholly on the GPU (another
// program took VRAM in between), and an answer Ollama stopped writing.
// `checkGpuFit` with injected probes, then the GPU line with `fetch`
// stubbed, the card as files under `RECIPE_DRM_DIR` and the processes as
// files under `RECIPE_PROC_DIR`. Never a real model, never this machine's
// GPU or processes.

import { mkdir, mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GpuFullError,
  JSON_EXCERPT_CHARS,
  LlmError,
  RELOAD_HEADROOM_BYTES,
  chatJson,
  checkGpuFit,
  gpuFullMessage,
  parseJsonAnswer,
  recordModelSize,
  recordedModelSize,
  resetModelSizes,
  type GpuFitProbes,
  type LlmConfig,
  type LoadedModel,
} from "../websites/recipe-website/editor/controller/llm/client";
import {
  aiModels,
  chosenOf,
  modelFor,
  type BusyProbes,
} from "../websites/recipe-website/editor/controller/llm/aiModels";
import {
  chosenModel,
  withChosenModel,
} from "../websites/recipe-website/editor/controller/llm/agentContext";
import { memoryJobLog } from "../websites/recipe-website/editor/controller/jobs/log";

const MODEL_URL = "http://127.0.0.1:11434";
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
/** The workstation's card. */
const TOTAL = 8_573_157_376;
const WEIGHTS = 5_200_000_000;
/** F11's step log: the size qwen3:8b had been seen at, at 8 192. */
const SEEN_8192 = 6_194_766_806;
/** F11's placement line after the load: 91% on the GPU. */
const SPILLED = { size: 6_599_978_516, size_vram: 6_046_215_045 };

const LOCAL: LlmConfig = { url: MODEL_URL, model: "qwen3:8b", api: "ollama" };

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "gpu-spill-"));
  resetModelSizes();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetModelSizes();
  await rm(dir, { recursive: true, force: true });
});

function probes(given: Partial<GpuFitProbes> = {}): GpuFitProbes {
  return {
    vram: async () => ({ usedBytes: 1_090_150_400, totalBytes: TOTAL }),
    loaded: async () => [],
    weights: async () => WEIGHTS,
    processes: async () => [],
    ...given,
  };
}

describe("checkGpuFit: the transcription lane (63e)", () => {
  const lane = { processes: async () => ["node", "parakeet-cli"] };

  it("refuses while the lane runs, though the model would fit — with the numbers", async () => {
    const check = await checkGpuFit(LOCAL, {
      probes: probes(lane),
      numCtx: 8_192,
      env: {},
    });
    expect(check).toMatchObject({
      verdict: "lane",
      fit: {
        lane: "parakeet-cli",
        freeBytes: TOTAL - 1_090_150_400,
        neededBytes: WEIGHTS + RELOAD_HEADROOM_BYTES,
        othersBytes: 1_090_150_400,
      },
    });
    if (check.verdict !== "lane") throw new Error("unreachable");
    expect(gpuFullMessage(check.fit)).toBe(
      "the transcription lane is running (parakeet-cli), so qwen3:8b is not run beside it — GPU has 7.5 GB free (other programs hold ~1.1 GB), qwen3:8b needs ~6.2 GB",
    );
  });

  it("refuses a model that is loaded already too", async () => {
    const check = await checkGpuFit(LOCAL, {
      probes: probes({
        ...lane,
        loaded: async () => [
          { name: "qwen3:8b", size: SEEN_8192, size_vram: SEEN_8192 },
        ],
      }),
      numCtx: 8_192,
      env: {},
    });
    expect(check.verdict).toBe("lane");
  });

  it("refuses with no numbers where none can be read: no counters, an OpenAI-style server", async () => {
    const bare = await checkGpuFit(LOCAL, {
      probes: probes({ ...lane, vram: async () => undefined }),
      env: {},
    });
    expect(bare.verdict).toBe("lane");
    if (bare.verdict !== "lane") throw new Error("unreachable");
    expect(gpuFullMessage(bare.fit)).toBe(
      "the transcription lane is running (parakeet-cli), so qwen3:8b is not run beside it",
    );
    expect(
      (
        await checkGpuFit(
          { ...LOCAL, api: "openai" },
          { probes: probes(lane), env: {} },
        )
      ).verdict,
    ).toBe("lane");
  });

  it("is this machine's lane only: a model on another host is not refused", async () => {
    expect(
      await checkGpuFit(
        { ...LOCAL, url: "http://192.168.1.20:11434" },
        { probes: probes(lane), env: {} },
      ),
    ).toEqual({ verdict: "skip", why: "remote" });
  });

  it("a paused lane, another process, or a probe that fails refuses nothing", async () => {
    const proc = join(dir, "proc");
    await mkdir(join(proc, "11"), { recursive: true });
    await writeFile(join(proc, "11", "stat"), "11 (parakeet-cli) T 1 11\n");
    vi.stubEnv("RECIPE_PROC_DIR", proc);
    /* No `processes` probe: the default reads `RECIPE_PROC_DIR`. */
    const { processes: _none, ...rest } = probes();
    void _none;
    expect((await checkGpuFit(LOCAL, { probes: rest, env: {} })).verdict).toBe(
      "fits",
    );
    expect(
      (
        await checkGpuFit(LOCAL, {
          probes: probes({
            processes: async () => {
              throw new Error("no /proc");
            },
          }),
          env: {},
        })
      ).verdict,
    ).toBe("fits");
  });

  it("follows RECIPE_GPU_BUSY_PROCESSES", async () => {
    expect(
      (
        await checkGpuFit(LOCAL, {
          probes: probes({ processes: async () => ["whisper-live"] }),
          env: { RECIPE_GPU_BUSY_PROCESSES: "whisper-live, other" },
        })
      ).verdict,
    ).toBe("lane");
  });

  it("a load that sits partly on the CPU is never the size to judge by", async () => {
    await checkGpuFit(LOCAL, {
      probes: probes({
        loaded: async () => [
          { name: "qwen3.5:9b", ...SPILLED, context_length: 8_192 },
        ],
      }),
      env: {},
    });
    expect(recordedModelSize("qwen3.5:9b", 8_192)).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* On the GPU line                                                       */
/* ------------------------------------------------------------------ */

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

/** A process named `comm` in state `state`, under `RECIPE_PROC_DIR`. */
async function running(comm: string, state = "R") {
  const proc = join(dir, "proc");
  await mkdir(join(proc, "11"), { recursive: true });
  await writeFile(join(proc, "11", "stat"), `11 (${comm}) ${state} 1 11\n`);
  vi.stubEnv("RECIPE_PROC_DIR", proc);
}

interface Server {
  /** Every request to the model server: its path, and a load or an unload. */
  paths: string[];
  calls: ("local" | "claude")[];
}

/**
 * A stand-in Ollama with nothing loaded. A load (`/api/generate` with no
 * `keep_alive: 0`) runs `onLoad` and lists what it answers in `/api/ps`;
 * an unload empties it; `/api/chat` answers `chat`. And the Claude API.
 */
function stubServers({
  onLoad,
  load = "ok",
  chat = { done: true, message: { content: '{"ok":true}' } },
}: {
  onLoad?: () => Promise<LoadedModel> | LoadedModel;
  load?: "ok" | "fails";
  chat?: Record<string, unknown>;
} = {}): Server {
  const server: Server = { paths: [], calls: [] };
  let loaded: LoadedModel[] = [];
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
        server.calls.push("claude");
        return json({
          type: "message",
          role: "assistant",
          model: "claude-sonnet-5",
          content: [{ type: "text", text: '{"ok":true}' }],
          stop_reason: "end_turn",
          usage: { input_tokens: 40, output_tokens: 6 },
        });
      }
      if (!url.startsWith(MODEL_URL)) return json({}, 404);
      const where = new URL(url).pathname;
      if (where === "/api/ps") {
        server.paths.push(where);
        return json({ models: loaded });
      }
      if (where === "/api/tags") {
        server.paths.push(where);
        return json({ models: [{ name: "qwen3:8b", size: WEIGHTS }] });
      }
      if (where === "/api/generate") {
        const body = JSON.parse(String(init?.body)) as {
          keep_alive?: unknown;
          options?: { num_ctx?: number };
        };
        if (body.keep_alive === 0) {
          server.paths.push("unload");
          loaded = [];
          return json({ done: true, done_reason: "unload" });
        }
        server.paths.push(`load@${body.options?.num_ctx}`);
        if (load === "fails") return json({ error: "no" }, 500);
        loaded = [{ name: "qwen3:8b", ...(await onLoad?.()) } as LoadedModel];
        return json({ done: true, done_reason: "load" });
      }
      if (where === "/api/chat") {
        server.paths.push(where);
        server.calls.push("local");
        return json(chat);
      }
      return json({}, 404);
    }),
  );
  return server;
}

/** One small JSON call at 8 192 in a job, inside a step (so placement is read). */
async function ask(config: LlmConfig = LOCAL) {
  const { log, lines } = memoryJobLog();
  const result = await log.step("llm.extract", {}, (step) =>
    chatJson({
      system: "Answer as JSON.",
      user: "Say ok.",
      schema: { type: "object" },
      config,
      numCtx: 8_192,
      job: { log },
      step,
    }),
  );
  return { result, log, lines };
}

const NOT_BUSY: BusyProbes = {
  processes: async () => [],
  vram: async () => undefined,
  loaded: async () => [],
  gpuQueue: async () => undefined,
  holdsGpu: () => false,
  now: () => 0,
};

/** Auto's local choice, made while the GPU was free, with Claude beside it (or not). */
async function autoChosen(claude = true) {
  const decision = await modelFor("import", "auto", {
    models: aiModels({
      RECIPE_LLM_URL: MODEL_URL,
      ...(claude ? { RECIPE_LLM_CLAUDE_API_KEY: "sk-ant-test" } : {}),
    }),
    probes: NOT_BUSY,
  });
  expect(decision).toMatchObject({ use: "local" });
  return chosenOf(decision);
}

describe("the transcription lane on the GPU line (63e)", () => {
  it("Local: refused with the reason and the numbers — nothing loads, nothing is asked", async () => {
    await card(1_090_150_400);
    await running("parakeet-cli");
    const server = stubServers();
    const error = await ask().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as GpuFullError).kind).toBe("gpu_full");
    expect((error as GpuFullError).fit.lane).toBe("parakeet-cli");
    expect((error as Error).message).toBe(
      "the transcription lane is running (parakeet-cli), so qwen3:8b is not run beside it — GPU has 7.5 GB free (other programs hold ~1.1 GB), qwen3:8b needs ~6.2 GB",
    );
    expect(server.calls).toEqual([]);
    expect(server.paths).toEqual(["/api/ps", "/api/tags"]);
  });

  it("refused where there is no card to read too (no counters)", async () => {
    await running("parakeet-cli");
    const server = stubServers();
    const error = await ask().catch((caught: unknown) => caught);
    expect((error as Error).message).toBe(
      "the transcription lane is running (parakeet-cli), so qwen3:8b is not run beside it",
    );
    expect(server.paths).toEqual([]);
  });

  it("a paused lane lets the call through", async () => {
    await running("parakeet-cli", "T");
    const server = stubServers();
    await ask();
    expect(server.calls).toEqual(["local"]);
  });

  it("Auto, chosen while the GPU was free: reads with Claude, and the step says the lane", async () => {
    await card(1_090_150_400);
    await running("parakeet-cli");
    const server = stubServers();
    const chosen = await autoChosen();
    const { result, lines, log } = await withChosenModel(chosen, () => ask());
    expect(result.api).toBe("anthropic");
    expect(server.calls).toEqual(["claude"]);
    const again = lines.find(
      (line) =>
        line.step === "model.choose" &&
        line.phase === "end" &&
        line.data?.again === true,
    );
    expect(again?.data).toMatchObject({
      use: "claude",
      why: "gpu-full",
      lane: "parakeet-cli",
    });
    expect(log.surfaced[0]).toMatch(
      /^the transcription lane is running \(parakeet-cli\).* — read with Claude \(claude-sonnet-5\) instead$/,
    );
  });

  it("Auto with no Claude key: refused, saying so — never loaded beside the lane", async () => {
    await running("parakeet-cli");
    const server = stubServers();
    const chosen = await autoChosen(false);
    const error = await withChosenModel(chosen, () =>
      ask().catch((caught: unknown) => caught),
    );
    expect((error as Error).message).toMatch(
      /^the transcription lane is running \(parakeet-cli\), so qwen3:8b is not run beside it, and .* to read with instead$/,
    );
    expect(server.calls).toEqual([]);
  });
});

describe("a load that does not land wholly on the GPU (63e, F11)", () => {
  /** F11: 1.09 GB held at the look; 2.44 GB by another program after the load. */
  const f11 = () =>
    stubServers({
      onLoad: async () => {
        await card(8_486_461_440);
        return SPILLED;
      },
    });

  it("Local: stops with the placement numbers, unloads, and asks nothing", async () => {
    recordModelSize("qwen3:8b", SEEN_8192, 8_192);
    await card(1_090_150_400);
    const server = f11();
    const { log, lines } = memoryJobLog();
    const error = await log
      .step("llm.extract", {}, (step) =>
        chatJson({
          system: "Answer as JSON.",
          user: "Say ok.",
          schema: { type: "object" },
          config: LOCAL,
          numCtx: 8_192,
          job: { log },
          step,
        }),
      )
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as GpuFullError).fit.spill).toEqual({
      gpuPercent: 91,
      sizeBytes: SPILLED.size,
      sizeVramBytes: SPILLED.size_vram,
    });
    expect((error as Error).message).toBe(
      "qwen3:8b loaded only 91% on the GPU (6.0 GB of 6.6 GB; another program holds ~2.4 GB of VRAM now) — unloaded rather than run partly on the CPU",
    );
    /* The look, the load, where it landed, the unload — and no chat. */
    expect(server.paths).toEqual(["/api/ps", "load@8192", "/api/ps", "unload"]);
    expect(server.calls).toEqual([]);
    expect(lines.find((line) => line.step === "llm.gpu-check")?.msg).toMatch(
      /it fits$/,
    );
    expect(
      lines.find((line) => line.step === "llm.load" && line.phase === "end"),
    ).toMatchObject({
      ok: false,
      data: { gpu: 91, cause: "other", numCtx: 8_192 },
    });
    expect(
      lines.find((line) => line.step === "llm.unload" && line.phase === "start")
        ?.data,
    ).toMatchObject({ reason: "spilled" });
    /* The spilled load's 6.6 GB is not remembered as the model's size. */
    expect(recordedModelSize("qwen3:8b", 8_192)).toBe(SEEN_8192);
  });

  it("Auto: re-decides to Claude for the rest of the job", async () => {
    recordModelSize("qwen3:8b", SEEN_8192, 8_192);
    await card(1_090_150_400);
    const server = f11();
    const chosen = await autoChosen();
    await withChosenModel(chosen, async () => {
      const first = await ask();
      expect(first.result.api).toBe("anthropic");
      expect(
        first.lines.find(
          (line) =>
            line.step === "model.choose" &&
            line.phase === "end" &&
            line.data?.again === true,
        )?.data,
      ).toMatchObject({ use: "claude", why: "gpu-full", gpu: 91 });
      expect(first.log.surfaced[0]).toBe(
        "qwen3:8b loaded only 91% on the GPU (6.0 GB of 6.6 GB; another program holds ~2.4 GB of VRAM now) — unloaded rather than run partly on the CPU — read with Claude (claude-sonnet-5) instead",
      );
      expect(chosenModel()?.use).toBe("claude");
      /* A later call of the job: straight to Claude, no second load. */
      await ask();
    });
    expect(server.calls).toEqual(["claude", "claude"]);
    expect(server.paths.filter((path) => path.startsWith("load"))).toEqual([
      "load@8192",
    ]);
    expect(server.paths).toContain("unload");
  });

  it("lands whole: the call goes ahead on the loaded model", async () => {
    await card(800_000_000);
    const server = stubServers({
      onLoad: () => ({ size: SEEN_8192, size_vram: SEEN_8192 }),
    });
    const { result, lines } = await ask();
    expect(result.api).toBe("ollama");
    expect(server.paths.slice(0, 5)).toEqual([
      "/api/ps",
      "/api/tags",
      "load@8192",
      "/api/ps",
      "/api/chat",
    ]);
    expect(server.paths).not.toContain("unload");
    expect(
      lines.find((line) => line.step === "llm.load" && line.phase === "end"),
    ).toMatchObject({ ok: true, data: { gpu: 100 } });
    expect(recordedModelSize("qwen3:8b", 8_192)).toBe(SEEN_8192);
  });

  it("the desktop alone (62b Db2): a partial load still runs, as before", async () => {
    /* 7.2 GB at 12 288 beside an idle desktop: "does not fit", loads 90%. */
    recordModelSize("qwen3:8b", 7_200_000_000, 8_192);
    await card(820_000_000);
    const server = stubServers({
      onLoad: async () => {
        await card(6_480_000_000 + 820_000_000);
        return { size: 7_200_000_000, size_vram: 6_480_000_000 };
      },
    });
    const { result, lines } = await ask();
    expect(result.api).toBe("ollama");
    expect(server.calls).toEqual(["local"]);
    expect(server.paths).not.toContain("unload");
    expect(lines.find((line) => line.step === "llm.gpu-check")?.msg).toMatch(
      /only the desktop holds VRAM, so it loads$/,
    );
  });

  it("…but not when another program came in during that load", async () => {
    recordModelSize("qwen3:8b", 7_200_000_000, 8_192);
    await card(820_000_000);
    const server = stubServers({
      onLoad: async () => {
        await card(5_000_000_000 + 2_400_000_000);
        return { size: 7_200_000_000, size_vram: 5_000_000_000 };
      },
    });
    const error = await ask().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GpuFullError);
    expect(server.calls).toEqual([]);
    expect(server.paths).toContain("unload");
  });

  it("a load that cannot be made refuses nothing: the call loads it itself", async () => {
    await card(800_000_000);
    const server = stubServers({ load: "fails" });
    const { result, lines } = await ask();
    expect(result.api).toBe("ollama");
    expect(server.calls).toEqual(["local"]);
    expect(
      lines.find((line) => line.step === "llm.load" && line.phase === "end"),
    ).toMatchObject({ ok: false });
  });

  it("no counters, or a model already loaded: no load ahead of the call", async () => {
    const server = stubServers();
    await ask();
    expect(server.paths.some((path) => path.startsWith("load"))).toBe(false);
  });
});

describe("an answer the local model stopped writing (63e, F11)", () => {
  const CUT =
    '{\n  "found": true,\n  "name": "Lemon Bars",\n  "ingredients": [\n    "Shortbread Crust:",\n    "1 cup (16 Tbsp; 226g) unsalt';

  it('done: false with text is the runner stopping, not "not JSON" — and the model is unloaded', async () => {
    const server = stubServers({
      chat: { done: false, message: { role: "assistant", content: CUT } },
    });
    const error = await ask().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).kind).toBe("model");
    expect((error as LlmError).runnerFailed).toBe(true);
    expect((error as Error).message).toMatch(
      new RegExp(
        `^the local model qwen3:8b stopped mid-answer after \\d+ s \\(${CUT.length} characters; done: false\\) — its runner likely failed; the model is unloaded$`,
      ),
    );
    expect((error as Error).message).not.toMatch(/not JSON/);
    expect(server.paths).toContain("unload");
  });

  it("says where the model sat when it was partly on the CPU", async () => {
    /* Loaded already, 91% on the GPU (no load of ours to refuse). */
    await card(8_486_461_440);
    const loadedSpilled = stubServers({
      onLoad: () => SPILLED,
      chat: {
        done: false,
        eval_count: 184,
        message: { role: "assistant", content: CUT },
      },
    });
    /* Put the model in `/api/ps`, as someone else's load would. */
    await fetch(`${MODEL_URL}/api/generate`, {
      method: "POST",
      body: JSON.stringify({ options: { num_ctx: 8_192 } }),
    });
    const error = await ask().catch((caught: unknown) => caught);
    expect((error as LlmError).gpu).toBe(91);
    expect((error as Error).message).toMatch(
      /^the local model qwen3:8b stopped mid-answer after \d+ s \(184 tokens, \d+ characters; done: false\) while running 91% on the GPU, the rest on the CPU — its runner likely failed; the model is unloaded$/,
    );
    expect((error as Error).message.length).toBeLessThan(200);
    expect(loadedSpilled.paths).toContain("unload");
  });

  it("an answer cut at the limit says so, with its numbers", async () => {
    stubServers({
      chat: {
        done: true,
        done_reason: "length",
        prompt_eval_count: 1_923,
        eval_count: 6_269,
        message: { role: "assistant", content: '{"found": true, "name": "Le' },
      },
    });
    const error = await ask().catch((caught: unknown) => caught);
    expect((error as LlmError).kind).toBe("model");
    expect((error as Error).message).toMatch(
      /^the local model qwen3:8b's answer was cut off at its limit \(done_reason: length\) after 6269 tokens, 27 characters in \d+ s — the JSON never finished; num_ctx was 8192$/,
    );
  });

  it("a long answer that is not JSON says its excerpt is an excerpt", () => {
    const long = `{"found": ${"x".repeat(400)}`;
    let message = "";
    try {
      parseJsonAnswer(long);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe(
      `the local model's answer is not JSON: ${long.slice(0, JSON_EXCERPT_CHARS)}… (the first ${JSON_EXCERPT_CHARS} of ${long.length} characters)`,
    );
    expect(() => parseJsonAnswer("nope")).toThrow(
      "the local model's answer is not JSON: nope",
    );
  });
});
