// @vitest-environment node
//
// 63a (F1, F9): Roger's runs of 2026-12-09 (Claude, intent auto, job
// 01M9F2D7RSG48FKKXCG5N07MPA and four more): "3 quick shrimp dinners I don't
// already have" and 18 other imports landed with no tags, so the whole-day
// planner — whose pool reads only recipes tagged a course — never saw them;
// and "Mediterranean Orzo and Beans (Healthy One-Pot Dinner)" kept its
// marketing aside in its name and slug.
//
// - the ask's own course and main ingredient are read in code (`askTags`),
//   checked on each page's lines, kept to tags the content has, carried on
//   the held `recipe_import`, said in the answer and marked on the card;
// - a trailing marketing aside leaves the name at import.
//
// A SearXNG stand-in and pages on 127.0.0.1 serve the shapes; a stand-in
// model answers — never a real one, never a real search.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import simpleGit from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { planRoles } from "recipe-website-common/util/planPool";
import {
  marketingAside,
  tidyRecipeName,
} from "recipe-website-common/util/recipeNameTidy";
import { sourceUrlKey } from "recipe-website-common/util/roundupPage";

import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  askTags,
  importTags,
  knownTags,
  pageTags,
  tagWords,
} from "../websites/recipe-website/editor/controller/agent/intents/askTags";
import {
  askTagsLine,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  applyReview,
  curatorReview,
} from "../websites/recipe-website/editor/controller/agent/review";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { importedToInput } from "../websites/recipe-website/editor/controller/curation/importRecipe";
import {
  createRecipe,
  getRecipe,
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
const SHRIMP_ASK = "3 quick shrimp dinners I don't already have";
const CASES_FILE = resolve(
  __dirname,
  "../websites/recipe-website/editor/scripts/curator-cases.json",
);

/* ------------------------------------------------------------------ */
/* The ask's words                                                      */
/* ------------------------------------------------------------------ */

describe("the tags an ask states (63a, F1)", () => {
  it("reads the course and main ingredient of Roger's asks of 2026-12-09", () => {
    for (const [ask, tags] of [
      [SHRIMP_ASK, ["main", "seafood"]],
      [
        "3 weeknight salmon or white fish dinners I don't already have",
        ["main", "seafood"],
      ],
      ["3 lentil or chickpea dinners I don't have", ["main", "beans"]],
      ["3 tofu dinners", ["main", "tofu"]],
      ["3 ground turkey dinners that I don't already have", ["main", "turkey"]],
      ["3 lunch bowls I can pack", ["main"]],
      [
        "3 quick green vegetable side dishes like broccoli, zucchini or asparagus",
        ["side", "vegetables"],
      ],
      ["3 bean dinners", ["main", "beans"]],
      ["3 lentil dinners that aren't soup", ["main", "beans"]],
      [
        "3 dinners packed with leafy greens like kale, spinach, chard or collards",
        ["main"],
      ],
      ["3 salads that work as a whole meal", ["salad"]],
    ] as const) {
      expect(askTags(ask), ask).toEqual(tags);
    }
  });

  it("reads each course, and a lunch as what the planner counts as one", () => {
    for (const [ask, tags] of [
      ["a couple of weeknight suppers", ["main"]],
      ["vegetarian main dishes", ["main", "vegetarian"]],
      ["2 entrées with chicken", ["main", "chicken"]],
      ["3 lunches for the week", ["main"]],
      ["3 lunch salads", ["salad"]],
      ["a soup for lunch", ["soup"]],
      ["something for dinner", ["main"]],
      ["2 beef stews", ["soup", "beef"]],
      ["turkey burgers", ["sandwich", "turkey"]],
      ["brunch egg dishes", ["breakfast", "eggs"]],
      ["party snacks and appetizers", ["snack"]],
      ["2 desserts", ["dessert"]],
      ["vegan dinners", ["main", "vegetarian"]],
      ["meat-free dinners", ["main", "vegetarian"]],
    ] as const) {
      expect(askTags(ask), ask).toEqual(tags);
    }
  });

  it("takes a meal named as the occasion for no course beside another", () => {
    expect(askTags("3 sides for Thanksgiving dinner")).toEqual(["side"]);
    expect(askTags("salads to go with dinner")).toEqual(["salad"]);
    expect(askTags("desserts for a dinner party")).toEqual(["dessert"]);
    /* …and for the course when the dishes are the meal. */
    expect(askTags("dinner salads")).toEqual(["main", "salad"]);
  });

  it("never tags what the ask rules out, or a word that names something else", () => {
    for (const [ask, tags] of [
      ["dinners without any fish", ["main"]],
      ["no beef or pork, just dinners", ["main"]],
      ["egg-free breakfasts", ["breakfast"]],
      ["I'm not vegetarian, but find me tofu dinners", ["main", "tofu"]],
      ["soft dinner rolls", []],
      ["green bean casserole recipes", []],
      ["vanilla bean panna cotta", []],
      ["a stir fry with fish sauce", []],
      ["3 recipes that use chicken broth", []],
      ["sunny side up eggs", ["eggs"]],
      ["salad dressings", []],
      ["3 pulled pork recipes I don't already have", ["pork"]],
      ["things to make in a takoyaki pan, savory or sweet", []],
    ] as const) {
      expect(askTags(ask), ask).toEqual(tags);
    }
  });

  it("keeps an ingredient tag only on a page that shows it, and vegetarian off a page with meat", () => {
    const tags = askTags("3 salmon or tofu dinners");
    expect(tags).toEqual(["main", "seafood", "tofu"]);
    expect(
      pageTags(tags, {
        name: "Crispy Sesame Tofu",
        lines: ["1 block extra-firm tofu", "2 tbsp fish sauce"],
      }),
    ).toEqual(["main", "tofu"]);
    expect(
      pageTags(tags, { name: "Maple Salmon", lines: ["4 salmon fillets"] }),
    ).toEqual(["main", "seafood"]);
    /* A page with no lines is read by its name alone. */
    expect(pageTags(tags, { name: "Glow Bowls" })).toEqual(["main"]);
    expect(
      pageTags(["main", "vegetarian"], {
        name: "Bean Chili",
        lines: ["2 cans black beans", "2 cups chicken broth"],
      }),
    ).toEqual(["main"]);
    expect(
      pageTags(["main", "vegetarian", "beans"], {
        name: "Bean Chili",
        lines: ["2 cans black beans", "2 cups vegetable broth"],
      }),
    ).toEqual(["main", "vegetarian", "beans"]);
    /* "1 lb green beans" is no beans dish. */
    expect(
      pageTags(["side", "beans"], {
        name: "Garlicky Greens",
        lines: ["1 lb green beans"],
      }),
    ).toEqual(["side"]);
  });

  it("gives a quota's tags to its own picks, and drops a wish the pick missed", () => {
    const ask = "Find 3 soup recipes: 2 vegetarian and 1 with chicken";
    const groups = ["vegetarian", "with chicken"];
    expect(
      importTags(
        ask,
        { name: "Minestrone", lines: ["1 can cannellini beans"] },
        { group: "vegetarian", groups },
      ),
    ).toEqual(["soup", "vegetarian"]);
    expect(
      importTags(
        ask,
        { name: "Chicken Noodle Soup", lines: ["1 lb chicken thighs"] },
        { group: "with chicken", groups },
      ),
    ).toEqual(["soup", "chicken"]);
    expect(
      importTags(
        "3 vegetarian dinners",
        { name: "Stuffed Peppers", lines: ["4 bell peppers", "1 cup rice"] },
        { misses: ["vegetarian"] },
      ),
    ).toEqual(["main"]);
  });

  it("says the tags in a line: one for all, or each pick's", () => {
    const item = (tags?: string[]) => ({
      url: "https://example.com/a",
      name: "A",
      ...(tags ? { tags } : {}),
    });
    expect(askTagsLine([item(), item()], true)).toBeUndefined();
    expect(
      askTagsLine([item(["main", "seafood"]), item(["main", "seafood"])], true),
    ).toBe(
      "Each will be tagged main and seafood, from your ask's words, so the meal planner can find it.",
    );
    expect(askTagsLine([item(["main"])], false)).toBe(
      "It is tagged main, from your ask's words, so the meal planner can find it.",
    );
    expect(
      askTagsLine([item(["main", "tofu"]), item(["main", "seafood"])], true),
    ).toBe(
      "Tags from your ask's words, so the meal planner can find them: 1 main and tofu; 2 main and seafood.",
    );
    expect(tagWords(["main", "seafood", "beans"])).toBe("main, seafood, beans");
  });
});

/* ------------------------------------------------------------------ */
/* The name's marketing aside                                           */
/* ------------------------------------------------------------------ */

describe("a trailing marketing aside leaves the name (63a, F9)", () => {
  it("drops an aside that only sells", () => {
    for (const [name, tidy] of [
      [
        "Mediterranean Orzo and Beans (Healthy One-Pot Dinner)",
        "Mediterranean Orzo and Beans",
      ],
      ["Garlic Shrimp (Easy 20 Minute Meal!)", "Garlic Shrimp"],
      ["Chicken Tacos (So Easy)", "Chicken Tacos"],
      ["Banana Bread [Best Ever]", "Banana Bread"],
      ["Lentil Soup (with Video)", "Lentil Soup"],
      ["Pad Thai {Quick Weeknight Dinner}", "Pad Thai"],
      ["Sheet Pan Gnocchi (Family Favorite)", "Sheet Pan Gnocchi"],
    ] as const) {
      expect(tidyRecipeName(name), name).toBe(tidy);
    }
  });

  it("keeps an aside that says what the dish is, and one that is not at the end", () => {
    for (const name of [
      "Æbleskiver (Danish Pancake Balls)",
      "Beef Noodle Soup (Phở Bò)",
      "Pulled Pork (Slow Cooker)",
      "Carnitas (Instant Pot)",
      "Chili (One Pot)",
      "Brownies (Gluten-Free)",
      "Mac and Cheese (Vegan)",
      "Olive Garden Breadsticks (Copycat)",
      "Chocolate Chip Cookies (Small Batch)",
      "Pernil (Puerto Rican Roast Pork)",
      "(Easy) Weeknight Chili",
      "Tofu Scramble",
      "(Easy)",
      "Poffertjes (Mini Dutch Pancakes)",
      "Chili - Texas Style",
      "Recipe Box Granola",
      "Grandma's Recipes Chili",
    ]) {
      expect(tidyRecipeName(name), name).toBe(name);
    }
    expect(marketingAside("One-Pot")).toBe(false);
    expect(marketingAside("Healthy One-Pot Dinner")).toBe(true);
  });

  it("keeps a second name after a pipe, and a name that is nothing without “Recipe”", () => {
    for (const name of [
      /* 53e: the same-dish check reads both names. */
      "Croquetas de Jamón | Ham Croquettes",
      "Coconut Custard Dessert | Khanom Krok | ขนมครก",
      "Authentic Thai Coconut Rice Pancakes | Khanom Krok",
      "The Best Recipe",
      "Easy Dinner Recipe",
    ]) {
      expect(tidyRecipeName(name), name).toBe(name);
    }
  });

  it("takes the first part of a pipe-joined title that repeats itself, and drops the word “Recipe” and what follows it and a dash", () => {
    /* The names of the imports of 2026-12-09, as their pages gave them. */
    for (const [name, tidy] of [
      [
        "Kuzhi Paniyaram Recipe | Chettinad Kuzhi Paniyaram Recipe",
        "Kuzhi Paniyaram",
      ],
      ["Lemon Bars | Easy Lemon Bars | Dessert", "Lemon Bars"],
      [
        "South Indian Paniyaram Recipe - 3 types - Classic, Carrot & Spinach",
        "South Indian Paniyaram",
      ],
      [
        "Southern Mixed Greens Recipe (Mess O' Greens)",
        "Southern Mixed Greens (Mess O' Greens)",
      ],
      ["Lebanese chickpea stew recipe", "Lebanese chickpea stew"],
      [
        "Pan-Seared Salmon Recipe with Beurre Blanc Sauce",
        "Pan-Seared Salmon with Beurre Blanc Sauce",
      ],
      ["Danish Aebleskiver Recipe", "Danish Aebleskiver"],
      ["Best Chili Recipe (Easy Weeknight Dinner)", "Best Chili"],
      ["Tacos Recipe, Two Ways", "Tacos, Two Ways"],
      /* Nothing would be left: the name as it was. */
      ["Recipe", "Recipe"],
      ["A Recipe", "A Recipe"],
    ] as const) {
      expect(tidyRecipeName(name), name).toBe(tidy);
    }
  });

  it("tidies a reading's name on its way in, never a name the caller gives", () => {
    expect(
      importedToInput({ name: "Orzo and Beans (Healthy One-Pot Dinner)" }).name,
    ).toBe("Orzo and Beans");
    expect(
      importedToInput(
        { name: "Orzo and Beans (Healthy One-Pot Dinner)" },
        { name: "Orzo (Easy)" },
      ).name,
    ).toBe("Orzo (Easy)");
  });
});

/* ------------------------------------------------------------------ */
/* Case z's scorer                                                      */
/* ------------------------------------------------------------------ */

const caseZ = () => {
  const z = parseCases(JSON.parse(readFileSync(CASES_FILE, "utf8"))).find(
    (entry) => entry.id === "z",
  );
  if (z?.kind !== "new-imports") throw new Error("no case z");
  return z;
};

describe("case z: the shrimp ask's scorer (63a)", () => {
  it("is Roger's ask, verbatim: up to 3, each tagged main and seafood", () => {
    const z = caseZ();
    expect(z.ask).toBe(SHRIMP_ASK);
    expect(z.count).toBe(3);
    expect(z.tags).toEqual(["main", "seafood"]);
    expect(z.mustUse).toEqual(["shrimp", "prawn"]);
  });

  it("refuses a tags field that is no list of words", () => {
    expect(() =>
      parseCases({
        cases: [
          {
            id: "z",
            kind: "new-imports",
            ask: "x",
            good: "x",
            count: 1,
            tags: "main",
          },
        ],
      }),
    ).toThrow(/tags takes a list of words/);
  });

  it("fails an import held with no tags, or with one missing, and says which", () => {
    const call = (id: string, url: string, tags?: string[]) => ({
      id,
      name: "recipe_import",
      outcome: "ok",
      input: { url, ...(tags ? { tags } : {}) },
      answer: {
        held: true,
        dryRun: {
          slug: id,
          draft: {
            name: `${id} shrimp`,
            ingredients: [{ ingredient: "1 lb shrimp" }],
          },
        },
      },
      heldPreview: { url, name: `${id} shrimp` },
    });
    const facts = {
      count: 3,
      minCount: 1,
      sourceKey: (url: string) => url,
      existing: new Map<string, string>(),
      bank: [{ slug: "lemon-bars", name: "Lemon Bars" }],
      commits: 0,
      tags: ["main", "seafood"],
    };
    const bare = checkNewImports({
      ...facts,
      calls: [
        call("garlic", "https://a.example/garlic"),
        call("honey", "https://b.example/honey", ["main"]),
        call("lime", "https://c.example/lime", ["main", "seafood"]),
      ] as never,
    });
    expect(bare.matched).toBe(false);
    expect(bare.notes).toEqual(
      expect.arrayContaining([
        "garlic shrimp: not tagged “main” or “seafood” (its tags: none)",
        "honey shrimp: not tagged “seafood” (its tags: main)",
      ]),
    );
    expect(bare.notes.join("\n")).not.toContain("lime shrimp: not tagged");
  });
});

/* ------------------------------------------------------------------ */
/* The run                                                              */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let settingsDir: string;
let ctx: CurationContext;
const servers: Server[] = [];
let pageCount = 0;

/** A JSON-LD recipe page with its own ingredients. */
function recipePage(name: string, ingredients: string[]): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    description: `${name}, done well.`,
    recipeYield: "4 servings",
    totalTime: "PT20M",
    recipeCategory: "Dinner",
    recipeIngredient: ingredients,
    recipeInstructions: [
      { "@type": "HowToStep", text: "Season the shrimp." },
      { "@type": "HowToStep", text: "Cook it in a hot pan." },
    ],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** One site on 127.0.0.1 answering a page; its URL. */
async function site(html: string): Promise<string> {
  const path = `/p${(pageCount += 1)}`;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== path) {
      response.writeHead(404).end("not found");
      return;
    }
    response.writeHead(200, { "content-type": "text/html" }).end(html);
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;
}

/** A SearXNG stand-in: the open web answers `rows`; a `site:` search, none. */
async function searchOf(rows: { title: string; url: string }[]) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const q = url.searchParams.get("q") ?? "";
    const first = (url.searchParams.get("pageno") ?? "1") === "1";
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        results: (q.includes("site:") || !first ? [] : rows).map((row) => ({
          ...row,
          content: "A quick shrimp dinner recipe.",
        })),
      }),
    );
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv(
    "RECIPE_SEARCH_URL",
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  );
}

function standInChat(answers: Record<string, unknown>) {
  return async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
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
}

async function run(
  prompt: string,
  chat: ReturnType<typeof standInChat>,
  {
    preferredSites = [],
    autoApprove,
  }: { preferredSites?: string[]; autoApprove?: boolean } = {},
): Promise<{
  job: string;
  result: AgentJobResult;
  records: TranscriptRecord[];
}> {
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
        ...(autoApprove !== undefined ? { autoApprove } : {}),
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

const importInputs = (records: TranscriptRecord[]) =>
  historyOf(records).flatMap((message) =>
    message.role === "assistant"
      ? message.toolCalls
          .filter((call) => call.name === "recipe_import")
          .map((call) => call.input as Record<string, unknown>)
      : [],
  );

const SHRIMP_LINES = [
  "1 lb large shrimp, peeled",
  "3 cloves garlic",
  "1 lemon",
];

async function shrimpPages() {
  const garlic = await site(recipePage("Garlic Butter Shrimp", SHRIMP_LINES));
  const rice = await site(
    recipePage("Shrimp Fried Rice (Easy Weeknight Dinner)", [
      "12 oz shrimp",
      "3 cups cooked rice",
      "2 eggs",
    ]),
  );
  const skewers = await site(
    recipePage("Honey Lime Shrimp Skewers", ["1 lb shrimp", "2 limes"]),
  );
  await searchOf([
    { title: "Garlic Butter Shrimp - Quick Pan", url: garlic },
    { title: "Shrimp Fried Rice - Wok Night", url: rice },
    { title: "Honey Lime Shrimp Skewers - Grill Shelf", url: skewers },
  ]);
  return { garlic, rice, skewers };
}

const SHRIMP_CHAT = {
  intent_online_ask: {
    subject: "shrimp dinners",
    count: 3,
    constraints: [],
  },
  intent_online_pick: {
    picks: [
      { n: 1, why: "Ten minutes in one pan." },
      { n: 2, why: "Uses leftover rice." },
      { n: 3, why: "Quick on the grill." },
    ],
  },
};

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "online-tags-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "online-tags-content-"));
  const git = simpleGit({ baseDir: contentDirectory });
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
  settingsDir = await mkdtemp(join(tmpdir(), "online-tags-settings-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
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
      .map((server) => new Promise((done) => server.close(done))),
  );
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
  await rm(settingsDir, { recursive: true, force: true });
});

/** A bank whose recipes carry the course and ingredient tags. */
async function taggedBank() {
  await createRecipe(ctx, {
    name: "Roast Chicken",
    date: 1_000,
    tags: ["main", "chicken"],
  });
  await createRecipe(ctx, {
    name: "Baked Cod",
    date: 1_001,
    tags: ["main", "seafood"],
  });
  await createRecipe(ctx, { name: "Lemon Bars", date: 1_002 });
}

describe("case z: a held online import carries the ask's tags (63a, F1)", () => {
  it("holds three shrimp dinners tagged main and seafood, says so, and an approved one is a dinner to the planner", async () => {
    await taggedBank();
    const pages = await shrimpPages();
    const { job, result, records } = await run(
      SHRIMP_ASK,
      standInChat(SHRIMP_CHAT),
    );
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed.map((item) => item.url)).toEqual([
      pages.garlic,
      pages.rice,
      pages.skewers,
    ]);

    /* Every held import carries the tags, stamped as the ask's own. */
    expect(importInputs(records).map((input) => input.tags)).toEqual([
      ["main", "seafood"],
      ["main", "seafood"],
      ["main", "seafood"],
    ]);
    const held = heldCalls(records);
    expect(held).toHaveLength(3);
    expect(held.every((call) => call.held.tagsFromAsk === true)).toBe(true);
    expect(outcome.proposed.every((item) => item.tags?.length === 2)).toBe(
      true,
    );

    /* Said in the run and in the answer. */
    expect(result.text).toContain(
      "Each will be tagged main and seafood, from your ask's words, so the meal planner can find it.",
    );
    const said = historyOf(records)
      .map((message) => ("text" in message ? message.text : ""))
      .join("\n");
    expect(said).toContain("Tagged main and seafood, from your ask's words.");

    /* F9: the marketing aside is gone from the held name and slug. */
    expect(outcome.proposed[1].name).toBe("Shrimp Fried Rice");
    expect(outcome.proposed[1].slug).toBe("shrimp-fried-rice");

    /* The case's scorer passes on this run. */
    const z = caseZ();
    const score = checkNewImports({
      calls: callRecords(historyOf(records)),
      count: z.count,
      sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
      existing: new Map(),
      bank: (await readAllRecipeRows(ctx)).map(({ slug, name }) => ({
        slug,
        name,
      })),
      commits: 0,
      outcome: result.outcome,
      ...(z.minCount !== undefined ? { minCount: z.minCount } : {}),
      ...(z.distinct ? { distinct: true } : {}),
      ...(z.mustUse ? { mustUse: z.mustUse } : {}),
      ...(z.tags ? { tags: z.tags } : {}),
      text: result.text,
    });
    expect(score.notes).toEqual([]);
    expect(score.matched).toBe(true);

    /* The review shows the input's tags; approving writes them. */
    const review = await curatorReview(job, { dir, contentDirectory });
    expect(
      review.calls.map((call) => (call.input as { tags?: string[] }).tags),
    ).toEqual([
      ["main", "seafood"],
      ["main", "seafood"],
      ["main", "seafood"],
    ]);
    await applyReview(job, [{ call: review.calls[0].id, apply: true }], {
      ctx,
      dir,
      testing: { allowHosts: ["127.0.0.1"] },
    });
    const { recipe } = await getRecipe(ctx, "garlic-butter-shrimp");
    expect(recipe.tags).toEqual(["main", "seafood"]);
    expect(planRoles(recipe.tags)).toEqual(
      expect.arrayContaining(["dinner", "lunch"]),
    );
  });

  it("carries the same tags on a preferred source's import the curator approves itself", async () => {
    await taggedBank();
    const pages = await shrimpPages();
    /* A fourth page, so the model picks (53b's Db1: a pick with a reason). */
    const scampi = await site(
      recipePage("Lemon Shrimp Scampi", ["1 lb shrimp", "8 oz linguine"]),
    );
    await searchOf([
      { title: "Garlic Butter Shrimp - Quick Pan", url: pages.garlic },
      { title: "Shrimp Fried Rice - Wok Night", url: pages.rice },
      { title: "Honey Lime Shrimp Skewers - Grill Shelf", url: pages.skewers },
      { title: "Lemon Shrimp Scampi - Pasta Night", url: scampi },
    ]);
    const { result } = await run(SHRIMP_ASK, standInChat(SHRIMP_CHAT), {
      preferredSites: [new URL(pages.garlic).host],
      autoApprove: true,
    });
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.auto).toEqual([
      expect.objectContaining({ url: pages.garlic, state: "applied" }),
    ]);
    const { recipe } = await getRecipe(ctx, "garlic-butter-shrimp");
    expect(recipe.tags).toEqual(["main", "seafood"]);
  });

  it("coins no tag: a content with neither term nor use holds the imports bare", async () => {
    await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
    await createRecipe(ctx, {
      name: "Roast Chicken",
      date: 1_001,
      tags: ["main"],
    });
    await shrimpPages();
    expect(await knownTags(ctx, ["main", "seafood"])).toEqual(["main"]);
    const { result, records } = await run(SHRIMP_ASK, standInChat(SHRIMP_CHAT));
    /* `main` is in use; `seafood` is not, so it is never written. */
    expect(importInputs(records).map((input) => input.tags)).toEqual([
      ["main"],
      ["main"],
      ["main"],
    ]);
    expect(result.text).toContain("Each will be tagged main, from your ask");
  });

  it("holds an ask that states no course or ingredient as before, with no tags", async () => {
    await taggedBank();
    await shrimpPages();
    const { result, records } = await run(
      "3 recipes for my new wok",
      standInChat({
        ...SHRIMP_CHAT,
        intent_online_ask: { subject: "shrimp", count: 3, constraints: [] },
      }),
    );
    const inputs = importInputs(records);
    expect(inputs).toHaveLength(3);
    expect(inputs.every((input) => !("tags" in input))).toBe(true);
    expect(heldCalls(records).some((call) => call.held.tagsFromAsk)).toBe(
      false,
    );
    expect(result.text).not.toContain("tagged");
  });
});
