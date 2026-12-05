// @vitest-environment node
//
// 61b: the other AI tasks on the model registry, with stand-ins (never a
// real model) — `modelsForTask` (each task's own local model),
// `decideTaskModel` per task (Auto free / busy / no key, step uses read
// with Claude first, a named model strict, Settings' default), the
// pre-job checks and labels; Settings' "AI model for other tasks"
// (validated on the server); each migrated task run as a job (`runSpec`)
// down both paths — the local model and Claude — with its `model.choose`
// step and the result's `modelUsed`; and the seams the rest read through
// (`taskModelAsk`, Tidy's ids, `taskLlmConfig`, `chosenEditModel`).

import { mkdir, mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { auth } from "./stub_auth.js";
import { editValuesOfRecipe } from "recipe-website-common/util/editRequest";
import { modelUsedWords } from "recipe-website-common/util/modelUsed";
import {
  jobResources,
  runSpec,
  taskModelAsk,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { jobsDirectory } from "../websites/recipe-website/editor/controller/jobs/location";
import {
  readJobLog,
  readJobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import {
  aiModels,
  modelsForTask,
} from "../websites/recipe-website/editor/controller/llm/aiModels";
import { withChosenModel } from "../websites/recipe-website/editor/controller/llm/agentContext";
import { chosenEditModel } from "../websites/recipe-website/editor/controller/llm/askEdit";
import { taskLlmConfig } from "../websites/recipe-website/editor/controller/llm/client";
import {
  readImportModelSetting,
  readTaskModelSetting,
  taskModelProblem as settingProblem,
  writeTaskModelSetting,
} from "../websites/recipe-website/editor/controller/llm/importModelSetting";
import { tidyModelAsk } from "../websites/recipe-website/editor/controller/llm/shoppingTidy";
import {
  USES_LOCAL_WHY,
  decideTaskModel,
  modelUsedOf,
  taskModelLabel,
  taskModelProblem,
} from "../websites/recipe-website/editor/controller/llm/taskModel";
import { saveTaskModelAction } from "../websites/recipe-website/editor/src/app/(editor)/(settings)/settings/tools/importModelActions";
import { standInChat } from "../websites/recipe-website/editor/playwright/fixtures/llm/standInModel";

const MODEL_URL = "http://127.0.0.1:11434";
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";

let calls: ("local" | "claude")[];
let localModels: string[];
let settingsDir: string;
let procDir: string;
let contentDirectory: string;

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

function stubModels() {
  calls = [];
  localModels = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const json = (value: unknown) =>
        new Response(JSON.stringify(value), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      /* Ta4: Auto reads `/api/ps` first — only `/api/chat` is a call. */
      if (url === `${MODEL_URL}/api/chat`) {
        const body = JSON.parse(String(init?.body));
        calls.push("local");
        localModels.push(body.model);
        return json(standInChat(body));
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

/** A `/proc` with one process of `comm`, running: the GPU is busy. */
async function transcribing() {
  await mkdir(join(procDir, "4242"), { recursive: true });
  await writeFile(
    join(procDir, "4242", "stat"),
    "4242 (parakeet-cli) R 1 1 1 0 -1",
  );
}

async function chosen(job: string) {
  const { lines } = await readJobLog(jobsDirectory(), job);
  return lines.find(
    (line) => line.step === "model.choose" && line.phase === "end",
  )?.data;
}

const RECIPE = editValuesOfRecipe({
  name: "Pancakes",
  ingredients: ["1 cup flour", "2 eggs", "1 cup milk"],
  instructions: ["Whisk the eggs and milk.", "Stir in the flour."],
});

beforeEach(async () => {
  settingsDir = await mkdtemp(join(tmpdir(), "task-model-settings-"));
  procDir = await mkdtemp(join(tmpdir(), "task-model-proc-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "task-model-content-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
  vi.stubEnv("RECIPE_PROC_DIR", procDir);
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_MODEL", "");
  vi.stubEnv("RECIPE_LLM_EDIT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_USES", "");
  vi.stubEnv("RECIPE_LLM_TIDY_MODEL", "");
  vi.stubEnv("RECIPE_LLM_TIDY_MODELS", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-ant-test");
  vi.stubEnv("RECIPE_LLM_CLAUDE_MODEL", "");
  stubModels();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  auth.mockReset();
  for (const dir of [settingsDir, procDir, contentDirectory]) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("the registry per task (modelsForTask, decideTaskModel)", () => {
  it("each task keeps its own local model: the edit model for the edit tasks, a picked one for Tidy", () => {
    vi.stubEnv("RECIPE_LLM_EDIT_MODEL", "qwen2.5:7b");
    for (const task of ["edit", "uses", "grams", "nutrition", "shopping"]) {
      expect(modelsForTask(task as "edit").local).toMatchObject({
        model: "qwen2.5:7b",
        label: "Local (qwen2.5:7b)",
        config: { url: MODEL_URL, model: "qwen2.5:7b" },
      });
    }
    for (const task of ["fill", "alternatives", "ask", "tidy", "import"]) {
      expect(modelsForTask(task as "fill").local.model).toBe("qwen3:8b");
    }
    const picked = modelsForTask("tidy", {
      local: { url: MODEL_URL, model: "qwen3.5:9b", api: "ollama" },
    });
    expect(picked.local.model).toBe("qwen3.5:9b");
    /* One Claude for every task: the registry's. */
    expect(modelsForTask("edit").claude).toEqual(aiModels().claude);
  });

  it("Auto: the local model while the GPU is free, Claude when it is busy — for every task", async () => {
    for (const task of [
      "fill",
      "edit",
      "grams",
      "nutrition",
      "alternatives",
      "tidy",
      "shopping",
      "ask",
    ] as const) {
      expect(await decideTaskModel({ task })).toMatchObject({
        task,
        choice: "auto",
        from: "settings",
        use: "local",
        why: "gpu-free",
      });
    }
    await transcribing();
    expect(await decideTaskModel({ task: "grams" })).toMatchObject({
      use: "claude",
      why: "gpu-busy",
      busy: { cause: "transcription" },
    });
    /* No Claude key: the local model anyway, saying so (47i's fallback
     * has nowhere to go). */
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    expect(await decideTaskModel({ task: "edit" })).toMatchObject({
      use: "local",
      why: "busy-no-claude",
    });
  });

  it("step uses read with Claude first (47g), and a local model only when opted in or chosen", async () => {
    expect(await decideTaskModel({ task: "uses" })).toMatchObject({
      use: "claude",
      why: "claude-first",
    });
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    expect(await decideTaskModel({ task: "uses" })).toMatchObject({
      use: "none",
      reason: USES_LOCAL_WHY,
    });
    expect(taskModelProblem("uses", undefined)).toBe(USES_LOCAL_WHY);
    expect(
      await decideTaskModel({ task: "uses", choice: "local" }),
    ).toMatchObject({ use: "local", why: "chosen" });
    vi.stubEnv("RECIPE_LLM_USES", "1");
    expect(await decideTaskModel({ task: "uses" })).toMatchObject({
      use: "local",
      why: "gpu-free",
    });
  });

  it("a named model is strict, saying what can't answer; Settings' default falls back to Auto", async () => {
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    await expect(
      decideTaskModel({ task: "grams", choice: "claude" }),
    ).rejects.toThrow(/^Claude can't weigh these lines: no Claude API key/);
    expect(taskModelProblem("edit", "claude")).toMatch(
      /^Claude can't answer this request: no Claude API key/,
    );
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-ant-test");
    await writeTaskModelSetting("claude");
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    expect(await decideTaskModel({ task: "nutrition" })).toMatchObject({
      choice: "claude",
      from: "settings",
      use: "local",
      why: "fallback",
      reason: expect.stringMatching(/^Settings say Claude, but/),
    });
  });

  it("nothing set up and nothing named: no decision, the task runs as before (Da5)", async () => {
    vi.stubEnv("RECIPE_LLM_URL", "");
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    expect(await decideTaskModel({ task: "edit" })).toBeUndefined();
    expect(taskModelProblem("edit", undefined)).toMatch(
      /^no model is set up in this editor/,
    );
    expect(taskModelLabel("edit", undefined)).toBe("no model");
  });

  it("says who will be asked before the job decides", () => {
    expect(taskModelLabel("grams", undefined)).toBe(
      "local model qwen3:8b, or the Claude API (claude-sonnet-5) when the GPU is busy",
    );
    expect(taskModelLabel("grams", "claude")).toBe(
      "the Claude API (claude-sonnet-5)",
    );
    expect(taskModelLabel("grams", "local")).toBe("local model qwen3:8b");
    expect(taskModelLabel("uses", undefined)).toBe(
      "the Claude API (claude-sonnet-5)",
    );
  });

  it("a decision as a result carries it: no config, no key — and in words", async () => {
    await transcribing();
    const decision = await decideTaskModel({ task: "edit" });
    const used = modelUsedOf(decision!);
    expect(used).toEqual({
      use: "claude",
      model: "claude-sonnet-5",
      choice: "auto",
      from: "settings",
      why: "gpu-busy",
      reason:
        "GPU busy: the transcription lane is running (parakeet-cli) — reading with Claude",
    });
    expect(JSON.stringify(used)).not.toContain("sk-ant-test");
    expect(modelUsedWords(used)).toBe(
      "Read with Claude (claude-sonnet-5) — GPU busy: the transcription lane is running (parakeet-cli)",
    );
  });
});

describe("Settings › Tools › AI model for other tasks", () => {
  it("reads Auto until saved, beside imports' default and apart from it", async () => {
    expect(await readTaskModelSetting()).toBe("auto");
    await writeTaskModelSetting("local");
    expect(await readTaskModelSetting()).toBe("local");
    expect(await readImportModelSetting()).toBe("auto");
  });

  it("is checked on the server: one of the three, and Claude only with a key", async () => {
    expect(settingProblem("gpt")).toMatch(
      /^The AI model for other tasks is Auto, Local, Claude/,
    );
    await expect(writeTaskModelSetting("gpt")).rejects.toThrow();
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    await expect(writeTaskModelSetting("claude")).rejects.toThrow(
      /Claude can't be the default: no Claude API key/,
    );
    expect(await readTaskModelSetting()).toBe("auto");
  });

  it("the Save action: signed in, checked on the server", async () => {
    auth.mockResolvedValue(null);
    expect(await saveTaskModelAction("claude")).toMatchObject({
      ok: false,
      message: "Authentication required",
    });
    auth.mockResolvedValue({ user: { email: "owner@example.com" } });
    expect(await saveTaskModelAction("claude")).toEqual({
      ok: true,
      choice: "claude",
      message:
        "Saved: the other AI tasks use Claude unless one asks otherwise.",
    });
    expect(await saveTaskModelAction("anything")).toMatchObject({ ok: false });
    expect(await readTaskModelSetting()).toBe("claude");
  });
});

describe("each task as a job, down both paths (stand-ins)", () => {
  const corpus = () => ({ contentDirectory });

  it("grams: Settings' Auto reads locally with the GPU free; `model: claude` reads with Claude", async () => {
    const lines = [{ line: 1, text: "2 eggs" }];
    const local = await runSpec({
      kind: "grams",
      ...corpus(),
      slug: "pancakes",
      lines,
    });
    expect(calls).toEqual(["local"]);
    expect(await chosen(local.job!)).toMatchObject({
      task: "grams",
      choice: "auto",
      from: "settings",
      use: "local",
      why: "gpu-free",
    });
    expect(local.modelUsed).toMatchObject({ use: "local", why: "gpu-free" });

    calls.length = 0;
    const claude = await runSpec({
      kind: "grams",
      ...corpus(),
      slug: "pancakes",
      lines,
      model: "claude",
    });
    expect(calls).toEqual(["claude"]);
    expect(await chosen(claude.job!)).toMatchObject({
      choice: "claude",
      from: "request",
      use: "claude",
      why: "chosen",
    });
    /* 61a's cost line: on the job's meta, where Settings' spend reads it. */
    expect(
      (await readJobMeta(jobsDirectory(), claude.job!))?.claude,
    ).toMatchObject({ calls: 1, inputTokens: 400, outputTokens: 60 });
  });

  it("nutrition: Auto with the transcription lane running reads with Claude, and the result says why", async () => {
    await transcribing();
    const result = await runSpec({
      kind: "nutrition",
      ...corpus(),
      slug: "pancakes",
      asks: [{ key: "gochujang", text: "1 tbsp gochujang", need: "nutrients" }],
    });
    expect(calls).toEqual(["claude"]);
    expect(result.modelUsed).toMatchObject({
      use: "claude",
      why: "gpu-busy",
    });
    calls.length = 0;
    await runSpec({
      kind: "nutrition",
      ...corpus(),
      slug: "pancakes",
      asks: [{ key: "gochujang", text: "1 tbsp gochujang", need: "nutrients" }],
      model: "local",
    });
    expect(calls).toEqual(["local"]);
  });

  it("Edit with AI: the edit model locally, Claude as asked — and a stored `backend: claude` is an explicit Claude", async () => {
    vi.stubEnv("RECIPE_LLM_EDIT_MODEL", "qwen2.5:7b");
    const spec = {
      kind: "edit" as const,
      slug: "pancakes",
      task: "request" as const,
      request: "Rename it to Hotcakes",
      recipe: RECIPE,
    };
    const local = await runSpec(spec);
    expect(calls).toEqual(["local"]);
    expect(localModels).toEqual(["qwen2.5:7b"]);
    expect(local).toMatchObject({
      backend: "local",
      modelUsed: { use: "local" },
    });

    calls.length = 0;
    const claude = await runSpec({ ...spec, backend: "claude" });
    expect(calls).toEqual(["claude"]);
    expect(claude).toMatchObject({
      backend: "claude",
      modelUsed: { use: "claude", from: "request", why: "chosen" },
    });
    expect(jobResources({ ...spec, backend: "claude" })).toEqual([]);
    expect(jobResources({ ...spec, model: "claude" })).toEqual([]);
    expect(jobResources({ ...spec, model: "auto" })).toEqual(["gpu"]);
  });

  it("Suggest step uses: Claude first under Auto, the local model when chosen", async () => {
    const spec = {
      kind: "edit" as const,
      slug: "pancakes",
      task: "uses" as const,
      recipe: RECIPE,
    };
    const first = await runSpec(spec);
    expect(calls).toEqual(["claude"]);
    expect(first.modelUsed).toMatchObject({ why: "claude-first" });
    calls.length = 0;
    await runSpec({ ...spec, model: "local" });
    expect(calls).toEqual(["local"]);
  });

  it("look for alternatives: Settings' Claude reads with Claude; Local, locally", async () => {
    const outline = [
      {
        group: true,
        name: "Glaze",
        first: "Whisk the sugar.",
        inChoice: false,
      },
      {
        group: true,
        name: "Frosting",
        first: "Beat the butter.",
        inChoice: false,
      },
    ];
    await writeTaskModelSetting("claude");
    const claude = await runSpec({ kind: "choices", slug: "cake", outline });
    expect(calls).toEqual(["claude"]);
    expect(claude.modelUsed).toMatchObject({ from: "settings", use: "claude" });
    calls.length = 0;
    await runSpec({ kind: "choices", slug: "cake", outline, model: "local" });
    expect(calls).toEqual(["local"]);
  });

  it("a named model this editor lacks fails the job as usage, before any call", async () => {
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    await expect(
      runSpec({
        kind: "grams",
        ...corpus(),
        slug: "pancakes",
        lines: [{ line: 1, text: "2 eggs" }],
        model: "claude",
      }),
    ).rejects.toThrow(/Claude can't weigh these lines/);
    expect(calls).toEqual([]);
  });
});

describe("the seams the other tasks read through", () => {
  it("every task kind names its task and its choice; Tidy's is read from its ids", () => {
    const base = { contentDirectory: "/c", slug: "s" };
    expect(taskModelAsk({ kind: "fill", ...base, model: "claude" })).toEqual({
      task: "fill",
      choice: "claude",
    });
    expect(taskModelAsk({ kind: "choices", slug: "s", outline: [] })).toEqual({
      task: "alternatives",
      choice: undefined,
    });
    expect(
      taskModelAsk({ kind: "grams", ...base, lines: [], backend: "claude" }),
    ).toEqual({ task: "grams", choice: "claude" });
    expect(
      taskModelAsk({
        kind: "nutrition",
        ...base,
        asks: [],
        backend: "claude",
        model: "local",
      }),
    ).toEqual({ task: "nutrition", choice: "local" });
    expect(
      taskModelAsk({ kind: "grams", ...base, lines: [], backend: "local" }),
    ).toEqual({ task: "grams", choice: undefined });
    expect(
      taskModelAsk({
        kind: "reindex",
        contentDirectory: "/c",
        trigger: "cli",
      } as never),
    ).toBeUndefined();
  });

  it("Tidy: Auto / Local / Claude on its own local model, a named model as Local, an unknown one refused", async () => {
    vi.stubEnv("RECIPE_LLM_TIDY_MODELS", "qwen3.5:9b");
    vi.stubEnv("RECIPE_LLM_TIDY_MODEL", "qwen3.5:9b");
    expect(await tidyModelAsk("auto")).toMatchObject({
      task: "tidy",
      choice: "auto",
      local: { model: "qwen3.5:9b" },
    });
    expect(await tidyModelAsk(undefined)).toMatchObject({
      task: "tidy",
      local: { model: "qwen3.5:9b" },
    });
    expect((await tidyModelAsk(undefined)).choice).toBeUndefined();
    expect(await tidyModelAsk("qwen3:8b")).toMatchObject({
      choice: "local",
      local: { model: "qwen3:8b" },
    });
    /* A run Settings started reads Settings again, not strictly. */
    expect(
      (await tidyModelAsk("claude", undefined, process.env, true)).choice,
    ).toBeUndefined();
    const unknown = await tidyModelAsk("llama9");
    await expect(decideTaskModel(unknown)).rejects.toThrow(
      /^Local can't tidy this list: "llama9" is not a model this editor offers/,
    );
  });

  it("inside a task's job, the task code reads the chosen model; outside, as before", () => {
    const claude = aiModels().claude.config!;
    expect(taskLlmConfig()?.model).toBe("qwen3:8b");
    expect(chosenEditModel()).toBeUndefined();
    withChosenModel({ use: "claude", config: claude }, () => {
      expect(taskLlmConfig()).toBe(claude);
      expect(chosenEditModel()).toEqual({ backend: "claude", config: claude });
    });
    withChosenModel({ use: "none", reason: "nobody here" }, () => {
      expect(taskLlmConfig()).toBeUndefined();
      expect(chosenEditModel()).toEqual({ problem: "nobody here" });
    });
  });
});
