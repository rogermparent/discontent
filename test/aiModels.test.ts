// @vitest-environment node
//
// 61a: the model registry (`aiModels`), Auto's look at the GPU (`gpuBusy`,
// in code, no model call) and `modelFor` — free, held by a transcription,
// VRAM held by another program, the model on the CPU, a long queue, no
// Claude key, the Pi — and the `model.choose` step. Every probe is a
// stand-in: no GPU, no `/proc`, no model server.

import { mkdir, mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AUTO_BUSY_WAIT_MS,
  AUTO_GPU_CALL_MS,
  AUTO_HOLDER_LEFT_MIN_MS,
  AUTO_OTHER_VRAM_BYTES,
  aiModels,
  chooseModel,
  estimatedGpuWaitMs,
  gpuBusy,
  gpuBusyProcesses,
  modelFor,
  publicAiModels,
  runningProcessNames,
  type BusyProbes,
} from "../websites/recipe-website/editor/controller/llm/aiModels";
import {
  chosenModel,
  withChosenModel,
  withClaudeRun,
} from "../websites/recipe-website/editor/controller/llm/agentContext";
import type { LlmConfig } from "../websites/recipe-website/editor/controller/llm/client";
import { importLlmConfig } from "../websites/recipe-website/editor/controller/llm/importWithLlm";
import { notesModels } from "../websites/recipe-website/editor/controller/llm/notesSelector";
import { memoryJobLog } from "../websites/recipe-website/editor/controller/jobs/log";
import type { QueueSnapshot } from "../websites/recipe-website/editor/controller/jobs/queue";
import {
  visionConfig,
  photoReader,
} from "../websites/recipe-website/editor/controller/llm/vision";
import {
  MODEL_CHOICES,
  isModelChoice,
} from "../websites/recipe-website/editor/controller/llm/modelChoice";

const LOCAL = {
  RECIPE_LLM_URL: "http://127.0.0.1:11434",
  RECIPE_LLM_MODEL: "qwen3:8b",
} as NodeJS.ProcessEnv;
const BOTH = {
  ...LOCAL,
  RECIPE_LLM_CLAUDE_API_KEY: "sk-ant-test",
} as NodeJS.ProcessEnv;
const PI = {
  RECIPE_LLM_API: "anthropic",
  RECIPE_LLM_API_KEY: "sk-ant-pi",
} as NodeJS.ProcessEnv;
const NOW = 10_000_000;

/** Probes for a free GPU; each test overrides what it needs. */
function probes(over: Partial<BusyProbes> = {}): BusyProbes {
  return {
    processes: async () => ["systemd", "node", "ollama"],
    vram: async () => ({ usedBytes: 800_000_000, totalBytes: 8_573_157_376 }),
    loaded: async () => [],
    gpuQueue: async () => ({ resource: "gpu", waiters: [] }),
    holdsGpu: () => false,
    now: () => NOW,
    ...over,
  };
}

function queue(
  holderSince: number | undefined,
  waiters: ("interactive" | "batch")[] = [],
): QueueSnapshot {
  return {
    resource: "gpu",
    ...(holderSince !== undefined
      ? { holder: { since: holderSince, tier: "interactive" } as never }
      : {}),
    waiters: waiters.map((tier) => ({ tier }) as never),
  };
}

const auto = (env: NodeJS.ProcessEnv, over: Partial<BusyProbes> = {}) =>
  modelFor("import", "auto", {
    env,
    models: aiModels(env),
    probes: probes(over),
  });

describe("the choices", () => {
  it("are auto, local and claude, and nothing else", () => {
    expect(MODEL_CHOICES).toEqual(["auto", "local", "claude"]);
    expect(isModelChoice("claude")).toBe(true);
    expect(isModelChoice("gpt")).toBe(false);
    expect(isModelChoice(undefined)).toBe(false);
    expect(AUTO_BUSY_WAIT_MS).toBe(30_000);
  });
});

describe("aiModels", () => {
  it("a workstation with a local model and no key: local, and Claude off saying why", () => {
    const models = aiModels(LOCAL);
    expect(models.claudeOnly).toBe(false);
    expect(models.local).toMatchObject({
      id: "local",
      label: "Local (qwen3:8b)",
      model: "qwen3:8b",
      available: true,
    });
    expect(models.claude).toEqual({
      id: "claude",
      label: "Claude",
      available: false,
      why: "no Claude API key in this editor (RECIPE_LLM_CLAUDE_API_KEY in editor/.env)",
    });
  });

  it("with RECIPE_LLM_CLAUDE_API_KEY: Claude beside the local model, at the default model", () => {
    const { claude } = aiModels({
      ...BOTH,
      RECIPE_LLM_CLAUDE_MODEL: "claude-haiku-4-5",
    });
    expect(claude).toMatchObject({
      available: true,
      model: "claude-haiku-4-5",
      label: "Claude (claude-haiku-4-5)",
    });
    expect(claude.config).toMatchObject({
      api: "anthropic",
      url: "https://api.anthropic.com",
      apiKey: "sk-ant-test",
    });
  });

  it("the Pi (RECIPE_LLM_API=anthropic): Claude only — no local model, and why", () => {
    const models = aiModels(PI);
    expect(models.claudeOnly).toBe(true);
    expect(models.local).toEqual({
      id: "local",
      label: "Local",
      available: false,
      why: "this editor reads with the Claude API only (RECIPE_LLM_API=anthropic)",
    });
    expect(models.claude).toMatchObject({
      available: true,
      model: "claude-sonnet-5",
    });
    /* With no key the Claude line says what is missing. */
    expect(aiModels({ RECIPE_LLM_API: "anthropic" }).claude.why).toContain(
      "RECIPE_LLM_API_KEY",
    );
  });

  it("nothing set: neither, each with why", () => {
    const models = aiModels({});
    expect(models.local.available).toBe(false);
    expect(models.local.why).toBe("no local model configured (RECIPE_LLM_URL)");
    expect(models.claude.available).toBe(false);
  });

  it("what a page hands the browser carries no config and no key", () => {
    const shown = publicAiModels(aiModels(BOTH));
    expect(JSON.stringify(shown)).not.toContain("sk-ant");
    expect(shown.claude).not.toHaveProperty("config");
    expect(shown.local).not.toHaveProperty("config");
    expect(shown.claude.available).toBe(true);
  });
});

describe("gpuBusy — Auto's look, in code", () => {
  const config: LlmConfig = {
    url: "http://127.0.0.1:11434",
    model: "qwen3:8b",
    api: "ollama",
  };

  it("free: nothing running, little VRAM held, no queue", async () => {
    expect(await gpuBusy(config, { probes: probes() })).toBeUndefined();
  });

  it("the transcription lane running is busy; a stopped (paused) one is not", async () => {
    expect(
      await gpuBusy(config, {
        probes: probes({ processes: async () => ["node", "parakeet-cli"] }),
      }),
    ).toMatchObject({
      cause: "transcription",
      words: "GPU busy: the transcription lane is running (parakeet-cli)",
    });

    const proc = await mkdtemp(join(tmpdir(), "proc-"));
    try {
      const stat = async (pid: number, comm: string, state: string) => {
        await mkdir(join(proc, String(pid)));
        await writeFile(
          join(proc, String(pid), "stat"),
          `${pid} (${comm}) ${state} 1 1 1 0 -1`,
        );
      };
      await stat(10, "node", "S");
      await stat(11, "parakeet-cli", "T");
      await stat(12, "weird) name", "R");
      await mkdir(join(proc, "self"));
      const names = await runningProcessNames(proc);
      expect(names.sort()).toEqual(["node", "weird) name"]);
    } finally {
      await rm(proc, { recursive: true, force: true });
    }
  });

  it("the processes watched come from RECIPE_GPU_BUSY_PROCESSES", () => {
    expect(gpuBusyProcesses({})).toEqual(["parakeet-cli"]);
    expect(
      gpuBusyProcesses({ RECIPE_GPU_BUSY_PROCESSES: " whisper , asr " }),
    ).toEqual(["whisper", "asr"]);
  });

  it("VRAM held by another program, past 2 GiB besides Ollama's own, is busy", async () => {
    const held = await gpuBusy(config, {
      probes: probes({
        vram: async () => ({
          usedBytes: 6_000_000_000 + AUTO_OTHER_VRAM_BYTES,
          totalBytes: 8_573_157_376,
        }),
        /* Ollama's own 6 GB is not another program's. */
        loaded: async () => [
          {
            name: "qwen3.5:9b",
            size: 6_000_000_000,
            size_vram: 6_000_000_000,
          },
        ],
      }),
    });
    expect(held).toMatchObject({ cause: "vram" });
    expect(held?.words).toBe("GPU busy: another program holds ~2.1 GB of VRAM");

    /* The same VRAM, all of it Ollama's: free. */
    expect(
      await gpuBusy(config, {
        probes: probes({
          vram: async () => ({
            usedBytes: 7_000_000_000,
            totalBytes: 8_573_157_376,
          }),
          loaded: async () => [
            { name: "qwen3.5:9b", size: 6.5e9, size_vram: 6.5e9 },
          ],
        }),
      }),
    ).toBeUndefined();
  });

  it("the model loaded partly on the CPU is busy", async () => {
    expect(
      await gpuBusy(config, {
        probes: probes({
          loaded: async () => [
            { name: "qwen3:8b", size: 8_000_000_000, size_vram: 6_000_000_000 },
          ],
        }),
      }),
    ).toMatchObject({
      cause: "cpu",
      words: "GPU busy: qwen3:8b sits 75% on the GPU, the rest on the CPU",
      data: { gpu: 75 },
    });
  });

  it("a GPU queue whose wait passes 30 s is busy; a short one is not; a held slot is not asked", async () => {
    const long = await gpuBusy(config, {
      probes: probes({
        gpuQueue: async () => queue(NOW, ["interactive"]),
      }),
    });
    expect(long).toMatchObject({ cause: "queue", data: { waitMs: 60_000 } });
    expect(long?.words).toBe(
      "GPU busy: the queue's wait is about 60 s (a call holds it, 1 waiting)",
    );

    expect(
      await gpuBusy(config, {
        probes: probes({ gpuQueue: async () => queue(NOW - 10_000) }),
      }),
    ).toBeUndefined();

    let asked = false;
    expect(
      await gpuBusy(config, {
        probes: probes({
          holdsGpu: () => true,
          gpuQueue: async () => {
            asked = true;
            return queue(NOW, ["interactive", "interactive"]);
          },
        }),
      }),
    ).toBeUndefined();
    expect(asked).toBe(false);
  });

  it("a model on another host: its GPU is not read — only the queue", async () => {
    const remote: LlmConfig = { ...config, url: "http://gpu.lan:11434" };
    const looked: string[] = [];
    expect(
      await gpuBusy(remote, {
        probes: probes({
          processes: async () => {
            looked.push("processes");
            return ["parakeet-cli"];
          },
          vram: async () => {
            looked.push("vram");
            return { usedBytes: 8e9, totalBytes: 8.5e9 };
          },
          loaded: async () => {
            looked.push("loaded");
            return [];
          },
        }),
      }),
    ).toBeUndefined();
    expect(looked).toEqual([]);
  });

  it("a probe that throws is not busy", async () => {
    expect(
      await gpuBusy(config, {
        probes: probes({
          processes: async () => {
            throw new Error("no /proc");
          },
          vram: async () => {
            throw new Error("no drm");
          },
          gpuQueue: async () => {
            throw new Error("no queue");
          },
        }),
      }),
    ).toBeUndefined();
  });

  it("Ollama's /api/ps unanswered: its own VRAM is unknown, so the VRAM rule is not asked (61a review)", async () => {
    let vramRead = false;
    const full = {
      vram: async () => {
        vramRead = true;
        return { usedBytes: 7_000_000_000, totalBytes: 8_573_157_376 };
      },
    };
    /* 7 GB used, all of it maybe Ollama's own model: not busy. */
    expect(
      await gpuBusy(config, {
        probes: probes({ ...full, loaded: async () => undefined }),
      }),
    ).toBeUndefined();
    expect(vramRead).toBe(false);
    /* A probe that throws reads the same. */
    expect(
      await gpuBusy(config, {
        probes: probes({
          ...full,
          loaded: async () => {
            throw new Error("ollama down");
          },
        }),
      }),
    ).toBeUndefined();
    expect(vramRead).toBe(false);
    /* Answered with nothing loaded: the 7 GB is another program's. */
    expect(
      await gpuBusy(config, {
        probes: probes({ ...full, loaded: async () => [] }),
      }),
    ).toMatchObject({ cause: "vram" });
    expect(vramRead).toBe(true);
  });
});

describe("estimatedGpuWaitMs", () => {
  it("what is left of the holder's call (at least 5 s), and a call per waiter ahead", () => {
    expect(estimatedGpuWaitMs(queue(undefined), "interactive", NOW)).toBe(0);
    expect(estimatedGpuWaitMs(queue(NOW - 10_000), "interactive", NOW)).toBe(
      AUTO_GPU_CALL_MS - 10_000,
    );
    expect(estimatedGpuWaitMs(queue(NOW - 120_000), "interactive", NOW)).toBe(
      AUTO_HOLDER_LEFT_MIN_MS,
    );
    /* A batch waiter is behind an interactive call; not behind a batch one. */
    expect(
      estimatedGpuWaitMs(
        queue(undefined, ["batch", "batch"]),
        "interactive",
        NOW,
      ),
    ).toBe(0);
    expect(
      estimatedGpuWaitMs(
        queue(undefined, ["batch", "interactive"]),
        "batch",
        NOW,
      ),
    ).toBe(2 * AUTO_GPU_CALL_MS);
  });
});

describe("modelFor('import', choice)", () => {
  it("Auto, the GPU free: the local model", async () => {
    expect(await auto(BOTH)).toMatchObject({
      task: "import",
      choice: "auto",
      from: "settings",
      use: "local",
      why: "gpu-free",
      reason: "the GPU is free — reading locally",
      config: { model: "qwen3:8b", api: "ollama" },
    });
  });

  it("Auto, the transcription lane running: Claude, and why", async () => {
    const decision = await auto(BOTH, {
      processes: async () => ["parakeet-cli"],
    });
    expect(decision).toMatchObject({
      use: "claude",
      why: "gpu-busy",
      reason:
        "GPU busy: the transcription lane is running (parakeet-cli) — reading with Claude",
      busy: { cause: "transcription" },
      config: { api: "anthropic", model: "claude-sonnet-5" },
    });
  });

  it("Auto, the model on the CPU, or a long wait: Claude", async () => {
    expect(
      await auto(BOTH, {
        loaded: async () => [{ name: "qwen3:8b", size: 6e9, size_vram: 3e9 }],
      }),
    ).toMatchObject({ use: "claude", busy: { cause: "cpu" } });
    expect(
      await auto(BOTH, {
        gpuQueue: async () => queue(NOW, ["interactive", "interactive"]),
      }),
    ).toMatchObject({ use: "claude", busy: { cause: "queue" } });
  });

  it("Auto, busy and no Claude key: stays local, and says so", async () => {
    expect(
      await auto(LOCAL, { processes: async () => ["parakeet-cli"] }),
    ).toMatchObject({
      use: "local",
      why: "busy-no-claude",
      reason:
        "GPU busy: the transcription lane is running (parakeet-cli), and no Claude API key here — reading locally",
    });
  });

  it("Auto on the Pi is Claude, with no look at a GPU", async () => {
    let looked = false;
    expect(
      await auto(PI, {
        processes: async () => {
          looked = true;
          return [];
        },
      }),
    ).toMatchObject({
      use: "claude",
      why: "claude-only",
      reason: "this editor reads with the Claude API only",
    });
    expect(looked).toBe(false);
  });

  it("Auto with no local model but a key: Claude; with neither: none", async () => {
    const keyOnly = { RECIPE_LLM_CLAUDE_API_KEY: "sk-ant-x" };
    expect(await auto(keyOnly)).toMatchObject({
      use: "claude",
      why: "no-local",
    });
    expect(await auto({})).toMatchObject({
      use: "none",
      why: "none",
      reason: "no model is set up in this editor",
    });
  });

  it("Local or Claude as asked, whatever the GPU", async () => {
    const busy = probes({ processes: async () => ["parakeet-cli"] });
    expect(
      await modelFor("import", "local", {
        explicit: true,
        models: aiModels(BOTH),
        probes: busy,
      }),
    ).toMatchObject({
      use: "local",
      from: "request",
      why: "chosen",
      reason: "Local was chosen",
    });
    expect(
      await modelFor("import", "claude", {
        explicit: true,
        models: aiModels(BOTH),
        probes: probes(),
      }),
    ).toMatchObject({ use: "claude", why: "chosen" });
  });

  it("an explicit choice that is not set up here is usage, saying why", async () => {
    await expect(
      modelFor("import", "claude", {
        explicit: true,
        models: aiModels(LOCAL),
        probes: probes(),
      }),
    ).rejects.toMatchObject({
      code: "usage",
      message:
        "Claude can't read this import: no Claude API key in this editor (RECIPE_LLM_CLAUDE_API_KEY in editor/.env).",
    });
    await expect(
      modelFor("import", "local", {
        explicit: true,
        models: aiModels(PI),
        probes: probes(),
      }),
    ).rejects.toMatchObject({ code: "usage" });
  });

  it("a Settings choice that is gone falls back to Auto's rule, and says so", async () => {
    const decision = await modelFor("import", "claude", {
      models: aiModels(LOCAL),
      probes: probes(),
    });
    expect(decision).toMatchObject({
      use: "local",
      why: "fallback",
      from: "settings",
    });
    expect(decision.reason).toMatch(
      /^Settings say Claude, but no Claude API key in this editor .* — the GPU is free — reading locally$/,
    );
    expect(decision.reason.length).toBeLessThanOrEqual(200);
  });

  it("a photo with no local vision model: Auto reads it with Claude; Local is usage", async () => {
    const photo = {
      vision: true,
      localVision: () => undefined,
      models: aiModels(BOTH),
      probes: probes(),
    };
    expect(await modelFor("import", "auto", photo)).toMatchObject({
      use: "claude",
      why: "no-local",
    });
    await expect(
      modelFor("import", "local", { ...photo, explicit: true }),
    ).rejects.toMatchObject({
      code: "usage",
      message: expect.stringContaining("RECIPE_LLM_VISION_MODEL"),
    });
    /* With one, Auto is the local model as for text. */
    expect(
      await modelFor("import", "auto", {
        ...photo,
        localVision: () => ({
          url: "http://127.0.0.1:11434",
          model: "qwen2.5vl:7b",
          api: "ollama",
        }),
      }),
    ).toMatchObject({ use: "local" });
  });

  it("a curator run on Claude (58h): its Claude, whatever the choice", async () => {
    const claude: LlmConfig = {
      url: "https://api.anthropic.com",
      model: "claude-sonnet-5",
      api: "anthropic",
      apiKey: "sk-ant-run",
    };
    const decision = await withClaudeRun(claude, () =>
      modelFor("import", "local", {
        explicit: true,
        models: aiModels(BOTH),
        probes: probes(),
      }),
    );
    expect(decision).toMatchObject({
      use: "claude",
      why: "claude-run",
      config: { apiKey: "sk-ant-run" },
    });
    expect(
      await withClaudeRun(undefined, () =>
        modelFor("import", "auto", {
          models: aiModels(BOTH),
          probes: probes(),
        }),
      ),
    ).toMatchObject({ use: "none", why: "claude-run" });
  });
});

describe("chooseModel — one job step", () => {
  it("logs model.choose with the choice, the model used and why", async () => {
    const { log, lines } = memoryJobLog();
    await chooseModel("import", "auto", {
      models: aiModels(BOTH),
      probes: probes({ processes: async () => ["parakeet-cli"] }),
      job: { log },
    });
    const end = lines.find(
      (line) => line.step === "model.choose" && line.phase === "end",
    );
    expect(end).toMatchObject({ ok: true });
    expect(end?.data).toMatchObject({
      task: "import",
      choice: "auto",
      from: "settings",
      use: "claude",
      model: "claude-sonnet-5",
      why: "gpu-busy",
      busy: "transcription",
      process: "parakeet-cli",
    });
    /* Never the key. */
    expect(JSON.stringify(lines)).not.toContain("sk-ant");
  });

  it("an explicit choice that is not there fails the step", async () => {
    const { log, lines } = memoryJobLog();
    await expect(
      chooseModel("import", "claude", {
        explicit: true,
        models: aiModels(LOCAL),
        probes: probes(),
        job: { log },
      }),
    ).rejects.toMatchObject({ code: "usage" });
    expect(
      lines.find(
        (line) => line.step === "model.choose" && line.phase === "end",
      ),
    ).toMatchObject({ ok: false });
  });
});

describe("the chosen model, inside a job", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("importLlmConfig and visionConfig answer it; outside, the environment's", () => {
    vi.stubEnv("RECIPE_LLM_URL", "http://127.0.0.1:11434");
    vi.stubEnv("RECIPE_LLM_VISION_MODEL", "qwen2.5vl:7b");
    const claude: LlmConfig = {
      url: "https://api.anthropic.com",
      model: "claude-sonnet-5",
      api: "anthropic",
      apiKey: "sk-ant-x",
    };
    expect(chosenModel()).toBeUndefined();
    expect(importLlmConfig()?.api).toBe("ollama");
    expect(visionConfig()?.model).toBe("qwen2.5vl:7b");
    withChosenModel({ use: "claude", config: claude }, () => {
      expect(importLlmConfig()).toBe(claude);
      /* Claude reads the photos itself: not the local vision model. */
      expect(visionConfig()).toBe(claude);
    });
    withChosenModel({ use: "none" }, () => {
      expect(importLlmConfig()).toBeUndefined();
      expect(visionConfig()).toBeUndefined();
    });
    withChosenModel(
      {
        use: "local",
        config: {
          ...claude,
          api: "ollama",
          url: "http://127.0.0.1:11434",
          model: "qwen3:8b",
        },
      },
      () => {
        expect(visionConfig()?.model).toBe("qwen2.5vl:7b");
      },
    );
  });

  it("the notes selector asks only the chosen Claude, or none — never the local model Auto routed around (D2)", () => {
    vi.stubEnv("RECIPE_LLM_API", "");
    vi.stubEnv("RECIPE_LLM_URL", "http://127.0.0.1:11434");
    vi.stubEnv("RECIPE_LLM_MODEL", "qwen3:8b");
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-ant-x");
    const claude: LlmConfig = {
      url: "https://api.anthropic.com",
      model: "claude-sonnet-5",
      api: "anthropic",
      apiKey: "sk-ant-x",
    };
    /* Outside an import job: 47i's order, local then Claude. */
    expect(Object.keys(notesModels()).sort()).toEqual(["claude", "local"]);
    /* Auto chose Claude (the GPU busy), or Claude was asked for. */
    expect(
      withChosenModel({ use: "claude", config: claude }, () => notesModels()),
    ).toEqual({ claude });
    /* No model for this import: none for its notes either. */
    expect(withChosenModel({ use: "none" }, () => notesModels())).toEqual({});
    /* Local keeps 47i's order. */
    expect(
      Object.keys(
        withChosenModel(
          {
            use: "local",
            config: {
              url: "http://127.0.0.1:11434",
              model: "qwen3:8b",
              api: "ollama",
            },
          },
          () => notesModels(),
        ),
      ).sort(),
    ).toEqual(["claude", "local"]);
  });

  it("on the Pi the chosen Claude is the environment's own: RECIPE_LLM_VISION_MODEL still reads the photos (61a review)", () => {
    vi.stubEnv("RECIPE_LLM_API", "anthropic");
    vi.stubEnv("RECIPE_LLM_API_KEY", "sk-ant-pi");
    vi.stubEnv("RECIPE_LLM_URL", "");
    vi.stubEnv("RECIPE_LLM_MODEL", "");
    vi.stubEnv("RECIPE_LLM_VISION_MODEL", "claude-opus-5");
    const pi = aiModels().claude.config!;
    expect(pi.api).toBe("anthropic");
    withChosenModel({ use: "claude", config: pi }, () => {
      expect(visionConfig()).toEqual({ ...pi, model: "claude-opus-5" });
    });
    /* Unset, the Pi's photos read with its own model, as before. */
    vi.stubEnv("RECIPE_LLM_VISION_MODEL", "");
    withChosenModel({ use: "claude", config: pi }, () => {
      expect(visionConfig()).toEqual(pi);
    });
    /* A Claude that is not the environment's own (another key) reads with
     * its own model, whatever RECIPE_LLM_VISION_MODEL says. */
    vi.stubEnv("RECIPE_LLM_VISION_MODEL", "claude-opus-5");
    const other = { ...pi, apiKey: "sk-ant-other" };
    withChosenModel({ use: "claude", config: other }, () => {
      expect(visionConfig()).toBe(other);
    });
  });

  it("a photo can be read before a job when only Claude reads pictures here", () => {
    vi.stubEnv("RECIPE_LLM_URL", "http://127.0.0.1:11434");
    vi.stubEnv("RECIPE_LLM_VISION_MODEL", "");
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    expect(photoReader()).toBeUndefined();
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-ant-x");
    expect(photoReader()?.api).toBe("anthropic");
  });
});
