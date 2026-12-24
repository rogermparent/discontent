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
// The review fixes: a read token never spends the Claude API (Db10), Auto's
// probe stops with the caller's signal (Db6), step uses under a Settings
// Local (Db4), and a page's control starting where it can (Tidy).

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
  READ_ONLY_CLAUDE_WHY,
  aiModels,
  modelsForTask,
  publicAiModels,
} from "../websites/recipe-website/editor/controller/llm/aiModels";
import { ForbiddenError } from "../websites/recipe-website/editor/controller/curation/errors";
import { startingChoice } from "../websites/recipe-website/editor/controller/llm/modelChoice";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { withChosenModel } from "../websites/recipe-website/editor/controller/llm/agentContext";
import { chosenEditModel } from "../websites/recipe-website/editor/controller/llm/askEdit";
import { taskLlmConfig } from "../websites/recipe-website/editor/controller/llm/client";
import {
  readImportModelSetting,
  readLastTaskPick,
  readTaskModelSetting,
  recordLastTaskPick,
  taskModelProblem as settingProblem,
  writeTaskModelSetting,
} from "../websites/recipe-website/editor/controller/llm/importModelSetting";
import { tidyModelAsk } from "../websites/recipe-website/editor/controller/llm/shoppingTidy";
import {
  USES_LOCAL_WHY,
  claudeScopeRule,
  decideTaskModel,
  modelUsedOf,
  taskModelLabel,
  taskModelLabelNow,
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
  ingredients: [
    { ingredient: "1 cup flour" },
    { ingredient: "2 eggs" },
    { ingredient: "1 cup milk" },
  ],
  instructions: [
    { text: "Whisk the eggs and milk." },
    { text: "Stir in the flour." },
  ],
});

beforeEach(async () => {
  settingsDir = await mkdtemp(join(tmpdir(), "task-model-settings-"));
  procDir = await mkdtemp(join(tmpdir(), "task-model-proc-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "task-model-content-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
  vi.stubEnv("RECIPE_PROC_DIR", procDir);
  /* The VRAM rule's counters: none, never this machine's (61b review). */
  vi.stubEnv("RECIPE_DRM_DIR", join(procDir, "no-drm"));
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

  it("Auto with Local picked last: the local model while the GPU is free, Claude when it is busy — for every task", async () => {
    /* 65d: 61b's rule is now Auto's with Local the last pick. */
    await recordLastTaskPick("local");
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
        why: "last-pick",
        reason: "your last pick was Local; the GPU is free — reading locally",
      });
    }
    await transcribing();
    expect(await decideTaskModel({ task: "grams" })).toMatchObject({
      use: "claude",
      why: "gpu-busy",
      busy: { cause: "transcription" },
      reason:
        "your last pick was Local; GPU busy: the transcription lane is running (parakeet-cli) — reading with Claude",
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
    /* 65d: that Local was a pick — remembered — so Auto reads with it
     * once the local model may read step uses. */
    expect(await readLastTaskPick()).toMatchObject({ choice: "local" });
    vi.stubEnv("RECIPE_LLM_USES", "1");
    expect(await decideTaskModel({ task: "uses" })).toMatchObject({
      use: "local",
      why: "last-pick",
    });
    /* Db4 (61b review): Settings' Local is Local — the job asks the local
     * model, and the check before it agrees; only Auto keeps the gate. */
    vi.stubEnv("RECIPE_LLM_USES", "");
    await writeTaskModelSetting("local");
    expect(await decideTaskModel({ task: "uses" })).toMatchObject({
      choice: "local",
      from: "settings",
      use: "local",
      why: "chosen",
    });
    expect(
      taskModelProblem("uses", undefined, undefined, "local"),
    ).toBeUndefined();
    expect(taskModelProblem("uses", undefined, undefined, "auto")).toBe(
      USES_LOCAL_WHY,
    );
    expect(taskModelLabel("uses", "local")).toBe("local model qwen3:8b");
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
    await recordLastTaskPick("local");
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
        "your last pick was Local; GPU busy: the transcription lane is running (parakeet-cli) — reading with Claude",
    });
    expect(JSON.stringify(used)).not.toContain("sk-ant-test");
    expect(modelUsedWords(used)).toBe(
      "Read with Claude (claude-sonnet-5) — your last pick was Local; GPU busy: the transcription lane is running (parakeet-cli)",
    );
  });
});

describe("61b review: scopes, the probe's signal, a control's start", () => {
  /** A token of `scope`, with `CONTENT_DIRECTORY` at this test's corpus. */
  async function token(scope: "read" | "write"): Promise<string> {
    vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
    auth.mockResolvedValue(null);
    await writeUser(contentDirectory, {
      email: "admin@nextmail.com",
      password: "hashed",
    });
    return addTokenToUser(
      contentDirectory,
      "admin@nextmail.com",
      `task-${scope}`,
      { scope },
    );
  }

  it("claudeScopeRule: a read token naming Claude is refused, and its Auto is kept off Claude (Db10)", () => {
    expect(claudeScopeRule(undefined, "claude")).toEqual({});
    expect(claudeScopeRule("write", "claude")).toEqual({});
    expect(claudeScopeRule("write", undefined)).toEqual({});
    for (const choice of [undefined, "auto", "local"] as const) {
      expect(claudeScopeRule("read", choice)).toEqual({ noClaude: true });
    }
    expect(() => claudeScopeRule("read", "claude")).toThrow(ForbiddenError);
  });

  it("a read token's Auto reads locally with the GPU busy, Settings' Claude falls back, and with no local model nothing answers (Db10)", async () => {
    /* No local model (Claude only): Auto would be Claude — not for it. */
    vi.stubEnv("RECIPE_LLM_URL", "");
    expect(await decideTaskModel({ task: "ask" })).toMatchObject({
      use: "claude",
    });
    expect(
      await decideTaskModel({ task: "ask", noClaude: true }),
    ).toMatchObject({
      use: "none",
      reason: `no local model here, and ${READ_ONLY_CLAUDE_WHY}`,
    });
    vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
    await transcribing();
    expect(
      await decideTaskModel({ task: "fill", noClaude: true }),
    ).toMatchObject({
      use: "local",
      why: "busy-no-claude",
      reason: expect.stringContaining(
        `, and ${READ_ONLY_CLAUDE_WHY} — reading locally`,
      ),
    });
    /* Step uses' Claude first is not for it either. */
    expect(
      await decideTaskModel({ task: "uses", noClaude: true }),
    ).toMatchObject({ use: "none", reason: USES_LOCAL_WHY });
    await writeTaskModelSetting("claude");
    expect(
      await decideTaskModel({ task: "edit", noClaude: true }),
    ).toMatchObject({
      choice: "claude",
      from: "settings",
      use: "local",
      why: "fallback",
    });
    /* The jobs carry it from the routes. */
    const base = { contentDirectory: "/c", slug: "s" };
    expect(taskModelAsk({ kind: "fill", ...base, noClaude: true })).toEqual({
      task: "fill",
      choice: undefined,
      noClaude: true,
    });
    expect(
      taskModelAsk({
        kind: "edit",
        slug: "s",
        task: "request",
        request: "less salt",
        recipe: RECIPE,
        noClaude: true,
      }),
    ).toEqual({ task: "edit", choice: undefined, noClaude: true });
    expect(
      taskModelAsk({
        kind: "shopping-merge",
        task: "revise",
        items: [],
        features: {} as never,
        merges: [],
        noClaude: true,
      }),
    ).toEqual({ task: "shopping", choice: undefined, noClaude: true });
    expect(calls).toEqual([]);
  });

  it("the routes: a read token's Claude is 403 on /fill and /edit, before anything is read (Db10)", async () => {
    const read = await token("read");
    const { POST: fillRoute } =
      await import("../websites/recipe-website/editor/src/app/api/recipe/[slug]/fill/route");
    const { POST: editRoute } =
      await import("../websites/recipe-website/editor/src/app/api/recipe/[slug]/edit/route");
    const post = (path: string, body: unknown) =>
      new Request(`http://editor/api/recipe/pancakes/${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${read}`,
        },
        body: JSON.stringify(body),
      });
    const params = { params: Promise.resolve({ slug: "pancakes" }) };
    const fill = await fillRoute(post("fill", { model: "claude" }), params);
    expect(fill.status).toBe(403);
    expect((await fill.json()).error.code).toBe("forbidden");
    for (const body of [
      { request: "less salt", model: "claude" },
      { request: "less salt", claude: true },
    ]) {
      const edit = await editRoute(post("edit", body), params);
      expect(edit.status).toBe(403);
    }
    expect(calls).toEqual([]);
  });

  it("Auto's /api/ps read stops with the caller's signal (Ask's dropped request, Db6)", async () => {
    const seen: AbortSignal[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            if (init.signal) seen.push(init.signal);
            init.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason),
            );
          }),
      ),
    );
    await recordLastTaskPick("local");
    const caller = new AbortController();
    const started = Date.now();
    const deciding = decideTaskModel(
      { task: "ask" },
      { signal: caller.signal },
    );
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    caller.abort();
    /* A probe that does not answer is not busy (Da2). */
    expect(await deciding).toMatchObject({ use: "local", why: "last-pick" });
    expect(seen[0].aborted).toBe(true);
    /* Well under `/api/ps`'s own 2 s bound: the caller's abort ended it. */
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it("a page's control starts from Settings' choice only while it can be picked (Tidy)", () => {
    expect(startingChoice("claude", publicAiModels())).toBe("claude");
    expect(startingChoice("local", publicAiModels())).toBe("local");
    /* Settings said Claude, and the key has gone since: Auto, as shown. */
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    expect(startingChoice("claude", publicAiModels())).toBe("auto");
    vi.stubEnv("RECIPE_LLM_URL", "");
    expect(startingChoice("local", publicAiModels())).toBe("auto");
    expect(startingChoice("auto", publicAiModels())).toBe("auto");
  });
});

describe("Auto follows the last explicit pick (65d, e61-b02)", () => {
  const TASKS = [
    "fill",
    "edit",
    "grams",
    "nutrition",
    "alternatives",
    "tidy",
    "shopping",
    "ask",
  ] as const;

  it("no pick yet: Claude where a key is set up, the local model where not", async () => {
    expect(await readLastTaskPick()).toBeUndefined();
    for (const task of TASKS) {
      expect(await decideTaskModel({ task })).toMatchObject({
        task,
        choice: "auto",
        use: "claude",
        why: "claude-default",
        reason: "nothing picked yet, and Claude is set up here",
      });
    }
    /* Step uses keep 47g's Claude first. */
    expect(await decideTaskModel({ task: "uses" })).toMatchObject({
      use: "claude",
      why: "claude-first",
    });
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    expect(await decideTaskModel({ task: "grams" })).toMatchObject({
      use: "local",
      why: "gpu-free",
      reason: "the GPU is free — reading locally",
    });
    expect(calls).toEqual([]);
  });

  it("an explicit Local or Claude is remembered; Settings' choice, a refused pick and a read token's are not", async () => {
    await writeTaskModelSetting("claude");
    await decideTaskModel({ task: "grams" });
    expect(await readLastTaskPick()).toBeUndefined();
    await decideTaskModel({ task: "grams", choice: "auto" });
    expect(await readLastTaskPick()).toBeUndefined();
    await decideTaskModel({ task: "fill", choice: "local", noClaude: true });
    expect(await readLastTaskPick()).toBeUndefined();
    /* A Tidy card asked again on its run's own model (65d review). */
    await decideTaskModel({ task: "tidy", choice: "local", notAPick: true });
    expect(await readLastTaskPick()).toBeUndefined();

    await decideTaskModel({ task: "edit", choice: "local" });
    expect(await readLastTaskPick()).toMatchObject({
      choice: "local",
      at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    await decideTaskModel({ task: "nutrition", choice: "claude" });
    expect(await readLastTaskPick()).toMatchObject({ choice: "claude" });

    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    await expect(
      decideTaskModel({ task: "grams", choice: "claude" }),
    ).rejects.toThrow(/no Claude API key/);
    vi.stubEnv("RECIPE_LLM_URL", "");
    await expect(
      decideTaskModel({ task: "grams", choice: "local" }),
    ).rejects.toThrow();
    expect(await readLastTaskPick()).toMatchObject({ choice: "claude" });
    expect(calls).toEqual([]);
  });

  it("Claude picked last: Claude first, the local model when Claude can't — and a read token never Claude", async () => {
    await recordLastTaskPick("claude");
    expect(await decideTaskModel({ task: "tidy" })).toMatchObject({
      use: "claude",
      why: "last-pick",
      reason: "your last pick was Claude",
    });
    /* The GPU is no matter to Claude. */
    await transcribing();
    expect(await decideTaskModel({ task: "ask" })).toMatchObject({
      use: "claude",
      why: "last-pick",
    });
    expect(
      await decideTaskModel({ task: "fill", noClaude: true }),
    ).toMatchObject({
      use: "local",
      why: "busy-no-claude",
      reason: expect.stringContaining(READ_ONLY_CLAUDE_WHY),
    });
    await rm(join(procDir, "4242"), { recursive: true, force: true });
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
    const decision = await decideTaskModel({ task: "grams" });
    expect(decision).toMatchObject({
      use: "local",
      why: "gpu-free",
      reason: expect.stringMatching(
        /^your last pick was Claude, but no Claude API key.*; the GPU is free — reading locally$/,
      ),
    });
    expect(modelUsedWords(modelUsedOf(decision!))).toMatch(
      /^Read with the local model \(qwen3:8b\) — your last pick was Claude, but /,
    );
    expect(calls).toEqual([]);
  });

  it("Local picked last: the lane still wins, and a job's result says who answered and why", async () => {
    await recordLastTaskPick("local");
    await transcribing();
    const result = await runSpec({
      kind: "grams",
      contentDirectory,
      slug: "pancakes",
      lines: [{ line: 1, text: "2 eggs" }],
    });
    expect(calls).toEqual(["claude"]);
    expect(result.modelUsed).toMatchObject({
      use: "claude",
      choice: "auto",
      why: "gpu-busy",
      reason: expect.stringMatching(/^your last pick was Local; GPU busy/),
    });
    /* Step uses read locally too, once picked. */
    await rm(join(procDir, "4242"), { recursive: true, force: true });
    vi.stubEnv("RECIPE_LLM_USES", "1");
    expect(await decideTaskModel({ task: "uses" })).toMatchObject({
      use: "local",
      why: "last-pick",
    });
  });

  it("the page's line says who Auto will ask, pick or none", async () => {
    expect(await taskModelLabelNow("grams", undefined)).toBe(
      "the Claude API (claude-sonnet-5), or local model qwen3:8b when it can't",
    );
    await recordLastTaskPick("local");
    expect(await taskModelLabelNow("grams", "auto")).toBe(
      "local model qwen3:8b (your last pick), or the Claude API (claude-sonnet-5) when the GPU is busy",
    );
    await recordLastTaskPick("claude");
    expect(await taskModelLabelNow("nutrition", undefined)).toBe(
      "the Claude API (claude-sonnet-5) (your last pick), or local model qwen3:8b when it can't",
    );
    expect(await taskModelLabelNow("grams", "local")).toBe(
      "local model qwen3:8b",
    );
  });

  it("writes only on a change, under the settings lock, beside the other settings", async () => {
    await writeTaskModelSetting("local");
    expect(await recordLastTaskPick("claude")).toBe(true);
    expect(await recordLastTaskPick("claude")).toBe(false);
    expect(await recordLastTaskPick("local")).toBe(true);
    expect(await readTaskModelSetting()).toBe("local");
    const many = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        recordLastTaskPick(index % 2 ? "local" : "claude"),
      ),
    );
    expect(many.length).toBe(6);
    expect(["local", "claude"]).toContain((await readLastTaskPick())?.choice);
    expect(await readTaskModelSetting()).toBe("local");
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

  it("grams: Settings' Auto reads locally with Local picked last and the GPU free; `model: claude` reads with Claude", async () => {
    await recordLastTaskPick("local");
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
      why: "last-pick",
    });
    expect(local.modelUsed).toMatchObject({ use: "local", why: "last-pick" });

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
    /* 65d: that `model: claude` was a pick: Auto now reads with Claude. */
    calls.length = 0;
    const after = await runSpec({
      kind: "grams",
      ...corpus(),
      slug: "pancakes",
      lines,
    });
    expect(calls).toEqual(["claude"]);
    expect(after.modelUsed).toMatchObject({
      use: "claude",
      choice: "auto",
      why: "last-pick",
      reason: "your last pick was Claude",
    });
  });

  it("nutrition: Auto with the transcription lane running reads with Claude, and the result says why", async () => {
    await recordLastTaskPick("local");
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
    /* 63e (F11): Local is refused beside the running lane — the model is
     * not asked, and never Claude either. */
    expect(calls).toEqual([]);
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
    await recordLastTaskPick("local");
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
