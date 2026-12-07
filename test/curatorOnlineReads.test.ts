// @vitest-environment node
//
// 62e: the online search's reads, musts and occasion words, from the
// 2026-12-06 qwen3.5:9b rerun of cases e and k (SearXNG with Brave
// suspended and DuckDuckGo on a CAPTCHA, 8 results a search):
//
// - case e (job 01M96XZFXNDZ1AMFCAM4ZG1X2K) spent four of its six reads on
//   pages whose read name was close to Roger's own pulled pork — their
//   search titles hid the dish ("Ree's Pulled Pork Recipe", "Best Pulled
//   Pork {Oven or Slow Cooker}", "This Pulled Pork Recipe is Outstanding")
//   — and one on a page with no recipe: such a read gives its place back
//   (De1, bounded) and a title's dressing goes before the close check
//   (`bareTitleDish`, De2);
// - case k (01M96Y6YEHZEB0WWCM0B0G7EDM) held a turkey croquette with no
//   potato as meeting "potatoes" ("serve with mashed potatoes"): a must's
//   ingredient is read from every page's lines (De3);
// - case k (01M96Y81GXFMNRT5KF5WVW0CHA) read history, calendar and news
//   pages about Thanksgiving: a holiday is no food word, a page about the
//   day is junk, and the subject is searched dish first too (De4).
//
// The 62e review's findings, each with its tests below: the preferred-site
// filter keeps the occasion (De4-1), the dish-first query is a second
// wording (De4-1), a title's version words stay (De2-1), a must's other
// names and compounds (De3-1), each read given back is said, and a title
// about the day that names a meal's part is judged with its snippet.
//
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
  ONLINE_INSPECT_MAX,
  ONLINE_PICK_MEETS_SYSTEM,
  ONLINE_UNUSABLE_FREE,
  checkedConstraints,
  constraintIngredients,
  fitsAsked,
  ingredientVerdict,
  pageUses,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  foodWords,
  junkResult,
  occasionWords,
  searchSubject,
  subjectQueries,
  withoutOccasion,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineSearch";
import {
  bareTitleDish,
  closeTo,
  titleDish,
} from "../websites/recipe-website/editor/controller/agent/intents/text";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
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
} from "../websites/recipe-website/editor/scripts/agentMeasure";

const MODEL_URL = "http://model.test:11434";

/* Roger's own pulled pork recipes, as the rerun's bank named them. */
const BANK_PORK = ["Pulled Pork", "Classic Pulled Pork in the Oven Recipe"];

/* ------------------------------------------------------------------ */
/* The readings in code                                                */
/* ------------------------------------------------------------------ */

describe("a search title's dish without its dressing (62e, De2)", () => {
  const bank = BANK_PORK.map((name, index) => ({ slug: `r${index}`, name }));

  it("reads case e's titles as the dish they hide, close to Roger's", () => {
    for (const [title, dish] of [
      [
        "Ree's Pulled Pork Recipe | Ree Drummond | Food Network",
        "Pulled Pork Recipe",
      ],
      [
        "Best Pulled Pork {Oven or Slow Cooker} | Belly Full",
        "Best Pulled Pork",
      ],
      ["This Pulled Pork Recipe is Outstanding - Smoking Meat", "Pulled Pork"],
      [
        "Pulled Pork Recipe : 8 Steps (with Pictures) - Instructables",
        "Pulled Pork",
      ],
      [
        "Best Damn Oven Pulled Pork Recipe {Tender and Easy, No Smoker ...",
        "Best Oven Pulled Pork Recipe",
      ],
      ["Ree Drummond's Pulled Pork", "Pulled Pork"],
    ]) {
      expect(bareTitleDish(title), title).toBe(dish);
      /* `titleDish` alone found none of them close. */
      expect(closeTo(titleDish(title), bank), title).toBeUndefined();
      expect(closeTo(bareTitleDish(title), bank), title).toBeDefined();
    }
  });

  it("keeps a dish's own possessive, the dish's own words, and a title with no dressing", () => {
    expect(bareTitleDish("Shepherd's Pie - Foo")).toBe("Shepherd's Pie");
    expect(bareTitleDish("General Tso's Chicken")).toBe(
      "General Tso's Chicken",
    );
    expect(bareTitleDish("Devil's Food Cake")).toBe("Devil's Food Cake");
    expect(bareTitleDish("Grandma's Pulled Pork")).toBe("Pulled Pork");
    expect(bareTitleDish("Aunt Bee's Pulled Pork")).toBe("Pulled Pork");
    expect(bareTitleDish("Instant Pot BBQ Pulled Pork - Gimme Some Oven")).toBe(
      "Instant Pot BBQ Pulled Pork",
    );
    expect(bareTitleDish("Ham and Cheese Sliders That Are Perfect")).toBe(
      "Ham and Cheese Sliders",
    );
    /* A word or less of a dish before the verb: kept whole. */
    expect(bareTitleDish("Chili That Wins")).toBe("Chili That Wins");
    /* "with Coleslaw" is the dish's, not what the title says of it. */
    expect(bareTitleDish("Pulled Pork Recipe with Coleslaw")).toBe(
      "Pulled Pork Recipe with Coleslaw",
    );
    /* Nothing of a dish would stay: the title's dish. */
    expect(bareTitleDish("(VIDEO)")).toBe("(VIDEO)");
  });

  it("never strips what makes a version its own (62e review, De2-1)", () => {
    for (const title of [
      /* An aside or a tail that names a style, a method or the dish. */
      "Chicken Tacos (Birria Style)",
      "Pulled Pork Recipe: Korean Style",
      "Pulled Pork (Slow Cooker)",
      "Chocolate Cheesecake (No Bake)",
      "Pulled Pork That Is Slow Cooked to Perfection",
      /* One word of a dish would stay: whole. */
      "Pie (Apple Cranberry)",
      "Grandma's Meatloaf",
      /* A possessive that is no person's. */
      "Sailor's Soup",
      "Sailor's Fish Stew",
    ]) {
      expect(bareTitleDish(title), title).toBe(title);
    }
    /* "Pulled Pork (Slow Cooker)" is as far from your "Pulled Pork" as
     * "Slow Cooker Pulled Pork" is (closeRecipeName's method words). */
    for (const title of [
      "Pulled Pork (Slow Cooker)",
      "Slow Cooker Pulled Pork",
      "Pulled Pork Recipe: Korean Style",
    ]) {
      expect(closeTo(bareTitleDish(title), bank), title).toBeUndefined();
    }
    /* An aside that lists either way is a choice, not a version; one that
     * says how the page shows it says nothing of the dish. */
    expect(bareTitleDish("Pulled Pork Recipe (Video)")).toBe(
      "Pulled Pork Recipe",
    );
    expect(bareTitleDish("Pulled Pork {Stovetop or Instant Pot}")).toBe(
      "Pulled Pork",
    );
  });
});

describe("a holiday in the ask is no food (62e, De4)", () => {
  it("reads the occasion out of the subject, and searches the dish first", () => {
    expect(occasionWords("Thanksgiving croquettes")).toEqual(["Thanksgiving"]);
    expect(withoutOccasion("Thanksgiving croquettes")).toBe("croquettes");
    expect(searchSubject("Thanksgiving croquettes")).toBe(
      "croquettes Thanksgiving",
    );
    expect(searchSubject("New Year's Eve cocktails")).toBe(
      "cocktails New Year's Eve",
    );
    expect(searchSubject("St. Patrick's Day corned beef")).toBe(
      "corned beef St. Patrick's Day",
    );
    /* No occasion, or nothing but one: the subject itself. */
    expect(searchSubject("pulled pork")).toBe("pulled pork");
    expect(searchSubject("Thanksgiving")).toBe("Thanksgiving");
    expect(searchSubject("Christmas recipes")).toBe("Christmas recipes");
  });

  it("searches the subject as said, and its dish first as a second wording (De4-1)", () => {
    /* A dish named for its day keeps its first query whole. */
    expect(subjectQueries("Christmas pudding")).toEqual({
      query: "Christmas pudding recipe",
      best: "best Christmas pudding recipe",
      dishFirst: "pudding Christmas recipe",
    });
    expect(subjectQueries("Easter bread", "braided")).toEqual({
      query: "Easter bread recipe braided",
      best: "best Easter bread recipe",
      dishFirst: "bread Easter recipe braided",
    });
    expect(subjectQueries("Thanksgiving croquettes")).toEqual({
      query: "Thanksgiving croquettes recipe",
      best: "best Thanksgiving croquettes recipe",
      dishFirst: "croquettes Thanksgiving recipe",
    });
    /* No occasion, or nothing but one: no second wording. */
    expect(subjectQueries("pulled pork")).toEqual({
      query: "pulled pork recipe",
      best: "best pulled pork recipe",
    });
    expect(subjectQueries("Christmas recipes").dishFirst).toBeUndefined();
  });

  it("keeps a holiday out of the food words", () => {
    expect(foodWords("Thanksgiving croquettes")).toEqual(["croquette"]);
    expect(foodWords("super bowl wings")).toEqual(["wing"]);
    expect(foodWords("New Year's Eve cocktails")).toEqual(["cocktail"]);
    /* A holiday alone: its words, rather than none (Dg1). */
    expect(foodWords("Thanksgiving")).toEqual(["thanksgiving"]);
  });

  it("drops the pages about the day that case k read, and keeps its recipes", () => {
    const food = foodWords("Thanksgiving croquettes");
    for (const row of DAY_ROWS) {
      expect(junkResult(row, food), row.title).toBeDefined();
    }
    for (const row of [
      {
        title: "Thanksgiving Croquettes - I Am A Food Blog",
        url: "https://iamafoodblog.com/thanksgiving-croquettes/",
      },
      {
        title:
          "Thanksgiving Leftover Potato Croquettes - Cooking with Chef Bryan",
        url: "https://cookingwithchefbryan.com/recipe-view/thanksgiving-leftover-potato-croquettes/",
      },
      /* A recipe word in its title: kept (a roundup, read as one). */
      ALMANAC,
    ]) {
      expect(junkResult(row, food), row.title).toBeUndefined();
    }
  });

  it("judges a title about the day with its snippet when it names a meal's part (62e review)", () => {
    const food = foodWords("Thanksgiving croquettes");
    const sides = {
      title: "The Best Thanksgiving Sides",
      url: "https://sides.example/best-thanksgiving-sides/",
      snippet: "Crispy potato croquettes, rolls and more.",
    };
    expect(junkResult(sides, food)).toBeUndefined();
    /* Its snippet unread, it would be junk. */
    expect(junkResult({ ...sides, snippet: "" }, food)).toBe("words");
    expect(
      junkResult(
        {
          title: "Thanksgiving Leftover Ideas",
          url: "https://ideas.example/leftover-ideas/",
          snippet: "Turn the mashed potatoes into croquettes.",
        },
        food,
      ),
    ).toBeUndefined();
    /* The day alone: its snippet still unread. */
    for (const row of DAY_ROWS) {
      expect(junkResult(row, food), row.title).toBeDefined();
    }
  });
});

describe("a must's ingredient, read on every page (62e, De3)", () => {
  it("is checked whether or not a page read lists it", () => {
    expect([
      ...checkedConstraints(["potatoes", "saltine crumbs coating"]),
    ]).toEqual([[0, ["potatoes"]]]);
    expect(pageUses({ lines: DENNIS_LINES }, ["potatoes"])).toBe(false);
  });

  it("reads a must's other names, kinds and compounds (62e review, De3-1)", () => {
    const verdict = (constraint: string, line: string) =>
      ingredientVerdict({ lines: [line] }, constraintIngredients(constraint)!);
    /* Other names (43n's synonyms) and kinds: met. */
    for (const [constraint, line] of [
      ["chickpeas", "2 cups garbanzo beans, drained"],
      ["chickpeas", "1 can (15 oz) chick peas, rinsed"],
      ["shrimp", "1 lb jumbo prawns (shell on)"],
      ["prawns", "1 lb shrimp, peeled"],
      ["potatoes", "2 lb Yukon Gold, diced"],
      ["potatoes", "3 russets, peeled"],
      ["potatoes", "1 sweet potato, diced"],
      ["butter", "4 oz butter"],
      ["apples", "2 apples, sliced"],
      ["tomatoes", "1 (14 oz) can diced tomatoes with juice"],
    ]) {
      expect(verdict(constraint, line), `${constraint}: ${line}`).toBe("uses");
    }
    /* A compound or a paste: the code can't say, the judge's word stands. */
    for (const [constraint, line] of [
      ["butter", "1/2 cup peanut butter"],
      ["apples", "1 tbsp apple cider vinegar"],
      ["tomatoes", "2 tbsp tomato paste"],
    ]) {
      expect(verdict(constraint, line), `${constraint}: ${line}`).toBe(
        "unsure",
      );
      expect(pageUses({ lines: [line] }, [constraint])).toBe(false);
      /* …so the page still counts towards enough. */
      expect(fitsAsked({ lines: [line] }, [[constraint]])).toBe(true);
    }
    /* Made from it, or not named at all: a miss the code can see. */
    for (const [constraint, line] of [
      ["potatoes", "2 tbsp potato starch"],
      ["chicken", "2 cups chicken broth"],
      ["potatoes", "2 cups stuffing cubes"],
    ]) {
      expect(verdict(constraint, line), `${constraint}: ${line}`).toBe("lacks");
      expect(fitsAsked({ lines: [line] }, [[constraint]])).toBe(false);
    }
    expect(ingredientVerdict({ lines: DENNIS_LINES }, ["potatoes"])).toBe(
      "lacks",
    );
    /* No lines: the judge's. */
    expect(ingredientVerdict({}, ["potatoes"])).toBe("unsure");
  });

  it("tells the judge an ingredient is met by the Ingredients alone", () => {
    expect(ONLINE_PICK_MEETS_SYSTEM).toContain(
      '"serve with mashed potatoes" is no potato in the recipe',
    );
  });
});

/* ------------------------------------------------------------------ */
/* The plan, end to end                                                */
/* ------------------------------------------------------------------ */

/* Case k's third run's rows about the day (2026-12-06), as SearXNG gave
 * them; the snippets name its food, as such pages do. */
const DAY_ROWS = [
  {
    title: "Thanksgiving - Wikipedia",
    url: "https://en.wikipedia.org/wiki/Thanksgiving",
    snippet: "Thanksgiving is a holiday with a turkey dinner.",
  },
  {
    title: "Thanksgiving Day | Meaning, History, & Facts | Britannica",
    url: "https://www.britannica.com/topic/Thanksgiving-Day",
    snippet: "The feast of turkey and pie.",
  },
  {
    title: "Here's what is open and closed on Thanksgiving 2026 - USA TODAY",
    url: "https://www.usatoday.com/story/money/2026/11/25/whats-open-closed-thanksgiving-2026/92868000007/",
    snippet: "Grocery stores open for your turkey dinner and pie.",
  },
  {
    title: "Thanksgiving: History, Firsts, Facts and Trivia | HISTORY",
    url: "https://www.history.com/articles/thanksgiving-history-trivia-facts",
    snippet: "The first Thanksgiving feast: venison, corn and turkey.",
  },
  {
    title: "Thanksgiving Day 2026 - Calendar Date",
    url: "https://www.calendardate.com/thanksgiving_2026.htm",
    snippet: "Thanksgiving dinner falls on Thursday.",
  },
  {
    title: "Thanksgiving 2026: Date, History, Forecast and Fall Traditions",
    url: "https://www.farmersalmanac.com/when-is-thanksgiving-day",
    snippet: "Turkey, stuffing and pumpkin pie traditions.",
  },
];
const ALMANAC = {
  title:
    "Thanksgiving 2026: Dates, Traditions, and Recipes - The Old Farmer's ...",
  url: "https://www.almanac.com/thanksgiving-day",
};

/* The Diner Style croquettes' lines, as case k's second run read them. */
const DENNIS_LINES = [
  "2 cups turkey (finely chopped - use a food processor)",
  "2 cups Stuffing cubes (dried or fresh see the notes.)",
  "1/2 cup celery (finely minced )",
  "1/2 cup onion (finely minced )",
  "4 oz butter",
  "2 large eggs",
  "2 cups chicken stock",
  "1 cup flour",
  "1/2 cup milk",
  "1 cup seasoned bread crumbs",
];

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;
const servers: Server[] = [];

/** A JSON-LD recipe page with its own ingredients (and description). */
function recipePage(
  name: string,
  ingredients: string[],
  description = `${name}, done well.`,
): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    description,
    recipeYield: "4 servings",
    totalTime: "PT2H",
    recipeIngredient: ingredients,
    recipeInstructions: [
      { "@type": "HowToStep", text: "Cook it low and slow." },
      { "@type": "HowToStep", text: "Serve it warm." },
    ],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** A page with no recipe on it: a how-to's words, no recipe data. */
function noRecipePage(title: string): string {
  return `<!doctype html><html><head><title>${title}</title><meta property="og:title" content="${title}"></head><body><h1>${title}</h1><p>Some thoughts on the day, and a story.</p></body></html>`;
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

type Row = { title: string; url: string; snippet?: string };

/**
 * A SearXNG stand-in answering each query (a later results page as
 * `<q>#<n>`) from `rowsFor`, with the engines the rerun found down; the
 * queries it was asked.
 */
async function searchOf(rowsFor: (key: string) => Row[]) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const q = url.searchParams.get("q") ?? "";
    const pageNo = Number(url.searchParams.get("pageno") ?? "1");
    const key = pageNo > 1 ? `${q}#${pageNo}` : q;
    asked.push(key);
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        results: rowsFor(key).map(({ snippet, ...row }) => ({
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
  dir = await mkdtemp(join(tmpdir(), "online-reads-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "online-reads-content-"));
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
  vi.stubEnv("RECIPE_SEARCH_FALLBACK_ENGINES", "off");
  vi.stubEnv("RECIPE_SEARCH_GAP_MS", "0");
  vi.stubEnv("RECIPE_POLITE_GAP_MS", "0");
  setFetchGuardTesting({ allowHosts: ["127.0.0.1"] });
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
  preferredSites: string[] = [],
): Promise<{ result: AgentJobResult; records: TranscriptRecord[] }> {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    intent: "online",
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
        standIn: { preferredSites, chat },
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

/** A case's scorer, as the runner calls it, on the run's records. */
async function score(
  id: string,
  records: TranscriptRecord[],
  outcome: unknown,
) {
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
  ).find((entry) => entry.id === id);
  if (found?.kind !== "new-imports") throw new Error(`no case ${id}`);
  return checkNewImports({
    calls: callRecords(historyOf(records)),
    count: found.count,
    sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
    existing: new Map(),
    bank: (await readAllRecipeRows(ctx)).map(({ slug, name }) => ({
      slug,
      name,
    })),
    commits: 0,
    outcome,
    ...(found.minCount !== undefined ? { minCount: found.minCount } : {}),
    ...(found.distinct ? { distinct: true } : {}),
    ...(found.mustUse ? { mustUse: found.mustUse } : {}),
    ...(found.noReads ? { noReads: found.noReads } : {}),
  });
}

const PORK = ["4 lb pork shoulder", "1 cup BBQ sauce", "1 onion"];
const PULLED_PORK_ASK = "3 pulled pork recipes I don't already have";
const PULLED_PORK_READ = { subject: "pulled pork", count: 3, constraints: [] };

describe("case e under a degraded search: reads that give no recipe give their place back (De1, De2)", () => {
  it("reads past pages close to yours and a page with no recipe, and holds three", async () => {
    for (const [index, name] of BANK_PORK.entries()) {
      await createRecipe(ctx, { name, date: 1_000 + index });
    }
    /* Close to yours by their titles, dressing gone: never read. */
    const ree = await page("ree", recipePage("Pulled Pork", PORK));
    const belly = await page("belly", recipePage("Pulled Pork", PORK));
    const smoking = await page(
      "smoking",
      recipePage("Pulled Pork Recipe with Coleslaw", PORK),
    );
    /* Close to yours only by the name a read finds. */
    const supper = await page("supper", recipePage("Pulled Pork", PORK));
    const weeknight = await page(
      "weeknight",
      recipePage("Easy Pulled Pork", PORK),
    );
    const crowd = await page("crowd", recipePage("Oven Pulled Pork", PORK));
    /* No recipe on the page. */
    const story = await page(
      "story",
      noRecipePage("Smoky Pork Shoulder Sandwiches - How To"),
    );
    const carolina = await page(
      "carolina",
      recipePage("Carolina Vinegar Pulled Pork", [...PORK, "1 cup vinegar"]),
    );
    const instant = await page(
      "instant",
      recipePage("Instant Pot BBQ Pulled Pork", PORK),
    );
    const kalua = await page(
      "kalua",
      recipePage("Hawaiian Kalua Pork", ["5 lb pork butt", "sea salt"]),
    );
    const asked = await searchOf((key) =>
      key === "pulled pork recipe"
        ? [
            {
              title: "Ree's Pulled Pork Recipe | Ree Drummond | Food Network",
              url: ree,
            },
            {
              title: "Best Pulled Pork {Oven or Slow Cooker} | Belly Full",
              url: belly,
            },
            {
              title: "This Pulled Pork Recipe is Outstanding - Smoking Meat",
              url: smoking,
            },
            { title: "Sunday Supper Pork - Blog One", url: supper },
            { title: "Weeknight Pork Shoulder - Blog Two", url: weeknight },
            { title: "Pork for a Crowd - Blog Three", url: crowd },
            { title: "Smoky Pork Shoulder Sandwiches - How To", url: story },
            {
              title: "Carolina Vinegar Pulled Pork - Blog Four",
              url: carolina,
            },
          ]
        : key === "best pulled pork recipe"
          ? [
              {
                title: "Instant Pot BBQ Pulled Pork - Blog Five",
                url: instant,
              },
              { title: "Hawaiian Kalua Pork - Blog Six", url: kalua },
            ]
          : [],
    );
    const { chat } = standInChat({ intent_online_ask: PULLED_PORK_READ });
    const { result, records } = await run(PULLED_PORK_ASK, chat);
    expect(result.stopReason).toBe("done");

    /* Before (2026-12-06): Ree's, Belly Full's and Smoking Meat's pages
     * were read, and with the three close by read name and the page with
     * no recipe the six reads ran out at one recipe held. */
    const read = urlsOf(records, "page_inspect");
    for (const url of [ree, belly, smoking]) expect(read).not.toContain(url);
    expect(read).toEqual([
      supper,
      weeknight,
      crowd,
      story,
      carolina,
      instant,
      kalua,
    ]);
    expect(asked).toEqual([
      "pulled pork recipe",
      "pulled pork recipe#2",
      "best pulled pork recipe",
    ]);
    expect(heldUrls(records)).toEqual([carolina, instant, kalua]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.close.map((item) => item.url)).toEqual(
      expect.arrayContaining([ree, belly, smoking, supper, weeknight, crowd]),
    );
    expect(result.text).toContain(
      "3 new “pulled pork” recipes, held for your OK:",
    );
    /* 62e review: each read given back is said, with why. */
    const said = JSON.stringify(historyOf(records));
    const host = (url: string) => new URL(url).host;
    for (const [url, name] of [
      [supper, "Pulled Pork"],
      [weeknight, "Easy Pulled Pork"],
    ]) {
      expect(said).toContain(
        `Not counting the read of ${host(url)} against the ${ONLINE_INSPECT_MAX}: “${name}” is close to your “Pulled Pork”.`,
      );
    }
    expect(said).toContain(
      `Not counting the read of ${host(crowd)} against the ${ONLINE_INSPECT_MAX}: “Oven Pulled Pork” is close to your “Classic Pulled Pork in the Oven Recipe”.`,
    );
    expect(said).toMatch(
      new RegExp(
        `Not counting the read of ${host(story).replace(/\./g, "\\.")} against the ${ONLINE_INSPECT_MAX}: no recipe (?:name )?on the page\\.`,
      ),
    );
    expect(said).not.toContain("from here each counts");
    expect(await score("e", records, result.outcome)).toEqual({
      matched: true,
      notes: [],
    });
  });

  it("gives back at most ONLINE_UNUSABLE_FREE reads: the cap still holds", async () => {
    for (const [index, name] of BANK_PORK.entries()) {
      await createRecipe(ctx, { name, date: 1_000 + index });
    }
    /* Twelve pages, each close to yours by the name a read finds. */
    const close = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        page(`p${index}`, recipePage("Pulled Pork", PORK)),
      ),
    );
    const rows = close.map((url, index) => ({
      title: `Pork Night ${index} - Blog ${index}`,
      url,
    }));
    await searchOf((key) =>
      key === "pulled pork recipe"
        ? rows.slice(0, 8)
        : key === "best pulled pork recipe"
          ? rows.slice(8)
          : [],
    );
    const { chat } = standInChat({ intent_online_ask: PULLED_PORK_READ });
    const { result, records } = await run(PULLED_PORK_ASK, chat);
    expect(result.stopReason).toBe("done");
    expect(urlsOf(records, "page_inspect")).toHaveLength(
      ONLINE_INSPECT_MAX + ONLINE_UNUSABLE_FREE,
    );
    expect(heldUrls(records)).toEqual([]);
    /* 62e review: four said given back, then once that no more are. */
    const said = JSON.stringify(historyOf(records));
    expect(said.split("Not counting the read of ")).toHaveLength(
      ONLINE_UNUSABLE_FREE + 1,
    );
    expect(
      said.split(
        `${ONLINE_UNUSABLE_FREE} reads gave no recipe you don't have; from here each counts against the ${ONLINE_INSPECT_MAX}`,
      ),
    ).toHaveLength(2);
  });
});

describe("a preferred site's pages name the day too (62e review, De4-1)", () => {
  it("never takes a plain cookie from a preferred site for Christmas cookies", async () => {
    /* A corpus with indexes: an empty content directory has none (F30). */
    await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
    const cookie = ["2 cups flour", "1 cup butter", "1 cup sugar"];
    const chip = await page(
      "chip",
      recipePage("Chocolate Chip Cookies", [...cookie, "2 cups chips"]),
    );
    const sugar = await page(
      "sugar",
      recipePage("Christmas Sugar Cookies", [...cookie, "sprinkles"]),
    );
    const asked = await searchOf((key) =>
      key.endsWith("site:sallysbakingaddiction.com")
        ? [
            {
              title: "Chocolate Chip Cookies - Sally's Baking Addiction",
              url: chip,
            },
            {
              title: "Christmas Sugar Cookies - Sally's Baking Addiction",
              url: sugar,
            },
          ]
        : [],
    );
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "Christmas cookies",
        count: 3,
        constraints: [],
      },
    });
    const { result, records } = await run(
      "3 Christmas cookie recipes I don't already have",
      chat,
      ["sallysbakingaddiction.com"],
    );
    expect(result.stopReason).toBe("done");
    /* The preferred site was searched as the ask says it. */
    expect(asked[0]).toBe("Christmas cookies site:sallysbakingaddiction.com");
    /* Before (62e's first cut), "Chocolate Chip Cookies" named every word
     * of the dish ("cookies") and was read, held and — a preferred
     * source's pick — approved without a click (53b). */
    const read = urlsOf(records, "page_inspect");
    expect(read).not.toContain(chip);
    expect(read).toEqual([sugar]);
    expect(heldUrls(records)).toEqual([sugar]);
  });
});

/* Roger's croquettes ask (case k) and qwen3.5:9b's read of it. */
const K_ASK =
  "Find new recipes for Thanksgiving croquettes, I'm interested in ones that use a bechamel or roux gravy, potatoes, and a variety of different mix ins and methods. I'm also interested in using saltine crumbs for the coating. Grab three different recipes if you can find them";
const K_READ = {
  subject: "Thanksgiving croquettes",
  count: 3,
  constraints: ["bechamel or roux gravy", "potatoes", "saltine crumbs coating"],
};

describe("case k: the model's word is not taken for a must's ingredient (De3)", () => {
  it("leaves out the only fit when its lines name no potato, though the judge says it meets", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const dennis = await page(
      "dennis",
      recipePage(
        "Diner Style Turkey Croquettes",
        DENNIS_LINES,
        "Golden turkey croquettes with a roux; serve with mashed potatoes and gravy.",
      ),
    );
    await searchOf((key) =>
      /* The subject's own query (62e review: as said, De4-1). */
      key === "Thanksgiving croquettes recipe"
        ? [
            {
              title: "Diner Style Turkey Croquettes Recipe - Ask Chef Dennis",
              url: dennis,
            },
          ]
        : [],
    );
    /* qwen3.5:9b's pick in that run: it "meets" the roux and potatoes. */
    const { chat, calls } = standInChat({
      intent_online_ask: K_READ,
      intent_online_pick: {
        picks: [
          {
            n: 1,
            why: "A roux-based croquette served with mashed potatoes.",
            meets: ["A", "B"],
          },
        ],
      },
    });
    const { result, records } = await run(K_ASK, chat);
    expect(result.stopReason).toBe("done");
    expect(urlsOf(records, "page_inspect")).toEqual([dennis]);
    expect(heldUrls(records)).toEqual([]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed).toEqual([]);
    expect(outcome.unfit).toEqual([
      {
        url: dennis,
        name: "Diner Style Turkey Croquettes",
        misses: ["potatoes"],
        judged: true,
      },
    ]);
    expect(result.text).toContain(
      "held nothing rather than a recipe that misses it",
    );
    /* The judge was told an ingredient is met by the Ingredients alone. */
    const pick = calls.find((call) => call.schemaName === "intent_online_pick");
    expect(pick?.system).toContain("serve with mashed potatoes");
  });
});

describe("case k2: a holiday in the ask is no food (De4)", () => {
  const K2_ASK =
    "Find 3 Thanksgiving croquette recipes with potatoes that I don't already have";

  it("reads no page about the day, searches the dish first for more, and holds three with potato", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const bryan = await page(
      "bryan",
      noRecipePage("Thanksgiving Leftover Potato Croquettes"),
    );
    const spicy = await page(
      "spicy",
      recipePage("Mashed Potato Croquettes", [
        "3 cups leftover mashed potatoes",
        "1 egg, beaten",
        "1/2 cup shredded cheddar cheese",
        "1 cup panko",
      ]),
    );
    const cocktail = await page(
      "cocktail",
      recipePage(
        "Thanksgiving Leftover Mashed Potato Croquettes with Cranberry Mayo",
        ["2 cups mashed potatoes", "1/2 cup cranberry sauce", "1/2 cup mayo"],
      ),
    );
    const owl = await page(
      "owl",
      recipePage("Leftover Turkey & Mashed Potato Croquettes", [
        "2 cups mashed potatoes",
        "1 cup diced turkey",
        "1 cup breadcrumbs",
      ]),
    );
    const jocooks = await page("jocooks", recipePage("Potato Croquettes", []));
    const recipeRows: Row[] = [
      {
        title:
          "Thanksgiving Leftover Potato Croquettes - Cooking with Chef Bryan",
        url: bryan,
      },
      {
        title: "Mashed Potato Croquettes - Spicy Southern Kitchen",
        url: spicy,
      },
      {
        title:
          "Thanksgiving Leftover Mashed Potato Croquettes with Cranberry ...",
        url: cocktail,
      },
      {
        title:
          "Leftover Turkey & Mashed Potato Croquettes - The Night Owl Chef",
        url: owl,
      },
    ];
    /* Bing matched a query's first word: one that leads with the day
     * answers pages about the day, one that leads with the dish both. */
    const asked = await searchOf((key) =>
      /^(?:best )?thanksgiving\b/i.test(key)
        ? DAY_ROWS
        : !key.startsWith("croquettes Thanksgiving recipe")
          ? []
          : key.endsWith("#2")
            ? [ALMANAC, { title: "Potato Croquettes - Jo Cooks", url: jocooks }]
            : [...DAY_ROWS.slice(2), ...recipeRows].slice(0, 8),
    );
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "Thanksgiving croquettes",
        count: 3,
        constraints: ["potatoes"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "mashed potatoes and cheddar", meets: ["A"] },
          { n: 2, why: "with a cranberry mayo", meets: ["A"] },
          { n: 3, why: "turkey and potato", meets: ["A"] },
        ],
      },
    });
    const { result, records } = await run(K2_ASK, chat);
    expect(result.stopReason).toBe("done");

    /* 62e review (De4-1): the subject as said first, then its "best"
     * query, both all pages about the day and dropped unread; then the
     * dish first, as the first search for more, which finds the
     * croquettes. */
    expect(asked).toHaveLength(3);
    /* (With the one must as the queries' modifier: "… recipe potatoes".) */
    expect(asked[0]).toMatch(/^Thanksgiving croquettes recipe\b/);
    expect(asked[1]).toBe("best Thanksgiving croquettes recipe");
    expect(asked[2]).toMatch(/^croquettes Thanksgiving recipe\b/);

    /* No page about the day read; the page with no recipe gave its read
     * back; three fit, so no later page was searched. */
    const read = urlsOf(records, "page_inspect");
    for (const row of [...DAY_ROWS, ALMANAC]) {
      expect(read).not.toContain(row.url);
    }
    expect(read).not.toContain(jocooks);
    expect(read).toEqual([bryan, spicy, cocktail, owl]);
    expect(urlsOf(records, "page_inspect_list")).toEqual([]);
    expect(heldUrls(records)).toEqual([spicy, cocktail, owl]);
    expect(await score("k2", records, result.outcome)).toEqual({
      matched: true,
      notes: [],
    });
  });
});
