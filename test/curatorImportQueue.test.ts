// @vitest-environment node
//
// 62k (Roger, 2026-12-07: "click 'Import' on multiple recipes, queue them,
// and be able to walk away while it works"): a held import decided with
// `queue` is recorded `queued` and runs as its own import job — the Save
// answers at once — and its outcome is recorded when that job ends,
// whoever is looking. Pinned: two Imports queued one after the other while
// the first is still fetching, both applied, one commit each, and read back
// `applied` on a fresh read with their jobs; a second Import of a queued
// call refused; `queue` refused on anything but an applied import; a queued
// Import the editor stopped before it started (or whose outcome it never
// recorded) settled from its job on the next read, and a failed Import
// tried again (`retry`), queued. The pages and the web search are served on
// 127.0.0.1 and the model is a stand-in (D3), as curatorAutoApprove does.
//
// Review fixes: the state read back with this process's registry cleared
// (a restart) mid-import; an orphaned job (its process gone), a failed and
// a cancelled job settled Failed; a throw before the job is named failed
// with its own error; a Retry whose page is already a recipe recorded as
// that recipe, never imported twice; and a placement kept when a job is
// settled after a restart.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "os";
import { join } from "path";
import simpleGit, { type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { createLocalBackend } from "../websites/recipe-website/editor/cli/backend/local";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import {
  runAgentJob,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  decisionsNote,
  heldCalls,
  type HeldCall,
} from "../websites/recipe-website/editor/controller/agent/held";
import {
  applyReview,
  curatorReview,
  queuedImportsSettled,
  QUEUED_START_GRACE_MS,
} from "../websites/recipe-website/editor/controller/agent/review";
import {
  readDecisions,
  recordDecisions,
} from "../websites/recipe-website/editor/controller/agent/reviewStore";
import {
  readTranscriptText,
  transcriptRecords,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import {
  newJobMeta,
  readJobMeta,
  writeJobMeta,
  type JobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import type {
  ChatJsonRequest,
  ChatJsonResult,
} from "../websites/recipe-website/editor/controller/llm/client";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";

/* Review finding 3: a review-file write that fails while set — any write
 * naming the import's job, or landing it applied. */
const storeFaults = vi.hoisted(() => ({
  fail: undefined as string | undefined,
}));
vi.mock(
  "../websites/recipe-website/editor/controller/agent/reviewStore",
  async (importOriginal) => {
    const real =
      await importOriginal<
        typeof import("../websites/recipe-website/editor/controller/agent/reviewStore")
      >();
    const updateDecisions: typeof real.updateDecisions = (dir, job, change) =>
      real.updateDecisions(dir, job, (calls) => {
        const next = change(calls);
        const fail = storeFaults.fail;
        if (
          fail &&
          next &&
          Object.values(next).some(
            (decision) =>
              decision.job !== undefined || decision.state === "applied",
          )
        ) {
          throw new Error(fail);
        }
        return next;
      });
    return { ...real, updateDecisions };
  },
);

interface QueuedImportsGlobal {
  __discontentQueuedImports?: Map<string, Promise<void>>;
}

/**
 * As a restart leaves this process: no queued Import known to be running
 * here. Answers the work that was (to wait for before the test ends).
 */
function forgetQueuedHere(): Promise<unknown> {
  const global = globalThis as QueuedImportsGlobal;
  const running = [...(global.__discontentQueuedImports?.values() ?? [])];
  global.__discontentQueuedImports = new Map();
  return Promise.allSettled(running);
}

/** A job record as another (or a gone) process left it. */
async function plantJob(
  id: string,
  fields: Partial<JobMeta>,
): Promise<JobMeta> {
  const meta: JobMeta = {
    ...newJobMeta(id, {
      kind: "import-url",
      label: "http://127.0.0.1/carolina",
      spec: { kind: "import-url" },
    }),
    startedAt: Date.now() - 5_000,
    ...fields,
  };
  await writeJobMeta(dir, meta);
  return meta;
}

const MODEL_URL = "http://model.test:11434";
const LOOPBACK = { allowHosts: ["127.0.0.1"] };

let dir: string;
let contentDirectory: string;
let settingsDir: string;
let ctx: CurationContext;
let git: SimpleGit;
const servers: Server[] = [];

/** While set, every page waits for it before answering (an import in flight). */
let gate: Promise<void> | undefined;
let openGate: (() => void) | undefined;

/** 67r: when set, only these pages wait for the gate. */
let gatedPages: readonly string[] | undefined;

/** Hold every page's answer (or `only` these) until the returned function is called. */
function closeGate(only?: readonly string[]): () => void {
  gatedPages = only;
  gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
  return () => openGate?.();
}
/** The pages asked for since the run ended. */
const asked: string[] = [];

function recipePage(name: string): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    description: `${name}, done well.`,
    recipeYield: "6 servings",
    totalTime: "PT4H",
    recipeIngredient: ["4 lb pork shoulder", "1 tbsp salt", "1 cup sauce"],
    recipeInstructions: [
      { "@type": "HowToStep", text: "Season the pork." },
      { "@type": "HowToStep", text: "Cook it low and slow, then shred." },
    ],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** One server a site, with one recipe page at `/<name>`; its URL. */
async function site(name: string, title: string): Promise<string> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== `/${name}`) {
      response.writeHead(404).end("not found");
      return;
    }
    asked.push(name);
    const held = gate && (!gatedPages || gatedPages.includes(name));
    void (held ? gate! : Promise.resolve()).then(() => {
      response
        .writeHead(200, { "content-type": "text/html" })
        .end(recipePage(title));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}`;
}

/** SearXNG's stand-in: the open web answers `pages`; a `site:` search, none. */
async function searxng(pages: { title: string; url: string }[]) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const q = url.searchParams.get("q") ?? "";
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
}

/** The stand-in model: the online plan's two small calls. */
async function standInChat(request: ChatJsonRequest): Promise<ChatJsonResult> {
  const data =
    request.schemaName === "intent_online_ask"
      ? { subject: "pulled pork", count: 2, constraints: [] }
      : request.schemaName === "intent_online_pick"
        ? { picks: [] }
        : undefined;
  if (data === undefined) {
    throw new Error(`no stand-in answer for ${request.schemaName}`);
  }
  return {
    data,
    model: "qwen3.5:9b",
    durationMs: 2,
    promptTokens: 50,
    outputTokens: 10,
  };
}

/** An online run on the stand-in that holds an import of each page. */
async function heldRun(): Promise<{ job: string; held: HeldCall[] }> {
  const carolina = await site("carolina", "Carolina Pulled Pork");
  const tacos = await site("tacos", "Pulled Pork Tacos");
  await searxng([
    { title: "Carolina Pulled Pork", url: carolina },
    { title: "Pulled Pork Tacos", url: tacos },
  ]);
  /* A recipe of yours (so the index exists), not close to either. */
  await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt: "2 pulled pork recipes I don't already have",
    intent: "online",
    hold: true,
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
        testing: LOOPBACK,
        standIn: { chat: standInChat, preferredSites: [] },
        autoApprove: false,
        renameTaken: false,
      }),
    { dir, mirror: null },
  );
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  const held = heldCalls(transcriptRecords(text));
  expect(held.map((call) => (call.input as { url: string }).url)).toEqual([
    carolina,
    tacos,
  ]);
  asked.length = 0;
  return { job: outcome.job, held };
}

async function commitCount(): Promise<number> {
  return Number((await git.raw(["rev-list", "--count", "HEAD"])).trim());
}

async function exists(slug: string): Promise<boolean> {
  try {
    await createLocalBackend({ contentDirectory, inProcess: true }).getRecipe(
      slug,
    );
    return true;
  } catch {
    return false;
  }
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "import-queue-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "import-queue-content-"));
  git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", "curator@test.local");
  await git.addConfig("user.name", "Test Curator");
  await git.addConfig("commit.gpgsign", "false");
  /* Before the first LMDB open, or the indexes land in the first commit. */
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git.add(".");
  await git.commit("Initial commit");
  ctx = {
    contentDirectory,
    author: { name: "Test Curator", email: "curator@test.local" },
  };
  /* Never the real settings: an applied import reads (and may learn) there. */
  settingsDir = await mkdtemp(join(tmpdir(), "import-queue-settings-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  vi.stubEnv("RECIPE_POLITE_GAP_MS", "0");
  setFetchGuardTesting(LOOPBACK);
  gate = undefined;
  openGate = undefined;
  gatedPages = undefined;
  asked.length = 0;
  storeFaults.fail = undefined;
});

afterEach(async () => {
  openGate?.();
  openGate = undefined;
  gate = undefined;
  /* Nothing of a test's may still be writing when its directories go. */
  await queuedImportsSettled();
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
  await rm(settingsDir, { recursive: true, force: true });
});

describe("queued Imports (62k)", () => {
  it("queues two Imports at once, refuses a second click, and both land — read back after a fresh load", async () => {
    const { job, held } = await heldRun();
    const [first, second] = held;
    const before = await commitCount();
    const open = closeGate();

    /* The first click answers at once, its import still fetching. */
    const one = await applyReview(
      job,
      [{ call: first.id, apply: true, queue: true }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(one.calls.map((call) => call.state)).toEqual(["queued", "pending"]);
    /* Another card's Import while it runs: queued too. */
    const two = await applyReview(
      job,
      [{ call: second.id, apply: true, queue: true }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(two.calls.map((call) => call.state)).toEqual(["queued", "queued"]);
    expect(two.pending).toBe(0);
    /* A second click on a queued card: refused, nothing more started. */
    await expect(
      applyReview(job, [{ call: first.id, apply: true, queue: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(/is already queued/);
    expect(await commitCount()).toBe(before);

    /* A fresh read while they wait: queued, each with its import job. */
    await vi.waitFor(async () => {
      const decided = await readDecisions(dir, held);
      expect(decided.get(first.id)?.job).toBeTruthy();
    });
    const waiting = await curatorReview(job, { dir, contentDirectory });
    expect(waiting.calls.map((call) => call.state)).toEqual([
      "queued",
      "queued",
    ]);
    const firstJob = waiting.calls[0].importJob as string;
    expect(firstJob).toMatch(/^[0-9A-Z]{26}$/);
    const meta = await readJobMeta(dir, firstJob);
    expect(meta).toMatchObject({ kind: "import-url", status: "running" });
    /* The follow-up's model hears it is queued, not written. */
    expect(decisionsNote(held, await readDecisions(dir, held))).toContain(
      "approved and queued for import: not written yet",
    );

    /* The pages answer: both land, one commit each, nobody waiting. */
    open();
    await queuedImportsSettled();
    expect(await commitCount()).toBe(before + 2);
    const after = await curatorReview(job, { dir, contentDirectory });
    expect(after.calls.map((call) => [call.state, call.appliedSlug])).toEqual([
      ["applied", "carolina-pulled-pork"],
      ["applied", "pulled-pork-tacos"],
    ]);
    expect(after.calls[0].importJob).toBe(firstJob);
    expect(after.calls[1].importJob).toMatch(/^[0-9A-Z]{26}$/);
    expect(await exists("carolina-pulled-pork")).toBe(true);
    expect(await exists("pulled-pork-tacos")).toBe(true);
    expect((await readJobMeta(dir, firstJob))?.status).toBe("done");
    /* Decided now: not queued again. */
    await expect(
      applyReview(job, [{ call: first.id, apply: true, queue: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(/was already reviewed/);
  });

  it("revalidates each queued Import as it lands, not when the last one ends (67r)", async () => {
    const { job, held } = await heldRun();
    const [first, second] = held;
    /* The second page holds; the first answers at once. */
    const open = closeGate(["tacos"]);
    const revalidated: string[][] = [];
    const revalidate = vi.fn(async () => {
      const decided = await readDecisions(dir, held);
      revalidated.push(held.map((call) => decided.get(call.id)?.state ?? ""));
    });
    await applyReview(
      job,
      [
        { call: first.id, apply: true, queue: true },
        { call: second.id, apply: true, queue: true },
      ],
      { ctx, dir, testing: LOOPBACK, revalidate },
    );
    /* The first landed and was revalidated while the second still waits. */
    /* (What it read, not just that it was called: the read is async.) */
    await vi.waitFor(() => expect(revalidated).toHaveLength(1));
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(revalidated[0]).toEqual(["applied", "queued"]);
    expect(await exists("carolina-pulled-pork")).toBe(true);
    expect(await exists("pulled-pork-tacos")).toBe(false);

    open();
    await queuedImportsSettled();
    expect(revalidate).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(revalidated).toHaveLength(2));
    expect(revalidated[1]).toEqual(["applied", "applied"]);
  });

  it("queues only an applied import", async () => {
    const { job, held } = await heldRun();
    await expect(
      applyReview(job, [{ call: held[0].id, apply: false, queue: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(/Only an import is queued/);
    expect(await readDecisions(dir, held)).toEqual(new Map());
  });

  it("settles a queued Import the editor stopped before it started as failed, and Retry queues it again", async () => {
    const { job, held } = await heldRun();
    const [first] = held;
    /* As a restart leaves it: queued, no job, long ago. */
    await recordDecisions(dir, job, {
      [first.id]: {
        state: "queued",
        at: Date.now() - QUEUED_START_GRACE_MS - 1_000,
        by: "roger@example.com",
      },
    });
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[0]).toMatchObject({
      state: "failed",
      error: "interrupted: the editor stopped before this import started",
    });
    /* Settled for good, not only in the answer. */
    expect((await readDecisions(dir, [first])).get(first.id)?.state).toBe(
      "failed",
    );
    /* A plain Import of a failed card is still refused… */
    await expect(
      applyReview(job, [{ call: first.id, apply: true, queue: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(/was already reviewed/);
    /* …and Retry tries it again as it was held, queued. */
    const before = await commitCount();
    const retried = await applyReview(
      job,
      [{ call: first.id, apply: true, retry: true, queue: true }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(["queued", "applied"]).toContain(retried.calls[0].state);
    await queuedImportsSettled();
    const after = await curatorReview(job, { dir, contentDirectory });
    expect(after.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: "carolina-pulled-pork",
    });
    expect(after.calls[0]).not.toHaveProperty("error");
    expect(await commitCount()).toBe(before + 1);
  });

  it("keeps a queued Import queued inside its grace, with no job yet", async () => {
    const { job, held } = await heldRun();
    await recordDecisions(dir, job, {
      [held[0].id]: { state: "queued", at: Date.now() },
    });
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[0].state).toBe("queued");
    expect(review.calls[0]).not.toHaveProperty("importing");
  });

  it("settles a queued Import whose job ended unrecorded from the job: done is applied", async () => {
    const { job, held } = await heldRun();
    const [first] = held;
    await applyReview(job, [{ call: first.id, apply: true, queue: true }], {
      ctx,
      dir,
      testing: LOOPBACK,
    });
    await queuedImportsSettled();
    const landed = (await readDecisions(dir, [first])).get(first.id);
    expect(landed?.state).toBe("applied");
    const importJob = landed?.job as string;
    expect(importJob).toBeTruthy();
    /* As if the editor stopped between the job's end and its record. */
    await recordDecisions(dir, job, {
      [first.id]: {
        state: "queued",
        at: landed?.at as number,
        job: importJob,
      },
    });
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: "carolina-pulled-pork",
      importJob,
    });
  });

  it("reads a queued Import back from its job after a restart forgot it, and it still lands", async () => {
    const { job, held } = await heldRun();
    const [first] = held;
    const before = await commitCount();
    const open = closeGate();
    await applyReview(job, [{ call: first.id, apply: true, queue: true }], {
      ctx,
      dir,
      testing: LOOPBACK,
    });
    await vi.waitFor(async () => {
      expect(
        (await readDecisions(dir, [first])).get(first.id)?.job,
      ).toBeTruthy();
    });
    /* A fresh load with nothing of the click in memory: the review file
     * and the job's record say how it stands. */
    const running = forgetQueuedHere();
    await vi.waitFor(async () => {
      const fresh = await curatorReview(job, { dir, contentDirectory });
      expect(fresh.calls[0]).toMatchObject({
        state: "queued",
        importing: true,
      });
    });
    const fresh = await curatorReview(job, { dir, contentDirectory });
    const importJob = fresh.calls[0].importJob as string;
    expect((await readJobMeta(dir, importJob))?.status).toBe("running");
    open();
    await running;
    const after = await curatorReview(job, { dir, contentDirectory });
    expect(after.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: "carolina-pulled-pork",
      importJob,
    });
    expect(await commitCount()).toBe(before + 1);
  });

  it("settles a queued Import whose job's process is gone as failed (interrupted), and Retry lands it", async () => {
    const { job, held } = await heldRun();
    const [first] = held;
    const orphan = await plantJob("01JD62KRPHAN00000000000001", {
      status: "running",
      /* A pid that cannot be running. */
      pid: 2 ** 22 + 7,
    });
    await recordDecisions(dir, job, {
      [first.id]: { state: "queued", at: Date.now() - 10_000, job: orphan.id },
    });
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[0]).toMatchObject({
      state: "failed",
      importJob: orphan.id,
    });
    expect(review.calls[0].error).toMatch(
      /^interrupted: the process that ran it \(pid 4194311 /,
    );
    expect((await readJobMeta(dir, orphan.id))?.status).toBe("interrupted");
    const retried = await applyReview(
      job,
      [{ call: first.id, apply: true, retry: true, queue: true }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(retried.calls[0].state).toBe("queued");
    await queuedImportsSettled();
    const after = await curatorReview(job, { dir, contentDirectory });
    expect(after.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: "carolina-pulled-pork",
    });
    expect(after.calls[0].importJob).not.toBe(orphan.id);
  });

  it("settles a queued Import whose job failed or was cancelled as failed, in the job's words", async () => {
    const { job, held } = await heldRun();
    const [first, second] = held;
    const failed = await plantJob("01JD62KFA1ED00000000000001", {
      status: "failed",
      endedAt: Date.now() - 1_000,
      error: { code: "import_failed", message: "no recipe on the page" },
    });
    const cancelled = await plantJob("01JD62KCANCE1ED00000000001", {
      status: "cancelled",
      endedAt: Date.now() - 1_000,
      error: { code: "cancelled", message: "the job was cancelled" },
    });
    await recordDecisions(dir, job, {
      [first.id]: { state: "queued", at: Date.now() - 10_000, job: failed.id },
      [second.id]: {
        state: "queued",
        at: Date.now() - 10_000,
        job: cancelled.id,
      },
    });
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(
      review.calls.map((call) => [call.state, call.error, call.importJob]),
    ).toEqual([
      ["failed", "import_failed: no recipe on the page", failed.id],
      ["failed", "cancelled: the job was cancelled", cancelled.id],
    ]);
    /* Each may be tried again. */
    const retried = await applyReview(
      job,
      [
        { call: first.id, apply: true, retry: true, queue: true },
        { call: second.id, apply: true, retry: true, queue: true },
      ],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(retried.calls.map((call) => call.state)).toEqual([
      "queued",
      "queued",
    ]);
  });

  it("fails a queued Import with its own error when it throws before its job is named; a Retry finds the recipe it wrote", async () => {
    const { job, held } = await heldRun();
    const [first] = held;
    const before = await commitCount();
    storeFaults.fail = "the disk is full";
    await applyReview(job, [{ call: first.id, apply: true, queue: true }], {
      ctx,
      dir,
      testing: LOOPBACK,
    });
    await queuedImportsSettled();
    storeFaults.fail = undefined;
    /* Said at once, in its own words — not, a minute on, a restart. */
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[0]).toMatchObject({
      state: "failed",
      error: "the disk is full",
    });
    expect(review.calls[0]).not.toHaveProperty("importJob");
    /* Its import had written the recipe before the record failed. */
    expect(await exists("carolina-pulled-pork")).toBe(true);
    expect(await commitCount()).toBe(before + 1);

    /* Retry: the page is a recipe already — that recipe, not a copy. */
    const fetched = asked.length;
    const retried = await applyReview(
      job,
      [{ call: first.id, apply: true, retry: true, queue: true }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(retried.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: "carolina-pulled-pork",
    });
    expect(retried.calls[0]).not.toHaveProperty("error");
    await queuedImportsSettled();
    expect(await commitCount()).toBe(before + 1);
    expect(asked).toHaveLength(fetched);
    const decided = (await readDecisions(dir, [first])).get(first.id);
    expect(decided?.summary).toEqual({
      commits: 0,
      recipes: [
        {
          slug: "carolina-pulled-pork",
          name: "Carolina Pulled Pork",
          change: "imported",
        },
      ],
    });
  });

  it("keeps where a queued Import was placed: named with its job, and kept when settled after a restart", async () => {
    const { job, held } = await heldRun();
    const [first, second] = held;
    /* Another page's recipe holds the slug; the setting places it. */
    await createRecipe(ctx, {
      name: "Carolina Pulled Pork",
      date: 2_000,
      source: { url: "https://elsewhere.test/carolina-pulled-pork" },
    });
    const open = closeGate();
    await applyReview(job, [{ call: first.id, apply: true, queue: true }], {
      ctx,
      dir,
      testing: LOOPBACK,
      renameTaken: true,
    });
    await vi.waitFor(async () => {
      expect(
        (await readDecisions(dir, [first])).get(first.id)?.job,
      ).toBeTruthy();
    });
    const queued = (await readDecisions(dir, [first])).get(first.id);
    expect(queued?.renamedFrom).toBe("carolina-pulled-pork");
    const placed = (queued?.input as { slug?: string } | undefined)?.slug;
    expect(placed).toBeTruthy();
    expect(placed).not.toBe("carolina-pulled-pork");
    open();
    await queuedImportsSettled();
    const landed = await curatorReview(job, { dir, contentDirectory });
    expect(landed.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: placed,
      renamedFrom: "carolina-pulled-pork",
    });
    expect(landed.calls[0]).not.toHaveProperty("chosen");

    /* The person's "Import as …", its job ended unrecorded: settled
     * applied, still the person's choice; and failed keeps none of it. */
    const done = await plantJob("01JD62KD0NE000000000000001", {
      status: "done",
      endedAt: Date.now() - 1_000,
      result: { slug: "pulled-pork-tacos-elsewhere" },
    });
    await recordDecisions(dir, job, {
      [second.id]: {
        state: "queued",
        at: Date.now() - 10_000,
        job: done.id,
        input: {
          ...(second.input as object),
          slug: "pulled-pork-tacos-elsewhere",
        },
        renamedFrom: "pulled-pork-tacos",
        chosen: true,
        takenBy: { slug: "pulled-pork-tacos", name: "Your Tacos" },
      },
    });
    const settled = await curatorReview(job, { dir, contentDirectory });
    expect(settled.calls[1]).toMatchObject({
      state: "applied",
      appliedSlug: "pulled-pork-tacos-elsewhere",
      renamedFrom: "pulled-pork-tacos",
      chosen: true,
      taken: { slug: "pulled-pork-tacos", name: "Your Tacos" },
    });
    const gone = await plantJob("01JD62KFA1ED00000000000002", {
      status: "failed",
      endedAt: Date.now() - 1_000,
      error: { code: "import_failed", message: "no recipe on the page" },
    });
    await recordDecisions(dir, job, {
      [second.id]: {
        state: "queued",
        at: Date.now() - 10_000,
        job: gone.id,
        renamedFrom: "pulled-pork-tacos",
        chosen: true,
      },
    });
    const failedNow = (await readDecisions(dir, [second])).get(second.id);
    expect(failedNow?.state).toBe("queued");
    await curatorReview(job, { dir, contentDirectory });
    const failed = (await readDecisions(dir, [second])).get(second.id);
    expect(failed).toMatchObject({
      state: "failed",
      error: "import_failed: no recipe on the page",
    });
    expect(failed).not.toHaveProperty("renamedFrom");
    expect(failed).not.toHaveProperty("chosen");
  });
});
