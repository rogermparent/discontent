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
import { simpleGit, type SimpleGit } from "simple-git";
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
  CURATOR_AUTHOR_NAME,
  autoApprovalCheck,
  autoApproveImports,
  curatorCommitNote,
  preferredSiteOf,
} from "../websites/recipe-website/editor/controller/agent/autoApprove";
import {
  AUTO_APPROVED_WORDS,
  chosenWords,
  decisionsNote,
  heldCalls,
  type HeldCall,
} from "../websites/recipe-website/editor/controller/agent/held";
import type { OnlineOutcome } from "../websites/recipe-website/editor/controller/agent/intents/online";
import type { PartsOutcome } from "../websites/recipe-website/editor/controller/agent/intents/compound";
import {
  IntentRun,
  planCallNumber,
} from "../websites/recipe-website/editor/controller/agent/intents/runner";
import type { ProposedImport } from "../websites/recipe-website/editor/controller/agent/autoApprove";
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
  withReviewLock,
} from "../websites/recipe-website/editor/controller/agent/reviewStore";
import { siteSuffixedSlugs } from "../websites/recipe-website/editor/controller/curation/linkedImport";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  createGroup,
  getGroup,
} from "../websites/recipe-website/editor/controller/curation/groups";
import { addToShopping } from "../websites/recipe-website/editor/controller/curation/shopping";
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
import {
  emptyUsage,
  type ChatToolsRequest,
  type ChatToolsResult,
} from "../websites/recipe-website/editor/controller/llm/tools";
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
/** A site's page moved: it answers a redirect to this URL (53b review). */
const moved = new Map<string, string>();
/** Called when a site's page is asked for, before it answers. */
const onRequest = new Map<string, () => void>();

/** One server a site, each with one recipe page at `/<name>`; its URL. */
async function site(
  name: string,
  title: string,
  /** 63b review: a page of its own (one with no times). */
  html = recipePage(title),
): Promise<string> {
  up.set(name, true);
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== `/${name}`) {
      response.writeHead(404).end("not found");
      return;
    }
    onRequest.get(name)?.();
    if (!up.get(name)) {
      response.writeHead(500).end("down");
      return;
    }
    const to = moved.get(name);
    if (to) {
      response.writeHead(302, { location: to }).end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html" }).end(html);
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
    continues,
    model,
    renameTaken,
    intent = "online",
  }: {
    chat: ReturnType<typeof standInChat>;
    /** 57d: a follow-up's intent (`any` keeps the open loop; `null`, none). */
    intent?: AgentJobSpec["intent"] | null;
    preferredSites: string[];
    /** Unset: the editor's setting decides (53b review, finding 4). */
    autoApprove: boolean | undefined;
    /** 54a: unset, the setting decides ("Rename taken slugs automatically"). */
    renameTaken?: boolean;
    hold?: boolean;
    /** A follow-up of this run, on the loop's stand-in `model`. */
    continues?: string;
    model?: NonNullable<Parameters<typeof runAgentJob>[1]["standIn"]>["model"];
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
    ...(intent ? { intent } : {}),
    ...(hold ? { hold: true } : {}),
    ...(continues ? { continues } : {}),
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
        standIn: { chat, preferredSites, ...(model ? { model } : {}) },
        ...(autoApprove !== undefined ? { autoApprove } : {}),
        ...(renameTaken !== undefined ? { renameTaken } : {}),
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
  moved.clear();
  onRequest.clear();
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

/** 57b: the open loop's stand-in, holding one import of `url` (call `id`). */
function loopImports(url: string, id: string) {
  const turn = (
    message: ChatToolsResult["message"],
    stop: ChatToolsResult["stop"],
  ): ChatToolsResult => ({
    message,
    stop,
    usage: emptyUsage(),
    model: "scripted",
    api: "ollama",
    durationMs: 1,
  });
  const turns = [
    turn(
      {
        role: "assistant",
        text: "",
        toolCalls: [{ id, name: "recipe_import", input: { url } }],
      },
      "tool_use",
    ),
    turn({ role: "assistant", text: "Held it.", toolCalls: [] }, "end"),
  ];
  let next = 0;
  return async () => turns[Math.min(next++, turns.length - 1)];
}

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

  it("keeps one hosted blog its own site, never its whole platform (53b review)", () => {
    const sites = [
      "myblog.blogspot.com",
      "me.github.io",
      "cook.wordpress.com",
      "cook.substack.com",
    ];
    for (const url of [
      "https://myblog.blogspot.com/2024/pie.html",
      "https://me.github.io/recipes/pie/",
      "https://www.cook.wordpress.com/pie/",
      "https://cook.substack.com/p/pie",
    ]) {
      expect(preferredSiteOf(url, sites), url).toBe(
        new URL(url).hostname.replace(/^www\./, ""),
      );
    }
    for (const url of [
      "https://otherblog.blogspot.com/2024/pie.html",
      "https://someone.github.io/pie/",
      "https://spam.wordpress.com/pie/",
      "https://spam.substack.com/p/pie",
      "https://blogspot.com/x",
    ]) {
      expect(preferredSiteOf(url, sites), url).toBeUndefined();
    }
    /* A platform's name (as a list saved before could hold) never
     * vouches for its blogs. */
    expect(
      preferredSiteOf("https://otherblog.blogspot.com/x", ["blogspot.com"]),
    ).toBeUndefined();
    expect(
      preferredSiteOf("https://spam.wordpress.com/x", ["wordpress.com"]),
    ).toBeUndefined();
  });
});

describe("autoApprovalCheck (each condition)", () => {
  const sites = ["sallysbakingaddiction.com"];
  const url = "https://sallysbakingaddiction.com/pulled-pork/";
  const item: ProposedImport = {
    url,
    name: "Pulled Pork Sliders",
    why: "sliders",
    call: "c1",
    finalUrl: url,
  };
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

  it("65a (x02): takes a page the judge found meeting everything asked as a reasoned pick, every other guard kept", () => {
    const fit: ProposedImport = { ...item, why: undefined, fits: true };
    expect(autoApprovalCheck({ ...ok, item: fit })).toEqual({
      site: "sallysbakingaddiction.com",
    });
    const problem = (over: Partial<typeof ok>) => {
      const check = autoApprovalCheck({ ...ok, item: fit, ...over });
      return "problem" in check ? check.problem : undefined;
    };
    /* Already have: its page, or a close name. */
    expect(problem({ existing: new Map([[sourceUrlKey(url)!, "pp"]]) })).toBe(
      "you have its page as pp",
    );
    expect(
      problem({ bank: [{ slug: "pps", name: "Pulled Pork Sliders" }] }),
    ).toMatch(/close to your Pulled Pork Sliders/);
    /* A free slug, one recipe, no linked imports, no video. */
    expect(problem({ item: { ...fit, takenBy: { name: "Sliders" } } })).toMatch(
      /is taken by your Sliders/,
    );
    expect(problem({ item: { ...fit, linksToImport: 1 } })).toMatch(
      /links 1 more recipe/,
    );
    const video = "https://www.youtube.com/watch?v=abc123def45";
    expect(
      problem({
        item: { ...fit, url: video, finalUrl: video },
        call: { ...call, input: { url: video } },
        sites: ["youtube.com"],
      }),
    ).toMatch(/video is never approved/);
    expect(problem({ sites: ["seriouseats.com"] })).toMatch(
      /not from a preferred source/,
    );
  });

  it("57b (Db9): holds a page another card of the conversation still offers, by any spelling", () => {
    const waits = (...urls: string[]) =>
      autoApprovalCheck({
        ...ok,
        waiting: new Set(urls.map((each) => sourceUrlKey(each) ?? each)),
      });
    expect(waits(`${url}?utm_source=feed`)).toEqual({
      problem:
        "the same page waits for you on another card of this conversation",
    });
    /* Where it landed counts too. */
    expect(
      autoApprovalCheck({
        ...ok,
        item: { ...item, finalUrl: "https://sallysbakingaddiction.com/pp/" },
        waiting: new Set([
          sourceUrlKey("https://sallysbakingaddiction.com/pp/")!,
        ]),
      }),
    ).toMatchObject({ problem: expect.stringMatching(/waits for you/) });
    expect(waits("https://sallysbakingaddiction.com/other/")).toEqual({
      site: "sallysbakingaddiction.com",
    });
    expect(waits()).toEqual({ site: "sallysbakingaddiction.com" });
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
      /did not pick it with a reason, nor judge it to meet everything asked/,
    );
    expect(problem({ sites: ["seriouseats.com"] })).toMatch(
      /not from a preferred source/,
    );
    /* 53b review: where the page landed when it was read, not the URL
     * again (the dry run's `url` is the call's own). */
    expect(
      problem({ item: { ...item, finalUrl: "https://elsewhere.example/x" } }),
    ).toMatch(/its page lands on elsewhere.example, not sallysbakingaddiction/);
    expect(
      problem({
        item: {
          ...item,
          finalUrl: "https://sallysbakingaddiction.com.evil.example/x",
        },
      }),
    ).toMatch(/lands on/);
    expect(problem({ item: { ...item, finalUrl: undefined } })).toMatch(
      /where its page lands is not known/,
    );
    /* A redirect within the site is still the site. */
    expect(
      problem({
        item: {
          ...item,
          finalUrl: "https://www.sallysbakingaddiction.com/pulled-pork-2/",
        },
      }),
    ).toBeUndefined();
    expect(
      problem({
        item: { ...item, url: "https://sallysbakingaddiction.com/other/" },
      }),
    ).toMatch(/not for this page/);
    const video = "https://www.youtube.com/watch?v=Z8J2HgaaSgQ";
    expect(
      problem({
        item: { ...item, url: video, finalUrl: video },
        call: { ...call, input: { url: video } },
        sites: ["youtube.com"],
      }),
    ).toMatch(/a video is never approved/);
    expect(problem({ item: { ...item, linksToImport: 2 } })).toMatch(
      /links 2 more recipes it would import/,
    );
    expect(
      problem({
        existing: new Map([
          [
            sourceUrlKey(
              "https://www.sallysbakingaddiction.com/pulled-pork-2/",
            ) as string,
            "mine-too",
          ],
        ]),
        item: {
          ...item,
          finalUrl: "https://www.sallysbakingaddiction.com/pulled-pork-2/",
        },
      }),
    ).toMatch(/you have its page as mine-too/);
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
    /* 54a: held under its own slug, which another recipe or pick holds:
     * "Import as …" is the person's call. Renamed at hold (the advanced
     * setting), it is approved as before. */
    expect(
      problem({
        item: {
          ...item,
          slug: "pulled-pork-sliders",
          takenBy: { name: "Pulled Pork Sliders", pick: true },
          offerSlug: "pulled-pork-sliders-sallysbakingaddiction",
        },
      }),
    ).toMatch(
      /its slug “pulled-pork-sliders” is taken by Pulled Pork Sliders, another pick of this run/,
    );
    expect(
      problem({
        item: {
          ...item,
          slug: "pulled-pork-sliders",
          takenBy: { name: "Sliders", site: "example.com" },
        },
      }),
    ).toMatch(/is taken by your Sliders/);
    expect(
      problem({
        item: {
          ...item,
          slug: "pulled-pork-sliders-sallysbakingaddiction",
          renamedFrom: "pulled-pork-sliders",
          takenBy: { name: "Sliders", site: "example.com" },
        },
      }),
    ).toBeUndefined();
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
      /* 53b review: the curator's commit, never a plain import by the
       * person — its author name and its subject say so (the Git page
       * shows both); the person's email stays. */
      const [author, email, subject] = (
        await git.raw(["log", "-1", "--format=%an%n%ae%n%s", auto.commit!])
      )
        .trim()
        .split("\n");
      expect(author).toBe(CURATOR_AUTHOR_NAME);
      expect(email).toBe("curator@test.local");
      expect(subject).toBe(
        `Create recipe: ${auto.slug} (${curatorCommitNote(auto.site)})`,
      );
    }
    /* Where each page landed when it was read: the run's proposals say. */
    expect(outcome.proposed.map((item) => item.finalUrl)).toEqual([
      pages.carolina,
      pages.oven,
      pages.tacos,
    ]);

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

  /* 53b review (finding 4): `runAgentJob` without the option reads the
   * editor's setting, as the `agent` kind's handler runs it. */
  describe("the switch, read from the settings when the option is unset", () => {
    async function unset() {
      const pages = await fourPages();
      const before = await commitCount();
      const ran = await run(ASK, {
        chat: standInChat(PICKS),
        preferredSites: [hostOf(pages.carolina)],
        autoApprove: undefined,
      });
      expect(ran.result.stopReason).toBe("done");
      const { lines } = await readJobLog(dir, ran.job);
      return {
        ...ran,
        pages,
        commits: (await commitCount()) - before,
        stepped: lines.some((line) => line.step === "agent.autoapprove"),
        pending: (await curatorReview(ran.job, { dir, contentDirectory }))
          .pending,
      };
    }

    it("is on when nothing is saved (Roger's default)", async () => {
      const { result, pages, commits, stepped, pending } = await unset();
      expect((result.outcome as OnlineOutcome).auto).toEqual([
        expect.objectContaining({ url: pages.carolina, state: "applied" }),
      ]);
      expect(commits).toBe(1);
      expect(stepped).toBe(true);
      expect(pending).toBe(2);
    });

    it("is off when saved off: everything stays held", async () => {
      await writeFile(
        join(settingsDir, "settings.json"),
        JSON.stringify({ preferredSourcesAutoImport: false }),
      );
      const { result, commits, stepped, pending } = await unset();
      expect((result.outcome as OnlineOutcome).auto).toBeUndefined();
      expect(commits).toBe(0);
      expect(stepped).toBe(false);
      expect(pending).toBe(3);
    });

    it("fails closed: a settings file that does not parse holds everything", async () => {
      await writeFile(join(settingsDir, "settings.json"), "{ not json");
      const { result, commits, stepped, pending } = await unset();
      expect((result.outcome as OnlineOutcome).auto).toBeUndefined();
      expect(commits).toBe(0);
      expect(stepped).toBe(false);
      expect(pending).toBe(3);
    });
  });

  it("approves a follow-up's new search as a first search, its earlier picks left held (57d, Dd7)", async () => {
    const pages = {
      ...(await fourPages()),
      bbq: await site("bbq", "Texas BBQ Pulled Pork"),
      smoked: await site("smoked", "Smoked Pulled Pork Butt"),
    };
    await searxng([
      { title: "Carolina Pulled Pork", url: pages.carolina },
      { title: "Oven Pulled Pork Shoulder", url: pages.oven },
      { title: "Pulled Pork Tacos", url: pages.tacos },
      { title: "Slow Cooker Pulled Pork Sandwiches", url: pages.sandwiches },
      { title: "Texas BBQ Pulled Pork", url: pages.bbq },
      { title: "Smoked Pulled Pork Butt", url: pages.smoked },
    ]);
    const first = await run(ASK, {
      chat: standInChat(PICKS),
      preferredSites: [hostOf(pages.carolina), hostOf(pages.bbq)],
      autoApprove: false,
    });
    expect((first.result.outcome as OnlineOutcome).proposed).toHaveLength(3);
    const before = await commitCount();
    /* The follow-up's read, then its pick of two from the three left. */
    const picks = standInChat(
      [
        { n: 2, why: "a Texas smoke ring" },
        { n: 1, why: "a slow cooker version" },
      ],
      2,
    );
    const followUp = await run("2 more pulled pork recipes like those", {
      chat: async (request) =>
        request.schemaName === "intent_online_follow"
          ? {
              data: { subject: "pulled pork", count: 2, constraints: [] },
              model: "qwen3.5:9b",
              durationMs: 2,
            }
          : picks(request),
      preferredSites: [hostOf(pages.carolina), hostOf(pages.bbq)],
      autoApprove: true,
      continues: first.job,
      /* None, as the page sends it: the follow-up searches again because
       * the run it follows did. */
      intent: null,
    });
    expect(followUp.result.stopReason).toBe("done");
    expect(followUp.result.intent).toMatchObject({
      id: "online",
      by: "follow-up",
    });
    const outcome = followUp.result.outcome as OnlineOutcome;
    /* A new selection: none of the first run's picks. */
    expect(outcome.proposed.map((item) => item.url)).toEqual([
      pages.bbq,
      pages.sandwiches,
    ]);
    expect(outcome.followUp?.shown.map((item) => item.url)).toEqual([
      pages.carolina,
      pages.oven,
      pages.tacos,
    ]);
    /* The preferred pick imported by the curator, as a first search's… */
    expect(await commitCount()).toBe(before + 1);
    expect(await exists("texas-bbq-pulled-pork")).toBe(true);
    expect(outcome.auto).toEqual([
      expect.objectContaining({ url: pages.bbq, state: "applied" }),
    ]);
    /* …and the first run's preferred pick (carolina) still waits for you:
     * the curator approves only this run's own calls. */
    expect(await exists("carolina-pulled-pork")).toBe(false);
    const review = await curatorReview(followUp.job, { dir, contentDirectory });
    expect(review.pending).toBe(4);
    /* Every held call of the conversation has its own id (Dd6): the
     * follow-up's plan counts on from the first run's `call_plan_<n>`. */
    const held = heldCalls(followUp.records);
    const own = held.filter((call) => call.job === followUp.job);
    const earlier = held.filter((call) => call.job === first.job);
    expect(own).toHaveLength(2);
    expect(earlier).toHaveLength(3);
    expect(
      own.some((call) => earlier.some((each) => each.id === call.id)),
    ).toBe(false);
  });

  it("never approves on a follow-up that continues the open loop, the switch on", async () => {
    const pages = await fourPages();
    const first = await run(ASK, {
      chat: standInChat(PICKS),
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: false,
    });
    const before = await commitCount();
    const requests: ChatToolsRequest[] = [];
    const followUp = await run("and import the carolina one", {
      chat: standInChat(PICKS),
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: true,
      continues: first.job,
      /* 57d (Dd1): `any` keeps a follow-up to an online run in the loop. */
      intent: "any",
      model: async (request) => {
        requests.push(request);
        return {
          message: { role: "assistant", text: "Nothing more.", toolCalls: [] },
          usage: {
            inputTokens: 10,
            outputTokens: 5,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            webSearchRequests: 0,
            webFetchRequests: 0,
          },
          stop: "end",
          durationMs: 1,
        } as ChatToolsResult;
      },
    });
    expect(followUp.result.stopReason).toBe("done");
    /* The loop answered it (a plan never runs on a follow-up)… */
    expect(requests.length).toBeGreaterThan(0);
    /* …and nothing was approved or written. */
    expect(await commitCount()).toBe(before);
    const { lines } = await readJobLog(dir, followUp.job);
    expect(lines.some((line) => line.step === "agent.autoapprove")).toBe(false);
    expect(
      (await curatorReview(followUp.job, { dir, contentDirectory })).pending,
    ).toBe(3);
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
    /* 65a (x02): no constraints, so no judge ran: nothing confirmed a fit. */
    expect(outcome.proposed.every((item) => item.fits === undefined)).toBe(
      true,
    );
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

/* 57b (Roger's 56 b06, in place of 56b's Db10): an online part of an ask of
 * several lines (57a) or of a compound ask (56b) approves its own
 * preferred-source picks exactly as a standalone search does; every other
 * part's held calls stay held. */
describe("an online part approves its own preferred picks, as a standalone search (57b)", () => {
  /** The pantry's read of "I bought eggs", beside the online plan's two. */
  function withPantry(
    chat: ReturnType<typeof standInChat>,
  ): ReturnType<typeof standInChat> {
    return async (request) =>
      request.schemaName === "intent_pantry_ask"
        ? {
            data: { action: "add", items: ["eggs"] },
            model: "qwen3.5:9b",
            durationMs: 2,
            promptTokens: 50,
            outputTokens: 10,
          }
        : chat(request);
  }

  async function partsRun(
    prompt: string,
    {
      preferredSites,
      autoApprove,
    }: { preferredSites: string[]; autoApprove: boolean },
  ) {
    const ran = await run(prompt, {
      chat: withPantry(standInChat(PICKS)),
      preferredSites,
      autoApprove,
      intent: "auto",
    });
    expect(ran.result.stopReason).toBe("done");
    expect(ran.result.outcome?.kind).toBe("parts");
    const outcome = ran.result.outcome as PartsOutcome;
    const online = outcome.parts.find((part) => part.intent === "online")!;
    const review = await curatorReview(ran.job, { dir, contentDirectory });
    const { lines } = await readJobLog(dir, ran.job);
    return {
      ...ran,
      outcome,
      online,
      onlineOutcome: online.outcome as OnlineOutcome,
      review,
      /** Each part's held calls: tool, state, who decided. */
      statesOf: (calls: readonly string[]) =>
        review.calls
          .filter((call) => calls.includes(call.id))
          .map((call) => [call.tool, call.state, call.auto?.by]),
      approveSteps: planLines(lines)
        .filter(
          (line) => line.step === "agent.autoapprove" && line.phase === "start",
        )
        .map((line) => line.data?.url),
      heldFor: lines
        .filter((line) => line.step === "agent.autoapprove")
        .flatMap((line) =>
          line.msg?.startsWith("held for you:") ? [line.msg] : [],
        ),
    };
  }

  it("two lines: the online line's preferred picks are imported by the curator; the pantry line's tick stays held", async () => {
    const pages = await fourPages();
    await addToShopping(ctx, { items: ["eggs"] });
    const before = await commitCount();
    const preferred = [hostOf(pages.carolina), hostOf(pages.oven)];
    const ran = await partsRun(`${ASK}\nI bought eggs`, {
      preferredSites: preferred,
      autoApprove: true,
    });
    expect(ran.result.intent).toMatchObject({ id: "online", asks: 2 });
    const [online, pantry] = ran.outcome.parts;
    expect([online.intent, pantry.intent]).toEqual(["online", "pantry"]);

    /* As a standalone search: two imports, one commit each, the curator's. */
    expect(await commitCount()).toBe(before + 2);
    expect(await exists("carolina-pulled-pork")).toBe(true);
    expect(await exists("oven-pulled-pork-shoulder")).toBe(true);
    expect(await exists("pulled-pork-tacos")).toBe(false);
    const auto = ran.onlineOutcome.auto ?? [];
    expect(auto).toEqual([
      expect.objectContaining({
        url: pages.carolina,
        site: preferred[0],
        state: "applied",
        slug: "carolina-pulled-pork",
      }),
      expect.objectContaining({
        url: pages.oven,
        site: preferred[1],
        state: "applied",
        slug: "oven-pulled-pork-shoulder",
      }),
    ]);
    /* Its own part's calls, by id: none of the pantry part's. */
    for (const item of auto) {
      expect(online.calls).toContain(item.call);
      expect(pantry.calls).not.toContain(item.call);
    }
    expect(ran.approveSteps).toEqual([pages.carolina, pages.oven]);

    /* The review: the online part's third pick and the pantry's tick wait. */
    expect(ran.statesOf(online.calls)).toEqual([
      ["recipe_import", "applied", "curator"],
      ["recipe_import", "applied", "curator"],
      ["recipe_import", "pending", undefined],
    ]);
    expect(ran.statesOf(pantry.calls)).toEqual([
      ["shopping_check", "pending", undefined],
    ]);
    expect(ran.review.pending).toBe(2);

    /* The part's answer as a standalone one's; the whole answer says so. */
    expect(online.text).toContain(
      "2 from your preferred sources imported, approved by the curator; 1 held for your OK",
    );
    expect(online.text).toContain(AUTO_APPROVED_WORDS);
    expect(ran.result.text.split("\n")[0]).toBe(
      "I read two things in your ask. Each is held on its own, to save or skip by itself, but for what the curator imported itself from your preferred sources, said in its part:",
    );
  });

  it("the same with the switch off: nothing approved, every call held", async () => {
    const pages = await fourPages();
    await addToShopping(ctx, { items: ["eggs"] });
    const before = await commitCount();
    const ran = await partsRun(`${ASK}\nI bought eggs`, {
      preferredSites: [hostOf(pages.carolina), hostOf(pages.oven)],
      autoApprove: false,
    });
    expect(ran.onlineOutcome.auto).toBeUndefined();
    expect(await commitCount()).toBe(before);
    expect(ran.review.pending).toBe(4);
    expect(ran.review.calls.some((call) => call.auto)).toBe(false);
    expect(ran.approveSteps).toEqual([]);
    expect(ran.heldFor).toEqual([]);
    expect(ran.result.text.split("\n")[0]).toBe(
      "I read two things in your ask. Each is held on its own, to save or skip by itself:",
    );
  });

  it("an online line after another intent's: approved all the same (the run's intent is the pantry's)", async () => {
    const pages = await fourPages();
    await addToShopping(ctx, { items: ["eggs"] });
    const before = await commitCount();
    const ran = await partsRun(`I bought eggs\n${ASK}`, {
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: true,
    });
    expect(ran.result.intent).toMatchObject({ id: "pantry", asks: 2 });
    const [pantry, online] = ran.outcome.parts;
    expect(pantry.intent).toBe("pantry");
    expect(await commitCount()).toBe(before + 1);
    expect(ran.onlineOutcome.auto).toEqual([
      expect.objectContaining({ url: pages.carolina, state: "applied" }),
    ]);
    expect(ran.statesOf(pantry.calls)).toEqual([
      ["shopping_check", "pending", undefined],
    ]);
    expect(ran.statesOf(online.calls)).toEqual([
      ["recipe_import", "applied", "curator"],
      ["recipe_import", "pending", undefined],
      ["recipe_import", "pending", undefined],
    ]);
  });

  it("an online part whose picks are from no preferred source: all held", async () => {
    await fourPages();
    await addToShopping(ctx, { items: ["eggs"] });
    const before = await commitCount();
    const ran = await partsRun(`${ASK}\nI bought eggs`, {
      preferredSites: ["sallysbakingaddiction.com"],
      autoApprove: true,
    });
    expect(ran.onlineOutcome.auto).toBeUndefined();
    expect(await commitCount()).toBe(before);
    expect(ran.review.pending).toBe(4);
    expect(ran.heldFor).toEqual([
      "held for you: Carolina Pulled Pork (not from a preferred source)",
      "held for you: Oven Pulled Pork Shoulder (not from a preferred source)",
      "held for you: Pulled Pork Tacos (not from a preferred source)",
    ]);
  });

  it("a compound ask (56b, one line): the online part approves its own; the removal stays held", async () => {
    const pages = await fourPages();
    await createRecipe(ctx, { name: "Roast Turkey", date: 2_000 });
    await createGroup(ctx, {
      name: "Thanksgiving",
      slug: "thanksgiving",
      kind: "meal-plan",
      items: ["roast-turkey"],
      date: 1_000,
    });
    const before = await commitCount();
    const ran = await partsRun(
      "take the turkey off the Thanksgiving plan and find 3 pulled pork recipes I don't already have",
      { preferredSites: [hostOf(pages.carolina)], autoApprove: true },
    );
    const [removal, online] = ran.outcome.parts;
    expect([removal.intent, online.intent]).toEqual(["plan", "online"]);
    expect(await commitCount()).toBe(before + 1);
    expect(await exists("carolina-pulled-pork")).toBe(true);
    expect(ran.statesOf(removal.calls)).toEqual([
      ["group_remove_item", "pending", undefined],
    ]);
    expect(ran.statesOf(online.calls)).toEqual([
      ["recipe_import", "applied", "curator"],
      ["recipe_import", "pending", undefined],
      ["recipe_import", "pending", undefined],
    ]);
    expect((await getGroup(ctx, "thanksgiving")).items).toHaveLength(1);
  });

  it("Db9: a follow-up asking online of a loop run, split by its lines, leaves out the page a card still offers", async () => {
    const pages = await fourPages();
    await addToShopping(ctx, { items: ["eggs"] });
    const preferred = [hostOf(pages.carolina), hostOf(pages.oven)];
    /* The loop held the carolina page; its card waits. */
    const first = await run("import the carolina pulled pork", {
      chat: standInChat(PICKS),
      preferredSites: preferred,
      autoApprove: true,
      intent: "any",
      model: loopImports(pages.carolina, "toolu_carolina"),
    });
    expect(heldCalls(first.records).map((call) => call.id)).toEqual([
      "toolu_carolina",
    ]);
    const before = await commitCount();
    /* Online, asked of a conversation that never searched: no 57d
     * follow-up search, so its lines run as parts. */
    const followUp = await run(
      "2 pulled pork recipes I don't already have\nI bought eggs",
      {
        chat: withPantry(
          standInChat(
            [
              { n: 1, why: "an overnight oven method" },
              { n: 2, why: "a taco night" },
            ],
            2,
          ),
        ),
        preferredSites: preferred,
        autoApprove: true,
        continues: first.job,
        intent: "online",
      },
    );
    expect(followUp.result.stopReason).toBe("done");
    expect(followUp.result.outcome?.kind).toBe("parts");
    const online = (followUp.result.outcome as PartsOutcome).parts.find(
      (part) => part.intent === "online",
    )!;
    const outcome = online.outcome as OnlineOutcome;
    /* The carolina page is left out, so the curator never imports it. */
    expect(outcome.proposed.map((item) => item.url)).toEqual([
      pages.oven,
      pages.tacos,
    ]);
    expect(outcome.auto).toEqual([
      expect.objectContaining({ url: pages.oven, state: "applied" }),
    ]);
    expect(await commitCount()).toBe(before + 1);
    expect(await exists("carolina-pulled-pork")).toBe(false);
    const review = await curatorReview(followUp.job, {
      dir,
      contentDirectory,
    });
    expect(
      review.calls.find((call) => call.id === "toolu_carolina")?.state,
    ).toBe("pending");
  });
});

describe("IntentRun.autoApprove inside a part (57b, Db2)", () => {
  const config = {
    url: MODEL_URL,
    model: "qwen3.5:9b",
    api: "ollama" as const,
  };
  const pick = (call?: string): ProposedImport =>
    ({
      url: `https://example.com/${call ?? "none"}`,
      name: call ?? "none",
      ...(call ? { call } : {}),
    }) as ProposedImport;

  it("hands the approval only the picks the running part held, and says why the rest wait", async () => {
    const seen: (string | undefined)[][] = [];
    const approve = async (proposed: readonly ProposedImport[]) => {
      seen.push(proposed.map((item) => item.call));
      return [];
    };
    const logged: [string, string][] = [];
    const intentRun = new IntentRun({
      ctx,
      prompt: `put the pernil on the shopping list\n${ASK}`,
      config,
      job: {
        ...NO_JOB,
        log: {
          ...NO_JOB.log,
          info: (step: string, msg?: string) => {
            logged.push([step, msg ?? ""]);
          },
        },
      },
      tools: [],
      hold: true,
      autoApprove: approve,
      /* An earlier part made calls 1 and 2. */
      callsBefore: 2,
      onMessage() {},
      onTurn() {},
    });
    try {
      /* A standalone run: the approval as handed. */
      expect(intentRun.autoApprove).toBe(approve);
      await intentRun.asPart(ASK, async () => {
        await intentRun.autoApprove!([
          pick("call_plan_2"),
          pick("call_plan_3"),
          pick("call_plan_4"),
          pick(),
          pick("toolu_01"),
        ]);
      });
      expect(seen).toEqual([["call_plan_3", "call_plan_4"]]);
      /* Each pick left out says why it waits, as a standalone run's do. */
      expect(logged).toEqual(
        ["call_plan_2", "none", "toolu_01"].map((name) => [
          "agent.autoapprove",
          `held for you: ${name} (no held call of this part)`,
        ]),
      );
      expect(intentRun.autoApprove).toBe(approve);
    } finally {
      intentRun.close();
    }
  });

  it("is absent in a part as outside one when the run has none (the switch off)", async () => {
    const intentRun = new IntentRun({
      ctx,
      prompt: ASK,
      config,
      job: NO_JOB,
      tools: [],
      hold: true,
      onMessage() {},
      onTurn() {},
    });
    try {
      expect(intentRun.autoApprove).toBeUndefined();
      await intentRun.asPart(ASK, async () => {
        expect(intentRun.autoApprove).toBeUndefined();
      });
    } finally {
      intentRun.close();
    }
  });

  it("reads a plan call's number, 0 for anything else", () => {
    expect(planCallNumber("call_plan_12")).toBe(12);
    expect(planCallNumber("toolu_01")).toBe(0);
    expect(planCallNumber("call_plan_")).toBe(0);
    expect(planCallNumber(undefined)).toBe(0);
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

  it("54a: holds a pick whose slug was taken since the hold, unless taken slugs are renamed", async () => {
    const { pages, job, outcome } = await heldRun();
    const carolina = outcome.proposed.find(
      (item) => item.url === pages.carolina,
    );
    expect(carolina?.slug).toBeTruthy();
    const slug = carolina?.slug as string;
    /* Since the hold: another source's recipe at that slug, not close. */
    await createRecipe(ctx, {
      name: "Vinegar Mop Shoulder",
      slug,
      date: 3_000,
      source: { url: "https://elsewhere.example/mop" },
    });
    const before = await commitCount();
    const args = {
      ctx,
      dir,
      jobId: job,
      job: NO_JOB,
      testing: { allowHosts: ["127.0.0.1"] },
      sites: [hostOf(pages.carolina)],
      proposed: outcome.proposed,
    };
    /* The default: it waits for the person's "Import as …". */
    expect(await autoApproveImports(args)).toEqual([]);
    expect(await commitCount()).toBe(before);
    const review = await curatorReview(job, { dir, contentDirectory });
    const call = review.calls.find(
      (row) => (row.input as { url?: string }).url === pages.carolina,
    );
    expect(call).toMatchObject({
      state: "pending",
      offerSlug: siteSuffixedSlugs(slug, pages.carolina)[0],
      taken: { slug, name: "Vinegar Mop Shoulder", site: "elsewhere.example" },
    });
    /* The advanced setting: 53b's rename at apply. */
    const renamed = await autoApproveImports({ ...args, renameTaken: true });
    expect(renamed).toEqual([
      expect.objectContaining({
        url: pages.carolina,
        state: "applied",
        slug: siteSuffixedSlugs(slug, pages.carolina)[0],
        renamedFrom: slug,
      }),
    ]);
    expect(await commitCount()).toBe(before + 1);
  });

  it("57b (Db9): holds a pick whose page an earlier ask's card still offers, and imports it once that card is decided", async () => {
    const { pages, job: first, records } = await heldRun();
    const earlier = heldCalls(records).find(
      (call) => (call.input as { url?: string }).url === pages.carolina,
    )!;
    expect(earlier.job).toBe(first);
    /* A loop follow-up holds the same page again, as its own call. */
    const second = await run("and import the carolina one", {
      chat: standInChat(PICKS),
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: false,
      continues: first,
      intent: "any",
      model: loopImports(pages.carolina, "toolu_dup"),
    });
    expect(
      heldCalls(second.records)
        .filter((call) => call.job === second.job)
        .map((call) => call.id),
    ).toEqual(["toolu_dup"]);
    const before = await commitCount();
    const logged: string[] = [];
    const args = {
      ctx,
      dir,
      jobId: second.job,
      job: {
        ...NO_JOB,
        log: {
          ...NO_JOB.log,
          info: (_step: string, msg?: string) => {
            if (msg) logged.push(msg);
          },
        },
      },
      testing: { allowHosts: ["127.0.0.1"] },
      sites: [hostOf(pages.carolina)],
      proposed: [
        {
          url: pages.carolina,
          name: "Carolina Pulled Pork",
          why: "a vinegar sauce",
          call: "toolu_dup",
          finalUrl: pages.carolina,
        },
      ],
    };
    /* The first ask's card still offers it: the curator leaves it. */
    expect(await autoApproveImports(args)).toEqual([]);
    expect(await commitCount()).toBe(before);
    expect(logged).toEqual([
      "held for you: Carolina Pulled Pork (the same page waits for you on another card of this conversation)",
    ]);
    /* Skipped there, nothing waits: it imports as any preferred pick. */
    await applyReview(first, [{ call: earlier.id, apply: false }], {
      ctx,
      dir,
    });
    expect(await autoApproveImports(args)).toEqual([
      expect.objectContaining({ call: "toolu_dup", state: "applied" }),
    ]);
    expect(await commitCount()).toBe(before + 1);
    expect(await exists("carolina-pulled-pork")).toBe(true);
  });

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

  /* 53b review (finding 1): a preferred page that redirects off its site
   * — a moved page, a short link, an open redirect — is never imported on
   * the curator's word. */
  it("holds a preferred page that landed off its site when it was read", async () => {
    const pages = await fourPages();
    const elsewhere = await site("elsewhere", "Carolina Pulled Pork");
    moved.set("carolina", elsewhere);
    const before = await commitCount();
    const { job, result } = await run(ASK, {
      chat: standInChat(PICKS),
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: true,
    });
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed[0]).toMatchObject({
      url: pages.carolina,
      finalUrl: elsewhere,
      why: PICKS[0].why,
    });
    expect(outcome.auto).toBeUndefined();
    expect(await commitCount()).toBe(before);
    const { lines } = await readJobLog(dir, job);
    expect(
      lines.some((line) =>
        line.msg?.includes(
          `held for you: Carolina Pulled Pork (its page lands on ${hostOf(elsewhere)}, not ${hostOf(pages.carolina)})`,
        ),
      ),
    ).toBe(true);
    expect((await curatorReview(job, { dir, contentDirectory })).pending).toBe(
      3,
    );
  });

  it("refuses at apply a page that lands off its site now, before writing", async () => {
    const { pages, job, outcome } = await heldRun();
    const elsewhere = await site("elsewhere", "Carolina Pulled Pork");
    /* Since the run read it: the page moved to another site. */
    moved.set("carolina", elsewhere);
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
    expect(auto).toEqual([
      expect.objectContaining({
        url: pages.carolina,
        state: "failed",
        error: expect.stringContaining(
          `${elsewhere} is not on ${hostOf(pages.carolina)}`,
        ),
      }),
    ]);
    expect(await commitCount()).toBe(before);
    expect(await exists("carolina-pulled-pork")).toBe(false);
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.pending).toBe(3);
    expect(review.calls[0]).not.toHaveProperty("auto");
  });

  /* 53b review (finding 6): the review's lock is taken per import, so a
   * Save waiting on it goes between two of the curator's imports. */
  it("takes the review's lock for one import at a time", async () => {
    const { pages, job, outcome } = await heldRun();
    const order: string[] = [];
    let waited: Promise<void> | undefined;
    onRequest.set("carolina", () => {
      waited ??= withReviewLock("curator-review", async () => {
        order.push("another save");
      });
    });
    onRequest.set("oven", () => order.push("oven's import"));
    const auto = await autoApproveImports({
      ctx,
      dir,
      jobId: job,
      job: NO_JOB,
      testing: { allowHosts: ["127.0.0.1"] },
      sites: [hostOf(pages.carolina), hostOf(pages.oven)],
      proposed: outcome.proposed,
    });
    await waited;
    expect(auto.map((item) => item.state)).toEqual(["applied", "applied"]);
    expect(order).toEqual(["another save", "oven's import"]);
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

  it("53e: never holds Roger's two croquetas of one slug — they are one dish (De1)", async () => {
    const [noshery, sassy] = await croquetas([
      "Croquetas de Jamón | Ham Croquettes",
      "Croquetas de Jamón (Ham Croquettes)",
    ]);
    const { result, records } = await run("2 croquetas recipes", {
      chat: standInChat([], 2),
      preferredSites: [],
      autoApprove: false,
    });
    expect(heldCalls(records).map((call) => call.input)).toEqual([
      { url: noshery },
    ]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.alike).toMatchObject([
      { url: sassy, like: { url: noshery } },
    ]);
  });

  it("54a, the setting on: holds a second pick of the same slug at <slug>-<site>, and both apply", async () => {
    /* 53e (De1) leaves out a second page of one dish, and one slug is
     * nearly always one dish; names of filler words only ("the best
     * recipe") are never close (`closeRecipeName`), so they still meet
     * here — the reserved-slug path stays covered. */
    const SAME = "the-best-recipe";
    const [first, second] = await croquetas([
      "The Best Recipe",
      "The Best Recipe!",
    ]);
    /* Saved in Settings, read strictly (only `true` is on). */
    await writeFile(
      join(settingsDir, "settings.json"),
      JSON.stringify({ curatorRenameTakenSlugs: true }),
    );
    const { job, result, records } = await run("2 croquetas recipes", {
      chat: standInChat([], 2),
      preferredSites: [],
      autoApprove: false,
    });
    const suffixed = siteSuffixedSlugs(SAME, second)[0];
    expect(suffixed).toMatch(new RegExp(`^${SAME}-.+`));
    const held = heldCalls(records);
    expect(held.map((call) => call.input)).toEqual([
      { url: first },
      { url: second, slug: suffixed },
    ]);
    expect(held.map((call) => call.held.slug)).toEqual([SAME, suffixed]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed[0]).not.toHaveProperty("renamedFrom");
    expect(outcome.proposed[1]).toMatchObject({
      slug: suffixed,
      renamedFrom: SAME,
      takenBy: { name: "The Best Recipe", pick: true },
    });
    expect(outcome.proposed[1]).not.toHaveProperty("offerSlug");
    /* Nothing offered: the curator renames it itself. */
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls.map((call) => call.offerSlug)).toEqual([
      undefined,
      undefined,
    ]);
    expect(result.text).toContain(
      `would be saved as “${suffixed}” (“${SAME}” is taken by The Best Recipe`,
    );

    const after = await applyReview(
      job,
      held.map((call) => ({ call: call.id, apply: true })),
      { ctx, dir, testing: LOOPBACK },
    );
    expect(after.calls.map((call) => [call.state, call.appliedSlug])).toEqual([
      ["applied", SAME],
      ["applied", suffixed],
    ]);
    expect(await exists(SAME)).toBe(true);
    expect(await exists(suffixed)).toBe(true);
  });

  it("54a, the setting on: applies under <slug>-<site> when the slug was taken after the hold, and says so", async () => {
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
      renameTaken: true,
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
    ).rejects.toThrow(/can be tried again only after its import failed/);
  });

  /* 53b review (finding 7): `retry` is for a failed Import only — 62k:
   * whatever failed it (curatorImportQueue.test.ts tries one again). */
  it("refuses a retry of anything else, writing nothing", async () => {
    const pages = await croquetas([
      "Croquetas de Jamón | Ham Croquettes",
      "Croquetas de Patata",
      "Croquetas de Pollo",
    ]);
    const { job, records } = await run("3 croquetas recipes", {
      chat: standInChat([], 3),
      preferredSites: [],
      autoApprove: false,
    });
    const held = heldCalls(records);
    expect(held.map((call) => (call.input as { url: string }).url)).toEqual(
      pages,
    );
    const [discarded, otherFailure, conflict] = held;
    await recordDecisions(dir, job, {
      [discarded.id]: { state: "discarded", at: 1, by: "roger@example.com" },
      [otherFailure.id]: {
        state: "failed",
        at: 1,
        by: "roger@example.com",
        error: "import_failed: Could not fetch the page: HTTP 500",
      },
      [conflict.id]: {
        state: "failed",
        at: 1,
        by: "roger@example.com",
        error: `slug_conflict: Content with slug "${SLUG}" already exists`,
      },
    });
    const before = await commitCount();
    const decidedBefore = await readDecisions(dir, held);
    const refused = /can be tried again only after its import failed/;
    /* A skipped card. */
    await expect(
      applyReview(job, [{ call: discarded.id, apply: true, retry: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(refused);
    /* 62k: a failure that is not a taken slug, but a skip, not an Import. */
    await expect(
      applyReview(job, [{ call: otherFailure.id, apply: false, retry: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(refused);
    /* A taken slug's failure, but not an Import (`apply: false`). */
    await expect(
      applyReview(job, [{ call: conflict.id, apply: false, retry: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(refused);
    /* Nothing written, every decision as it was. */
    expect(await commitCount()).toBe(before);
    expect(await readDecisions(dir, held)).toEqual(decidedBefore);
  });

  /* 54a (Roger on b08): by default a taken slug is offered, never renamed
   * without asking; the proactive rename is the advanced setting (above). */
  it("54a: holds a second pick of the same slug under its own slug, offers “Import as …”, and the offer lands there", async () => {
    const SAME = "the-best-recipe";
    const [first, second] = await croquetas([
      "The Best Recipe",
      "The Best Recipe!",
    ]);
    const { job, result, records } = await run("2 croquetas recipes", {
      chat: standInChat([], 2),
      preferredSites: [],
      autoApprove: false,
    });
    const suffixed = siteSuffixedSlugs(SAME, second)[0];
    const held = heldCalls(records);
    expect(held.map((call) => call.input)).toEqual([
      { url: first },
      { url: second },
    ]);
    expect(held.map((call) => call.held.slug)).toEqual([SAME, SAME]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed[0]).not.toHaveProperty("offerSlug");
    expect(outcome.proposed[1]).toMatchObject({
      slug: SAME,
      offerSlug: suffixed,
      takenBy: { name: "The Best Recipe", pick: true },
    });
    expect(outcome.proposed[1]).not.toHaveProperty("renamedFrom");
    expect(result.text).toContain(
      `(“${SAME}” is taken by The Best Recipe, from `,
    );
    expect(result.text).toContain(
      `, another pick of this run: it can be imported as “${suffixed}”, or skipped)`,
    );

    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[0]).not.toHaveProperty("offerSlug");
    expect(review.calls[1]).toMatchObject({
      state: "pending",
      offerSlug: suffixed,
      taken: { slug: SAME, pick: true },
    });

    /* The offer, the first still pending: saved at the suffix. */
    const before = await commitCount();
    const after = await applyReview(
      job,
      [{ call: held[1].id, apply: true, suffix: true }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(after.calls[1]).toMatchObject({
      state: "applied",
      appliedSlug: suffixed,
      renamedFrom: SAME,
    });
    expect(await commitCount()).toBe(before + 1);
    expect(
      (await readDecisions(dir, [held[1]])).get(held[1].id)?.input,
    ).toEqual({ url: second, slug: suffixed });
    /* The first keeps its own slug: a plain Import. */
    expect(after.calls[0]).toMatchObject({ state: "pending" });
    expect(after.calls[0]).not.toHaveProperty("offerSlug");
    const last = await applyReview(job, [{ call: held[0].id, apply: true }], {
      ctx,
      dir,
      testing: LOOPBACK,
    });
    expect(last.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: SAME,
    });
    expect(await exists(SAME)).toBe(true);
    expect(await exists(suffixed)).toBe(true);
  });

  it("54a: a slug of yours at hold time — held under it; a plain Import fails as the conflict and offers the same; the offer lands", async () => {
    const [page] = await croquetas(["Croquetas de Jamón | Ham Croquettes"]);
    await createRecipe(ctx, {
      name: "Grandma's Ham Fritters",
      slug: SLUG,
      date: 2_000,
      source: { url: "https://asassyspoon.com/ham-fritters/" },
    });
    const { job, result, records } = await run("1 croquetas recipe", {
      chat: standInChat([], 1),
      preferredSites: [],
      autoApprove: false,
    });
    const suffixed = siteSuffixedSlugs(SLUG, page)[0];
    const [held] = heldCalls(records);
    expect(held.input).toEqual({ url: page });
    expect(held.held).toMatchObject({ slug: SLUG });
    expect((result.outcome as OnlineOutcome).proposed[0]).toMatchObject({
      slug: SLUG,
      offerSlug: suffixed,
      takenBy: { name: "Grandma's Ham Fritters", site: "asassyspoon.com" },
    });
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[0]).toMatchObject({
      state: "pending",
      offerSlug: suffixed,
      taken: {
        slug: SLUG,
        name: "Grandma's Ham Fritters",
        site: "asassyspoon.com",
      },
    });
    expect(review.calls[0].taken).not.toHaveProperty("pick");

    /* A plain Import: the conflict, nothing renamed, the same offer — and
     * (54a review, finding 2) its page never fetched to find that out. */
    let fetched = 0;
    onRequest.set("croquetas0", () => {
      fetched += 1;
    });
    const before = await commitCount();
    const plain = await applyReview(job, [{ call: held.id, apply: true }], {
      ctx,
      dir,
      testing: LOOPBACK,
    });
    expect(fetched).toBe(0);
    expect(plain.calls[0]).toMatchObject({
      state: "failed",
      error: expect.stringMatching(/^slug_conflict/),
      retrySlug: suffixed,
      taken: { slug: SLUG, name: "Grandma's Ham Fritters" },
    });
    expect(plain.calls[0]).not.toHaveProperty("offerSlug");
    expect(await commitCount()).toBe(before);
    expect(await exists(suffixed)).toBe(false);

    /* The offer on the failed card (`suffix`, as `retry`). */
    const chose = await applyReview(
      job,
      [{ call: held.id, apply: true, suffix: true }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(chose.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: suffixed,
      renamedFrom: SLUG,
      chosen: true,
    });
    expect(await commitCount()).toBe(before + 1);
    /* The choice's import is the one that read the page. */
    expect(fetched).toBeGreaterThan(0);
  });

  it("54a: a slug taken after the hold fails as the conflict at apply, offering the suffix", async () => {
    const [page] = await croquetas(["Croquetas de Jamón | Ham Croquettes"]);
    const { job, records } = await run("1 croquetas recipe", {
      chat: standInChat([], 1),
      preferredSites: [],
      autoApprove: false,
    });
    const [held] = heldCalls(records);
    expect(held.input).toEqual({ url: page });
    const fresh = await curatorReview(job, { dir, contentDirectory });
    expect(fresh.calls[0]).not.toHaveProperty("offerSlug");
    await createRecipe(ctx, {
      name: "Croquetas de Jamón: Ham Croquettes",
      date: 2_000,
      source: { url: "https://asassyspoon.com/ham-croquettes/" },
    });
    const suffixed = siteSuffixedSlugs(SLUG, page)[0];
    /* The card now says so before you click. */
    const now = await curatorReview(job, { dir, contentDirectory });
    expect(now.calls[0]).toMatchObject({
      offerSlug: suffixed,
      taken: { slug: SLUG, site: "asassyspoon.com" },
    });
    const before = await commitCount();
    const after = await applyReview(job, [{ call: held.id, apply: true }], {
      ctx,
      dir,
      testing: LOOPBACK,
    });
    expect(after.calls[0]).toMatchObject({
      state: "failed",
      error: expect.stringMatching(/^slug_conflict/),
      retrySlug: suffixed,
    });
    expect(after.calls[0]).not.toHaveProperty("renamedFrom");
    expect(await commitCount()).toBe(before);
    expect(await exists(suffixed)).toBe(false);
  });

  it("54a: refuses `suffix` for a call whose slug is free, a Skip, or a decided call, writing nothing", async () => {
    const pages = await croquetas([
      "Croquetas de Jamón | Ham Croquettes",
      "Croquetas de Patata",
    ]);
    const { job, records } = await run("2 croquetas recipes", {
      chat: standInChat([], 2),
      preferredSites: [],
      autoApprove: false,
    });
    const held = heldCalls(records);
    expect(held.map((call) => (call.input as { url: string }).url)).toEqual(
      pages,
    );
    await recordDecisions(dir, job, {
      [held[1].id]: { state: "discarded", at: 1, by: "roger@example.com" },
    });
    const before = await commitCount();
    const decidedBefore = await readDecisions(dir, held);
    const refused =
      /can be imported under another slug only when its slug is taken/;
    /* Free: nothing to offer. */
    await expect(
      applyReview(job, [{ call: held[0].id, apply: true, suffix: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(refused);
    /* Not an Import. */
    await expect(
      applyReview(job, [{ call: held[0].id, apply: false, suffix: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(refused);
    /* Decided (skipped). */
    await expect(
      applyReview(job, [{ call: held[1].id, apply: true, suffix: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(/already reviewed/);
    expect(await commitCount()).toBe(before);
    expect(await readDecisions(dir, held)).toEqual(decidedBefore);
  });

  /* 54a review (finding 3): the slug written is the one the card showed. */
  it("54a: “Import as …” writes the slug it showed, or refuses when that one was taken since; the state says you chose it", async () => {
    const [page] = await croquetas(["Croquetas de Jamón | Ham Croquettes"]);
    await createRecipe(ctx, {
      name: "Grandma's Ham Fritters",
      slug: SLUG,
      date: 2_000,
      source: { url: "https://asassyspoon.com/ham-fritters/" },
    });
    const { job, records } = await run("1 croquetas recipe", {
      chat: standInChat([], 1),
      preferredSites: [],
      autoApprove: false,
    });
    const [held] = heldCalls(records);
    const [suffixed, next] = siteSuffixedSlugs(SLUG, page);
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[0].offerSlug).toBe(suffixed);
    /* Taken after the card was read. */
    await createRecipe(ctx, {
      name: "Other Croquetas",
      slug: suffixed,
      date: 3_000,
      source: { url: "https://example.org/other-croquetas/" },
    });
    const before = await commitCount();
    const decidedBefore = await readDecisions(dir, [held]);
    await expect(
      applyReview(
        job,
        [{ call: held.id, apply: true, suffix: true, slug: suffixed }],
        { ctx, dir, testing: LOOPBACK },
      ),
    ).rejects.toMatchObject({
      code: "slug_conflict",
      message: expect.stringContaining(
        `would now be saved as “${next}”, not “${suffixed}”`,
      ),
    });
    expect(await commitCount()).toBe(before);
    expect(await readDecisions(dir, [held])).toEqual(decidedBefore);
    expect(await exists(next)).toBe(false);

    /* Read again: the new offer, and it lands where it says. */
    const again = await curatorReview(job, { dir, contentDirectory });
    expect(again.calls[0].offerSlug).toBe(next);
    const after = await applyReview(
      job,
      [{ call: held.id, apply: true, suffix: true, slug: next }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(after.calls[0]).toMatchObject({
      state: "applied",
      appliedSlug: next,
      renamedFrom: SLUG,
      chosen: true,
      taken: {
        slug: SLUG,
        name: "Grandma's Ham Fritters",
        site: "asassyspoon.com",
      },
    });
    expect(await commitCount()).toBe(before + 1);
    /* Finding 4: the state line says it was your choice. */
    expect(chosenWords(next, SLUG, after.calls[0].taken)).toBe(
      `Imported as “${next}”, as you chose: “${SLUG}” is your Grandma's Ham Fritters, from asassyspoon.com`,
    );
  });

  /* 54a review (finding 5): the review and its Save reserve slugs alike. */
  it("54a: an earlier pick whose slug is taken reserves nothing — a later one's offer names your recipe in the review and the Save alike", async () => {
    const SAME = "the-best-recipe";
    const [, second] = await croquetas(["The Best Recipe", "The Best Recipe!"]);
    await createRecipe(ctx, {
      name: "Grandma's Favourite",
      slug: SAME,
      date: 2_000,
      source: { url: "https://asassyspoon.com/favourite/" },
    });
    const { job, records } = await run("2 croquetas recipes", {
      chat: standInChat([], 2),
      preferredSites: [],
      autoApprove: false,
    });
    const held = heldCalls(records);
    expect(held.map((call) => call.held.slug)).toEqual([SAME, SAME]);
    const suffixed = siteSuffixedSlugs(SAME, second)[0];
    const review = await curatorReview(job, { dir, contentDirectory });
    for (const call of review.calls) {
      expect(call.taken).toMatchObject({ name: "Grandma's Favourite" });
      expect(call.taken).not.toHaveProperty("pick");
    }
    const after = await applyReview(
      job,
      [{ call: held[1].id, apply: true, suffix: true, slug: suffixed }],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(after.calls[1]).toMatchObject({
      state: "applied",
      appliedSlug: suffixed,
      chosen: true,
      taken: { slug: SAME, name: "Grandma's Favourite" },
    });
    expect(after.calls[1].taken).not.toHaveProperty("pick");
    const decision = (await readDecisions(dir, [held[1]])).get(held[1].id);
    expect(decision?.takenBy).toMatchObject({ name: "Grandma's Favourite" });
    expect(decision?.takenBy).not.toHaveProperty("pick");
  });

  it("54a: skipping the earlier pick in the same Save frees the slug — “Import as …” then lands under its own, unrenamed", async () => {
    const SAME = "the-best-recipe";
    const [, second] = await croquetas(["The Best Recipe", "The Best Recipe!"]);
    const { job, records } = await run("2 croquetas recipes", {
      chat: standInChat([], 2),
      preferredSites: [],
      autoApprove: false,
    });
    const held = heldCalls(records);
    const suffixed = siteSuffixedSlugs(SAME, second)[0];
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(review.calls[1]).toMatchObject({
      offerSlug: suffixed,
      taken: { slug: SAME, pick: true },
    });
    const before = await commitCount();
    const after = await applyReview(
      job,
      [
        { call: held[0].id, apply: false },
        { call: held[1].id, apply: true, suffix: true, slug: suffixed },
      ],
      { ctx, dir, testing: LOOPBACK },
    );
    expect(after.calls[0].state).toBe("discarded");
    expect(after.calls[1]).toMatchObject({
      state: "applied",
      appliedSlug: SAME,
    });
    expect(after.calls[1]).not.toHaveProperty("renamedFrom");
    expect(after.calls[1]).not.toHaveProperty("chosen");
    expect(await commitCount()).toBe(before + 1);
    expect(await exists(suffixed)).toBe(false);
  });

  it("54a: a run that writes as it goes (the CLI's) leaves a taken slug's page, saying how to import it", async () => {
    const [page] = await croquetas(["Croquetas de Jamón | Ham Croquettes"]);
    await createRecipe(ctx, {
      name: "Grandma's Ham Fritters",
      slug: SLUG,
      date: 2_000,
      source: { url: "https://asassyspoon.com/ham-fritters/" },
    });
    const before = await commitCount();
    const { result } = await run("1 croquetas recipe", {
      chat: standInChat([], 1),
      preferredSites: [],
      autoApprove: false,
      hold: false,
    });
    const suffixed = siteSuffixedSlugs(SLUG, page)[0];
    expect((result.outcome as OnlineOutcome).proposed).toEqual([]);
    expect(result.text).toContain(
      `“${SLUG}” is taken by your Grandma's Ham Fritters, from asassyspoon.com: it can be imported as “${suffixed}”`,
    );
    expect(await commitCount()).toBe(before);
    /* The setting on: 53b's rename, written as it goes. */
    const renamed = await run("1 croquetas recipe", {
      chat: standInChat([], 1),
      preferredSites: [],
      autoApprove: false,
      hold: false,
      renameTaken: true,
    });
    expect((renamed.result.outcome as OnlineOutcome).proposed).toMatchObject([
      { slug: suffixed, renamedFrom: SLUG },
    ]);
    expect(await exists(suffixed)).toBe(true);
  });
});

describe("a weeknight ask still approves a preferred source's pick (63b review)", () => {
  /** A page that states no times: the judge's word decides “weeknight”. */
  const noTimes = (name: string) =>
    recipePage(name).replace('"totalTime":"PT4H",', "");

  it("takes the judge's word on a page with no times: met, enough, and approved", async () => {
    const pages = {
      carolina: await site(
        "carolina",
        "Carolina Pulled Pork",
        noTimes("Carolina Pulled Pork"),
      ),
      oven: await site(
        "oven",
        "Oven Pulled Pork Shoulder",
        noTimes("Oven Pulled Pork Shoulder"),
      ),
      tacos: await site(
        "tacos",
        "Pulled Pork Tacos",
        noTimes("Pulled Pork Tacos"),
      ),
      sandwiches: await site(
        "sandwiches",
        "Slow Cooker Pulled Pork Sandwiches",
        noTimes("Slow Cooker Pulled Pork Sandwiches"),
      ),
      nachos: await site(
        "nachos",
        "Pulled Pork Nachos",
        noTimes("Pulled Pork Nachos"),
      ),
      chili: await site(
        "chili",
        "Pulled Pork Chili",
        noTimes("Pulled Pork Chili"),
      ),
    };
    await searxng([
      { title: "Carolina Pulled Pork", url: pages.carolina },
      { title: "Oven Pulled Pork Shoulder", url: pages.oven },
      { title: "Pulled Pork Tacos", url: pages.tacos },
      { title: "Slow Cooker Pulled Pork Sandwiches", url: pages.sandwiches },
      { title: "Pulled Pork Nachos", url: pages.nachos },
      { title: "Pulled Pork Chili", url: pages.chili },
    ]);
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
      const data =
        request.schemaName === "intent_online_ask"
          ? { subject: "pulled pork", count: 2, constraints: ["weeknight"] }
          : request.schemaName === "intent_online_pick"
            ? {
                picks: [
                  { n: 1, why: "a quick vinegar sauce", meets: ["A"] },
                  { n: 2, why: "hands-off in the oven", meets: ["A"] },
                ],
              }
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
    const { result, records } = await run(
      "2 pulled pork weeknight dinners I don't already have",
      {
        chat: chat as ReturnType<typeof standInChat>,
        preferredSites: [hostOf(pages.carolina)],
        autoApprove: true,
      },
    );
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    /* The judge's word stands: no "lacks" from the ingredient lines. */
    expect(
      outcome.proposed.map((item) => [item.url, item.meets, item.misses]),
    ).toEqual([
      [pages.carolina, ["weeknight"], []],
      [pages.oven, ["weeknight"], []],
    ]);
    expect(outcome.proposed.every((item) => !!item.why)).toBe(true);
    /* The two that fit are enough: no search for more (the preferred
     * site's search and the open one only). */
    const searches = historyOf(records).flatMap((message) =>
      message.role === "assistant"
        ? message.toolCalls.filter((call) => call.name === "web_search")
        : [],
    );
    expect(searches).toHaveLength(2);
    /* The preferred source's pick is approved by the curator. */
    expect(outcome.auto).toEqual([
      expect.objectContaining({
        url: pages.carolina,
        state: "applied",
        slug: "carolina-pulled-pork",
      }),
    ]);
    expect(await exists("carolina-pulled-pork")).toBe(true);
    expect(await exists("oven-pulled-pork-shoulder")).toBe(false);
  });
});

/* 65a (Roger's x02, epic 63's confirm page): on 2026-12-09 no Sally's pick
 * saved itself — each search found exactly as many fits as asked, so the
 * judge only checked them (no choosing, no reason) and 53b's Db1 held
 * every one. A page the judge checked and found meeting everything asked
 * now counts as a reasoned pick; one it found missing something, or never
 * saw, still waits. */
describe("a judged fit saves itself when no choosing was needed (65a, x02)", () => {
  /** A page that states no times: the judge's word decides “weeknight”. */
  const noTimes = (name: string) =>
    recipePage(name).replace('"totalTime":"PT4H",', "");

  /** Two pages, two asked for, one constraint the judge checks. */
  async function twoPages() {
    const pages = {
      carolina: await site(
        "carolina",
        "Carolina Pulled Pork",
        noTimes("Carolina Pulled Pork"),
      ),
      oven: await site(
        "oven",
        "Oven Pulled Pork Shoulder",
        noTimes("Oven Pulled Pork Shoulder"),
      ),
    };
    await searxng([
      { title: "Carolina Pulled Pork", url: pages.carolina },
      { title: "Oven Pulled Pork Shoulder", url: pages.oven },
    ]);
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    return pages;
  }

  /** The stand-in: the ask read, and the judge's check of both pages. */
  function checking(
    picks: { n: number; why: string; meets: string[]; group?: string }[],
    constraints = ["weeknight"],
  ) {
    const tasks: string[] = [];
    const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
      const data =
        request.schemaName === "intent_online_ask"
          ? { subject: "pulled pork", count: 2, constraints }
          : request.schemaName === "intent_online_pick"
            ? { picks }
            : undefined;
      if (data === undefined) {
        throw new Error(`no stand-in answer for ${request.schemaName}`);
      }
      tasks.push(request.user.split("\n")[1] ?? "");
      return {
        data,
        model: "qwen3.5:9b",
        durationMs: 2,
        promptTokens: 50,
        outputTokens: 10,
      };
    };
    return { chat: chat as ReturnType<typeof standInChat>, tasks };
  }

  const ASK_TWO = "2 pulled pork weeknight dinners I don't already have";

  it("imports a preferred page the judge checked and found meeting everything asked", async () => {
    const pages = await twoPages();
    const before = await commitCount();
    const { chat, tasks } = checking([
      { n: 1, why: "a quick vinegar sauce", meets: ["A"] },
      { n: 2, why: "hands-off in the oven", meets: ["A"] },
    ]);
    const { job, result } = await run(ASK_TWO, {
      chat,
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: true,
    });
    expect(result.stopReason).toBe("done");
    /* A check, not a choice: as many pages as asked for. */
    expect(tasks).toContain("Pick: 2");
    const outcome = result.outcome as OnlineOutcome;
    expect(
      outcome.proposed.map((item) => [item.url, item.why, item.fits]),
    ).toEqual([
      [pages.carolina, undefined, true],
      [pages.oven, undefined, true],
    ]);
    /* The preferred source's fit saved itself; the other site's waits. */
    expect(outcome.auto).toEqual([
      expect.objectContaining({
        url: pages.carolina,
        state: "applied",
        slug: "carolina-pulled-pork",
      }),
    ]);
    expect(await commitCount()).toBe(before + 1);
    expect(await exists("carolina-pulled-pork")).toBe(true);
    expect(await exists("oven-pulled-pork-shoulder")).toBe(false);
    expect((await curatorReview(job, { dir, contentDirectory })).pending).toBe(
      1,
    );
    expect(result.text).toContain(
      "1 from your preferred sources imported, approved by the curator; 1 held for your OK",
    );
  });

  it("holds a preferred page the judge found missing something asked", async () => {
    const pages = await twoPages();
    const before = await commitCount();
    const { chat } = checking([
      { n: 1, why: "a long smoke", meets: [] },
      { n: 2, why: "hands-off in the oven", meets: ["A"] },
    ]);
    const { job, result } = await run(ASK_TWO, {
      chat,
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: true,
    });
    const outcome = result.outcome as OnlineOutcome;
    expect(
      outcome.proposed.map((item) => [item.url, item.fits, item.misses]),
    ).toEqual([
      [pages.carolina, undefined, ["weeknight"]],
      [pages.oven, true, []],
    ]);
    expect(outcome.auto).toBeUndefined();
    expect(await commitCount()).toBe(before);
    expect((await curatorReview(job, { dir, contentDirectory })).pending).toBe(
      2,
    );
    const { lines } = await readJobLog(dir, job);
    expect(
      lines.some(
        (line) =>
          line.step === "agent.autoapprove" &&
          line.msg ===
            "held for you: Carolina Pulled Pork (the model did not pick it with a reason, nor judge it to meet everything asked)",
      ),
    ).toBe(true);
  });

  it("never marks a fit when the page's own times miss “weeknight”, whatever the judge says", async () => {
    /* recipePage states four hours: past 45 minutes (63b). */
    const pages = {
      carolina: await site("carolina", "Carolina Pulled Pork"),
      oven: await site("oven", "Oven Pulled Pork Shoulder"),
    };
    await searxng([
      { title: "Carolina Pulled Pork", url: pages.carolina },
      { title: "Oven Pulled Pork Shoulder", url: pages.oven },
    ]);
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    const before = await commitCount();
    const { chat } = checking([
      { n: 1, why: "quick", meets: ["A"] },
      { n: 2, why: "quick", meets: ["A"] },
    ]);
    const { result } = await run(ASK_TWO, {
      chat,
      preferredSites: [hostOf(pages.carolina)],
      autoApprove: true,
    });
    const outcome = result.outcome as OnlineOutcome;
    for (const item of outcome.proposed) {
      expect(item.fits).toBeUndefined();
      expect(item.misses).toEqual(["weeknight"]);
    }
    expect(outcome.auto).toBeUndefined();
    expect(await commitCount()).toBe(before);
  });

  it("never marks a fit on a choosing run: more pages than asked keep 53b's reasoned-pick rule", async () => {
    const names = [
      "Carolina Pulled Pork",
      "Oven Pulled Pork Shoulder",
      "Pulled Pork Tacos",
      "Pulled Pork Nachos",
    ];
    const urls: string[] = [];
    for (const [index, name] of names.entries()) {
      urls.push(await site(`p${index}`, name, noTimes(name)));
    }
    await searxng(names.map((title, index) => ({ title, url: urls[index] })));
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    const { chat, tasks } = checking([
      { n: 1, why: "a quick vinegar sauce", meets: ["A"] },
      { n: 2, why: "hands-off in the oven", meets: ["A"] },
    ]);
    const { result } = await run(ASK_TWO, {
      chat,
      preferredSites: [hostOf(urls[0])],
      autoApprove: true,
    });
    const outcome = result.outcome as OnlineOutcome;
    expect(tasks).toContain("Pick: 2");
    expect(outcome.proposed.map((item) => [item.url, item.fits])).toEqual([
      [urls[0], undefined],
      [urls[1], undefined],
    ]);
    expect(outcome.proposed.every((item) => !!item.why)).toBe(true);
    /* The reasoned pick from the preferred source saves itself, as before. */
    expect(outcome.auto).toEqual([
      expect.objectContaining({ url: urls[0], state: "applied" }),
    ]);
  });

  it("never marks a fit on a page code reads only “unsure” for a constraint (review)", async () => {
    /* "peanut butter" names butter only inside a compound: unsure. */
    const peanut = recipePage("Carolina Pulled Pork")
      .replace('"totalTime":"PT4H",', "")
      .replace('"1 cup sauce"', '"2 tbsp peanut butter"');
    const plain = recipePage("Oven Pulled Pork Shoulder")
      .replace('"totalTime":"PT4H",', "")
      .replace('"1 cup sauce"', '"2 tbsp butter"');
    const pages = {
      carolina: await site("carolina", "Carolina Pulled Pork", peanut),
      oven: await site("oven", "Oven Pulled Pork Shoulder", plain),
    };
    await searxng([
      { title: "Carolina Pulled Pork", url: pages.carolina },
      { title: "Oven Pulled Pork Shoulder", url: pages.oven },
    ]);
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    const before = await commitCount();
    const { chat } = checking(
      [
        { n: 1, why: "buttery", meets: ["A"] },
        { n: 2, why: "buttery", meets: ["A"] },
      ],
      ["butter"],
    );
    const { result } = await run("2 pulled pork recipes with butter", {
      chat,
      preferredSites: [hostOf(pages.carolina), hostOf(pages.oven)],
      autoApprove: true,
    });
    const outcome = result.outcome as OnlineOutcome;
    const byUrl = new Map(outcome.proposed.map((item) => [item.url, item]));
    /* The judge's word stands in `meets`, but it is a doubt: no fit. */
    expect(byUrl.get(pages.carolina)).toMatchObject({ meets: ["butter"] });
    expect(byUrl.get(pages.carolina)?.fits).toBeUndefined();
    /* Its lines name butter: a fit, and it saves itself. */
    expect(byUrl.get(pages.oven)?.fits).toBe(true);
    expect(outcome.auto).toEqual([
      expect.objectContaining({ url: pages.oven, state: "applied" }),
    ]);
    expect(await commitCount()).toBe(before + 1);
  });

  it("65g review: never marks a vegetarian fit on a page with a broth it never says is meatless", async () => {
    const lentils = (name: string, stock: string) =>
      recipePage(name)
        .replace('"totalTime":"PT4H",', "")
        .replace(
          '["4 lb pork shoulder","1 tbsp salt","1 cup sauce"]',
          JSON.stringify(["1 cup brown lentils", stock, "1 onion"]),
        );
    const pages = {
      plain: await site(
        "plain",
        "Lentil Soup",
        lentils("Lentil Soup", "4 cups stock"),
      ),
      veg: await site(
        "veg",
        "Red Lentil Soup",
        lentils("Red Lentil Soup", "4 cups vegetable stock"),
      ),
    };
    await searxng([
      { title: "Lentil Soup", url: pages.plain },
      { title: "Red Lentil Soup", url: pages.veg },
    ]);
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    const before = await commitCount();
    const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
      const data =
        request.schemaName === "intent_online_ask"
          ? { subject: "lentil soup", count: 2, constraints: ["vegetarian"] }
          : request.schemaName === "intent_online_pick"
            ? {
                picks: [
                  { n: 1, why: "lentils", meets: ["A"] },
                  { n: 2, why: "lentils", meets: ["A"] },
                ],
              }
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
    const { result } = await run("2 vegetarian lentil soups", {
      chat: chat as ReturnType<typeof standInChat>,
      preferredSites: [hostOf(pages.plain), hostOf(pages.veg)],
      autoApprove: true,
    });
    const outcome = result.outcome as OnlineOutcome;
    const byUrl = new Map(outcome.proposed.map((item) => [item.url, item]));
    /* "4 cups stock": the judge's word stands, as a doubt — no fit. */
    expect(byUrl.get(pages.plain)).toMatchObject({ meets: ["vegetarian"] });
    expect(byUrl.get(pages.plain)?.fits).toBeUndefined();
    /* "4 cups vegetable stock": sure, a fit, and it saves itself. */
    expect(byUrl.get(pages.veg)?.fits).toBe(true);
    expect(outcome.auto).toEqual([
      expect.objectContaining({ url: pages.veg, state: "applied" }),
    ]);
    expect(await commitCount()).toBe(before + 1);
  });

  it("62j quotas: no more pages than the count, each a fit held in its own group, saves itself", async () => {
    const pages = {
      sandwich: await site(
        "sandwich",
        "Pulled Pork Sandwich",
        noTimes("Pulled Pork Sandwich"),
      ),
      taco: await site("taco", "Pulled Pork Taco", noTimes("Pulled Pork Taco")),
    };
    await searxng([
      { title: "Pulled Pork Sandwich", url: pages.sandwich },
      { title: "Pulled Pork Taco", url: pages.taco },
    ]);
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    const { chat } = checking([
      { n: 1, why: "a quick bun", meets: ["A"], group: "G1" },
      { n: 2, why: "a quick taco", meets: ["A"], group: "G2" },
    ]);
    const { result } = await run(
      "2 pulled pork weeknight dinners I don't already have: 1 sandwich and 1 taco",
      {
        chat,
        preferredSites: [hostOf(pages.sandwich)],
        autoApprove: true,
      },
    );
    const outcome = result.outcome as OnlineOutcome;
    const byUrl = new Map(outcome.proposed.map((item) => [item.url, item]));
    expect(byUrl.get(pages.sandwich)).toMatchObject({
      group: "sandwich",
      fits: true,
    });
    expect(byUrl.get(pages.taco)).toMatchObject({ group: "taco", fits: true });
    expect(byUrl.get(pages.sandwich)?.why).toBeUndefined();
    expect(outcome.auto).toEqual([
      expect.objectContaining({ url: pages.sandwich, state: "applied" }),
    ]);
  });
});
