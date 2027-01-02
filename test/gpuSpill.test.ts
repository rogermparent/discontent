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

import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GpuFullError,
  JSON_EXCERPT_CHARS,
  LlmError,
  RELOAD_HEADROOM_BYTES,
  UNLOAD_WARNING_KIND,
  chatJson,
  checkGpuFit,
  gpuFullMessage,
  onGpuLine,
  parseJsonAnswer,
  watchLoadedModels,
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
import { jobContext } from "../websites/recipe-website/editor/controller/jobs/context";
import { chatTools } from "../websites/recipe-website/editor/controller/llm/tools";
import {
  laneState,
  runningLane,
  thisMachine,
} from "../websites/recipe-website/editor/controller/llm/gpuLane";
import os from "os";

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
        { ...LOCAL, url: "http://gpu.lan:11434" },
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

/** A request that never answers: it rejects when its signal aborts. */
function hung(init?: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    const signal = init?.signal;
    if (!signal) return;
    if (signal.aborted) return reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
}

/**
 * A stand-in Ollama with `loaded` in `/api/ps` (nothing, by default). A
 * load (`/api/generate` with no `keep_alive: 0`) runs `onLoad` and lists
 * what it answers; an unload takes the model out (unless `unloadSticks`);
 * `/api/chat` answers `chat`. `hang` leaves the load or the chat
 * unanswered until its signal aborts; `load: "unlisted"` answers the load
 * and never lists the model. And the Claude API.
 */
function stubServers({
  onLoad,
  load = "ok",
  chat = { done: true, message: { content: '{"ok":true}' } },
  loaded: initial = [],
  unloadSticks = false,
  hang,
}: {
  onLoad?: () => Promise<LoadedModel> | LoadedModel;
  load?: "ok" | "fails" | "unlisted";
  chat?: Record<string, unknown>;
  loaded?: LoadedModel[];
  unloadSticks?: boolean;
  hang?: "load" | "chat";
} = {}): Server {
  const server: Server = { paths: [], calls: [] };
  let loaded: LoadedModel[] = [...initial];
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
          model?: string;
          keep_alive?: unknown;
          options?: { num_ctx?: number };
        };
        if (body.keep_alive === 0) {
          server.paths.push(`unload ${body.model}`);
          if (!unloadSticks) {
            loaded = loaded.filter((entry) => entry.name !== body.model);
          }
          return json({ done: true, done_reason: "unload" });
        }
        server.paths.push(`load@${body.options?.num_ctx}`);
        if (hang === "load") {
          loaded = [{ name: "qwen3:8b", ...SPILLED }];
          return hung(init);
        }
        if (load === "fails") return json({ error: "no" }, 500);
        const landed = await onLoad?.();
        if (load !== "unlisted") {
          loaded = [
            ...loaded.filter((entry) => entry.name !== "qwen3:8b"),
            {
              name: "qwen3:8b",
              size: SEEN_8192,
              size_vram: SEEN_8192,
              ...landed,
            },
          ];
        }
        return json({ done: true, done_reason: "load" });
      }
      if (where === "/api/chat") {
        server.paths.push(where);
        server.calls.push("local");
        if (hang === "chat") return hung(init);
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
    /* The look, and — holding the line — what of ours is loaded: nothing. */
    expect(server.paths).toEqual(["/api/ps", "/api/tags", "/api/ps"]);
  });

  it("refused where there is no card to read too (no counters)", async () => {
    await running("parakeet-cli");
    const server = stubServers();
    const error = await ask().catch((caught: unknown) => caught);
    expect((error as Error).message).toBe(
      "the transcription lane is running (parakeet-cli), so qwen3:8b is not run beside it",
    );
    expect(server.paths).toEqual(["/api/ps"]);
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

/*
 * 65d (Roger's e61-a04, "Pause transcription as before"): with no Claude
 * key, Auto stays local, and a configured GPU acquire hook may still pause
 * the lane. The hook runs at the `gpu` grant, before 63e's lane check — so
 * the guard refuses only a lane still running once the hook has run, and
 * with no hook it refuses as it did. The hook here is a stand-in: a shell
 * line that marks the stand-in lane process stopped (or does nothing), in
 * this test's own `/proc` and queue directories.
 */
describe("the GPU acquire hook before the lane guard (65d, e61-a04)", () => {
  beforeEach(() => {
    /* A spell of this test's own: the hook runs at its first grant. */
    vi.stubEnv("RECIPE_QUEUE_DIR", join(dir, "queue"));
    vi.stubEnv("RECIPE_GPU_RELEASE_CMD", "");
  });

  it("a hook that pauses the lane runs first, and the call goes ahead locally", async () => {
    await running("parakeet-cli");
    const marks = join(dir, "hook.log");
    const stat = join(dir, "proc", "11", "stat");
    vi.stubEnv(
      "RECIPE_GPU_ACQUIRE_CMD",
      `echo acquire >> "${marks}"; printf '11 (parakeet-cli) T 1 11\\n' > "${stat}"`,
    );
    const server = stubServers();
    const chosen = await autoChosen(false);
    const { result, lines } = await withChosenModel(chosen, () => ask());
    expect(result.api).toBe("ollama");
    expect(server.calls).toEqual(["local"]);
    expect(await readFile(marks, "utf8")).toBe("acquire\n");
    expect(
      lines.find((line) => line.step === "gpu.hook" && line.phase === "end")
        ?.data,
    ).toMatchObject({ hook: "acquire", exit: 0 });
    /* Never a second decision: nothing was refused. */
    expect(
      lines.filter(
        (line) => line.step === "model.choose" && line.data?.again === true,
      ),
    ).toEqual([]);
  });

  it("a hook that leaves the lane running: it ran, and then the guard refuses", async () => {
    await running("parakeet-cli");
    const marks = join(dir, "hook.log");
    vi.stubEnv("RECIPE_GPU_ACQUIRE_CMD", `echo acquire >> "${marks}"`);
    const server = stubServers();
    const chosen = await autoChosen(false);
    const error = await withChosenModel(chosen, () =>
      ask().catch((caught: unknown) => caught),
    );
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as GpuFullError).fit.lane).toBe("parakeet-cli");
    expect(await readFile(marks, "utf8")).toBe("acquire\n");
    expect(server.calls).toEqual([]);
  });

  it("no hook: the guard stands, and nothing is paused", async () => {
    await running("parakeet-cli");
    vi.stubEnv("RECIPE_GPU_ACQUIRE_CMD", "");
    const server = stubServers();
    const chosen = await autoChosen(false);
    const error = await withChosenModel(chosen, () =>
      ask().catch((caught: unknown) => caught),
    );
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as GpuFullError).fit.lane).toBe("parakeet-cli");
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
    /* The look, the load, where it landed, the unload and that it took —
     * and no chat. */
    expect(server.paths).toEqual([
      "/api/ps",
      "load@8192",
      "/api/ps",
      "unload qwen3:8b",
      "/api/ps",
    ]);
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
    expect(server.paths).toContain("unload qwen3:8b");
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
    expect(server.paths).not.toContain("unload qwen3:8b");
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
    expect(server.paths).not.toContain("unload qwen3:8b");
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
    expect(server.paths).toContain("unload qwen3:8b");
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
        `^the local model qwen3:8b stopped mid-answer after \\d+ s \\(${CUT.length} characters; done: false\\) — its runner likely failed; unloading the model$`,
      ),
    );
    expect((error as Error).message).not.toMatch(/not JSON/);
    expect(server.paths).toContain("unload qwen3:8b");
  });

  it("says where the model sat when it was partly on the CPU", async () => {
    /* Loaded already beside the desktop alone, 90% on the GPU (Db2: it
     * runs as it is). */
    await card(6_480_000_000 + 820_000_000);
    const desktop = stubServers({
      loaded: [
        {
          name: "qwen3:8b",
          size: 7_200_000_000,
          size_vram: 6_480_000_000,
          context_length: 8_192,
        },
      ],
      chat: {
        done: false,
        eval_count: 184,
        message: { role: "assistant", content: CUT },
      },
    });
    const error = await ask().catch((caught: unknown) => caught);
    expect((error as LlmError).gpu).toBe(90);
    expect((error as Error).message).toMatch(
      /^the local model qwen3:8b stopped mid-answer after \d+ s \(184 tokens, \d+ characters; done: false\) while running 90% on the GPU, the rest on the CPU — its runner likely failed; unloading the model$/,
    );
    expect((error as Error).message.length).toBeLessThan(200);
    expect(desktop.paths).toContain("unload qwen3:8b");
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

/* ------------------------------------------------------------------ */
/* The review of #25                                                     */
/* ------------------------------------------------------------------ */

/** Processes under `RECIPE_PROC_DIR`: comm, state and command line each. */
async function processes(
  list: { pid: number; comm: string; state?: string; argv?: string[] }[],
) {
  const proc = join(dir, "proc");
  await rm(proc, { recursive: true, force: true });
  for (const each of list) {
    await mkdir(join(proc, String(each.pid)), { recursive: true });
    await writeFile(
      join(proc, String(each.pid), "stat"),
      `${each.pid} (${each.comm}) ${each.state ?? "S"} 1 ${each.pid}\n`,
    );
    await writeFile(
      join(proc, String(each.pid), "cmdline"),
      `${(each.argv ?? [each.comm]).join("\0")}\0`,
    );
  }
  await mkdir(proc, { recursive: true });
  vi.stubEnv("RECIPE_PROC_DIR", proc);
  return proc;
}

/** The lane as it runs here: a node driver, and one child per chunk. */
const DRIVER = {
  pid: 20,
  comm: "node",
  argv: ["/usr/bin/node", "/opt/asr/parakeet-driver.mjs", "--model", "m"],
};

describe("the lane's signature (63e review)", () => {
  it("a driver whose command line names parakeet is the lane, between its chunks too", async () => {
    await processes([
      { pid: 10, comm: "node", argv: ["node", "server.js"] },
      DRIVER,
    ]);
    expect(await laneState({})).toEqual({ running: "parakeet-driver.mjs" });
    /* The comm alone would have read this as idle. */
    expect(await runningLane(undefined, {})).toBeUndefined();
  });

  it("the comm still matches; a paused lane is stopped, not running; a zombie is nothing", async () => {
    await processes([{ pid: 11, comm: "parakeet-cli" }]);
    expect(await laneState({})).toEqual({ running: "parakeet-cli" });
    await processes([{ ...DRIVER, state: "T" }]);
    expect(await laneState({})).toEqual({ stopped: "parakeet-driver.mjs" });
    await processes([{ ...DRIVER, state: "Z" }]);
    expect(await laneState({})).toEqual({});
  });

  it("RECIPE_GPU_BUSY_PROCESSES replaces it: a comm cut at 15 characters, or a command-line word", async () => {
    const env = {
      RECIPE_GPU_BUSY_PROCESSES: "whisper-server-long, diarize.py",
    };
    await processes([DRIVER, { pid: 30, comm: "whisper-server-" }]);
    expect(await laneState(env)).toEqual({
      running: "whisper-server-long",
    });
    await processes([
      { pid: 31, comm: "python3", argv: ["python3", "/opt/x/diarize.py"] },
    ]);
    expect(await laneState(env)).toEqual({ running: "diarize.py" });
    expect(await runningLane(async () => ["whisper-server-"], env)).toBe(
      "whisper-server-long",
    );
  });

  it('only "not there" is swallowed: an unreadable process is unknown, not no lane', async () => {
    const proc = await processes([]);
    expect(await laneState({})).toEqual({});
    /* A `stat` that cannot be read as a file (EISDIR here; EACCES in life). */
    await mkdir(join(proc, "40", "stat"), { recursive: true });
    expect(await laneState({})).toEqual({ unreadable: true });
    /* No /proc at all (the suite, another OS): nothing running. */
    vi.stubEnv("RECIPE_PROC_DIR", join(dir, "no-such"));
    expect(await laneState({})).toEqual({});
  });

  it("an unreadable process list is said, and the call goes on its numbers", async () => {
    const proc = await processes([]);
    await mkdir(join(proc, "40", "stat"), { recursive: true });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubServers();
    const { lines } = await ask();
    expect(
      lines.find(
        (line) => line.step === "llm.gpu-check" && line.level === "warn",
      )?.msg,
    ).toMatch(/^could not read the process list/);
    warn.mockRestore();
  });

  it("this machine is more than loopback: its name, its addresses, 0.0.0.0", () => {
    expect(thisMachine("http://127.0.0.1:11434")).toBe(true);
    expect(thisMachine("http://[::1]:11434")).toBe(true);
    expect(thisMachine("http://0.0.0.0:11434")).toBe(true);
    expect(thisMachine(`http://${os.hostname()}:11434`)).toBe(true);
    const own = Object.values(os.networkInterfaces())
      .flatMap((list) => list ?? [])
      .find((each) => each.family === "IPv4" && !each.internal);
    if (own) expect(thisMachine(`http://${own.address}:11434`)).toBe(true);
    expect(thisMachine("http://gpu.lan:11434")).toBe(false);
    expect(thisMachine("http://203.0.113.20:11434")).toBe(false);
    expect(thisMachine("not a url")).toBe(false);
  });
});

describe("nothing of ours stays loaded beside the lane (63e review 1)", () => {
  const RESIDENT: LoadedModel = {
    name: "qwen3.5:9b",
    size: 5_900_000_000,
    size_vram: 5_900_000_000,
  };

  it("a lane refusal unloads what Ollama has loaded — ours, whichever job loaded it", async () => {
    await card(1_090_150_400 + 5_900_000_000);
    await processes([DRIVER]);
    const server = stubServers({ loaded: [RESIDENT] });
    const error = await ask().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as GpuFullError).fit.lane).toBe("parakeet-driver.mjs");
    expect(server.paths).toContain("unload qwen3.5:9b");
    expect(server.calls).toEqual([]);
  });

  it("an unload that does not take is said, in the log and the result", async () => {
    await processes([DRIVER]);
    stubServers({ loaded: [RESIDENT], unloadSticks: true });
    const { log, lines } = memoryJobLog();
    await chatJson({
      system: "s",
      user: "u",
      schema: { type: "object" },
      config: LOCAL,
      numCtx: 8_192,
      job: { log },
    }).catch(() => undefined);
    expect(
      lines.find((line) => line.step === "llm.unload" && line.level === "warn")
        ?.msg,
    ).toBe(
      'qwen3.5:9b is still loaded after the unload request — run "ollama stop qwen3.5:9b"',
    );
    expect(log.surfaced.join("\n")).toContain(
      "local model qwen3.5:9b could not be unloaded",
    );
    expect(UNLOAD_WARNING_KIND).toBe("llm.unload");
  });

  it("the tool-calling path (the curator's local loop) is refused the same way", async () => {
    await processes([DRIVER]);
    const server = stubServers({ loaded: [RESIDENT] });
    const { log } = memoryJobLog();
    const error = await chatTools({
      system: "You are the curator.",
      messages: [{ role: "user", text: "find me a chili" }],
      tools: [],
      config: { ...LOCAL, model: "qwen3.5:9b" },
      numCtx: 8_192,
      job: { log },
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as Error).message).toMatch(
      /^the transcription lane is running \(parakeet-driver\.mjs\), so qwen3\.5:9b is not run beside it/,
    );
    expect(server.calls).toEqual([]);
    expect(server.paths).toContain("unload qwen3.5:9b");
  });

  it("the watcher: while a model stays loaded, the lane appearing unloads it — and the watch ends", async () => {
    await processes([]);
    const server = stubServers({ loaded: [RESIDENT] });
    const unloaded = new Promise<{ names: string[]; lane: string }>(
      (resolve) => {
        watchLoadedModels(LOCAL, {
          intervalMs: 10,
          onUnload: (names, lane) => resolve({ names, lane }),
        });
      },
    );
    /* A few looks with nothing running: nothing is unloaded. */
    await vi.waitFor(() =>
      expect(
        server.paths.filter((path) => path === "/api/ps").length,
      ).toBeGreaterThan(2),
    );
    expect(server.paths.some((path) => path.startsWith("unload"))).toBe(false);
    await processes([DRIVER]);
    expect(await unloaded).toEqual({
      names: ["qwen3.5:9b"],
      lane: "parakeet-driver.mjs",
    });
    /* Nothing loaded now: the next look ends the watch. */
    await new Promise((resolve) => setTimeout(resolve, 60));
    const asked = server.paths.length;
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(server.paths.length).toBe(asked);
  });

  it("the watcher counts a paused lane too: it still holds its VRAM", async () => {
    await processes([{ ...DRIVER, state: "T" }]);
    stubServers({ loaded: [RESIDENT] });
    const unloaded = await new Promise<string[]>((resolve) => {
      watchLoadedModels(LOCAL, {
        intervalMs: 10,
        onUnload: (names) => resolve(names),
      });
    });
    expect(unloaded).toEqual(["qwen3.5:9b"]);
  });

  it("the watcher never starts with nothing loaded, and one per server", async () => {
    const server = stubServers();
    const stop = watchLoadedModels(LOCAL, { intervalMs: 10 });
    expect(watchLoadedModels(LOCAL, { intervalMs: 10 })).toBe(stop);
    /* The first look, however busy the machine is; then no other. */
    await vi.waitFor(() => expect(server.paths).not.toEqual([]), {
      timeout: 5000,
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(server.paths).toEqual(["/api/ps"]);
    stop();
  });
});

describe("the lane starting after the look (63e review 2)", () => {
  it("during the load: read again after it — unloaded and refused", async () => {
    await card(800_000_000);
    await processes([]);
    const server = stubServers({
      onLoad: async () => {
        await processes([DRIVER]);
        return { size: SEEN_8192, size_vram: SEEN_8192 };
      },
    });
    const error = await ask().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as GpuFullError).fit.lane).toBe("parakeet-driver.mjs");
    expect(server.calls).toEqual([]);
    expect(server.paths).toContain("unload qwen3:8b");
  });

  it("during the call: aborted on sight, unloaded, and Auto reads with Claude", async () => {
    vi.stubEnv("RECIPE_GPU_LANE_POLL_MS", "10");
    await processes([]);
    const server = stubServers({
      hang: "chat",
      loaded: [{ name: "qwen3:8b", size: SEEN_8192, size_vram: SEEN_8192 }],
    });
    const chosen = await autoChosen();
    const asked = withChosenModel(chosen, () => ask());
    await vi.waitFor(() => expect(server.calls).toEqual(["local"]));
    await processes([DRIVER]);
    const { result, lines } = await asked;
    expect(result.api).toBe("anthropic");
    expect(server.calls).toEqual(["local", "claude"]);
    expect(server.paths).toContain("unload qwen3:8b");
    expect(
      lines.find(
        (line) =>
          line.step === "model.choose" &&
          line.phase === "end" &&
          line.data?.again === true,
      )?.data,
    ).toMatchObject({ use: "claude", lane: "parakeet-driver.mjs" });
  });

  it("during the call, Local: stopped with the reason", async () => {
    vi.stubEnv("RECIPE_GPU_LANE_POLL_MS", "10");
    await processes([]);
    const server = stubServers({ hang: "chat" });
    const asked = ask().catch((caught: unknown) => caught);
    await vi.waitFor(() => expect(server.calls).toEqual(["local"]));
    await processes([DRIVER]);
    const error = await asked;
    expect(error).toBeInstanceOf(GpuFullError);
    expect((error as Error).message).toBe(
      "the transcription lane started (parakeet-driver.mjs) while qwen3:8b was answering — the call was stopped and the model unloaded",
    );
  });

  it("the caller's own cancel during a call is still the caller's", async () => {
    vi.stubEnv("RECIPE_GPU_LANE_POLL_MS", "10");
    const server = stubServers({ hang: "chat" });
    const stop = new AbortController();
    const { log } = memoryJobLog();
    const asked = chatJson({
      system: "s",
      user: "u",
      schema: { type: "object" },
      config: LOCAL,
      numCtx: 8_192,
      job: { log },
      signal: stop.signal,
    }).catch((caught: unknown) => caught);
    await vi.waitFor(() => expect(server.calls).toEqual(["local"]));
    stop.abort(new Error("stopped by you"));
    const error = await asked;
    expect(error).not.toBeInstanceOf(GpuFullError);
    expect((error as Error).message).toBe("stopped by you");
  });
});

describe('"already loaded" is this context, wholly on the GPU (63e review 3)', () => {
  it("another context is a load: checked, with the entry's own VRAM as room", async () => {
    const check = await checkGpuFit(LOCAL, {
      probes: probes({
        vram: async () => ({
          usedBytes: 800_000_000 + 5_600_000_000,
          totalBytes: TOTAL,
        }),
        loaded: async () => [
          {
            name: "qwen3:8b",
            size: 5_600_000_000,
            size_vram: 5_600_000_000,
            context_length: 4_096,
          },
        ],
      }),
      numCtx: 12_288,
      env: {},
    });
    expect(check).toMatchObject({
      verdict: "fits",
      fit: { othersBytes: 800_000_000, sizeFrom: "loaded" },
    });
    /* The same context: no load, no check. */
    expect(
      await checkGpuFit(LOCAL, {
        probes: probes({
          loaded: async () => [
            {
              name: "qwen3:8b",
              size: SEEN_8192,
              size_vram: SEEN_8192,
              context_length: 8_192,
            },
          ],
        }),
        numCtx: 8_192,
        env: {},
      }),
    ).toEqual({ verdict: "skip", why: "loaded" });
  });

  it("an entry partly on the CPU beside another program is not used as it is", async () => {
    const check = await checkGpuFit(LOCAL, {
      probes: probes({
        vram: async () => ({ usedBytes: 8_486_461_440, totalBytes: TOTAL }),
        loaded: async () => [
          { name: "qwen3:8b", ...SPILLED, context_length: 8_192 },
        ],
      }),
      numCtx: 8_192,
      env: {},
    });
    expect(check).toMatchObject({ verdict: "full", unloadFirst: true });
  });

  it("…but beside the desktop alone it is (Db2)", async () => {
    expect(
      await checkGpuFit(LOCAL, {
        probes: probes({
          vram: async () => ({
            usedBytes: 6_480_000_000 + 820_000_000,
            totalBytes: TOTAL,
          }),
          loaded: async () => [
            {
              name: "qwen3:8b",
              size: 7_200_000_000,
              size_vram: 6_480_000_000,
              context_length: 12_288,
            },
          ],
        }),
        numCtx: 12_288,
        env: {},
      }),
    ).toEqual({ verdict: "skip", why: "loaded" });
  });

  it("on the line: the spilled entry is unloaded, and the call refused", async () => {
    await card(8_486_461_440);
    const server = stubServers({
      loaded: [{ name: "qwen3:8b", ...SPILLED, context_length: 8_192 }],
    });
    const error = await ask().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GpuFullError);
    expect(server.calls).toEqual([]);
    expect(server.paths).toContain("unload qwen3:8b");
  });

  it("on the line: another context is loaded ahead of the call and placed", async () => {
    await card(800_000_000 + 5_600_000_000);
    const server = stubServers({
      loaded: [
        {
          name: "qwen3:8b",
          size: 5_600_000_000,
          size_vram: 5_600_000_000,
          context_length: 4_096,
        },
      ],
    });
    await ask();
    expect(server.paths).toContain("load@8192");
    expect(server.calls).toEqual(["local"]);
  });
});

describe("the load's own failures (63e review 4)", () => {
  /** A call on the line with `probes` over the stubbed server's. */
  async function onLine(given: Partial<GpuFitProbes>, signal?: AbortSignal) {
    const { log, lines } = memoryJobLog();
    let called = 0;
    const outcome = await onGpuLine(
      LOCAL,
      {
        job: jobContext({ log }),
        signal,
        numCtx: 8_192,
        fitProbes: {
          vram: async () => ({ usedBytes: 800_000_000, totalBytes: TOTAL }),
          loaded: async (config) =>
            (
              (await (await fetch(`${config.url}/api/ps`)).json()) as {
                models: LoadedModel[];
              }
            ).models,
          weights: async () => WEIGHTS,
          processes: async () => [],
          ...given,
        },
      },
      async () => {
        called += 1;
        return { result: "answered" };
      },
    ).catch((caught: unknown) => caught);
    return { outcome, called: () => called, lines };
  }

  it("a load that does not finish in time is unloaded and refused", async () => {
    const server = stubServers();
    const { outcome, called } = await onLine({
      preload: async () => "timeout",
    });
    expect(outcome).toBeInstanceOf(GpuFullError);
    expect((outcome as Error).message).toBe(
      "qwen3:8b did not finish loading within 180 s — unloaded rather than run where it may be on the CPU",
    );
    expect(called()).toBe(0);
    expect(server.paths).toContain("unload qwen3:8b");
  });

  it("a model /api/ps does not list after its load is asked once more, then unloaded and refused", async () => {
    const server = stubServers({ load: "unlisted" });
    const { outcome, called } = await onLine({});
    expect((outcome as Error).message).toBe(
      "qwen3:8b was loaded, but /api/ps does not say where — unloaded rather than run where it may be on the CPU",
    );
    expect(called()).toBe(0);
    /* The look, the load, two reads of where it is, the unload, and that it took. */
    expect(server.paths).toEqual([
      "/api/ps",
      "load@8192",
      "/api/ps",
      "/api/ps",
      "unload qwen3:8b",
      "/api/ps",
    ]);
  });

  it("a cancel during the load never leaves the half-loaded model behind", async () => {
    const server = stubServers({ hang: "load" });
    const stop = new AbortController();
    const running = onLine({}, stop.signal);
    await vi.waitFor(() => expect(server.paths).toContain("load@8192"));
    stop.abort(new Error("stopped by you"));
    const { outcome, called } = await running;
    expect((outcome as Error).message).toBe("stopped by you");
    expect(called()).toBe(0);
    expect(server.paths).toContain("unload qwen3:8b");
  });
});

describe("a spill is remembered a while (63e review 6)", () => {
  it("Local: the next call of the job is refused without loading again", async () => {
    recordModelSize("qwen3:8b", SEEN_8192, 8_192);
    await card(1_090_150_400);
    const server = stubServers({
      onLoad: async () => {
        await card(8_486_461_440);
        return SPILLED;
      },
    });
    await ask().catch(() => undefined);
    /* The card as it was at the first look: the check alone would pass. */
    await card(1_090_150_400);
    const again = await ask().catch((caught: unknown) => caught);
    expect(again).toBeInstanceOf(GpuFullError);
    expect((again as Error).message).toMatch(
      /^qwen3:8b loaded only 91% on the GPU .* — unloaded rather than run partly on the CPU \(\d+ s ago; not loaded again yet\)$/,
    );
    expect((again as Error).message.length).toBeLessThan(200);
    expect(server.paths.filter((path) => path.startsWith("load"))).toEqual([
      "load@8192",
    ]);
    /* Another context is another load. */
    resetModelSizes();
  });
});
