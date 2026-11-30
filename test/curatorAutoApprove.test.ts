// @vitest-environment node
//
// 53b (w02): imports from the preferred sources, approved by the curator
// itself. An online run (on a stand-in model, never a real one: D3) whose
// writes are held approves, at its end, each held import the model picked
// with a reason from a site in Settings › Preferred sources that passed
// "already have" — through the review's own write path, one commit per
// import, marked as the curator's (`auto`), with its commit. Everything else
// stays held: another site, a page the model did not pick, the switch off,
// a source or a close name you have, a decided call, another tool; a failed
// import stays held with its error said; a run that does not hold (the CLI)
// writes as before and approves nothing. The pages and the web search are
// served on 127.0.0.1 (one server a site), as `curatorIntents.test.ts` does.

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
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  autoApprovalCheck,
  autoApproveImports,
  preferredSiteOf,
} from "../websites/recipe-website/editor/controller/agent/autoApprove";
import {
  AUTO_APPROVED_WORDS,
  decisionsNote,
  heldCalls,
  type HeldCall,
} from "../websites/recipe-website/editor/controller/agent/held";
import type { OnlineOutcome } from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  planLines,
  planProgress,
} from "../websites/recipe-website/editor/controller/agent/planSteps";
import {
  applyReview,
  curatorReview,
} from "../websites/recipe-website/editor/controller/agent/review";
import {
  readDecisions,
  recordDecisions,
} from "../websites/recipe-website/editor/controller/agent/reviewStore";
import { siteSuffixedSlugs } from "../websites/recipe-website/editor/controller/curation/linkedImport";
import {
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import { NO_JOB } from "../websites/recipe-website/editor/controller/jobs/context";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import { readJobLog } from "../websites/recipe-website/editor/controller/jobs/store";
import type {
  ChatJsonRequest,
  ChatJsonResult,
} from "../websites/recipe-website/editor/controller/llm/client";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";
import { sourceUrlKey } from "recipe-website-common/util/roundupPage";

const MODEL_URL = "http://model.test:11434";

let dir: string;
let contentDirectory: string;
let settingsDir: string;
let ctx: CurationContext;
let git: SimpleGit;
const servers: Server[] = [];

/** A JSON-LD recipe page. */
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

/** Whether each site's page answers (a site set `false` answers 500). */
const up = new Map<string, boolean>();

/** One server a site, each with one recipe page at `/<name>`; its URL. */
async function site(name: string, title: string): Promise<string> {
  up.set(name, true);
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== `/${name}`) {
      response.writeHead(404).end("not found");
      return;
    }
    if (!up.get(name)) {
      response.writeHead(500).end("down");
      return;
    }
    response
      .writeHead(200, { "content-type": "text/html" })
      .end(recipePage(title));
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

const hostOf = (url: string) => new URL(url).host;

/** The stand-in model: the online plan's two small calls. */
function standInChat(picks: { n: number; why: string }[], count = 3) {
  return async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    const data =
      request.schemaName === "intent_online_ask"
        ? { subject: "pulled pork", count, constraints: [] }
        : request.schemaName === "intent_online_pick"
          ? { picks }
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
  };
}

async function run(
  prompt: string,
  {
    chat,
    preferredSites,
    autoApprove,
    hold = true,
  }: {
    chat: ReturnType<typeof standInChat>;
    preferredSites: string[];
    autoApprove: boolean;
    hold?: boolean;
  },
): Promise<{
  job: string;
  result: AgentJobResult;
  records: TranscriptRecord[];
}> {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    intent: "online",
    ...(hold ? { hold: true } : {}),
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
        standIn: { chat, preferredSites },
        autoApprove,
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
  dir = await mkdtemp(join(tmpdir(), "autoapprove-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "autoapprove-content-"));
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
  settingsDir = await mkdtemp(join(tmpdir(), "autoapprove-settings-"));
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
  setFetchGuardTesting({ allowHosts: ["127.0.0.1"] });
  up.clear();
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
  await rm(settingsDir, { recursive: true, force: true });
});

/** Four pages on four sites; the first two are the preferred ones. */
async function fourPages() {
  const pages = {
    carolina: await site("carolina", "Carolina Pulled Pork"),
    oven: await site("oven", "Oven Pulled Pork Shoulder"),
    tacos: await site("tacos", "Pulled Pork Tacos"),
    sandwiches: await site("sandwiches", "Slow Cooker Pulled Pork Sandwiches"),
  };
  await searxng([
    { title: "Carolina Pulled Pork", url: pages.carolina },
    { title: "Oven Pulled Pork Shoulder", url: pages.oven },
    { title: "Pulled Pork Tacos", url: pages.tacos },
    { title: "Slow Cooker Pulled Pork Sandwiches", url: pages.sandwiches },
  ]);
  /* A recipe of yours (so the index exists), not close to any of them. */
  await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
  return pages;
}

const PICKS = [
  { n: 1, why: "a vinegar sauce" },
  { n: 2, why: "an overnight oven method" },
  { n: 3, why: "a taco night" },
];
const ASK = "3 pulled pork recipes I don't already have";

describe("preferredSiteOf", () => {
  it("matches the host or its registrable domain, as the setting keeps it", () => {
    const sites = ["sallysbakingaddiction.com"];
    expect(
      preferredSiteOf("https://www.sallysbakingaddiction.com/pie/", sites),
    ).toBe("sallysbakingaddiction.com");
    expect(
      preferredSiteOf("https://recipes.sallysbakingaddiction.com/x", sites),
    ).toBe("sallysbakingaddiction.com");
    expect(
      preferredSiteOf(
        "https://sallysbakingaddiction.com.evil.example/x",
        sites,
      ),
    ).toBeUndefined();
    expect(preferredSiteOf("https://seriouseats.com/x", sites)).toBeUndefined();
    expect(
      preferredSiteOf("ftp://sallysbakingaddiction.com/x", sites),
    ).toBeUndefined();
    expect(preferredSiteOf("not a url", sites)).toBeUndefined();
    expect(preferredSiteOf("https://sallysbakingaddiction.com/x", [])).toBe(
      undefined,
    );
  });
});

describe("autoApprovalCheck (each condition)", () => {
  const sites = ["sallysbakingaddiction.com"];
  const url = "https://sallysbakingaddiction.com/pulled-pork/";
  const item = { url, name: "Pulled Pork Sliders", why: "sliders", call: "c1" };
  const call: HeldCall = {
    id: "c1",
    job: "j1",
    tool: "recipe_import",
    input: { url },
    held: { url, slug: "pulled-pork-sliders", name: "Pulled Pork Sliders" },
    t: "2026-11-30T10:00:00.000Z",
  };
  const ok = {
    item,
    call,
    decided: false,
    sites,
    existing: new Map<string, string>(),
    bank: [{ slug: "beef-stew", name: "Beef Stew" }],
  };

  it("passes when every condition holds", () => {
    expect(autoApprovalCheck(ok)).toEqual({
      site: "sallysbakingaddiction.com",
    });
  });

  it("holds each failing one, saying why", () => {
    const problem = (over: Partial<typeof ok>) => {
      const check = autoApprovalCheck({ ...ok, ...over });
      return "problem" in check ? check.problem : undefined;
    };
    expect(problem({ call: undefined })).toMatch(/no held call/);
    expect(problem({ call: { ...call, tool: "group_create" } })).toMatch(
      /group_create is never approved/,
    );
    expect(problem({ call: { ...call, tool: "term_assign" } })).toMatch(
      /never approved/,
    );
    expect(problem({ decided: true })).toMatch(/already decided/);
    expect(problem({ item: { ...item, why: undefined } })).toMatch(
      /did not pick it/,
    );
    expect(problem({ sites: ["seriouseats.com"] })).toMatch(
      /not from a preferred source/,
    );
    expect(
      problem({
        call: {
          ...call,
          held: { ...call.held, url: "https://elsewhere.example/x" },
        },
      }),
    ).toMatch(/not on the preferred source/);
    expect(
      problem({ call: { ...call, held: { ...call.held, conflict: true } } }),
    ).toMatch(/already has that address/);
    expect(
      problem({
        call: {
          ...call,
          held: {
            ...call.held,
            recipes: [{ name: "A" }, { name: "B" }],
          },
        },
      }),
    ).toMatch(/several recipes/);
    expect(problem({ existing: undefined })).toMatch(/could not be checked/);
    expect(
      problem({
        existing: new Map([[sourceUrlKey(url) as string, "mine"]]),
      }),
    ).toMatch(/you have its page as mine/);
    expect(
      problem({ bank: [{ slug: "sliders", name: "Pulled Pork Sliders" }] }),
    ).toMatch(/close to your Pulled Pork Sliders/);
  });
});

describe("a held online run approves its preferred sources' picks (53b)", () => {
  it("imports the preferred picks itself, one commit each, marked as the curator's; the rest stay held", async () => {
    const pages = await fourPages();
    const before = await commitCount();
    const preferred = [hostOf(pages.carolina), hostOf(pages.oven)];
    const { job, result, records } = await run(ASK, {
      chat: standInChat(PICKS),
      preferredSites: preferred,
      autoApprove: true,
    });
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed.map((item) => item.url)).toEqual([
      pages.carolina,
      pages.oven,
      pages.tacos,
    ]);

    /* Two imports, two commits, one each. */
    expect(await commitCount()).toBe(before + 2);
    expect(await exists("carolina-pulled-pork")).toBe(true);
    expect(await exists("oven-pulled-pork-shoulder")).toBe(true);
    expect(await exists("pulled-pork-tacos")).toBe(false);
    expect(outcome.auto).toEqual([
      expect.objectContaining({
        url: pages.carolina,
        site: preferred[0],
        state: "applied",
        slug: "carolina-pulled-pork",
        commit: expect.stringMatching(/^[0-9a-f]{40}$/),
      }),
      expect.objectContaining({
        url: pages.oven,
        site: preferred[1],
        state: "applied",
        slug: "oven-pulled-pork-shoulder",
        commit: expect.stringMatching(/^[0-9a-f]{40}$/),
      }),
    ]);
    const [first, second] = outcome.auto ?? [];
    expect(first.commit).not.toBe(second.commit);
    /* Each commit is its own recipe's. */
    for (const auto of outcome.auto ?? []) {
      const files = await git.raw([
        "show",
        "--name-only",
        "--format=",
        auto.commit as string,
      ]);
      expect(files).toContain(auto.slug);
    }

    /* The review: the curator's, not a person's; the third still waits. */
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.pending).toBe(1);
    const states = review.calls.map((call) => [
      (call.input as { url: string }).url,
      call.state,
      call.auto?.by,
    ]);
    expect(states).toEqual([
      [pages.carolina, "applied", "curator"],
      [pages.oven, "applied", "curator"],
      [pages.tacos, "pending", undefined],
    ]);
    expect(review.calls[0]).toMatchObject({
      auto: { by: "curator", rule: "preferred-source", site: preferred[0] },
      commit: first.commit,
    });
    const decisions = await readDecisions(dir, heldCalls(records));
    expect(decisions.get(review.calls[0].id)).not.toHaveProperty("by");

    /* The answer, the step log, and a follow-up's note all say so. */
    expect(result.text).toContain(
      "2 from your preferred sources imported, approved by the curator; 1 held for your OK",
    );
    expect(result.text).toContain(AUTO_APPROVED_WORDS);
    expect(result.text).toContain("(/recipe/carolina-pulled-pork)");
    const { lines } = await readJobLog(dir, job);
    /* Steps of the run itself (under the job's root), not an import's. */
    const auto = planLines(lines).filter(
      (line) => line.step === "agent.autoapprove" && line.phase === "start",
    );
    expect(auto.map((line) => line.data?.url)).toEqual([
      pages.carolina,
      pages.oven,
    ]);
    expect(
      lines.some(
        (line) =>
          line.step === "agent.autoapprove" &&
          line.msg?.includes("held for you: Pulled Pork Tacos"),
      ),
    ).toBe(true);
    const steps = planProgress("online", lines, { ended: true, done: true });
    expect(steps.find((step) => step.key === "auto")).toMatchObject({
      state: "done",
      detail: "2 imported",
    });
    expect(decisionsNote(heldCalls(records), decisions)).toContain(
      "approved by the curator itself",
    );

    /* A person can still decide the held one; the curator's are final. */
    await expect(
      applyReview(job, [{ call: review.calls[0].id, apply: true }], {
        ctx,
        dir,
      }),
    ).rejects.toThrow(/already reviewed/);
    const after = await applyReview(
      job,
      [{ call: review.calls[2].id, apply: false }],
      { ctx, dir },
    );
    expect(after.pending).toBe(0);
    expect(await commitCount()).toBe(before + 2);
  });

  it("holds everything when the switch is off", async () => {
    const pages = await fourPages();
    const before = await commitCount();
    const { job, result } = await run(ASK, {
      chat: standInChat(PICKS),
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: false,
    });
    expect(result.stopReason).toBe("done");
    expect((result.outcome as OnlineOutcome).auto).toBeUndefined();
    expect(await commitCount()).toBe(before);
    expect((await curatorReview(job, { dir, contentDirectory })).pending).toBe(
      3,
    );
    expect(result.text).toContain("held for your OK:");
    const { lines } = await readJobLog(dir, job);
    expect(lines.some((line) => line.step === "agent.autoapprove")).toBe(false);
  });

  it("holds a preferred page the model did not pick (no pick step: as many pages as asked)", async () => {
    const carolina = await site("carolina", "Carolina Pulled Pork");
    const oven = await site("oven", "Oven Pulled Pork Shoulder");
    await searxng([
      { title: "Carolina Pulled Pork", url: carolina },
      { title: "Oven Pulled Pork Shoulder", url: oven },
    ]);
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    const before = await commitCount();
    const { job, result } = await run("2 pulled pork recipes", {
      chat: standInChat([], 2),
      preferredSites: [hostOf(carolina)],
      autoApprove: true,
    });
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed).toHaveLength(2);
    expect(outcome.proposed.every((item) => item.why === undefined)).toBe(true);
    expect(outcome.auto).toBeUndefined();
    expect(await commitCount()).toBe(before);
    expect((await curatorReview(job, { dir, contentDirectory })).pending).toBe(
      2,
    );
  });

  it("writes as before and approves nothing when the run does not hold (the CLI)", async () => {
    const pages = await fourPages();
    const before = await commitCount();
    const { job, result, records } = await run(ASK, {
      chat: standInChat(PICKS),
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: true,
      hold: false,
    });
    expect(result.stopReason).toBe("done");
    expect((result.outcome as OnlineOutcome).auto).toBeUndefined();
    expect(heldCalls(records)).toEqual([]);
    /* The plan's own three writes, nothing on top. */
    expect(await commitCount()).toBe(before + 3);
    const { lines } = await readJobLog(dir, job);
    expect(lines.some((line) => line.step === "agent.autoapprove")).toBe(false);
  });
});

describe("autoApproveImports, after a run held everything", () => {
  /** An online run with the switch off: three held imports. */
  async function heldRun() {
    const pages = await fourPages();
    const ran = await run(ASK, {
      chat: standInChat(PICKS),
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: false,
    });
    const outcome = ran.result.outcome as OnlineOutcome;
    return { pages, ...ran, outcome };
  }

  it("leaves a failed import held, its error said", async () => {
    const { pages, job, outcome } = await heldRun();
    const before = await commitCount();
    up.set("carolina", false);
    const auto = await autoApproveImports({
      ctx,
      dir,
      jobId: job,
      job: NO_JOB,
      testing: { allowHosts: ["127.0.0.1"] },
      sites: [hostOf(pages.carolina)],
      proposed: outcome.proposed,
    });
    expect(auto).toEqual([
      expect.objectContaining({
        url: pages.carolina,
        state: "failed",
        error: expect.any(String),
      }),
    ]);
    expect(auto[0]).not.toHaveProperty("commit");
    expect(await commitCount()).toBe(before);
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.pending).toBe(3);
    expect(review.calls[0]).not.toHaveProperty("auto");

    /* It is still the person's to decide. (Their Import goes through the
     * review route's tools, which refuse a loopback page: a Skip here.) */
    const after = await applyReview(
      job,
      [{ call: review.calls[0].id, apply: false }],
      { ctx, dir },
    );
    expect(after.calls[0]).toMatchObject({ state: "discarded" });
    expect(after.calls[0]).not.toHaveProperty("auto");
    expect(await commitCount()).toBe(before);
  });

  it("checks what you have again: a source or a close name you now have stays held", async () => {
    const { pages, job, outcome } = await heldRun();
    /* Since the run: a recipe from the carolina page, and one named like
     * the oven page's. */
    await createRecipe(ctx, {
      name: "My Carolina Pork",
      date: 2_000,
      source: { url: pages.carolina },
    });
    await createRecipe(ctx, { name: "Oven Pulled Pork Shoulder", date: 3_000 });
    const before = await commitCount();
    const auto = await autoApproveImports({
      ctx,
      dir,
      jobId: job,
      job: NO_JOB,
      testing: { allowHosts: ["127.0.0.1"] },
      sites: [hostOf(pages.carolina), hostOf(pages.oven)],
      proposed: outcome.proposed,
    });
    expect(auto).toEqual([]);
    expect(await commitCount()).toBe(before);
    expect((await curatorReview(job, { dir, contentDirectory })).pending).toBe(
      3,
    );
  });

  it("never re-decides a call a person decided", async () => {
    const { pages, job, outcome } = await heldRun();
    const review = await curatorReview(job, { dir, contentDirectory });
    await applyReview(job, [{ call: review.calls[0].id, apply: false }], {
      ctx,
      dir,
    });
    const before = await commitCount();
    const auto = await autoApproveImports({
      ctx,
      dir,
      jobId: job,
      job: NO_JOB,
      testing: { allowHosts: ["127.0.0.1"] },
      sites: [hostOf(pages.carolina)],
      proposed: outcome.proposed,
    });
    expect(auto).toEqual([]);
    expect(await commitCount()).toBe(before);
    expect(
      (await curatorReview(job, { dir, contentDirectory })).calls[0].state,
    ).toBe("discarded");
  });
});

/*
 * 53b, the croquetas (Roger, run 01M8NQHFVXWBG834E3ATGQNYHV): two held
 * imports whose names make one slug — two imported, the third failed
 * `slug_conflict` with no way on. e06's rule (50e's `<slug>-<site>`) now
 * applies at hold time, at apply time, and to a card that already failed.
 */
describe("a taken slug (53b)", () => {
  const LOOPBACK = { allowHosts: ["127.0.0.1"] };
  const SLUG = "croquetas-de-jamon-ham-croquettes";

  async function croquetas(titles: string[]) {
    const pages: string[] = [];
    for (const [index, title] of titles.entries()) {
      pages.push(await site(`croquetas${index}`, title));
    }
    await searxng(titles.map((title, index) => ({ title, url: pages[index] })));
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    return pages;
  }

  it("holds a second pick of the same slug at <slug>-<site>, and both apply", async () => {
    const [noshery, sassy] = await croquetas([
      "Croquetas de Jamón | Ham Croquettes",
      "Croquetas de Jamón (Ham Croquettes)",
    ]);
    const { job, result, records } = await run("2 croquetas recipes", {
      chat: standInChat([], 2),
      preferredSites: [],
      autoApprove: false,
    });
    const suffixed = siteSuffixedSlugs(SLUG, sassy)[0];
    expect(suffixed).toMatch(new RegExp(`^${SLUG}-.+`));
    const held = heldCalls(records);
    expect(held.map((call) => call.input)).toEqual([
      { url: noshery },
      { url: sassy, slug: suffixed },
    ]);
    expect(held.map((call) => call.held.slug)).toEqual([SLUG, suffixed]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed[0]).not.toHaveProperty("renamedFrom");
    expect(outcome.proposed[1]).toMatchObject({
      slug: suffixed,
      renamedFrom: SLUG,
      takenBy: { name: "Croquetas de Jamón | Ham Croquettes", pick: true },
    });
    expect(result.text).toContain(
      `would be saved as “${suffixed}” (“${SLUG}” is taken by Croquetas de Jamón | Ham Croquettes`,
    );

    const after = await applyReview(
      job,
      held.map((call) => ({ call: call.id, apply: true })),
      { ctx, dir, testing: LOOPBACK },
    );
    expect(after.calls.map((call) => [call.state, call.appliedSlug])).toEqual([
      ["applied", SLUG],
      ["applied", suffixed],
    ]);
    expect(await exists(SLUG)).toBe(true);
    expect(await exists(suffixed)).toBe(true);
  });

  it("applies under <slug>-<site> when the slug was taken after the hold, and says so", async () => {
    const [page] = await croquetas(["Croquetas de Jamón | Ham Croquettes"]);
    const { job, records } = await run("1 croquetas recipe", {
      chat: standInChat([], 1),
      preferredSites: [],
      autoApprove: false,
    });
    const [held] = heldCalls(records);
    expect(held.input).toEqual({ url: page });
    expect(held.held.slug).toBe(SLUG);
    /* Since the hold: another source's recipe at that slug. */
    await createRecipe(ctx, {
      name: "Croquetas de Jamón: Ham Croquettes",
      date: 2_000,
      source: { url: "https://asassyspoon.com/ham-croquettes/" },
    });
    expect(await exists(SLUG)).toBe(true);
    const suffixed = siteSuffixedSlugs(SLUG, page)[0];
    const after = await applyReview(job, [{ call: held.id, apply: true }], {
      ctx,
      dir,
      testing: LOOPBACK,
    });
    expect(after.calls[0]).toMatchObject({
      state: "applied",
      renamedFrom: SLUG,
      appliedSlug: suffixed,
    });
    expect(await exists(suffixed)).toBe(true);
    /* The decision keeps the input it ran with. */
    const decisions = await readDecisions(dir, [held]);
    expect(decisions.get(held.id)?.input).toEqual({
      url: page,
      slug: suffixed,
    });
  });

  it("offers a card that failed on a taken slug a retry, through the same path", async () => {
    const [page] = await croquetas(["Croquetas de Jamón | Ham Croquettes"]);
    const { job, records } = await run("1 croquetas recipe", {
      chat: standInChat([], 1),
      preferredSites: [],
      autoApprove: false,
    });
    const [held] = heldCalls(records);
    await createRecipe(ctx, {
      name: "Croquetas de Jamón: Ham Croquettes",
      date: 2_000,
      source: {
        url: "https://thenoshery.com/croquetas-jamon-ham-croquettes/",
      },
    });
    /* As the real run's review file has it (before this fix). */
    await recordDecisions(dir, job, {
      [held.id]: {
        state: "failed",
        at: 1,
        by: "roger@example.com",
        error: `slug_conflict: Content with slug "${SLUG}" already exists`,
      },
    });
    const suffixed = siteSuffixedSlugs(SLUG, page)[0];
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[0]).toMatchObject({
      state: "failed",
      retrySlug: suffixed,
    });
    /* Not without `retry`. */
    await expect(
      applyReview(job, [{ call: held.id, apply: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(/already reviewed/);
    const before = await commitCount();
    const after = await applyReview(
      job,
      [{ call: held.id, apply: true, retry: true }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(after.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: suffixed,
      renamedFrom: SLUG,
    });
    expect(after.calls[0]).not.toHaveProperty("retrySlug");
    expect(await commitCount()).toBe(before + 1);
    /* Decided now: `retry` is only for that failure. */
    await expect(
      applyReview(job, [{ call: held.id, apply: true, retry: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(/only after an import failed on a taken slug/);
  });
});
