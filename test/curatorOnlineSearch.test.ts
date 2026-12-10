// @vitest-environment node
//
// 58g: the online plan on a degraded search engine. 58f's three real runs
// (2026-12-03, claude-sonnet-5) met a SearXNG whose DuckDuckGo was on a
// CAPTCHA and whose Brave was suspended, while Bing matched only the first
// word of a long query: "high-protein breakfast recipe at least 25g protein
// per serving make-ahead friendly" found Merriam-Webster's "high", a
// dispensary and a school, and the plan read them all. Pinned here: junk
// results dropped before any read (Dg1), a search of junk said as a search
// that failed (Dg2), short queries (Dg3), the dishes an ask names searched
// (Dg4), a roundup followed when the reads come up short (Dg5), and case x.
// A SearXNG stand-in and pages on 127.0.0.1 serve the shapes; a stand-in
// model answers — never a real one, never a real search.

import { mkdtemp, rm } from "fs-extra";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { sourceUrlKey } from "recipe-website-common/util/roundupPage";

import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  nutrientNumber,
  onlineAnswer,
  queryTerm,
  softWish,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  ONLINE_NAMED_DISHES_MAX,
  ONLINE_ROUNDUPS_MAX,
  foodWords,
  junkResult,
  junkUrl,
  namedDishes,
  roundupsToFollow,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineSearch";
import { notRecipeHost } from "../websites/recipe-website/editor/controller/agent/intents/text";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  applyReview,
  claudeRunsIn,
} from "../websites/recipe-website/editor/controller/agent/review";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  createRecipe,
  readAllRecipeRows,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import type {
  ChatJsonRequest,
  ChatJsonResult,
} from "../websites/recipe-website/editor/controller/llm/client";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";
import {
  callRecords,
  checkNewImports,
  parseCases,
  searchDownReason,
} from "../websites/recipe-website/editor/scripts/agentMeasure";

const MODEL_URL = "http://model.test:11434";

/* 58f's rows, as SearXNG answered them (titles, addresses, snippets). */
const MERRIAM = {
  title: "LEFTOVER Definition & Meaning - Merriam-Webster",
  url: "https://www.merriam-webster.com/dictionary/leftover",
  snippet:
    "The meaning of LEFTOVER is something that remains unused or unconsumed.",
};
const CAMBRIDGE = {
  title: "LEFTOVER | English meaning - Cambridge Dictionary",
  url: "https://dictionary.cambridge.org/dictionary/english/leftover",
  snippet: "LEFTOVER definition: 1. A leftover part of something is the part",
};
const IMDB = {
  title: "The Leftovers (TV Series 2014–2017) - IMDb",
  url: "https://www.imdb.com/title/tt2699128/",
  snippet: "Three years after the disappearance of 2% of the global human",
};
const WIKIPEDIA = {
  title: "Leftovers - Wikipedia",
  url: "https://en.wikipedia.org/wiki/Leftovers",
  snippet: "Leftovers are foods remaining unconsumed at the end of a meal",
};
const WRITING = {
  title: "Left Over or Leftover – What’s the Difference? - Writing Explained",
  url: "https://writingexplained.org/left-over-or-leftover-difference",
  snippet: "How do you spell leftover? Is leftover one word or two?",
};
/* No site on a list: junk by its words alone. */
const REVIEW = {
  title: "The Leftovers season 2 review",
  url: "https://tv.example.net/leftovers-season-2",
  snippet: "Justin Theroux returns as the police chief of a small town.",
};
const JUNK = [MERRIAM, CAMBRIDGE, IMDB, WIKIPEDIA, WRITING, REVIEW];

const DISPENSARY = {
  title: "Lakehurst Dispensary Near Me - High Profile Cannabis",
  url: "https://highprofilecannabis.com/nj/lakehurst/",
  snippet:
    "High Profile Lakehurst sits right on Route 70 in the heart of Ocean County.",
};
const SCHOOL = {
  title: "High School North | Toms River Regional School District",
  url: "https://www.trschools.com/hsnorth/",
  snippet: "Yesterday, High School East was the host site for the Tournament.",
};
const LYRICS = {
  title: "The Chainsmokers - High (Lyrics) - YouTube",
  url: "https://m.youtube.com/watch?v=_swP5sJvSR4",
  snippet: "You only say you love me when you're high",
};

const CHILI_ASK =
  "Find 3 recipes that use leftover chili as an ingredient, like chili mac, chili-stuffed baked potatoes or Frito pie";
const BREAKFAST_ASK =
  "Find 4 high-protein breakfast recipes I don't already have, at least 25 g protein a serving; make-ahead friendly is a plus";

/* ------------------------------------------------------------------ */
/* The readings in code                                                */
/* ------------------------------------------------------------------ */

describe("results that are plainly no recipe (Dg1)", () => {
  it("drops dictionaries, encyclopedias, films, shops and maps by their site or path", () => {
    for (const url of [
      MERRIAM.url,
      CAMBRIDGE.url,
      IMDB.url,
      WRITING.url,
      "https://www.thefreedictionary.com/high",
      "https://en.m.wiktionary.org/wiki/high",
      "https://www.dictionary.com/browse/leftover",
      "https://www.walmart.com/ip/chili/123",
      "https://www.target.com/p/chili/-/A-1",
      "https://maps.google.com/?q=chili",
      "https://www.yelp.example/products/chili-kit",
    ]) {
      expect(junkUrl(url), url).toBe(true);
    }
    for (const url of [
      "https://www.kitchentreaty.com/leftover-chili-recipes/",
      "https://www.food.com/recipe/leftover-chili-with-cornbread-topping-229514",
      "https://sallysbakingaddiction.com/egg-muffins-recipe/",
      "https://jenneatsgoood.substack.com/p/10-high-protein-breakfasts-to-make",
    ]) {
      expect(junkUrl(url), url).toBe(false);
    }
  });

  it("reads the ask's food words, never its kind words", () => {
    expect(foodWords("leftover chili")).toEqual(["chili"]);
    expect(foodWords("high-protein breakfast")).toEqual([
      "protein",
      "breakfast",
    ]);
    /* 62e (De4): a holiday is no food word. */
    expect(foodWords("Thanksgiving croquettes")).toEqual(["croquette"]);
    expect(foodWords("leftover chili", ["chili mac", "frito pie"])).toEqual([
      "chili",
      "mac",
      "frito",
      "pie",
    ]);
    /* Kind words alone: all of them, rather than none. */
    expect(foodWords("quick fresh")).toEqual(["quick", "fresh"]);
  });

  it("drops a row with no food word of the ask and no recipe word, and keeps the rest", () => {
    const breakfast = foodWords("high-protein breakfast");
    for (const row of [DISPENSARY, SCHOOL, LYRICS]) {
      expect(junkResult(row, breakfast), row.title).toBe("words");
    }
    expect(junkResult(MERRIAM, foodWords("leftover chili"))).toBe("site");
    expect(junkResult(REVIEW, foodWords("leftover chili"))).toBe("words");
    for (const row of [
      {
        title: "12 Weekday Breakfasts You Can Bake Ahead - Sally's Baking",
        url: "https://sallysbakingaddiction.com/weekday-breakfasts/",
      },
      {
        title: "Six Easy Meals to Make with Leftover Chili - Forks Over Knives",
        url: "https://www.forksoverknives.com/wellness/six-easy-meals/",
      },
      /* A dish's other name, kept by what its snippet cooks. */
      {
        title: "Croquetas de Jamón - The Noshery",
        url: "https://thenoshery.example/croquetas",
        snippet: "Ham, a thick béchamel and a crisp crumb.",
      },
    ]) {
      expect(
        junkResult(row, foodWords("high-protein breakfast leftover chili")),
        row.title,
      ).toBeUndefined();
    }
    /* With no food words at all, only the site is read. */
    expect(junkResult(SCHOOL, [])).toBeUndefined();
  });
});

describe("short queries (Dg3)", () => {
  it("keeps nutrient numbers and soft wishes out of a query", () => {
    expect(nutrientNumber("at least 25g protein per serving")).toBe(true);
    expect(nutrientNumber("at least 25 g protein a serving")).toBe(true);
    expect(nutrientNumber("under 500 calories")).toBe(true);
    expect(nutrientNumber("high protein")).toBe(false);
    expect(nutrientNumber("serves 4")).toBe(false);
    expect(softWish("make-ahead friendly", BREAKFAST_ASK)).toBe(true);
    expect(softWish("make-ahead friendly", "make-ahead friendly ones")).toBe(
      false,
    );
    expect(softWish("gluten-free, ideally")).toBe(true);
    const ask = "slow cooker pulled pork, gluten-free would be nice";
    expect(softWish("gluten-free", ask)).toBe(true);
    expect(softWish("slow cooker", ask)).toBe(false);
  });

  it("makes each constraint at most one short modifier, without the subject's words", () => {
    const term = (constraint: string, subject: string, ask = "") =>
      queryTerm(constraint, subject, ask);
    expect(
      term("at least 25g protein per serving", "high-protein breakfast"),
    ).toBeUndefined();
    expect(
      term("make-ahead friendly", "high-protein breakfast", BREAKFAST_ASK),
    ).toBeUndefined();
    expect(term("make-ahead friendly", "breakfast")).toBe("make-ahead");
    expect(
      term("uses leftover chili as an ingredient", "leftover chili"),
    ).toBeUndefined();
    expect(term("no dairy", "pulled pork")).toBeUndefined();
    /* 53e's searches are unchanged. */
    expect(term("uses bechamel or roux gravy", "Thanksgiving croquettes")).toBe(
      "bechamel roux gravy",
    );
    expect(term("includes potatoes", "Thanksgiving croquettes")).toBe(
      "potatoes",
    );
    expect(term("made in the oven", "pulled pork")).toBe("oven");
    expect(term("slow cooker", "pulled pork")).toBe("slow cooker");
    /* Four words or more is no modifier: the pick judges it. */
    expect(
      term("served with a tangy vinegar slaw on top", "pulled pork"),
    ).toBeUndefined();
  });
});

describe("the dishes an ask names (Dg4)", () => {
  it("reads the examples after like, such as and e.g., never a wish", () => {
    expect(namedDishes(CHILI_ASK, "leftover chili")).toEqual([
      "chili mac",
      "chili-stuffed baked potatoes",
      "frito pie",
    ]);
    expect(
      namedDishes(
        "sides such as mac and cheese, biscuits and gravy, and collard greens",
      ),
    ).toEqual(["mac and cheese", "biscuits and gravy", "collard greens"]);
    expect(
      namedDishes("snacks, e.g. energy bites or protein muffins."),
    ).toEqual(["energy bites", "protein muffins"]);
    for (const ask of [
      "I'd like ones that have you make the pizza dough",
      "I’d like ones with bacon",
      "2 more pulled pork recipes like those",
      "2 more like that",
      "3 pulled pork recipes I don't already have",
      BREAKFAST_ASK,
    ]) {
      expect(namedDishes(ask), ask).toEqual([]);
    }
    expect(
      namedDishes("soups like a, b, c, d, e or f").length,
    ).toBeLessThanOrEqual(ONLINE_NAMED_DISHES_MAX);
  });
});

describe("the roundups worth following (Dg5)", () => {
  it("follows a list of the subject's food, at most two", () => {
    const rows = [
      { title: "25 Best Thanksgiving Leftover Ideas to Enjoy for Days" },
      { title: "10 Leftover Chili Recipes - Kitchen Treaty" },
      { title: "25+ Leftover Chili Recipes - LeelaLicious" },
      { title: "What to Do With Leftover Chili: 22 Easy Meal Ideas" },
    ];
    expect(roundupsToFollow(rows, "leftover chili")).toEqual(rows.slice(1, 3));
    expect(roundupsToFollow(rows, "leftover chili")).toHaveLength(
      ONLINE_ROUNDUPS_MAX,
    );
    expect(
      roundupsToFollow(
        [{ title: "31 High-Protein Breakfasts to Kick-Start Your Mornings" }],
        "high-protein breakfast",
      ),
    ).toHaveLength(1);
  });
});

describe("the answer when search answered junk (Dg2)", () => {
  const base: OnlineOutcome = {
    kind: "online",
    subject: "leftover chili",
    count: 3,
    proposed: [],
    close: [],
    had: [],
  };

  it("says the search failed, in 53f's words, never none new", () => {
    const text = onlineAnswer(
      {
        ...base,
        searchJunk: true,
        junk: 7,
        unresponsive: [{ engine: "duckduckgo", reason: "CAPTCHA" }],
      },
      [],
      [],
      true,
    );
    expect(text).toContain(
      "Web search returned no recipe pages for “leftover chili” (7 of its results were dictionaries, shops and other pages that are not recipes), so I could not look for new recipes. That is not “you have them all”",
    );
    expect(text).toContain(
      "Most web search results were not recipe pages (I left out 7 unread), so the search engines may be struggling; the search service says these engines did not answer: duckduckgo (CAPTCHA). Ask again later.",
    );
    expect(text).not.toContain("I found no new");
    expect(text).not.toContain("0 of the 3");
  });

  it("says how many it found beside the failed search when it found some", () => {
    const text = onlineAnswer(
      {
        ...base,
        searchJunk: true,
        junk: 5,
        proposed: [{ url: "https://a.example/chili-mac", name: "Chili Mac" }],
      },
      [],
      [],
      true,
    );
    expect(text).toContain("I found 1 of the 3 you asked for");
    expect(text).toContain("Most web search results were not recipe pages");
  });

  it("gives the runner its reason", () => {
    expect(
      searchDownReason({ kind: "online", searchJunk: true, junk: 6 }),
    ).toBe("web search returned no recipe pages (6 results were not recipes)");
    expect(
      searchDownReason({
        kind: "online",
        searchJunk: true,
        unresponsive: [{ engine: "brave", reason: "too many requests" }],
      }),
    ).toBe(
      "web search returned no recipe pages (down: brave (too many requests))",
    );
    expect(searchDownReason({ kind: "online", searchDown: true })).toBe(
      "web search returned nothing",
    );
  });
});

/* ------------------------------------------------------------------ */
/* The plan, end to end                                                */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;
const servers: Server[] = [];

/** A JSON-LD recipe page with its own ingredients. */
function recipePage(name: string, ingredients: string[]): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    description: `${name}, done well.`,
    recipeYield: "4 servings",
    totalTime: "PT40M",
    recipeIngredient: ingredients,
    recipeInstructions: [
      { "@type": "HowToStep", text: "Warm the chili." },
      { "@type": "HowToStep", text: "Build the dish and bake it." },
    ],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** A roundup page: a schema.org ItemList of `items`. */
function roundupPage(
  title: string,
  items: { url: string; name: string }[],
): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: title,
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: item.url,
      name: item.name,
    })),
  };
  return `<!doctype html><html><head><title>${title}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><article><h1>${title}</h1></article></body></html>`;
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

/**
 * A SearXNG stand-in: each query's rows by its exact words (a later results
 * page as `<q>#<n>`), with the engines 58f's runs found down; the queries.
 */
async function searchOf(
  byQuery: Record<string, { title: string; url: string; snippet?: string }[]>,
) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const q = url.searchParams.get("q") ?? "";
    const pageNo = Number(url.searchParams.get("pageno") ?? "1");
    const key = pageNo > 1 ? `${q}#${pageNo}` : q;
    asked.push(key);
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        results: (byQuery[key] ?? []).map(({ snippet, ...row }) => ({
          ...row,
          content: snippet ?? "",
        })),
        unresponsive_engines: [
          ["duckduckgo", "CAPTCHA"],
          ["brave", "Suspended: too many requests"],
        ],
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

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "online-search-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "online-search-content-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  vi.stubEnv("RECIPE_SEARCH_ENGINES", "");
  /* The engines the stand-in names as down would otherwise be asked again
   * on the fallback ones for a query that found nothing (53f, Df1). */
  vi.stubEnv("RECIPE_SEARCH_FALLBACK_ENGINES", "off");
  vi.stubEnv("RECIPE_SEARCH_GAP_MS", "0");
  vi.stubEnv("RECIPE_POLITE_GAP_MS", "0");
  setFetchGuardTesting({ allowHosts: ["127.0.0.1"] });
  /* A corpus with indexes: an empty content directory has none (F30). */
  await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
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
});

/** The stand-in's answers by schema name; every request it saw. */
function standInChat(answers: Record<string, unknown>) {
  const calls: ChatJsonRequest[] = [];
  const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    calls.push(request);
    if (!(request.schemaName! in answers)) {
      throw new Error(`no stand-in answer for ${request.schemaName}`);
    }
    return {
      data: answers[request.schemaName!],
      model: "qwen3.5:9b",
      durationMs: 2,
      promptTokens: 50,
      outputTokens: 10,
    };
  };
  return { chat, calls };
}

async function run(
  prompt: string,
  chat: ReturnType<typeof standInChat>["chat"],
  /** 58h: more of the spec (`model: "claude"`). */
  extra: Partial<AgentJobSpec> = {},
): Promise<{ result: AgentJobResult; records: TranscriptRecord[] }> {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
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
        standIn: { preferredSites: [], chat },
        /* 63g: this file pins the plan on SearXNG; a Claude run's own
         * search is `curatorClaudeSearch.test.ts`'s. */
        claudeSearch: false,
      }),
    { dir, mirror: null },
  );
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  return {
    result: outcome.result as AgentJobResult,
    records: transcriptRecords(text),
  };
}

/** The URLs a run passed to `tool`, in order. */
const urlsOf = (records: TranscriptRecord[], tool: string) =>
  historyOf(records).flatMap((message) =>
    message.role === "assistant"
      ? message.toolCalls
          .filter((call) => call.name === tool)
          .map((call) => (call.input as { url: string }).url)
      : [],
  );
const heldUrls = (records: TranscriptRecord[]) =>
  heldCalls(records).map((call) => (call.input as { url: string }).url);
const said = (records: TranscriptRecord[]) =>
  historyOf(records)
    .flatMap((message) => (message.role === "assistant" ? [message.text] : []))
    .join("\n");

const caseX = () => {
  const found = parseCases(
    JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          "../websites/recipe-website/editor/scripts/curator-cases.json",
        ),
        "utf8",
      ),
    ),
  ).find((entry) => entry.id === "x");
  if (found?.kind !== "new-imports") throw new Error("no case x");
  return found;
};

/** Case x's scorer, as the runner calls it, on the run's records. */
async function scoreX(records: TranscriptRecord[], outcome: unknown) {
  const x = caseX();
  return checkNewImports({
    calls: callRecords(historyOf(records)),
    count: x.count,
    sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
    existing: new Map(),
    bank: (await readAllRecipeRows(ctx)).map(({ slug, name }) => ({
      slug,
      name,
    })),
    commits: 0,
    outcome,
    ...(x.minCount !== undefined ? { minCount: x.minCount } : {}),
    ...(x.distinct ? { distinct: true } : {}),
    ...(x.mustUse ? { mustUse: x.mustUse } : {}),
  });
}

/* 58f's read of the chili ask (its queries show it). */
const CHILI_READ = {
  subject: "leftover chili",
  count: 3,
  constraints: ["uses leftover chili as an ingredient"],
};

describe("case x: junk dropped, named dishes searched, a roundup followed (58g)", () => {
  it("drops the junk unread, follows the roundup, and holds three that use chili", async () => {
    const mac = await page(
      "chili-mac",
      recipePage("Chili Mac", [
        "8 oz elbow macaroni",
        "3 cups leftover chili",
        "1 cup shredded cheddar",
      ]),
    );
    const fries = await page(
      "chili-cheese-fries",
      recipePage("Chili Cheese Fries", [
        "1 lb frozen fries",
        "2 cups leftover chili",
        "1 cup cheddar",
      ]),
    );
    const frito = await page(
      "frito-pie",
      recipePage("Frito Pie", [
        "1 bag Fritos",
        "3 cups leftover chili",
        "1/2 onion, chopped",
      ]),
    );
    const dogs = await page(
      "chili-dogs",
      recipePage("Chili Dogs", ["8 hot dogs", "2 cups chili", "8 buns"]),
    );
    const list = await page(
      "leftover-chili-recipes",
      roundupPage("10 Leftover Chili Recipes", [
        { url: fries, name: "Chili Cheese Fries" },
        { url: frito, name: "Frito Pie" },
        { url: dogs, name: "Chili Dogs" },
        /* Already in the list's own search row: never read twice. */
        { url: mac, name: "Chili Mac" },
      ]),
    );
    const asked = await searchOf({
      /* The subject's query: junk only, as on 2026-12-03. */
      "leftover chili recipe": JUNK,
      /* A named dish's: one page and the roundup. */
      "chili mac recipe": [
        {
          title: "Chili Mac - Weeknight Kitchen",
          url: mac,
          snippet: "Macaroni in leftover chili.",
        },
        {
          title: "10 Leftover Chili Recipes - Kitchen Treaty",
          url: list,
          snippet: "Ten ways to use up a pot of chili.",
        },
      ],
    });
    const { chat, calls } = standInChat({
      intent_online_ask: CHILI_READ,
      intent_online_pick: {
        picks: [
          { n: 1, why: "macaroni in the chili", meets: ["A"] },
          { n: 2, why: "fries under chili", meets: ["A"] },
          { n: 3, why: "Fritos and chili", meets: ["A"] },
        ],
      },
    });
    const { result, records } = await run(CHILI_ASK, chat);
    expect(result.stopReason).toBe("done");

    /* Dg3/Dg4: the subject's query is short, each named dish has its own. */
    expect(asked.slice(0, 5)).toEqual([
      "leftover chili recipe",
      "chili mac recipe",
      "chili-stuffed baked potatoes recipe",
      "frito pie recipe",
      "best leftover chili recipe",
    ]);
    for (const query of asked) {
      expect(query).not.toMatch(/ingredient|uses/);
    }

    /* Dg1: no junk read, and said. */
    const read = urlsOf(records, "page_inspect");
    for (const row of JUNK) expect(read).not.toContain(row.url);
    expect(said(records)).toContain(
      "Left out 6 search results that are not a recipe page, unread: merriam-webster.com, dictionary.cambridge.org, imdb.com, en.wikipedia.org, …",
    );

    /* Dg5: the reads gave 1 of 3, so the roundup was followed, its links
     * read until three fit; the page already read never twice. */
    expect(urlsOf(records, "page_inspect_list")).toEqual([list]);
    expect(said(records)).toContain(
      "The pages gave 1 of 3: reading the list “10 Leftover Chili Recipes” on",
    );
    expect(read).toEqual([mac, fries, frito]);
    expect(read).not.toContain(list);

    /* The judge saw them all, with the ask's constraint. */
    expect(calls.map((call) => call.schemaName)).toEqual([
      "intent_online_ask",
      "intent_online_pick",
    ]);
    expect(calls[1].user).toContain("A. uses leftover chili as an ingredient");
    expect(heldUrls(records)).toEqual([mac, fries, frito]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.junk).toBe(6);
    expect(outcome.searchJunk).toBeUndefined();
    expect(outcome.searchDown).toBeUndefined();
    expect(result.text).toContain(
      "3 new “leftover chili” recipes, held for your OK:",
    );
    expect(await scoreX(records, result.outcome)).toEqual({
      matched: true,
      notes: [],
    });
  });

  it("says the search failed when every search answers junk, and reads nothing", async () => {
    const asked = await searchOf({
      "leftover chili recipe": JUNK,
      "chili mac recipe": [MERRIAM, IMDB],
      "best leftover chili recipe": [WIKIPEDIA, REVIEW],
    });
    const { chat } = standInChat({ intent_online_ask: CHILI_READ });
    const { result, records } = await run(CHILI_ASK, chat);
    expect(result.stopReason).toBe("done");
    expect(asked).toContain("chili mac recipe");
    expect(urlsOf(records, "page_inspect")).toEqual([]);
    expect(urlsOf(records, "page_inspect_list")).toEqual([]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.searchJunk).toBe(true);
    expect(outcome.searchDown).toBeUndefined();
    expect(outcome.junk).toBe(6);
    expect(outcome.unresponsive).toEqual([
      { engine: "duckduckgo", reason: "CAPTCHA" },
      { engine: "brave", reason: "Suspended: too many requests" },
    ]);
    expect(result.text).toContain(
      "Web search returned no recipe pages for “leftover chili”",
    );
    expect(result.text).toContain("That is not “you have them all”");
    expect(result.text).toContain(
      "the search service says these engines did not answer: duckduckgo (CAPTCHA), brave (Suspended: too many requests)",
    );
    expect(result.text).not.toContain("I found no new");
    expect(result.text).not.toContain("0 of the 3");
    /* Case x's runner gives the search as its reason. */
    expect((await scoreX(records, result.outcome)).notes).toEqual([
      "web search returned no recipe pages (6 results were not recipes) (down: duckduckgo (CAPTCHA), brave (Suspended: too many requests))",
    ]);
  });
});

describe("58f's breakfast run: short queries, the junk unread (Dg1, Dg3)", () => {
  it("searches the subject alone, never reads the dictionary, and judges the protein", async () => {
    const shapes: { key: string; title: string; lines: string[] }[] = [
      {
        key: "egg-bites",
        title: "Sous Vide Egg Bites",
        lines: ["6 eggs", "1 cup cottage cheese"],
      },
      {
        key: "burritos",
        title: "Freezer Breakfast Burritos",
        lines: ["8 eggs", "1 lb sausage"],
      },
      {
        key: "oats",
        title: "Protein Overnight Oats",
        lines: ["1 cup oats", "1 scoop protein powder"],
      },
      {
        key: "muffins",
        title: "Egg Muffins",
        lines: ["10 eggs", "1 cup spinach"],
      },
    ];
    const pages = await Promise.all(
      shapes.map(({ key, title, lines }) =>
        page(key, recipePage(title, lines)),
      ),
    );
    const titles = shapes.map(({ title }) => title);
    const asked = await searchOf({
      "high-protein breakfast recipe": [
        {
          title: "HIGH Definition & Meaning - Merriam-Webster",
          url: "https://www.merriam-webster.com/dictionary/high",
          snippet: "The meaning of HIGH is rising or extending upward",
        },
        DISPENSARY,
        SCHOOL,
        LYRICS,
        ...pages.map((url, index) => ({
          title: titles[index],
          url,
          snippet: "A make-ahead breakfast with plenty of protein.",
        })),
      ],
    });
    const { chat, calls } = standInChat({
      /* Claude's read of the ask in run 01M8XFVPZ8GQ6CSDYT382VB16B. */
      intent_online_ask: {
        subject: "high-protein breakfast",
        count: 4,
        constraints: [
          "at least 25g protein per serving",
          "make-ahead friendly",
        ],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "egg bites", meets: ["A", "B"] },
          { n: 2, why: "burritos", meets: ["A", "B"] },
          { n: 3, why: "oats", meets: ["B"] },
          { n: 4, why: "muffins", meets: ["B"] },
        ],
      },
    });
    const { result, records } = await run(BREAKFAST_ASK, chat);
    expect(result.stopReason).toBe("done");
    /* Dg3: the subject and "recipe" alone; no number, no soft wish. */
    expect(asked[0]).toBe("high-protein breakfast recipe");
    for (const query of asked) {
      expect(query).not.toMatch(/25|serving|make-ahead|friendly|least/);
    }
    /* Dg1: the four pages read, none of the junk. */
    expect(urlsOf(records, "page_inspect")).toEqual(pages);
    expect(said(records)).toContain(
      "Left out 4 search results that are not a recipe page, unread: merriam-webster.com, highprofilecannabis.com, trschools.com, m.youtube.com.",
    );
    /* …and the wishes still go to the judge. */
    expect(calls[1].user).toContain("A. at least 25g protein per serving");
    expect(calls[1].user).toContain("B. make-ahead friendly");
    /* 58h (Dh1): the protein floor is a must, so the two picks the judge
     * says miss it are left out (58h's breakfast run held a 12 g pick);
     * "make-ahead friendly" stays nice. */
    expect(heldUrls(records)).toEqual(pages.slice(0, 2));
    const outcome = result.outcome as OnlineOutcome;
    expect(
      outcome.wishes?.map((wish) => [wish.text, wish.kind, wish.by]),
    ).toEqual([
      ["at least 25g protein per serving", "must", "ask"],
      ["make-ahead friendly", "nice", "ask"],
    ]);
    expect(outcome.unfit?.map((item) => item.url)).toEqual(pages.slice(2));
    expect(result.text).toContain("**Left out: misses what you asked for**");
    expect(result.text).toContain(
      "Only 2 of the pages I read meet what you asked for (“at least 25g protein per serving”); I left out 2 that don't.",
    );
    expect(outcome.junk).toBe(4);
    expect(outcome.searchJunk).toBeUndefined();
  });
});

/** A JSON-LD recipe page that states its own nutrition (58c's label). */
function labelPage(
  name: string,
  ingredients: string[],
  nutrition: Record<string, string>,
): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    description: `${name}, a make-ahead breakfast.`,
    recipeYield: "4 servings",
    totalTime: "PT30M",
    recipeIngredient: ingredients,
    recipeInstructions: [{ "@type": "HowToStep", text: "Bake and serve." }],
    nutrition: { "@type": "NutritionInformation", ...nutrition },
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

describe("58h (Dh1): a nutrient floor in a first search is a must", () => {
  it("reads the page's own label over the judge's word, and leaves out a pick under the floor", async () => {
    /* 58h's breakfast run: Cottage Cheese Breakfast Rounds at 12 g. */
    const rounds = await page(
      "rounds",
      labelPage(
        "Cottage Cheese Breakfast Rounds",
        ["1 cup cottage cheese", "2 eggs"],
        { calories: "180 kcal", proteinContent: "12 g" },
      ),
    );
    const bites = await page(
      "bites",
      labelPage("Egg White Bites", ["12 egg whites", "1 cup cottage cheese"], {
        calories: "220 kcal",
        proteinContent: "30 g",
      }),
    );
    const burritos = await page(
      "burritos",
      labelPage("Turkey Breakfast Burritos", ["8 eggs", "1 lb turkey"], {
        calories: "410 kcal",
        proteinContent: "28 g",
      }),
    );
    await searchOf({
      "high-protein breakfast recipe": [rounds, bites, burritos].map(
        (url, index) => ({
          title: [
            "Cottage Cheese Breakfast Rounds",
            "Egg White Bites",
            "Turkey Breakfast Burritos",
          ][index],
          url,
          snippet: "A high-protein breakfast with eggs.",
        }),
      ),
    });
    const { chat, calls } = standInChat({
      intent_online_ask: {
        subject: "high-protein breakfast",
        count: 2,
        constraints: ["at least 25 g protein a serving"],
      },
      /* The judge is wrong both ways: the rounds "meet" it, the burritos
       * don't — each page's label says otherwise. */
      intent_online_pick: {
        picks: [
          { n: 1, why: "cottage cheese rounds", meets: ["A"] },
          { n: 3, why: "turkey burritos", meets: [] },
        ],
      },
    });
    const { result, records } = await run(
      "Find 2 high-protein breakfast recipes I don't already have, at least 25 g protein a serving",
      chat,
    );
    expect(result.stopReason).toBe("done");
    /* The judge sees each page's label for the nutrient asked about. */
    const pick = calls.find((call) => call.schemaName === "intent_online_pick");
    expect(pick?.user).toContain("A. at least 25 g protein a serving");
    expect(pick?.user).toContain("the page's label: 12 g protein a serving");
    expect(pick?.user).toContain("the page's label: 30 g protein a serving");
    /* The label decides: the burritos (28 g) and the bites (30 g) held,
     * the rounds (12 g) left out. */
    expect(heldUrls(records)).toEqual([burritos, bites]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.wishes).toEqual([
      expect.objectContaining({
        text: "at least 25 g protein a serving",
        kind: "must",
        about: "nutrient",
      }),
    ]);
    expect(outcome.unfit).toEqual([
      {
        url: rounds,
        name: "Cottage Cheese Breakfast Rounds",
        misses: ["at least 25 g protein a serving"],
        judged: true,
        stated: { "at least 25 g protein a serving": "12 g protein" },
      },
    ]);
    expect(result.text).toContain(
      "misses “at least 25 g protein a serving” (12 g protein a serving)",
    );
    expect(said(records)).toMatch(
      /Leaving out “Cottage Cheese Breakfast Rounds” from \S+: it misses “at least 25 g protein a serving” \(12 g protein a serving\), which you asked for\./,
    );
  });

  it("holds none rather than a pick under the floor, and says so", async () => {
    const rounds = await page(
      "rounds",
      labelPage(
        "Cottage Cheese Breakfast Rounds",
        ["1 cup cottage cheese", "2 eggs"],
        { calories: "180 kcal", proteinContent: "12 g" },
      ),
    );
    await searchOf({
      "high-protein breakfast recipe": [
        {
          title: "Cottage Cheese Breakfast Rounds",
          url: rounds,
          snippet: "A high-protein breakfast with eggs.",
        },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "high-protein breakfast",
        count: 1,
        constraints: ["at least 25 g protein a serving"],
      },
      intent_online_pick: {
        picks: [{ n: 1, why: "cottage cheese rounds", meets: ["A"] }],
      },
    });
    const { result, records } = await run(
      "Find a high-protein breakfast recipe I don't already have, at least 25 g protein a serving",
      chat,
    );
    expect(heldUrls(records)).toEqual([]);
    expect(result.text).toContain(
      "The one page I read doesn't meet what you asked for (“at least 25 g protein a serving”), so I held nothing rather than a recipe that misses it.",
    );
  });
});

describe("58g review: the readings' edges", () => {
  it("keeps real recipe rows the words check once dropped", () => {
    const keep = (
      row: { title: string; url: string; snippet?: string },
      subject: string,
    ) => expect(junkResult(row, foodWords(subject)), row.title).toBeUndefined();
    keep(
      {
        title: "Croquetas de Jamón",
        url: "https://a.example/croquetas",
        snippet: "creamy bechamel",
      },
      "croquettes",
    );
    keep(
      { title: "Steamed Buns", url: "https://a.example/steamed-buns" },
      "bao",
    );
    keep(
      {
        title: "Holiday Nog",
        url: "https://a.example/holiday",
        snippet: "rum, nutmeg",
      },
      "eggnog",
    );
    keep(
      { title: "Negroni", url: "https://a.example/negroni", snippet: "gin" },
      "boulevardier",
    );
    keep({ title: "Receta de flan", url: "https://a.example/flan" }, "custard");
    /* A title in another script: only its site is read. */
    keep({ title: "김치찌개", url: "https://a.example/kimchi" }, "kimchi stew");
    expect(
      junkResult(
        {
          title: "김치찌개",
          url: "https://www.merriam-webster.com/dictionary/x",
        },
        foodWords("kimchi stew"),
      ),
    ).toBe("site");
    /* Still junk. */
    expect(junkResult(SCHOOL, foodWords("croquettes"))).toBe("words");
  });

  it("reads a like as a list only where it is one", () => {
    for (const ask of [
      "it tastes like home",
      "dishes that smell like fall",
      "people who like spicy food",
      "nothing like a pie",
      "my kids like pasta",
    ]) {
      expect(namedDishes(ask), ask).toEqual([]);
    }
    /* A skipped "like" does not swallow what follows. */
    expect(namedDishes("dinners we'd like, e.g. tacos, enchiladas")).toEqual([
      "tacos",
      "enchiladas",
    ]);
    expect(namedDishes("I'd really like, like hummus")).toEqual(["hummus"]);
    /* A nested marker starts its own list. */
    expect(
      namedDishes("drinks like a Negroni, such as a Boulevardier"),
    ).toEqual(["negroni", "boulevardier"]);
    /* A dash ends the sentence. */
    expect(
      namedDishes(
        "3 recipes that use leftover chili, like chili mac or Frito pie \u2014 then: 2 more without cheese",
        "leftover chili",
      ),
    ).toEqual(["chili mac", "frito pie"]);
  });

  it("reads a nutrient number only with a nutrient", () => {
    expect(nutrientNumber("2 g of saffron")).toBe(false);
    expect(nutrientNumber("300 mg of vanilla")).toBe(false);
    expect(nutrientNumber("at least 25 g protein")).toBe(true);
    expect(nutrientNumber("under 10 g sugar")).toBe(true);
    expect(nutrientNumber("under 500 kcal")).toBe(true);
  });

  it("skips x.com and its subdomains only", () => {
    expect(notRecipeHost("https://x.com/a")).toBe(true);
    expect(notRecipeHost("https://mobile.x.com/a")).toBe(true);
    expect(notRecipeHost("https://www.netflix.com/a")).toBe(false);
    expect(notRecipeHost("https://box.com/recipes")).toBe(false);
    expect(notRecipeHost("https://foodbox.com/recipes")).toBe(false);
  });

  it("says few recipe pages when some were found, none when none", () => {
    const base: OnlineOutcome = {
      kind: "online",
      subject: "leftover chili",
      count: 3,
      proposed: [],
      close: [],
      had: [],
      searchJunk: true,
      junk: 7,
    };
    const some = onlineAnswer({ ...base, recipePages: 1 }, [], [], true);
    expect(some).toContain("Web search returned few recipe pages");
    expect(some).toContain("too few recipe pages were found");
    expect(some).not.toContain("no recipe page was found");
    expect(onlineAnswer(base, [], [], true)).toContain(
      "no recipe page was found",
    );
  });

  it("caps a followed roundup's already-yours, and says how many more", async () => {
    const links: { url: string; name: string }[] = [];
    for (let n = 1; n <= 12; n += 1) {
      const url = `http://127.0.0.1:9/chili-${n}`;
      links.push({ url, name: `Chili Number ${n}` });
      await createRecipe(ctx, {
        name: `Chili Number ${n}`,
        date: 2_000 + n,
        source: { url },
      });
    }
    const list = await page(
      "leftover-chili-recipes",
      roundupPage("10 Leftover Chili Recipes", links),
    );
    await searchOf({
      "leftover chili recipe": [
        {
          title: "10 Leftover Chili Recipes - Kitchen Treaty",
          url: list,
          snippet: "Ten ways to use up a pot of chili.",
        },
      ],
    });
    const { chat } = standInChat({ intent_online_ask: CHILI_READ });
    const { result, records } = await run(CHILI_ASK, chat);
    expect(result.stopReason).toBe("done");
    expect(urlsOf(records, "page_inspect_list")).toEqual([list]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.had).toHaveLength(8);
    expect(said(records)).toContain(
      "…and 4 more on that list you already have.",
    );
  });
});

describe("58h (Dh2): a Claude run's imports never load a local model", () => {
  /* 58h's snacks run: a held pick's import asked the workstation's qwen3:8b,
   * though the run was on Claude. Here the editor's own model is the local
   * one (MODEL_URL) and Claude is beside it, as on the workstation. */
  const CLAUDE_MESSAGES = "https://api.anthropic.com/v1/messages";
  const LINES = ["1 cup peanut butter", "2 scoops vanilla protein powder"];
  const STEPS = ["Stir everything together.", "Chill until firm."];

  /**
   * `fetch` as it was, but the Claude API answers one recipe and the local
   * model refuses: what each was asked, and the Claude model named.
   */
  function stubModels() {
    const real = globalThis.fetch;
    const asked = { claude: [] as string[], local: 0 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === "string" || input instanceof URL
            ? String(input)
            : input.url;
        if (url === CLAUDE_MESSAGES) {
          const body = JSON.parse(String(init?.body)) as { model: string };
          asked.claude.push(body.model);
          return Response.json({
            id: "msg_test",
            type: "message",
            role: "assistant",
            model: body.model,
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  found: true,
                  name: "Peanut Butter Protein Cups",
                  ingredients: LINES,
                  instructions: STEPS,
                }),
              },
            ],
            stop_reason: "end_turn",
            usage: { input_tokens: 100, output_tokens: 50 },
          });
        }
        if (url.startsWith(MODEL_URL)) {
          asked.local += 1;
          return new Response("no local model in a Claude run", {
            status: 500,
          });
        }
        return real(input, init);
      }),
    );
    return asked;
  }

  /** A Recipe node with a name and no body: `auto` asks a model to read it. */
  function bodilessPage(name: string): string {
    const node = {
      "@context": "https://schema.org",
      "@type": "Recipe",
      name,
      description: `${name}, a high-protein snack.`,
    };
    return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1><h2>Ingredients</h2><ul>${LINES.map((line) => `<li>${line}</li>`).join("")}</ul><h2>Instructions</h2><ol>${STEPS.map((step) => `<li>${step}</li>`).join("")}</ol></body></html>`;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads a held pick with the run's Claude, then saves it with Claude too", async () => {
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-ant-test-58h");
    vi.stubEnv("RECIPE_LLM_CLAUDE_MODEL", "");
    const cups = await page(
      "protein-cups",
      bodilessPage("Peanut Butter Protein Cups"),
    );
    await searchOf({
      "protein snack recipe": [
        {
          title: "Peanut Butter Protein Cups",
          url: cups,
          snippet: "A no-bake protein snack.",
        },
      ],
    });
    const asked = stubModels();
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "protein snack",
        count: 1,
        constraints: [],
      },
      intent_online_pick: { picks: [{ n: 1, why: "peanut butter cups" }] },
    });
    const { result, records } = await run(
      "Find a protein snack recipe I don't already have",
      chat,
      { model: "claude" },
    );
    expect(result.stopReason).toBe("done");
    /* The run was on Claude, and said so in its start record. */
    expect(claudeRunsIn(records)).toEqual(new Set([records[0].job]));
    /* The held dry run read the page with Claude, never the local model. */
    expect(heldUrls(records)).toEqual([cups]);
    expect(asked.local).toBe(0);
    expect(asked.claude.length).toBeGreaterThan(0);
    expect(new Set(asked.claude)).toEqual(new Set(["claude-sonnet-5"]));

    /* Save: the person's approval runs the import as the run would. */
    const [held] = heldCalls(records);
    const after = await applyReview(
      records[0].job,
      [{ call: held.id, apply: true }],
      { ctx, dir, testing: { allowHosts: ["127.0.0.1"] } },
    );
    expect(after.calls.map((call) => call.state)).toEqual(["applied"]);
    /* Its reading is Claude's — read again, or the dry run's kept one (38c,
     * keyed by the model: a local key would have missed it and asked
     * MODEL_URL) — and the local model is still never asked. */
    expect(asked.local).toBe(0);
    expect(new Set(asked.claude)).toEqual(new Set(["claude-sonnet-5"]));
  });

  it("knows a local run's records from a Claude run's", () => {
    const start = (job: string, api: "anthropic" | "ollama") =>
      ({
        t: "2026-12-03T10:00:00.000Z",
        type: "start",
        job,
        model: api === "anthropic" ? "claude-sonnet-5" : "qwen3.5:9b",
        api,
        tools: [],
      }) as TranscriptRecord;
    expect(
      claudeRunsIn([start("01A", "ollama"), start("01B", "anthropic")]),
    ).toEqual(new Set(["01B"]));
  });
});
