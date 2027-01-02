// @vitest-environment node
//
// 53f: when web search is down. On 2026-11-30 the workstation's SearXNG
// answered `{"results": []}` to every query — DuckDuckGo behind a CAPTCHA,
// Google CSE suspended — while Bing, Brave and Yahoo each answered; case e
// then read "I found 0 of the 3" as if Roger had every pulled pork recipe.
// Pinned here: `web_search` asks once more on the fallback engines (Df1),
// the online answer says web search returned nothing (Df2), and the case
// runner gives that as its own reason (Df3). `fetch` is stubbed: no network,
// no model.

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  WEB_SEARCH_FALLBACK_ENGINES,
  engineList,
  fallbackEngines,
  searchEngines,
  unresponsiveEngines,
  webSearch,
  webSearchTool,
} from "../websites/recipe-website/editor/controller/agent/tools/webSearch";
import {
  engineShortWords,
  engineWords,
  onlineAnswer,
  siteShortWords,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import type { JobContext } from "../websites/recipe-website/editor/controller/jobs/context";
import {
  checkNewImports,
  formatSummary,
  searchDownReason,
  summarizeRuns,
} from "../websites/recipe-website/editor/scripts/agentMeasure";

const SEARXNG = "http://127.0.0.1:8888";

/** SearXNG's answer on 2026-11-30, with no `engines=`. */
const DOWN = {
  query: "pulled pork recipe",
  results: [],
  unresponsive_engines: [
    ["duckduckgo", "CAPTCHA"],
    ["google cse", "Suspended: too many requests"],
  ],
};
const FOUND = {
  results: [
    {
      url: "https://www.example.com/carolina-pulled-pork/",
      title: "Carolina Pulled Pork",
      content: "Vinegar sauce.",
    },
  ],
  unresponsive_engines: [],
};

/** A stubbed `fetch`: each request's URL, answered by `answer`. */
function stubFetch(answer: (url: URL) => unknown | Promise<unknown>) {
  const asked: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      asked.push(url);
      const body = await answer(url);
      if (body instanceof Response) return body;
      return Response.json(body);
    }),
  );
  return asked;
}

/** A tool context whose job's step log is kept. */
function withLog() {
  const info = vi.fn();
  const job = { log: { info }, tier: "interactive" } as unknown as JobContext;
  return { ctx: { signal: new AbortController().signal, job }, info };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("web_search when engines are down (53f, Df1)", () => {
  it("asks once more on the fallback engines when it found nothing and engines were down", async () => {
    vi.stubEnv("RECIPE_SEARCH_ENGINES", "");
    vi.stubEnv("RECIPE_SEARCH_FALLBACK_ENGINES", "");
    const asked = stubFetch((url) =>
      url.searchParams.get("engines") ? FOUND : DOWN,
    );
    const { ctx, info } = withLog();
    const result = await webSearch({ query: "pulled pork recipe" }, ctx, {
      searchUrl: SEARXNG,
    });
    expect(asked).toHaveLength(2);
    expect(asked[0].searchParams.has("engines")).toBe(false);
    expect(asked[1].origin).toBe(SEARXNG);
    expect(asked[1].searchParams.get("q")).toBe("pulled pork recipe");
    expect(asked[1].searchParams.get("format")).toBe("json");
    expect(asked[1].searchParams.get("engines")).toBe("bing,brave,yahoo");
    expect(result).toEqual({
      query: "pulled pork recipe",
      results: [
        {
          title: "Carolina Pulled Pork",
          url: "https://www.example.com/carolina-pulled-pork/",
          snippet: "Vinegar sauce.",
        },
      ],
      engines: ["bing", "brave", "yahoo"],
      unresponsive: [
        { engine: "duckduckgo", reason: "CAPTCHA" },
        { engine: "google cse", reason: "Suspended: too many requests" },
      ],
      retried: true,
    });
    /* The step log says the same, as data. */
    expect(info).toHaveBeenCalledWith(
      "web_search",
      "Nothing found with duckduckgo, google cse down: asked again on bing, brave, yahoo",
      {
        engines: ["bing", "brave", "yahoo"],
        unresponsive: [
          { engine: "duckduckgo", reason: "CAPTCHA" },
          { engine: "google cse", reason: "Suspended: too many requests" },
        ],
        results: 1,
        retried: true,
      },
    );
  });

  it("asks once when the first answer has results, and adds nothing to it", async () => {
    vi.stubEnv("RECIPE_SEARCH_ENGINES", "");
    const asked = stubFetch(() => FOUND);
    const { ctx, info } = withLog();
    const result = await webSearch({ query: "pulled pork recipe" }, ctx, {
      searchUrl: SEARXNG,
    });
    expect(asked).toHaveLength(1);
    expect(asked[0].searchParams.has("engines")).toBe(false);
    expect(result).toEqual({
      query: "pulled pork recipe",
      results: [
        {
          title: "Carolina Pulled Pork",
          url: "https://www.example.com/carolina-pulled-pork/",
          snippet: "Vinegar sauce.",
        },
      ],
    });
    expect(info).not.toHaveBeenCalled();
  });

  it("asks once when it found nothing but no engine was down", async () => {
    const asked = stubFetch(() => ({ results: [], unresponsive_engines: [] }));
    const result = await webSearch(
      { query: "zzzz" },
      { signal: new AbortController().signal },
      { searchUrl: SEARXNG, engines: [], fallbackEngines: ["bing"] },
    );
    expect(asked).toHaveLength(1);
    expect(result).toEqual({ query: "zzzz", results: [] });
  });

  it("sends RECIPE_SEARCH_ENGINES every time, and falls back on engines that were not down", async () => {
    vi.stubEnv("RECIPE_SEARCH_ENGINES", "DuckDuckGo, bing");
    vi.stubEnv("RECIPE_SEARCH_FALLBACK_ENGINES", "duckduckgo,brave");
    const asked = stubFetch((url) =>
      url.searchParams.get("engines") === "brave"
        ? FOUND
        : {
            results: [],
            unresponsive_engines: [
              ["duckduckgo", "CAPTCHA"],
              ["bing", "timeout"],
            ],
          },
    );
    const tool = webSearchTool({ searchUrl: SEARXNG });
    const result = (await tool!.run(
      { query: "pulled pork", site: "https://sallysbakingaddiction.com/" },
      { signal: new AbortController().signal },
    )) as Record<string, unknown>;
    expect(asked.map((url) => url.searchParams.get("engines"))).toEqual([
      "duckduckgo,bing",
      "brave",
    ]);
    expect(asked[1].searchParams.get("q")).toBe(
      "pulled pork site:sallysbakingaddiction.com",
    );
    expect(result).toMatchObject({
      engines: ["brave"],
      retried: true,
      unresponsive: [
        { engine: "duckduckgo", reason: "CAPTCHA" },
        { engine: "bing", reason: "timeout" },
      ],
    });
    expect((result.results as unknown[]).length).toBe(1);

    /* One that finds something is not asked again, and says its engines. */
    vi.stubEnv("RECIPE_SEARCH_ENGINES", "brave");
    const again = await webSearch(
      { query: "pulled pork" },
      { signal: new AbortController().signal },
      { searchUrl: SEARXNG },
    );
    expect(asked).toHaveLength(3);
    expect(asked[2].searchParams.get("engines")).toBe("brave");
    expect(again).toMatchObject({ engines: ["brave"] });
    expect(again).not.toHaveProperty("retried");
  });

  it("does not ask again with the fallback off, or when the fallback is what was asked", async () => {
    vi.stubEnv("RECIPE_SEARCH_ENGINES", "");
    vi.stubEnv("RECIPE_SEARCH_FALLBACK_ENGINES", "off");
    const asked = stubFetch(() => DOWN);
    const off = await webSearch(
      { query: "pulled pork recipe" },
      { signal: new AbortController().signal },
      { searchUrl: SEARXNG },
    );
    expect(asked).toHaveLength(1);
    expect(off).toEqual({
      query: "pulled pork recipe",
      results: [],
      unresponsive: [
        { engine: "duckduckgo", reason: "CAPTCHA" },
        { engine: "google cse", reason: "Suspended: too many requests" },
      ],
    });
    await webSearch(
      { query: "pulled pork recipe" },
      { signal: new AbortController().signal },
      {
        searchUrl: SEARXNG,
        engines: ["bing", "brave"],
        fallbackEngines: ["bing", "brave"],
      },
    );
    expect(asked).toHaveLength(2);
    /* Every fallback engine down: nothing left to ask. */
    await webSearch(
      { query: "pulled pork recipe" },
      { signal: new AbortController().signal },
      { searchUrl: SEARXNG, engines: [], fallbackEngines: ["duckduckgo"] },
    );
    expect(asked).toHaveLength(3);
  });

  it("keeps the first empty answer when the second ask fails, and says why", async () => {
    const asked = stubFetch((url) =>
      url.searchParams.get("engines")
        ? new Response("busy", { status: 502 })
        : DOWN,
    );
    const result = await webSearch(
      { query: "pulled pork recipe" },
      { signal: new AbortController().signal },
      { searchUrl: SEARXNG, engines: [], fallbackEngines: ["bing"] },
    );
    expect(asked).toHaveLength(2);
    expect(result).toEqual({
      query: "pulled pork recipe",
      results: [],
      unresponsive: [
        { engine: "duckduckgo", reason: "CAPTCHA" },
        { engine: "google cse", reason: "Suspended: too many requests" },
      ],
      retried: true,
      retryError: "The search service answered HTTP 502",
    });
  });

  it("reads engine lists and SearXNG's unresponsive engines", () => {
    expect(engineList(" Bing, google cse ,,bing ")).toEqual([
      "bing",
      "google cse",
    ]);
    expect(searchEngines(undefined)).toEqual([]);
    expect(searchEngines("brave")).toEqual(["brave"]);
    expect(fallbackEngines(undefined)).toEqual([
      ...WEB_SEARCH_FALLBACK_ENGINES,
    ]);
    expect(fallbackEngines("")).toEqual(["bing", "brave", "yahoo"]);
    expect(fallbackEngines("none")).toEqual([]);
    expect(fallbackEngines("mojeek")).toEqual(["mojeek"]);
    expect(
      unresponsiveEngines([
        ["duckduckgo", "CAPTCHA"],
        ["DuckDuckGo", "again"],
        { engine: "bing", reason: "timeout" },
        "qwant",
        [42],
        null,
      ]),
    ).toEqual([
      { engine: "duckduckgo", reason: "CAPTCHA" },
      { engine: "bing", reason: "timeout" },
      { engine: "qwant" },
    ]);
    expect(unresponsiveEngines(undefined)).toEqual([]);
  });

  it("asks a later results page with `pageno`, the fallback too (53g, Dg4)", async () => {
    vi.stubEnv("RECIPE_SEARCH_ENGINES", "");
    vi.stubEnv("RECIPE_SEARCH_FALLBACK_ENGINES", "");
    const asked = stubFetch((url) =>
      url.searchParams.get("engines") ? FOUND : DOWN,
    );
    const tool = webSearchTool({ searchUrl: SEARXNG });
    /* Never shown to a model: the local prompt's budget (44e). */
    expect(
      Object.keys(
        (tool!.inputSchema as { properties: Record<string, unknown> })
          .properties,
      ),
    ).toEqual(["query", "site"]);
    /* A plan's own call (51b) reads it. */
    const plan = { signal: new AbortController().signal, plan: true as const };
    const result = (await tool!.run(
      { query: "pulled pork recipe", page: 2 },
      plan,
    )) as Record<string, unknown>;
    expect(asked.map((url) => url.searchParams.get("pageno"))).toEqual([
      "2",
      "2",
    ]);
    expect(result).toMatchObject({ query: "pulled pork recipe", page: 2 });
    /* The first page sends none, and says none. */
    const first = stubFetch(() => FOUND);
    const plain = (await tool!.run(
      { query: "pulled pork recipe", page: 1 },
      plan,
    )) as Record<string, unknown>;
    expect(first[0].searchParams.has("pageno")).toBe(false);
    expect(plain).not.toHaveProperty("page");
    /* A page past the last is refused as input. */
    const refused = (await tool!.run(
      { query: "pulled pork recipe", page: 9 },
      plan,
    )) as { error?: { code: string } };
    expect(refused.error?.code).toBe("validation");
    /* 53g review: a model's call (no `plan`) that guesses `page` has it
     * dropped — page 1, no `pageno`, whatever it says. */
    for (const page of [3, 9]) {
      const model = stubFetch(() => FOUND);
      const guessed = (await tool!.run(
        { query: "pulled pork recipe", page },
        { signal: new AbortController().signal },
      )) as Record<string, unknown>;
      expect(model[0].searchParams.has("pageno")).toBe(false);
      expect(guessed).not.toHaveProperty("page");
      expect(guessed).toHaveProperty("results");
    }
  });
});

describe("an honest empty (53f, Df2)", () => {
  const down: OnlineOutcome = {
    kind: "online",
    subject: "pulled pork",
    count: 3,
    proposed: [],
    close: [],
    had: [],
    searchDown: true,
    unresponsive: [
      { engine: "duckduckgo", reason: "CAPTCHA" },
      { engine: "google cse", reason: "Suspended: too many requests" },
    ],
  };

  it("says web search returned nothing and which engines, never “0 of the 3”", () => {
    const text = onlineAnswer(
      down,
      [{ slug: "pulled-pork", name: "Pulled Pork" }],
      ["a web search failed (The search service answered HTTP 502)"],
      true,
    );
    expect(text).toContain(
      "Web search returned nothing for “pulled pork”, so I could not look for new recipes. That is not “you have them all”",
    );
    expect(text).toContain(
      "**Heads up:** Every web search returned nothing; the search service says these engines did not answer: duckduckgo (CAPTCHA), google cse (Suspended: too many requests). Ask again later.",
    );
    expect(text).toContain("A web search failed (");
    expect(text).not.toContain("I found no new");
    expect(text).not.toContain("0 of the 3");
    expect(text).toContain("You have: [Pulled Pork](/recipe/pulled-pork).");
  });

  it("says it without engines when none were named, and as before when search worked", () => {
    const { unresponsive: _, ...bare } = down;
    expect(onlineAnswer(bare, [], [], true)).toContain(
      "**Heads up:** Every web search returned nothing. Ask again later.",
    );
    const { searchDown: __, ...worked } = bare;
    const text = onlineAnswer(worked, [], [], true);
    expect(text).toContain("I found no new “pulled pork” recipes to import.");
    expect(text).toContain("I found 0 of the 3 you asked for");
    expect(engineWords([{ engine: "bing" }])).toBe("bing");
  });

  it("tells an engine that refused from one that was slow, and names them as they are written", () => {
    expect(engineShortWords([])).toBeUndefined();
    expect(
      engineShortWords([
        { engine: "duckduckgo", reason: "CAPTCHA" },
        { engine: "google cse", reason: "Suspended: too many requests" },
        { engine: "brave", reason: "access denied" },
      ]),
    ).toBe(
      "DuckDuckGo (CAPTCHA), Google (too many requests) and Brave (access denied) refused some of my searches, so there may be more to find.",
    );
    expect(engineShortWords([{ engine: "yahoo" }])).toBe(
      "Yahoo did not answer some of my searches, so there may be more to find.",
    );
  });

  it("names the sites that would not be read, once, and the rest by number", () => {
    expect(siteShortWords([])).toBeUndefined();
    const sites = ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"];
    expect(siteShortWords(sites.map((site) => ({ site })))).toBe(
      "a.com, b.com, c.com, d.com, e.com and 1 more would not let me read their recipes.",
    );
    const { searchDown: _, unresponsive: __, ...short } = down;
    const text = onlineAnswer(
      { ...short, refusedSites: [{ site: "a.com", status: 403 }] },
      [],
      [
        "a.com could not be read (a.com is dropped for now: refused twice (HTTP 403))",
        "b.com could not be read (Could not resolve b.com)",
      ],
      true,
    );
    expect(text).toContain("a.com would not let me read its recipes.");
    expect(text).not.toContain("dropped for now");
    expect(text).toContain("B.com could not be read");
  });
});

describe("the case runner's reason (53f, Df3)", () => {
  const facts = {
    calls: [],
    count: 3,
    sourceKey: (url: string) => url,
    existing: new Map<string, string>(),
    bank: [{ slug: "pulled-pork", name: "Pulled Pork" }],
    commits: 0,
  };
  const outcome = {
    kind: "online",
    searchDown: true,
    unresponsive: [{ engine: "duckduckgo", reason: "CAPTCHA" }],
  };

  it("fails a search-down run with that reason, not “0 imports proposed”", () => {
    const scored = checkNewImports({ ...facts, outcome });
    expect(scored.matched).toBe(false);
    expect(scored.notes).toEqual([
      "web search returned nothing (down: duckduckgo (CAPTCHA))",
    ]);
    /* Without the flag: as before. */
    expect(checkNewImports(facts).notes).toEqual([
      "0 imports proposed (wanted 3)",
    ]);
    expect(searchDownReason({ kind: "online", searchDown: true })).toBe(
      "web search returned nothing",
    );
    expect(searchDownReason({ kind: "online" })).toBeUndefined();
    expect(searchDownReason(undefined)).toBeUndefined();
  });

  it("counts the search-down misses apart in the score table", () => {
    const summary = summarizeRuns([
      {
        model: "qwen3.5:9b",
        ask: "e",
        matched: false,
        wallMs: 30_000,
        outcome,
      },
      { model: "qwen3.5:9b", ask: "e", matched: true, wallMs: 50_000 },
      { model: "qwen3.5:9b", ask: "f", matched: false, wallMs: 40_000 },
    ]);
    expect(summary.cells[0]).toMatchObject({ case: "e", searchDown: 1 });
    expect(summary.cells[1]).not.toHaveProperty("searchDown");
    expect(formatSummary(summary).split("\n")).toEqual([
      "case   qwen3.5:9b",
      "e      1/2 · 40 s · search down ×1",
      "f      0/1 · 40 s",
      "total  1/3",
    ]);
  });
});
