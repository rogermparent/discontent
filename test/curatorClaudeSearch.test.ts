// @vitest-environment node
//
// 63g (F15): a Claude run searches with Claude. On 2026-12-09 SearXNG's
// Brave, DuckDuckGo and Google were down and Bing answered a query's first
// word, on Claude runs too — the online plan's `web_search` was SearXNG for
// every model. Pinned here: the search request and how its answer is read,
// its cost in the run's usage, the fallback to SearXNG, the setting, the
// first-word heuristic, and — on a stand-in model — that a Claude run's
// plan asks Anthropic's search while a local run asks SearXNG. `fetch` is
// stubbed for the Claude API: never a real key, a real search or a real
// model.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  intentToolset,
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import { claudePlanSearch } from "../websites/recipe-website/editor/controller/agent/runs";
import { readJobLog } from "../websites/recipe-website/editor/controller/jobs/store";
import type { OnlineOutcome } from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  firstWordAnswer,
  poorSearchNote,
  queryWords,
} from "../websites/recipe-website/editor/controller/agent/intents/searchQuality";
import {
  readClaudeSearch,
  writeClaudeSearch,
} from "../websites/recipe-website/editor/controller/agent/searchSetting";
import {
  CLAUDE_SEARCH_MODEL,
  claudeSearchBody,
  claudeSearchModel,
  claudeSearchTool,
  claudeWebSearch,
  readSearchBlocks as readSearchContent,
  searchBackendOf,
  searchSpendOf,
} from "../websites/recipe-website/editor/controller/agent/tools/claudeSearch";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import type { JobContext } from "../websites/recipe-website/editor/controller/jobs/context";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import type {
  ChatJsonRequest,
  ChatJsonResult,
  LlmConfig,
} from "../websites/recipe-website/editor/controller/llm/client";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";
import { readSettings } from "../websites/recipe-website/editor/src/settings";
import { auth } from "./stub_auth.js";

const CLAUDE_MESSAGES = "https://api.anthropic.com/v1/messages";
const SEARXNG = "http://127.0.0.1:8888";
const FALLBACK = { searchUrl: SEARXNG, engines: [], fallbackEngines: [] };
const CONFIG: LlmConfig = {
  api: "anthropic",
  url: "https://api.anthropic.com",
  model: "claude-sonnet-5",
  apiKey: "sk-ant-test-63g",
};

/** A Messages response whose one search found `rows`. */
function searchResponse(
  rows: { url: string; title: string; page_age?: string }[],
  query = "pulled pork recipe",
) {
  return {
    id: "msg_search",
    type: "message",
    role: "assistant",
    model: CLAUDE_SEARCH_MODEL,
    content: [
      {
        type: "server_tool_use",
        id: "srvtoolu_1",
        name: "web_search",
        input: { query },
      },
      {
        type: "web_search_tool_result",
        tool_use_id: "srvtoolu_1",
        content: rows.map((row) => ({
          type: "web_search_result",
          encrypted_content: "EqgfCioIARgB…",
          ...row,
        })),
      },
      { type: "text", text: "done" },
    ],
    stop_reason: "end_turn",
    usage: {
      input_tokens: 6_000,
      output_tokens: 20,
      server_tool_use: { web_search_requests: 1 },
    },
  };
}

/** A Messages response whose search failed with `code`. */
function searchErrorResponse(code: string) {
  return {
    id: "msg_search",
    type: "message",
    role: "assistant",
    model: CLAUDE_SEARCH_MODEL,
    content: [
      {
        type: "server_tool_use",
        id: "srvtoolu_1",
        name: "web_search",
        input: { query: "pulled pork recipe" },
      },
      {
        type: "web_search_tool_result",
        tool_use_id: "srvtoolu_1",
        content: { type: "web_search_tool_result_error", error_code: code },
      },
      { type: "text", text: "done" },
    ],
    stop_reason: "end_turn",
    usage: { input_tokens: 300, output_tokens: 10 },
  };
}

interface Asked {
  claude: Record<string, unknown>[];
  searxng: URL[];
}

/**
 * `fetch`, stubbed: the Claude API answers `claude(body)`, a SearXNG at
 * `SEARXNG` answers `searxng(url)`; anything else goes to `rest` (the real
 * `fetch`, for a test's own 127.0.0.1 servers) or fails.
 */
function stubFetch({
  claude,
  searxng,
  rest,
}: {
  claude: (body: Record<string, unknown>) => unknown;
  searxng?: (url: URL) => unknown;
  rest?: typeof fetch;
}): Asked {
  const asked: Asked = { claude: [], searxng: [] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === CLAUDE_MESSAGES) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        asked.claude.push(body);
        const answer = await claude(body);
        return answer instanceof Response ? answer : Response.json(answer);
      }
      if (searxng && url.startsWith(SEARXNG)) {
        const parsed = new URL(url);
        asked.searxng.push(parsed);
        const answer = searxng(parsed);
        return answer instanceof Response ? answer : Response.json(answer);
      }
      if (rest) return rest(input, init);
      throw new Error(`unexpected fetch: ${url}`);
    }),
  );
  return asked;
}

/** A tool context whose job's step log is kept. */
function withLog() {
  const info = vi.fn();
  const warn = vi.fn();
  const job = {
    log: { info, warn },
    tier: "interactive",
  } as unknown as JobContext;
  return { ctx: { signal: new AbortController().signal, job }, info, warn };
}

const CAROLINA = {
  url: "https://www.example.com/carolina-pulled-pork/",
  title: "Carolina Pulled Pork",
  page_age: "November 3, 2026",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the search request (63g)", () => {
  it("asks the cheap model for one basic search of the query, at low effort", () => {
    expect(
      claudeSearchBody({ query: "pulled pork recipe" }, "claude-haiku-5-5"),
    ).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 1024,
      system: expect.stringContaining("exactly once"),
      messages: [
        { role: "user", content: "Search the web for: pulled pork recipe" },
      ],
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 1 }],
      output_config: { effort: "low" },
    });
  });

  it("narrows a site with allowed_domains, never a site: term, and sends no effort to a model that takes none", () => {
    const body = claudeSearchBody(
      { query: "pulled pork", site: "https://sallysbakingaddiction.com/x" },
      "claude-haiku-4-5",
    );
    expect(body.tools).toEqual([
      {
        type: "web_search_20250305",
        name: "web_search",
        max_uses: 1,
        allowed_domains: ["sallysbakingaddiction.com"],
      },
    ]);
    expect(JSON.stringify(body.messages)).not.toContain("site:");
    expect(body).not.toHaveProperty("output_config");
  });

  it("takes its model from RECIPE_SEARCH_CLAUDE_MODEL, else the default", () => {
    vi.stubEnv("RECIPE_SEARCH_CLAUDE_MODEL", "");
    expect(claudeSearchModel()).toBe("claude-haiku-5-5");
    vi.stubEnv("RECIPE_SEARCH_CLAUDE_MODEL", " claude-sonnet-5 ");
    expect(claudeSearchModel()).toBe("claude-sonnet-5");
  });
});

describe("reading the search's answer (63g)", () => {
  it("keeps http(s) rows once each, with page_age, up to the cap", () => {
    const read = readSearchContent(
      searchResponse([
        CAROLINA,
        CAROLINA,
        { url: "ftp://example.com/x", title: "No" },
        { url: "http://go/v1/AUC8", title: "A redirect row" },
        { url: "https://b.example.com/", title: "" },
        { url: "https://c.example.com/", title: "C" },
      ]).content,
      3,
    );
    expect(read).toEqual({
      asked: "pulled pork recipe",
      results: [
        {
          title: "Carolina Pulled Pork",
          url: "https://www.example.com/carolina-pulled-pork/",
          pageAge: "November 3, 2026",
        },
        { title: "b.example.com", url: "https://b.example.com/" },
        { title: "C", url: "https://c.example.com/" },
      ],
    });
  });

  it("reads an empty list as a search that found nothing, an error object as its code, and no block as none", () => {
    expect(readSearchContent(searchResponse([]).content)).toEqual({
      asked: "pulled pork recipe",
      results: [],
    });
    expect(
      readSearchContent(searchErrorResponse("too_many_requests").content),
    ).toEqual({ errorCode: "too_many_requests" });
    expect(readSearchContent([{ type: "text", text: "done" }])).toEqual({
      errorCode: "none",
    });
    expect(readSearchContent(undefined)).toEqual({ errorCode: "none" });
  });
});

describe("one search through Claude (63g)", () => {
  it("answers Claude's rows, what it spent on the search model, and says so in the step log", async () => {
    const asked = stubFetch({ claude: () => searchResponse([CAROLINA]) });
    const { ctx, info } = withLog();
    const result = await claudeWebSearch({ query: "pulled pork recipe" }, ctx, {
      config: CONFIG,
    });
    expect(asked.claude).toHaveLength(1);
    expect(asked.claude[0].model).toBe("claude-haiku-5-5");
    /* 6,000 in at $0.10/MTok + 20 out at $0.50/MTok + one search at $0.01. */
    expect(result).toEqual({
      query: "pulled pork recipe",
      results: [
        {
          title: "Carolina Pulled Pork",
          url: "https://www.example.com/carolina-pulled-pork/",
          pageAge: "November 3, 2026",
        },
      ],
      backend: "claude",
      spent: {
        inputTokens: 6_000,
        outputTokens: 20,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        webSearchRequests: 1,
        webFetchRequests: 0,
        costEstimateUsd: 0.01061,
        model: "claude-haiku-5-5",
        durationMs: expect.any(Number),
      },
    });
    expect(searchBackendOf(result)).toBe("claude");
    expect(searchSpendOf(result)?.costEstimateUsd).toBe(0.01061);
    expect(info).toHaveBeenCalledWith(
      "web_search",
      "Claude's web search answered: 1 result",
      expect.objectContaining({
        backend: "claude",
        model: "claude-haiku-5-5",
        results: 1,
        webSearchRequests: 1,
        costEstimateUsd: 0.01061,
      }),
    );
  });

  it("sends the run's key to the run's API, never the run's model", async () => {
    const real: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        real.push(init ?? {});
        return Response.json(searchResponse([CAROLINA]));
      }),
    );
    await claudeWebSearch(
      { query: "pulled pork recipe" },
      { signal: new AbortController().signal },
      { config: CONFIG },
    );
    expect((real[0].headers as Record<string, string>)["x-api-key"]).toBe(
      "sk-ant-test-63g",
    );
    expect(JSON.parse(String(real[0].body)).model).toBe("claude-haiku-5-5");
  });

  it("falls back to SearXNG on a search error, saying why and what the try cost", async () => {
    const asked = stubFetch({
      claude: () => searchErrorResponse("too_many_requests"),
      searxng: () => ({
        results: [
          {
            url: "https://www.example.com/texas-pulled-pork/",
            title: "Texas Pulled Pork",
            content: "Smoked low and slow.",
          },
        ],
      }),
    });
    const { ctx, warn } = withLog();
    const result = await claudeWebSearch({ query: "pulled pork recipe" }, ctx, {
      config: CONFIG,
      fallback: { searchUrl: SEARXNG, engines: [], fallbackEngines: [] },
    });
    expect(asked.claude).toHaveLength(1);
    expect(asked.searxng).toHaveLength(1);
    expect(asked.searxng[0].searchParams.get("q")).toBe("pulled pork recipe");
    expect(result).toMatchObject({
      query: "pulled pork recipe",
      results: [
        {
          title: "Texas Pulled Pork",
          url: "https://www.example.com/texas-pulled-pork/",
          snippet: "Smoked low and slow.",
        },
      ],
      backend: "searxng",
      fellBack:
        "Claude's web search failed: its rate limit was reached (too_many_requests)",
      /* A failed search is not billed; its tokens are. */
      spent: { webSearchRequests: 0, costEstimateUsd: 0.000035 },
    });
    expect(warn).toHaveBeenCalledWith(
      "web_search",
      "Claude's web search failed: its rate limit was reached (too_many_requests) — asking SearXNG instead",
      { backend: "searxng", model: "claude-haiku-5-5", fellBack: true },
    );
  });

  it("falls back on an API error, and on a model that never searched", async () => {
    for (const claude of [
      () =>
        Response.json(
          {
            type: "error",
            error: {
              type: "invalid_request_error",
              message: "web search is not enabled",
            },
          },
          { status: 400 },
        ),
      () => ({
        content: [{ type: "text", text: "done" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 200, output_tokens: 5 },
      }),
    ]) {
      const asked = stubFetch({
        claude,
        searxng: () => ({ results: [] }),
      });
      const result = await claudeWebSearch(
        { query: "pulled pork recipe" },
        { signal: new AbortController().signal },
        {
          config: CONFIG,
          fallback: { searchUrl: SEARXNG, engines: [], fallbackEngines: [] },
        },
      );
      expect(asked.searxng).toHaveLength(1);
      expect(result).toMatchObject({ backend: "searxng", results: [] });
      expect((result as { fellBack: string }).fellBack).toMatch(
        /^Claude's web search failed: /,
      );
      vi.unstubAllGlobals();
    }
  });

  it("is a search_failed error, with what it spent, when there is no SearXNG to fall back to", async () => {
    stubFetch({ claude: () => searchErrorResponse("unavailable") });
    const tool = claudeSearchTool({ config: CONFIG });
    const result = await tool.run(
      { query: "pulled pork recipe" },
      { signal: new AbortController().signal },
    );
    expect(result).toMatchObject({
      error: {
        code: "search_failed",
        message: "Claude's web search failed: it was unavailable",
      },
    });
    expect(searchSpendOf(result)).toMatchObject({
      inputTokens: 300,
      costEstimateUsd: 0.000035,
    });
  });

  it("asks SearXNG for a later results page, and nothing without it", async () => {
    const asked = stubFetch({
      claude: () => searchResponse([CAROLINA]),
      searxng: () => ({ results: [] }),
    });
    const ctx = { signal: new AbortController().signal };
    const later = await claudeWebSearch(
      { query: "pulled pork recipe", page: 2 },
      ctx,
      {
        config: CONFIG,
        fallback: { searchUrl: SEARXNG, engines: [], fallbackEngines: [] },
      },
    );
    expect(asked.claude).toHaveLength(0);
    expect(asked.searxng[0].searchParams.get("pageno")).toBe("2");
    expect(later).toMatchObject({ backend: "searxng", page: 2 });
    expect(later).not.toHaveProperty("fellBack");
    expect(
      await claudeWebSearch({ query: "pulled pork recipe", page: 2 }, ctx, {
        config: CONFIG,
      }),
    ).toEqual({
      query: "pulled pork recipe",
      page: 2,
      results: [],
      backend: "claude",
    });
    expect(asked.claude).toHaveLength(0);
  });

  it("is cancelled, not a fallback, when the run was stopped", async () => {
    const stop = new AbortController();
    const asked = stubFetch({
      claude: () => {
        stop.abort();
        throw new DOMException("aborted", "AbortError");
      },
      searxng: () => ({ results: [] }),
    });
    const result = await claudeWebSearch(
      { query: "pulled pork recipe" },
      { signal: stop.signal },
      {
        config: CONFIG,
        fallback: { searchUrl: SEARXNG, engines: [], fallbackEngines: [] },
      },
    );
    expect(result).toMatchObject({ error: { code: "cancelled" } });
    expect(asked.searxng).toHaveLength(0);
  });

  it("is cancelled when the run is stopped during the retry's pause", async () => {
    const stop = new AbortController();
    const asked = stubFetch({
      claude: () => {
        setTimeout(() => stop.abort(), 20);
        return new Response("overloaded", {
          status: 529,
          headers: { "retry-after": "20" },
        });
      },
      searxng: () => ({ results: [] }),
    });
    const result = await claudeWebSearch(
      { query: "pulled pork recipe" },
      { signal: stop.signal },
      { config: CONFIG, fallback: FALLBACK },
      { failures: 0 },
    );
    expect(result).toMatchObject({ error: { code: "cancelled" } });
    expect(asked.claude).toHaveLength(1);
    expect(asked.searxng).toHaveLength(0);
  });
});

describe("review: empty answers, the breaker, both backends failing (63g)", () => {
  const TEXAS = {
    results: [
      {
        url: "https://www.example.com/texas-pulled-pork/",
        title: "Texas Pulled Pork",
        content: "Smoked low and slow.",
      },
    ],
  };
  const ctx = () => ({ signal: new AbortController().signal });

  it("asks SearXNG too when Claude's search found nothing, a site's as a site: search", async () => {
    const asked = stubFetch({
      claude: () => searchResponse([]),
      searxng: () => TEXAS,
    });
    const plain = await claudeWebSearch(
      { query: "pulled pork recipe" },
      ctx(),
      { config: CONFIG, fallback: FALLBACK },
    );
    expect(plain).toMatchObject({
      backend: "searxng",
      results: [{ title: "Texas Pulled Pork" }],
      fellBack: "Claude's web search found nothing for “pulled pork recipe”",
      emptyFellBack: true,
      /* The empty search was a search: billed, and counted. */
      spent: { webSearchRequests: 1 },
    });
    const site = await claudeWebSearch(
      { query: "pulled pork", site: "sallysbakingaddiction.com" },
      ctx(),
      { config: CONFIG, fallback: FALLBACK },
    );
    expect(asked.searxng[1].searchParams.get("q")).toBe(
      "pulled pork site:sallysbakingaddiction.com",
    );
    expect(site).toMatchObject({
      backend: "searxng",
      fellBack:
        "Claude's web search found nothing for “pulled pork” on sallysbakingaddiction.com",
      emptyFellBack: true,
    });
    /* Without SearXNG an empty answer is just empty. */
    expect(
      await claudeWebSearch({ query: "pulled pork recipe" }, ctx(), {
        config: CONFIG,
      }),
    ).toMatchObject({ backend: "claude", results: [] });
  });

  it("stops asking Claude for the rest of the run after one refused request", async () => {
    const asked = stubFetch({
      claude: () =>
        Response.json(
          {
            type: "error",
            error: {
              type: "invalid_request_error",
              message: "web search is not enabled",
            },
          },
          { status: 400 },
        ),
      searxng: () => TEXAS,
    });
    const { ctx: logged, warn } = withLog();
    const tool = claudeSearchTool({ config: CONFIG, fallback: FALLBACK });
    const first = (await tool.run({ query: "pulled pork recipe" }, logged)) as {
      fellBack: string;
    };
    const second = (await tool.run({ query: "carnitas recipe" }, logged)) as {
      fellBack: string;
    };
    const third = await tool.run({ query: "pernil recipe" }, logged);
    /* One request to Claude: the 400 would be a 400 every time. */
    expect(asked.claude).toHaveLength(1);
    expect(asked.searxng).toHaveLength(3);
    expect(first.fellBack).toMatch(/^Claude's web search failed: .*400/);
    expect(second.fellBack).toMatch(
      /^Claude's web search is off for the rest of this run \(.*400/,
    );
    expect(third).toMatchObject({ backend: "searxng" });
    expect(searchSpendOf(second)).toBeUndefined();
    /* Said once in the step log. */
    expect(
      warn.mock.calls.filter(([, message]) =>
        String(message).includes("off for the rest of this run"),
      ),
    ).toHaveLength(1);
    /* Another run's tool starts closed. */
    await claudeSearchTool({ config: CONFIG, fallback: FALLBACK }).run(
      { query: "pulled pork recipe" },
      logged,
    );
    expect(asked.claude).toHaveLength(2);
  });

  it("stops after two failures in a row, and a success between them starts the count again", async () => {
    const answers = [
      searchErrorResponse("unavailable"),
      searchResponse([CAROLINA]),
      searchErrorResponse("unavailable"),
      searchErrorResponse("too_many_requests"),
      searchResponse([CAROLINA]),
    ];
    const asked = stubFetch({
      claude: () => answers.shift(),
      searxng: () => TEXAS,
    });
    const tool = claudeSearchTool({ config: CONFIG, fallback: FALLBACK });
    const backends: unknown[] = [];
    for (let n = 0; n < 5; n++) {
      backends.push(
        searchBackendOf(await tool.run({ query: `pulled pork ${n}` }, ctx())),
      );
    }
    expect(backends).toEqual([
      "searxng",
      "claude",
      "searxng",
      "searxng",
      "searxng",
    ]);
    /* The fifth never reached Claude. */
    expect(asked.claude).toHaveLength(4);
    /* With no SearXNG, an open breaker fails at once and spends nothing. */
    vi.unstubAllGlobals();
    const alone = stubFetch({
      claude: () => new Response("no", { status: 401 }),
    });
    const bare = claudeSearchTool({ config: CONFIG });
    await bare.run({ query: "pulled pork recipe" }, ctx());
    const again = await bare.run({ query: "carnitas recipe" }, ctx());
    expect(alone.claude).toHaveLength(1);
    expect(again).toMatchObject({
      error: {
        code: "search_failed",
        message: expect.stringContaining("off for the rest of this run"),
      },
    });
  });

  it("keeps Claude's reason and what it spent when SearXNG fails too", async () => {
    stubFetch({
      claude: () => searchErrorResponse("unavailable"),
      searxng: () => new Response("down", { status: 502 }),
    });
    const result = await claudeWebSearch(
      { query: "pulled pork recipe" },
      ctx(),
      { config: CONFIG, fallback: FALLBACK },
    );
    expect(result).toMatchObject({
      error: {
        code: "search_failed",
        message:
          "Claude's web search failed: it was unavailable; SearXNG: The search service answered HTTP 502",
        status: 502,
      },
    });
    expect(searchSpendOf(result)).toMatchObject({
      inputTokens: 300,
      costEstimateUsd: 0.000035,
    });
  });

  it("reads a turn that paused, was cut off or was refused before any result as a failure, and falls back", async () => {
    for (const stop of ["pause_turn", "max_tokens", "refusal"]) {
      const asked = stubFetch({
        claude: () => ({
          content: [
            {
              type: "server_tool_use",
              id: "srvtoolu_1",
              name: "web_search",
              input: { query: "pulled pork recipe" },
            },
          ],
          stop_reason: stop,
          usage: { input_tokens: 200, output_tokens: 5 },
        }),
        searxng: () => TEXAS,
      });
      const result = await claudeWebSearch(
        { query: "pulled pork recipe" },
        ctx(),
        { config: CONFIG, fallback: FALLBACK },
      );
      expect(asked.searxng).toHaveLength(1);
      expect(result).toMatchObject({
        backend: "searxng",
        fellBack: `Claude's web search failed: the model did not search (it stopped with ${stop})`,
      });
      expect(result).not.toHaveProperty("emptyFellBack");
      vi.unstubAllGlobals();
    }
  });

  it("says the query the search model ran when it is not the plan's", async () => {
    stubFetch({
      claude: () => searchResponse([CAROLINA], "best pulled pork recipes 2026"),
    });
    const { ctx: logged, info } = withLog();
    const rewritten = await claudeWebSearch(
      { query: "pulled pork recipe" },
      logged,
      { config: CONFIG },
    );
    expect(rewritten).toMatchObject({
      query: "pulled pork recipe",
      asked: "best pulled pork recipes 2026",
    });
    expect(info).toHaveBeenCalledWith(
      "web_search",
      expect.any(String),
      expect.objectContaining({ asked: "best pulled pork recipes 2026" }),
    );
    vi.unstubAllGlobals();
    /* Case and spacing are no rewrite. */
    stubFetch({
      claude: () => searchResponse([CAROLINA], " Pulled  pork RECIPE "),
    });
    expect(
      await claudeWebSearch({ query: "pulled pork recipe" }, ctx(), {
        config: CONFIG,
      }),
    ).not.toHaveProperty("asked");
  });
});

describe("an answer that reads the query's first word (63g)", () => {
  const row = (title: string, url: string, snippet = "") => ({
    title,
    url,
    snippet,
  });
  const DICTIONARIES = [
    row(
      "LEFTOVER Definition & Meaning - Merriam-Webster",
      "https://www.merriam-webster.com/dictionary/leftover",
      "The meaning of LEFTOVER is something that remains unused.",
    ),
    row(
      "LEFTOVER | English meaning - Cambridge Dictionary",
      "https://dictionary.cambridge.org/dictionary/english/leftover",
    ),
    row("Leftovers - Wikipedia", "https://en.wikipedia.org/wiki/Leftovers"),
    row(
      "Leftover Turkey Casserole",
      "https://www.example.com/leftover-turkey-casserole/",
      "A recipe for the day after.",
    ),
  ];

  it("reads a query's words in order: folded, plurals off, no small word, no site: term", () => {
    expect(queryWords("Best Crème brûlée recipes for the holidays")).toEqual([
      "best",
      "creme",
      "brulee",
      "recipe",
      "holiday",
    ]);
    expect(queryWords("pulled pork site:sallysbakingaddiction.com")).toEqual([
      "pulled",
      "pork",
    ]);
  });

  it("tells dictionaries for “leftover turkey recipes”, Best Buy for “best pulled pork recipe”, lentil pages for “lentil dinner recipe”", () => {
    expect(firstWordAnswer("leftover turkey recipes", DICTIONARIES)).toBe(true);
    expect(
      firstWordAnswer("best pulled pork recipe", [
        row("Best Buy | Official Online Store", "https://www.bestbuy.com/"),
        row("Best Western Hotels", "https://www.bestwestern.com/"),
        row(
          "BEST Definition & Meaning",
          "https://www.dictionary.com/browse/best",
        ),
      ]),
    ).toBe(true);
    expect(
      firstWordAnswer("lentil dinner recipe", [
        row("Lentil - Wikipedia", "https://en.wikipedia.org/wiki/Lentil"),
        row(
          "Lentils: Nutrition and Benefits",
          "https://health.example.com/lentils",
        ),
        row("What Are Lentils?", "https://food.example.com/what-are-lentils"),
        row("Easy Lentil Dinner", "https://www.example.com/lentil-dinner/"),
      ]),
    ).toBe(true);
  });

  it("is not told of a good answer, a short one, or a query with nothing after its first word but “recipe”", () => {
    const good = [
      row("Leftover Turkey Soup Recipe", "https://a.example.com/turkey-soup/"),
      row(
        "25 Leftover Turkey Recipes",
        "https://b.example.com/turkey-recipes/",
      ),
      row("Turkey Tetrazzini", "https://c.example.com/tetrazzini/"),
      DICTIONARIES[0],
    ];
    expect(firstWordAnswer("leftover turkey recipes", good)).toBe(false);
    /* Half is not most. */
    expect(
      firstWordAnswer("leftover turkey recipes", [
        good[0],
        good[1],
        DICTIONARIES[0],
        DICTIONARIES[1],
      ]),
    ).toBe(false);
    expect(
      firstWordAnswer("leftover turkey recipes", DICTIONARIES.slice(0, 2)),
    ).toBe(false);
    expect(
      firstWordAnswer("takoyaki recipe", [
        row("Takoyaki", "https://a.example.com/takoyaki/"),
        row("Takoyaki (Octopus Balls)", "https://b.example.com/takoyaki/"),
        row("Takoyaki - Wikipedia", "https://en.wikipedia.org/wiki/Takoyaki"),
      ]),
    ).toBe(false);
    expect(firstWordAnswer("takoyaki", DICTIONARIES)).toBe(false);
  });

  it("says it in the answer's words", () => {
    expect(poorSearchNote(2, 3)).toBe(
      "web search returned poor results: 2 of 3 searches answered mostly a query's first word, so the search engines may be struggling",
    );
    expect(poorSearchNote(1, 1)).toContain("1 of 1 search answered");
  });
});

/* ------------------------------------------------------------------ */
/* The setting, and the plan end to end                                */
/* ------------------------------------------------------------------ */

const MODEL_URL = "http://model.test:11434";
let dir: string;
let contentDirectory: string;
let settingsDir: string;
let ctx: CurationContext;
const servers: Server[] = [];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "claude-search-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "claude-search-content-"));
  settingsDir = await mkdtemp(join(tmpdir(), "claude-search-settings-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-ant-test-63g");
  vi.stubEnv("RECIPE_LLM_CLAUDE_MODEL", "");
  vi.stubEnv("RECIPE_SEARCH_CLAUDE_MODEL", "");
  vi.stubEnv("RECIPE_AGENT_MAX_COST_USD", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  vi.stubEnv("RECIPE_SEARCH_ENGINES", "");
  vi.stubEnv("RECIPE_SEARCH_FALLBACK_ENGINES", "off");
  vi.stubEnv("RECIPE_SEARCH_GAP_MS", "0");
  vi.stubEnv("RECIPE_POLITE_GAP_MS", "0");
  setFetchGuardTesting({ allowHosts: ["127.0.0.1"] });
  auth.mockReset();
  auth.mockResolvedValue(null);
  /* A corpus with indexes: an empty content directory has none (F30). */
  await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
});

afterEach(async () => {
  setFetchGuardTesting(undefined);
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

describe("Settings › Tools › Advanced: Search with Claude on Claude runs (63g)", () => {
  it("is on by default and off only for an explicit false", async () => {
    const file = join(settingsDir, "settings.json");
    expect(await readClaudeSearch()).toBe(true);
    for (const value of ["false", 0, null, {}, true]) {
      await writeFile(file, JSON.stringify({ curatorClaudeSearch: value }));
      expect(await readClaudeSearch()).toBe(true);
    }
    await writeFile(file, "{ not json");
    expect(await readClaudeSearch()).toBe(true);
    await writeFile(file, JSON.stringify({ curatorClaudeSearch: false }));
    expect(await readClaudeSearch()).toBe(false);
  });

  it("saves a boolean and refuses anything else", async () => {
    expect(await writeClaudeSearch(false)).toBe(false);
    expect((await readSettings()).curatorClaudeSearch).toBe(false);
    await expect(writeClaudeSearch("off")).rejects.toThrow(/on or off/);
    expect(await readClaudeSearch()).toBe(false);
    expect(await writeClaudeSearch(true)).toBe(true);
    expect(await readClaudeSearch()).toBe(true);
  });

  it("is read and set at /api/settings/curator/search, signed in", async () => {
    const { GET, PUT } =
      await import("../websites/recipe-website/editor/src/app/api/settings/curator/search/route");
    const put = (body: unknown) =>
      PUT(
        new Request("http://editor/api/settings/curator/search", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    const get = () =>
      GET(new Request("http://editor/api/settings/curator/search"));
    expect((await get()).status).toBe(401);
    expect((await put({ claudeSearch: false })).status).toBe(401);
    auth.mockResolvedValue({ user: { email: "admin@nextmail.com" } });
    expect(await (await get()).json()).toEqual({ claudeSearch: true });
    expect((await put({ claudeSearch: "no" })).status).toBe(400);
    expect((await put({})).status).toBe(400);
    expect(await readClaudeSearch()).toBe(true);
    const off = await put({ claudeSearch: false });
    expect(await off.json()).toEqual({ claudeSearch: false });
    expect(await (await get()).json()).toEqual({ claudeSearch: false });
  });
});

/** A JSON-LD recipe page with its own ingredients: no model reads it. */
function recipePage(name: string): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    description: `${name}, done well.`,
    recipeYield: "8 servings",
    totalTime: "PT8H",
    recipeIngredient: ["4 lb pork shoulder", "1 cup cider vinegar"],
    recipeInstructions: [
      { "@type": "HowToStep", text: "Rub the pork and cook it low." },
      { "@type": "HowToStep", text: "Pull it and dress it." },
    ],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** A server on 127.0.0.1 answering one page at `/<key>`; its URL. */
async function page(key: string, html: string): Promise<string> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== `/${key}`) {
      response.writeHead(404).end("not found");
      return;
    }
    response.writeHead(200, { "content-type": "text/html" }).end(html);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/${key}`;
}

/** A SearXNG stand-in answering `rows` to every query; the queries. */
async function searxngOf(
  rows: { title: string; url: string; snippet?: string }[],
) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    asked.push(url.searchParams.get("q") ?? "");
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        results: rows.map(({ snippet, ...row }) => ({
          ...row,
          content: snippet ?? "",
        })),
      }),
    );
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv(
    "RECIPE_SEARCH_URL",
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  );
  return asked;
}

/** The plan's stand-in model: one pulled pork recipe asked, the first picked. */
function standInChat(subject = "pulled pork", count = 1) {
  const answers: Record<string, unknown> = {
    intent_online_ask: { subject, count, constraints: [] },
    intent_online_pick: { picks: [{ n: 1, why: "the classic" }] },
  };
  return async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    if (!(request.schemaName! in answers)) {
      throw new Error(`no stand-in answer for ${request.schemaName}`);
    }
    return {
      data: answers[request.schemaName!],
      model: "stand-in",
      durationMs: 2,
      promptTokens: 50,
      outputTokens: 10,
    };
  };
}

async function run(
  extra: Partial<AgentJobSpec> = {},
  options: { claudeSearch?: boolean; autoApprove?: boolean } = {},
  /** The dish the stand-in reads the ask as, and the sites asked first. */
  {
    subject,
    sites = [],
    count,
  }: { subject?: string; sites?: string[]; count?: number } = {},
): Promise<{
  result: AgentJobResult;
  records: TranscriptRecord[];
  job: string;
}> {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt: "Find a pulled pork recipe I don't already have",
    hold: true,
    intent: "online",
    ...extra,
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
        standIn: { preferredSites: sites, chat: standInChat(subject, count) },
        ...options,
      }),
    { dir, mirror: null },
  );
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  return {
    result: outcome.result as AgentJobResult,
    records: transcriptRecords(text),
    job: outcome.job,
  };
}

/** Every `web_search` result of a run, as the transcript kept it. */
const searchResults = (records: TranscriptRecord[]) =>
  historyOf(records).flatMap((message) =>
    message.role === "tool" && message.name === "web_search"
      ? [message.content]
      : [],
  );
/** The pages a run read. */
const inspected = (records: TranscriptRecord[]) =>
  historyOf(records).flatMap((message) =>
    message.role === "assistant"
      ? message.toolCalls
          .filter((call) => call.name === "page_inspect")
          .map((call) => (call.input as { url: string }).url)
      : [],
  );

describe("the online plan's search, by the run's model (63g)", () => {
  it("asks Anthropic's search on a Claude run, never SearXNG, and counts it in the run's cost", async () => {
    const pork = await page("carolina", recipePage("Carolina Pulled Pork"));
    const searxng = await searxngOf([
      { title: "Bing's Pulled Pork", url: "http://127.0.0.1:9/never" },
    ]);
    const asked = stubFetch({
      claude: (body) =>
        searchResponse(
          [{ url: pork, title: "Carolina Pulled Pork Recipe" }],
          String((body.messages as { content: string }[])[0].content).replace(
            "Search the web for: ",
            "",
          ),
        ),
      rest: globalThis.fetch,
    });
    const { result, records } = await run({ model: "claude" });
    expect(result.stopReason).toBe("done");
    /* Every search went to the Claude API's web search tool… */
    expect(asked.claude.length).toBeGreaterThan(0);
    for (const body of asked.claude) {
      expect(body.model).toBe("claude-haiku-5-5");
      expect(body.tools).toEqual([
        { type: "web_search_20250305", name: "web_search", max_uses: 1 },
      ]);
    }
    expect((asked.claude[0].messages as { content: string }[])[0].content).toBe(
      "Search the web for: pulled pork recipe",
    );
    /* …and none to SearXNG. */
    expect(searxng).toEqual([]);
    const results = searchResults(records);
    expect(results.length).toBe(asked.claude.length);
    for (const content of results) {
      expect(content).toMatch(/"backend":\s*"claude"/);
    }
    /* The plan read Claude's row and held it. */
    expect(inspected(records)).toEqual([pork]);
    expect((result.outcome as OnlineOutcome).proposed).toHaveLength(1);
    expect(result.text).not.toContain("SearXNG");
    /* The searches are in the run's usage and its cost: $0.01061 each, on
     * top of the plan's own model calls. */
    expect(result.usage.webSearchRequests).toBe(asked.claude.length);
    expect(result.usage.costEstimateUsd).toBeGreaterThanOrEqual(
      0.01061 * asked.claude.length,
    );
    const turns = records.flatMap((record) =>
      record.type === "turn" ? [record.usage] : [],
    );
    expect(turns.filter((usage) => usage.webSearchRequests === 1)).toHaveLength(
      asked.claude.length,
    );
  });

  it("asks SearXNG on a local run, never the Claude API", async () => {
    const pork = await page("carolina", recipePage("Carolina Pulled Pork"));
    const searxng = await searxngOf([
      {
        title: "Carolina Pulled Pork Recipe",
        url: pork,
        snippet: "Vinegar sauce.",
      },
    ]);
    const asked = stubFetch({
      claude: () => searchResponse([]),
      rest: globalThis.fetch,
    });
    const { result, records } = await run();
    expect(result.stopReason).toBe("done");
    expect(searxng).toContain("pulled pork recipe");
    expect(asked.claude).toEqual([]);
    for (const content of searchResults(records)) {
      expect(content).not.toMatch(/"backend"/);
    }
    expect(inspected(records)).toEqual([pork]);
    expect(result.usage.webSearchRequests).toBe(0);
    expect(result.usage.costEstimateUsd).toBeUndefined();
  });

  it("asks SearXNG on a Claude run when the setting is off", async () => {
    const pork = await page("carolina", recipePage("Carolina Pulled Pork"));
    const searxng = await searxngOf([
      { title: "Carolina Pulled Pork Recipe", url: pork },
    ]);
    const asked = stubFetch({
      claude: () => searchResponse([]),
      rest: globalThis.fetch,
    });
    /* The saved setting, read by the job (no option handed in). */
    await writeClaudeSearch(false);
    const { result, records } = await run({ model: "claude" });
    expect(result.stopReason).toBe("done");
    expect(searxng).toContain("pulled pork recipe");
    expect(asked.claude).toEqual([]);
    expect(inspected(records)).toEqual([pork]);
    expect(result.usage.webSearchRequests).toBe(0);
  });

  it("falls back to SearXNG when Claude's search fails, and says so in the answer", async () => {
    const pork = await page("carolina", recipePage("Carolina Pulled Pork"));
    const searxng = await searxngOf([
      { title: "Carolina Pulled Pork Recipe", url: pork },
    ]);
    const asked = stubFetch({
      claude: () => searchErrorResponse("unavailable"),
      rest: globalThis.fetch,
    });
    const { result, records } = await run(
      { model: "claude" },
      { claudeSearch: true },
    );
    expect(result.stopReason).toBe("done");
    expect(asked.claude.length).toBeGreaterThan(0);
    expect(searxng).toContain("pulled pork recipe");
    expect(searchResults(records)[0]).toMatch(/"backend":\s*"searxng"/);
    expect(inspected(records)).toEqual([pork]);
    expect(result.text).toContain(
      "Claude's web search failed: it was unavailable, so I searched with SearXNG instead.",
    );
    /* Said once, however many searches fell back. */
    expect(result.text.split("so I searched with SearXNG").length).toBe(2);
  });

  it("stops at the run's cost budget before another search", async () => {
    vi.stubEnv("RECIPE_AGENT_MAX_COST_USD", "0.0001");
    await searxngOf([]);
    const asked = stubFetch({
      claude: () => searchResponse([]),
      rest: globalThis.fetch,
    });
    const { result } = await run({ model: "claude" });
    /* The ask's reading spent the budget: no search was paid for. */
    expect(result.stopReason).toBe("budget:cost");
    expect(asked.claude).toEqual([]);
  });

  it("says a SearXNG answer that read the first word only, in a local run's answer", async () => {
    const searxng = await searxngOf([
      {
        title: "PUSH Definition & Meaning - Merriam-Webster",
        url: "https://www.merriam-webster.com/dictionary/push",
        snippet: "The meaning of PUSH is to exert force upon.",
      },
      {
        title: "PUSH | English meaning - Cambridge Dictionary",
        url: "https://dictionary.cambridge.org/dictionary/english/push",
      },
      {
        title: "Push (physics) - Wikipedia",
        url: "https://en.wikipedia.org/wiki/Push_(physics)",
      },
    ]);
    stubFetch({ claude: () => searchResponse([]), rest: globalThis.fetch });
    const { result } = await run();
    expect(searxng.length).toBeGreaterThan(0);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.searchPoor).toBeGreaterThan(0);
    expect(result.text).toMatch(
      /Web search returned poor results: \d+ of \d+ search(es)? answered mostly a query's first word, so the search engines may be struggling\./,
    );
  });
});

describe("review: Claude's rows in the plan (63g)", () => {
  const MERRIAM = "https://www.merriam-webster.com/dictionary/croquette";
  const ASK = "Find a ham croquettes recipe I don't already have";

  it("reads a Claude row whose title names the dish in other words: with no snippet it is judged by its site alone", async () => {
    /* An opaque path and a title with no word of the ask. */
    const bolitas = await page(
      "p-4821",
      recipePage("Bolitas Crujientes de Jamón"),
    );
    await searxngOf([]);
    stubFetch({
      claude: () =>
        searchResponse([
          { url: bolitas, title: "Bolitas Crujientes de Jamón" },
          { url: MERRIAM, title: "CROQUETTE Definition & Meaning" },
          /* 63d: an explainer title is dropped with no snippet too. */
          {
            url: "https://food.example.com/a/77",
            title: "What Are Croquettes?",
          },
        ]),
      rest: globalThis.fetch,
    });
    const { result, records } = await run(
      { model: "claude", prompt: ASK },
      {},
      { subject: "ham croquettes" },
    );
    expect(result.stopReason).toBe("done");
    /* Kept and read; the dictionary (its site) and the explainer (its
     * title) are still dropped, unread. */
    expect(inspected(records)).toEqual([bolitas]);
    expect((result.outcome as OnlineOutcome).junk).toBe(2);
  });

  it("still drops the same row from SearXNG, whose rows carry snippets to judge by", async () => {
    const bolitas = await page(
      "p-4821",
      recipePage("Bolitas Crujientes de Jamón"),
    );
    await searxngOf([
      {
        title: "Bolitas Crujientes de Jamón",
        url: bolitas,
        snippet: "Crujientes por fuera, cremosas por dentro.",
      },
    ]);
    stubFetch({ claude: () => searchResponse([]), rest: globalThis.fetch });
    const { records } = await run(
      { prompt: ASK },
      {},
      { subject: "ham croquettes" },
    );
    expect(inspected(records)).toEqual([]);
  });

  it("asks SearXNG's site: search when Claude has nothing from a preferred site, with no heads-up", async () => {
    const pork = await page("carolina", recipePage("Carolina Pulled Pork"));
    const searxng = await searxngOf([
      { title: "Carolina Pulled Pork Recipe", url: pork },
    ]);
    const asked = stubFetch({
      claude: (body) =>
        "allowed_domains" in (body.tools as Record<string, unknown>[])[0]
          ? searchResponse([])
          : searchResponse([
              { url: pork, title: "Carolina Pulled Pork Recipe" },
            ]),
      rest: globalThis.fetch,
    });
    const { result, records } = await run(
      { model: "claude" },
      { autoApprove: false },
      { sites: ["sallysbakingaddiction.com"] },
    );
    expect(result.stopReason).toBe("done");
    expect(
      (asked.claude[0].tools as Record<string, unknown>[])[0].allowed_domains,
    ).toEqual(["sallysbakingaddiction.com"]);
    expect(searxng).toEqual(["pulled pork site:sallysbakingaddiction.com"]);
    expect(inspected(records)).toEqual([pork]);
    /* An empty answer asked again is no failure to tell the person of. */
    expect(result.text).not.toContain("SearXNG");
  });

  it("asks Claude once across a run's searches when it refuses the request, and says so once", async () => {
    const pork = await page("carolina", recipePage("Carolina Pulled Pork"));
    const searxng = await searxngOf([
      { title: "Carolina Pulled Pork Recipe", url: pork },
    ]);
    const asked = stubFetch({
      claude: () =>
        Response.json(
          {
            type: "error",
            error: {
              type: "invalid_request_error",
              message: "web search is not enabled",
            },
          },
          { status: 400 },
        ),
      rest: globalThis.fetch,
    });
    const { result, records } = await run(
      { model: "claude" },
      { autoApprove: false },
      { sites: ["sallysbakingaddiction.com"] },
    );
    expect(result.stopReason).toBe("done");
    /* Two searches at least (the site's, the open web's): one 400. */
    expect(searxng.length).toBeGreaterThanOrEqual(2);
    expect(asked.claude).toHaveLength(1);
    expect(inspected(records)).toEqual([pork]);
    expect(result.text.split("so I searched with SearXNG").length).toBe(2);
  });
});

/* 65a (Roger's g03, epic 63's confirm page): the Pi is Claude only, with no
 * SearXNG (`RECIPE_SEARCH_URL` unset). Before, a plan had Claude's search
 * only where SearXNG was configured too, so an online ask on the Pi fell to
 * the open loop. Now a Claude run's plan searches with Claude there, with
 * no fallback, and a failed search is said, never silent. A local run, or
 * the setting off, with no SearXNG, is as before. */
describe("a Claude run with no SearXNG plans on Claude's search (65a, g03)", () => {
  const names = (tools: { name: string }[]) =>
    tools.filter((tool) => tool.name === "web_search").length;

  it("gives the plan Claude's search with no SearXNG; none to a run without it", () => {
    expect(names(intentToolset(ctx, undefined, { claudeSearch: CONFIG }))).toBe(
      1,
    );
    expect(names(intentToolset(ctx))).toBe(0);
    /* With SearXNG: one web_search either way, never two. */
    vi.stubEnv("RECIPE_SEARCH_URL", SEARXNG);
    expect(names(intentToolset(ctx, undefined, { claudeSearch: CONFIG }))).toBe(
      1,
    );
    expect(names(intentToolset(ctx))).toBe(1);
  });

  it("says Claude's search with no SearXNG answers no later page; with SearXNG it does", () => {
    const search = (tools: { name: string; pages?: false }[]) =>
      tools.find((tool) => tool.name === "web_search");
    expect(
      search(intentToolset(ctx, undefined, { claudeSearch: CONFIG }))?.pages,
    ).toBe(false);
    vi.stubEnv("RECIPE_SEARCH_URL", SEARXNG);
    expect(
      search(intentToolset(ctx, undefined, { claudeSearch: CONFIG }))?.pages,
    ).toBeUndefined();
    expect(search(intentToolset(ctx))?.pages).toBeUndefined();
  });

  it("never asks a later results page of a search that has none: the search for more goes to its next query (review)", async () => {
    const pork = await page("carolina", recipePage("Carolina Pulled Pork"));
    const asked = stubFetch({
      claude: () =>
        searchResponse([{ url: pork, title: "Carolina Pulled Pork Recipe" }]),
      rest: globalThis.fetch,
    });
    /* Three asked, one page found: the plan searches for more. */
    const { result, records } = await run(
      {
        model: "claude",
        prompt: "Find 3 pulled pork recipes I don't already have",
      },
      { claudeSearch: true },
      { count: 3 },
    );
    expect(result.stopReason).toBe("done");
    const searches = historyOf(records).flatMap((message) =>
      message.role === "assistant"
        ? message.toolCalls
            .filter((call) => call.name === "web_search")
            .map((call) => call.input as { query: string; page?: number })
        : [],
    );
    expect(searches.filter((input) => (input.page ?? 1) > 1)).toEqual([]);
    expect(searches.map((input) => input.query)).toContain(
      "best pulled pork recipe",
    );
    /* Each search asked was a real one: one Claude request each. */
    expect(asked.claude).toHaveLength(searches.length);
    expect(result.text).not.toMatch(/page 2/);
  });

  it("names the online plan at start on a Claude run with the setting on, as the job will", async () => {
    expect(await claudePlanSearch("claude")).toBe(true);
    /* The editor's own model here is the local one. */
    expect(await claudePlanSearch(undefined)).toBe(false);
    expect(await claudePlanSearch("local")).toBe(false);
    await writeClaudeSearch(false);
    expect(await claudePlanSearch("claude")).toBe(false);
  });

  it("runs the online plan on Claude's search, not the open loop", async () => {
    const pork = await page("carolina", recipePage("Carolina Pulled Pork"));
    const asked = stubFetch({
      claude: () =>
        searchResponse([{ url: pork, title: "Carolina Pulled Pork Recipe" }]),
      rest: globalThis.fetch,
    });
    const { result, records, job } = await run(
      { model: "claude" },
      { claudeSearch: true },
    );
    expect(result.stopReason).toBe("done");
    expect(result.intent).toMatchObject({ id: "online" });
    expect(result.intent).not.toHaveProperty("fellBack");
    expect(asked.claude.length).toBeGreaterThan(0);
    for (const content of searchResults(records)) {
      expect(content).toMatch(/"backend":\s*"claude"/);
    }
    expect(inspected(records)).toEqual([pork]);
    expect((result.outcome as OnlineOutcome).proposed).toHaveLength(1);
    expect(result.text).not.toContain("SearXNG");
    const { lines } = await readJobLog(dir, job);
    expect(lines.find((line) => line.step === "agent.search")?.msg).toMatch(
      /^web search: Claude's \(.+\), no fallback \(no SearXNG here\)$/,
    );
  });

  it("says a failed search, with its reason, never silently and never the loop", async () => {
    const asked = stubFetch({
      claude: () => searchErrorResponse("unavailable"),
    });
    const { result, records } = await run(
      { model: "claude" },
      { claudeSearch: true },
    );
    expect(result.stopReason).toBe("done");
    expect(result.intent).not.toHaveProperty("fellBack");
    expect(asked.claude.length).toBeGreaterThan(0);
    expect(asked.searxng).toEqual([]);
    expect(inspected(records)).toEqual([]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed).toEqual([]);
    expect(outcome.searchDown).toBe(true);
    expect(outcome.searchFailed).toBe(
      "Claude's web search failed: it was unavailable",
    );
    /* The answer says it failed, why, and that it says nothing of yours. */
    expect(result.text).toContain(
      "Web search failed for “pulled pork”, so I could not look for new recipes.",
    );
    expect(result.text).toContain(
      "Every web search failed (Claude's web search): it was unavailable. Ask again later.",
    );
    expect(result.text).not.toContain("I found no new");
    /* Said once, not a note a search, and the phrase not doubled. */
    expect(result.text.split("web search failed").length).toBe(2);
  });

  it("says “failed or returned nothing” when some searches failed and the rest found nothing (review)", async () => {
    let calls = 0;
    stubFetch({
      claude: () =>
        calls++ === 0 ? searchErrorResponse("unavailable") : searchResponse([]),
    });
    /* A preferred site's search first (it fails), then the open web's. */
    const { result } = await run(
      { model: "claude" },
      { claudeSearch: true },
      { sites: ["sallysbakingaddiction.com"] },
    );
    expect(result.stopReason).toBe("done");
    expect(calls).toBeGreaterThan(1);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed).toEqual([]);
    expect(outcome.searchDown).toBe(true);
    expect(outcome.searchFailed).toBe(
      "Claude's web search failed: it was unavailable",
    );
    expect(outcome.searchEmpty).toBe(calls - 1);
    expect(result.text).toContain(
      "Web search failed or returned nothing for “pulled pork”, so I could not look for new recipes.",
    );
    expect(result.text).toContain(
      "Every web search failed or returned nothing (Claude's web search): it was unavailable. Ask again later.",
    );
    expect(result.text).not.toContain("I found no new");
  });
});
