// @vitest-environment node
//
// 53e: the online plan's picks — never two of one dish (`closeDishName`,
// De1), the ask's constraints given to the pick with each page's
// ingredients and named in the answer (De4), a wish for variety kept out of
// the searches and said to the pick (De2), and the constraints searched one
// by one as well as together (De3). Roger's croquettes run
// (01M8NQHFVXWBG834E3ATGQNYHV) held three ham croquetas, one dish three
// times; these tests serve its shape on 127.0.0.1 and drive the plan with a
// stand-in model (never a real one).

import { mkdtemp, rm } from "fs-extra";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  ONLINE_INSPECT_MAX,
  ONLINE_PICK_MEETS_SCHEMA,
  ONLINE_PICK_SCHEMA,
  ONLINE_PICK_SYSTEM,
  ONLINE_PICK_VARIETY_LINE,
  ONLINE_REFUSED_FREE,
  ONLINE_SEARCH_GAP_MS,
  asksForVariety,
  checkMeets,
  checkPicks,
  checkedConstraints,
  constraintIngredients,
  constraintTerms,
  draftIngredientLines,
  fetchedNothing,
  ingredientSummary,
  pageUses,
  interleaveRows,
  negatedConstraint,
  onlineAnswer,
  searchGapMs,
  searchSpacing,
  splitConstraints,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import type { Wish } from "../websites/recipe-website/editor/controller/agent/wishes";
import { notRecipeFile } from "../websites/recipe-website/editor/controller/agent/intents/text";
import {
  heldCalls,
  meetsWords,
} from "../websites/recipe-website/editor/controller/agent/held";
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
import { paceKey, sourceUrlKey } from "recipe-website-common/util/roundupPage";
import { inspectUrl } from "../websites/recipe-website/editor/controller/curation/inspect";
import {
  siteResource,
  writeSiteDrop,
} from "../websites/recipe-website/editor/controller/jobs/queue";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const MODEL_URL = "http://model.test:11434";

/* ------------------------------------------------------------------ */
/* The readings in code                                                */
/* ------------------------------------------------------------------ */

describe("the constraints, read in code (53e)", () => {
  it("keeps a wish for variety out of what each recipe must meet (De2)", () => {
    expect(
      splitConstraints([
        "uses bechamel or roux gravy",
        "includes potatoes",
        "saltine crumb coating",
        "variety of mix-ins and methods",
      ]),
    ).toEqual({
      must: [
        "uses bechamel or roux gravy",
        "includes potatoes",
        "saltine crumb coating",
      ],
      variety: ["variety of mix-ins and methods"],
    });
    expect(asksForVariety("Grab three different recipes")).toBe(true);
    expect(asksForVariety("a variety of mix ins")).toBe(true);
    expect(asksForVariety("3 pulled pork recipes I don't already have")).toBe(
      false,
    );
  });

  it("reads variety only when it is about the recipes (review, De2-1)", () => {
    /* What one recipe must use stays a constraint: searched and lettered. */
    expect(asksForVariety("a mix of cheeses")).toBe(false);
    expect(asksForVariety("assorted berries")).toBe(false);
    expect(asksForVariety("various vegetables")).toBe(false);
    expect(
      splitConstraints(["a mix of cheeses", "variety of mix-ins and methods"]),
    ).toEqual({
      must: ["a mix of cheeses"],
      variety: ["variety of mix-ins and methods"],
    });
    /* About the recipes, or a variety word alone. */
    expect(asksForVariety("a variety of different mix ins and methods")).toBe(
      true,
    );
    expect(asksForVariety("different methods")).toBe(true);
    expect(asksForVariety("distinct styles")).toBe(true);
    expect(asksForVariety("varied")).toBe(true);
    expect(asksForVariety("a variety")).toBe(true);
    expect(asksForVariety("different from each other")).toBe(true);
    expect(asksForVariety(ASK)).toBe(true);
  });

  it("gives a negated constraint no search of its own (review, De3-1)", () => {
    expect(negatedConstraint("no dairy")).toBe(true);
    expect(negatedConstraint("without nuts")).toBe(true);
    expect(negatedConstraint("doesn't use eggs")).toBe(true);
    expect(negatedConstraint("dairy-free")).toBe(false);
    expect(negatedConstraint("includes potatoes")).toBe(false);
    expect(negatedConstraint("not too sweet")).toBe(true);
    /* The gap between two open-web searches: 0 under vitest. */
    expect(searchGapMs()).toBe(0);
    vi.stubEnv("RECIPE_SEARCH_GAP_MS", "");
    expect(searchGapMs()).toBe(ONLINE_SEARCH_GAP_MS);
    vi.stubEnv("RECIPE_SEARCH_GAP_MS", "-5");
    expect(searchGapMs()).toBe(ONLINE_SEARCH_GAP_MS);
  });

  it("searches a constraint's own words, not the read's framing (De3)", () => {
    expect(constraintTerms("uses bechamel or roux gravy")).toBe(
      "bechamel roux gravy",
    );
    expect(constraintTerms("includes potatoes")).toBe("potatoes");
    expect(constraintTerms("saltine crumb coating")).toBe(
      "saltine crumb coating",
    );
    expect(constraintTerms("in a slow cooker")).toBe("slow cooker");
    expect(constraintTerms("no dairy")).toBe("no dairy");
    expect(constraintTerms("with the")).toBe("with the");
  });

  it("takes search rows in turn from each list (De3)", () => {
    expect(
      interleaveRows([["a1", "a2", "a3"], ["b1"], [], ["d1", "d2"]]),
    ).toEqual(["a1", "b1", "d1", "a2", "d2", "a3"]);
    expect(interleaveRows([])).toEqual([]);
  });

  it("sums a page's ingredients for the pick, markup gone (De4)", () => {
    expect(
      ingredientSummary({
        ingredients: [
          { ingredient: '<Multiplyable baseNumber="2" /> lb russet potatoes' },
          "1 sleeve <b>saltine</b> crackers",
          { heading: "For the sauce" },
          { ingredient: `1 cup ${"very ".repeat(20)}thick béchamel` },
        ],
      }),
    ).toBe(
      `2 lb russet potatoes; 1 sleeve saltine crackers; ${`1 cup ${"very ".repeat(20)}`.slice(0, 59)}…`,
    );
    expect(ingredientSummary({})).toBe("");
  });

  it("reads which constraints a pick meets by letter or by its words (De4)", () => {
    const must = ["bechamel or roux gravy", "includes potatoes", "saltine"];
    expect(checkMeets(["B", "a", "C.", "Z", 3, "B"], must)).toEqual([0, 1, 2]);
    expect(checkMeets(["includes potatoes"], must)).toEqual([1]);
    expect(checkMeets(["A) bechamel"], must)).toEqual([0]);
    expect(checkMeets(["a: the gravy"], must)).toEqual([0]);
    /* Review, De4-1: words that start with a one-letter word are words. */
    const coating = [
      "uses bechamel or roux gravy",
      "includes potatoes",
      "saltine crumb coating",
    ];
    expect(checkMeets(["a saltine crumb coating"], coating)).toEqual([2]);
    expect(checkMeets(["potatoes", "C"], coating)).toEqual([1, 2]);
    expect(checkMeets(["a bechamel sauce"], coating)).toEqual([]);
    expect(checkMeets([], coating)).toEqual([]);
    /* Review, De4-2: no list is no judgement, not "meets none". */
    expect(checkMeets("A", must)).toBeUndefined();
    expect(checkMeets(undefined, must)).toBeUndefined();
    expect(
      checkPicks(
        {
          picks: [
            { n: 2, why: "potato", meets: ["B"] },
            { n: 2, why: "again", meets: ["A"] },
            { n: 1, why: "ham" },
          ],
        },
        3,
        3,
        must,
      ),
    ).toEqual([
      { n: 2, why: "potato", meets: [1] },
      { n: 1, why: "ham" },
    ]);
    /* Without constraints a pick carries no meets, as before. */
    expect(
      checkPicks({ picks: [{ n: 1, why: "x", meets: ["A"] }] }, 2, 2),
    ).toEqual([{ n: 1, why: "x" }]);
  });

  it("says what a pick meets and misses", () => {
    expect(meetsWords(["potatoes"], ["saltine coating"])).toBe(
      "Meets “potatoes”; misses “saltine coating”.",
    );
    expect(meetsWords(["a", "b"], [])).toBe("Meets “a”, “b”.");
    expect(meetsWords([], ["a"])).toBe("Misses “a”.");
    expect(meetsWords()).toBe("");
  });

  it("never reads a file as a page", () => {
    expect(
      notRecipeFile(
        "https://www.survivorlibrary.com/library/the_boston_cooking-school_cook_book-1913.pdf",
      ),
    ).toBe(true);
    expect(notRecipeFile("https://a.test/book.PDF?x=1")).toBe(true);
    expect(notRecipeFile("https://a.test/potato-croquettes/")).toBe(false);
    expect(notRecipeFile("https://a.test/pdf-recipes")).toBe(false);
  });

  it("names the same dish left out, and a constraint none meets", () => {
    const outcome: OnlineOutcome = {
      kind: "online",
      subject: "Thanksgiving croquettes",
      count: 3,
      constraints: ["includes potatoes", "saltine crumb coating"],
      proposed: [
        {
          url: "https://thenoshery.com/croquetas/",
          name: "Croquetas de Jamón | Ham Croquettes",
          meets: [],
          misses: ["includes potatoes", "saltine crumb coating"],
        },
      ],
      alike: [
        {
          url: "https://asassyspoon.com/ham-croquettes/",
          name: "Croquetas de Jamón (Ham Croquettes)",
          like: {
            url: "https://thenoshery.com/croquetas/",
            name: "Croquetas de Jamón | Ham Croquettes",
            site: "thenoshery.com",
          },
        },
      ],
      close: [],
      had: [],
    };
    const text = onlineAnswer(outcome, [], [], true);
    expect(text).toContain(
      "— thenoshery.com. Misses “includes potatoes”, “saltine crumb coating”.",
    );
    expect(text).toContain("**The same dish as one above** (left out):");
    expect(text).toContain(
      "- [Croquetas de Jamón (Ham Croquettes)](https://asassyspoon.com/ham-croquettes/) — asassyspoon.com, like “Croquetas de Jamón | Ham Croquettes” from thenoshery.com",
    );
    expect(text).toContain(
      "I found 1 of the 3 you asked for that you don't already have, each a different dish: 1 more page was the same dish as one of these.",
    );
    expect(text).toContain(
      "It does not meet “includes potatoes” or “saltine crumb coating”, as far as the pages show.",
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
    recipeYield: "18 croquettes",
    totalTime: "PT1H",
    recipeIngredient: ingredients,
    recipeInstructions: [
      { "@type": "HowToStep", text: "Make the filling and chill it." },
      { "@type": "HowToStep", text: "Shape, coat and fry." },
    ],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** A server on 127.0.0.1 answering `routes` by path; its origin. */
async function serve(
  routes: Record<
    string,
    (url: URL) => { type: string; body: string; status?: number }
  >,
): Promise<string> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const route = routes[url.pathname];
    if (!route) {
      response.writeHead(404).end("not found");
      return;
    }
    const { type, body, status = 200 } = route(url);
    response.writeHead(status, { "content-type": type }).end(body);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** One site per page (a port each, so a host each); their URLs by key. */
async function sitesOf(pages: Record<string, [string, string[]]>) {
  const sites = await Promise.all(
    Object.entries(pages).map(([key, [name, lines]]) =>
      serve({
        [`/${key}`]: () => ({
          type: "text/html",
          body: recipePage(name, lines),
        }),
      }).then((origin) => [key, `${origin}/${key}`] as const),
    ),
  );
  return Object.fromEntries(sites) as Record<string, string>;
}

/** A SearXNG stand-in: each query's rows by its exact words; the queries. */
async function searchOf(
  byQuery: Record<string, { title: string; url: string }[]>,
) {
  const queries: string[] = [];
  const origin = await serve({
    "/search": (url) => {
      const q = url.searchParams.get("q") ?? "";
      queries.push(q);
      return {
        type: "application/json",
        body: JSON.stringify({
          results: (byQuery[q] ?? []).map((row) => ({
            ...row,
            content: "croquettes",
          })),
        }),
      };
    },
  });
  vi.stubEnv("RECIPE_SEARCH_URL", origin);
  return queries;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "online-picks-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "online-picks-content-"));
  ctx = { contentDirectory };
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
  extra: Pick<AgentJobSpec, "wishes"> = {},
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
      }),
    { dir, mirror: null },
  );
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  return {
    result: outcome.result as AgentJobResult,
    records: transcriptRecords(text),
  };
}

const inspected = (records: TranscriptRecord[]) =>
  historyOf(records).flatMap((message) =>
    message.role === "assistant"
      ? message.toolCalls
          .filter((call) => call.name === "page_inspect")
          .map((call) => (call.input as { url: string }).url)
      : [],
  );
const heldUrls = (records: TranscriptRecord[]) =>
  heldCalls(records).map((call) => (call.input as { url: string }).url);

const ASK =
  "Find new recipes for Thanksgiving croquettes, I'm interested in ones that use a bechamel or roux gravy, potatoes, and a variety of different mix ins and methods. I'm also interested in using saltine crumbs for the coating. Grab three different recipes if you can find them";
/**
 * 60b (Db1): Roger's ask attaches its first three wishes to the recipe
 * ("ones that use …"), so a first search holds every pick to the bechamel
 * or roux and the potatoes. The 53e–56e pins below are about weighing
 * wishes that are nice — close picks marked with what they miss — so they
 * run the same ask in a preference's words; 60b's own pins run `ASK`.
 */
const NICE_ASK = ASK.replace(
  "I'm interested in ones that use a bechamel",
  "I'm interested in a bechamel",
);
/* Claude's read of the ask in Roger's run (its query shows it). */
const READ = {
  subject: "Thanksgiving croquettes",
  count: 3,
  constraints: [
    "uses bechamel or roux gravy",
    "includes potatoes",
    "saltine crumb coating",
    "variety of mix-ins and methods",
  ],
};
/* 58g (Dg3): with two constraints or more, the subject's query is bare
 * (before: "Thanksgiving croquettes recipe bechamel roux gravy potatoes
 * saltine crumb coating", the 19-word kind a degraded engine reads by its
 * first word); each constraint keeps its own search. */
const MAIN = "Thanksgiving croquettes recipe";
const BY_ROUX = "Thanksgiving croquettes bechamel roux gravy recipe";
const BY_POTATO = "Thanksgiving croquettes potatoes recipe";
const BY_SALTINE = "Thanksgiving croquettes saltine crumb coating recipe";
/* The saltine search for qwen's read of k (`K_READ`). */
const BY_SALTINE_K = "Thanksgiving croquettes saltine crumbs coating recipe";
/* 62e review (De4-1): the dish first, the first search for more. */
const DISH_FIRST = "croquettes Thanksgiving recipe";

const HAM = ["3 tbsp butter", "3/4 cup flour", "8 oz ham", "1 cup milk"];

const kCase = () => {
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
  ).find((entry) => entry.id === "k");
  if (found?.kind !== "new-imports") throw new Error("no case k");
  return found;
};

async function scoreK(records: TranscriptRecord[]) {
  const k = kCase();
  return checkNewImports({
    calls: callRecords(historyOf(records)),
    count: k.count,
    sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
    existing: new Map(),
    bank: (await readAllRecipeRows(ctx)).map(({ slug, name }) => ({
      slug,
      name,
    })),
    commits: 0,
    ...(k.minCount !== undefined ? { minCount: k.minCount } : {}),
    ...(k.distinct ? { distinct: true } : {}),
    ...(k.mustUse ? { mustUse: k.mustUse } : {}),
  });
}

describe("online: distinct picks that meet the ask (53e)", () => {
  it("never holds two of one dish, searches each constraint, and weighs them in the pick", async () => {
    /* Roger's own: a plain "Potato Croquettes" page would be close to it. */
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const at = await sitesOf({
      noshery: [
        "Croquetas de Jamón | Ham Croquettes",
        [...HAM, "1 sleeve saltine crackers"],
      ],
      laylita: ["Spanish Ham Croquettes (Croquetas de Jamón)", HAM],
      sassy: ["Croquetas de Jamón (Ham Croquettes)", HAM],
      /* A title that does not give the dish away: read, then left out. */
      party: ["Ham Croquettes", HAM],
      turkey: [
        "Turkey and Gravy Croquettes",
        [
          "2 cups mashed potatoes",
          "2 cups turkey",
          "1/4 cup flour",
          "1 cup gravy",
        ],
      ],
      mashed: [
        "Leftover Mashed Potato Croquettes",
        [
          "3 cups mashed potatoes",
          "1 cup cheddar",
          "1 sleeve saltines, crushed",
        ],
      ],
      sweet: [
        "Sweet Potato Croquettes with Pecans",
        ["2 sweet potatoes", "1/2 cup pecans", "1 cup panko"],
      ],
    });
    const queries = await searchOf({
      /* The subject's query: what Roger's run found — three ham croquetas. */
      [MAIN]: [
        {
          title: "Croquetas de Jamon - Ham Croquettes | The Noshery",
          url: at.noshery,
        },
        {
          title: "Spanish Ham Croquettes (Croquetas de Jamón) - Laylita.com",
          url: at.laylita,
        },
        {
          title: "Croquetas de Jamón (Cuban Ham Croquettes) - A Sassy Spoon®",
          url: at.sassy,
        },
        /* A whole cookbook as a PDF is never read. */
        {
          title: "The Boston Cooking-School Cook Book",
          url: "http://127.0.0.1:9/the_boston_cooking-school_cook_book-1913.pdf",
        },
      ],
      [BY_ROUX]: [{ title: "Turkey and Gravy Croquettes", url: at.turkey }],
      [BY_POTATO]: [
        { title: "Leftover Mashed Potato Croquettes", url: at.mashed },
        { title: "Sweet Potato Croquettes with Pecans", url: at.sweet },
      ],
      [BY_SALTINE]: [{ title: "Party Bites | A Blog", url: at.party }],
    });

    const { chat, calls } = standInChat({
      intent_online_ask: READ,
      intent_online_pick: {
        picks: [
          { n: 3, why: "potato, saltine coating", meets: ["B", "C"] },
          { n: 2, why: "a roux and gravy, with turkey", meets: ["A", "B"] },
          { n: 4, why: "sweet potato and pecans", meets: ["B"] },
          { n: 1, why: "ham", meets: ["A", "C"] },
        ],
      },
    });
    const { result, records } = await run(NICE_ASK, chat);
    expect(result.stopReason).toBe("done");

    /* De3: the subject's query (bare since 58g), then one per constraint;
     * never the variety. */
    expect(queries).toEqual([MAIN, BY_ROUX, BY_POTATO, BY_SALTINE]);
    expect(queries.some((query) => /variety|mix/.test(query))).toBe(false);

    /* De1: the laylita and sassy titles name the noshery's dish: never
     * read. The party page's read name does: read, left out. */
    expect(inspected(records)).toEqual([
      at.noshery,
      at.turkey,
      at.mashed,
      at.party,
      at.sweet,
    ]);
    const outcome = result.outcome as OnlineOutcome;
    const said = JSON.stringify(historyOf(records));
    expect(said).toMatch(
      /Leaving out “Ham Croquettes” on [^:]+:\d+: the same dish as “Croquetas de Jamón \| Ham Croquettes”/,
    );

    /* De4: the pick saw the constraints, lettered, the variety, and the
     * ingredients — and only the four distinct pages. */
    const pick = calls.find(
      (call) => call.schemaName === "intent_online_pick",
    )!;
    expect(pick.schema).toEqual(ONLINE_PICK_MEETS_SCHEMA);
    expect(pick.system).toContain("lettered (A, B, …)");
    expect(pick.system).toContain(ONLINE_PICK_VARIETY_LINE);
    expect(pick.user).toContain(
      [
        "What each recipe must meet:",
        "A. uses bechamel or roux gravy",
        "B. includes potatoes",
        "C. saltine crumb coating",
        "",
        "Different from each other: variety of mix-ins and methods.",
      ].join("\n"),
    );
    expect(pick.user).toContain(
      "Ingredients: 3 cups mashed potatoes; 1 cup cheddar; 1 sleeve saltines, crushed",
    );
    expect(pick.user.match(/^\d+\. /gm)).toHaveLength(4);
    expect(pick.user).not.toContain("Spanish Ham Croquettes");

    /* Three held imports, the model's picks, each a different dish. */
    expect(heldUrls(records)).toEqual([at.mashed, at.turkey, at.sweet]);
    expect(outcome.proposed.map((item) => item.meets)).toEqual([
      ["includes potatoes", "saltine crumb coating"],
      ["uses bechamel or roux gravy", "includes potatoes"],
      ["includes potatoes"],
    ]);
    expect(outcome.proposed[2]).toMatchObject({
      why: "sweet potato and pecans",
      misses: ["uses bechamel or roux gravy", "saltine crumb coating"],
    });
    expect(outcome.constraints).toEqual([
      "uses bechamel or roux gravy",
      "includes potatoes",
      "saltine crumb coating",
    ]);
    expect(result.text).toContain(
      "potato, saltine coating. Meets “includes potatoes”, “saltine crumb coating”; misses “uses bechamel or roux gravy”.",
    );
    /* Review, De1-2: the ham page the three repeat was the pick's fourth,
     * not proposed — so none is listed as "the same dish as one above". */
    expect(outcome).not.toHaveProperty("alike");
    expect(result.text).not.toContain("The same dish as one above");
    expect(result.text).not.toContain("Heads up");

    /* Case k's scorer passes on it. */
    expect(await scoreK(records)).toEqual({ matched: true, notes: [] });
  });

  it("holds one of a dish and says why it found fewer (Roger's run)", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const at = await sitesOf({
      noshery: [
        "Croquetas de Jamón | Ham Croquettes",
        [...HAM, "1 sleeve saltine crackers"],
      ],
      laylita: ["Spanish Ham Croquettes (Croquetas de Jamón)", HAM],
      sassy: ["Croquetas de Jamón (Ham Croquettes)", HAM],
    });
    await searchOf({
      [MAIN]: [
        /* Titles that hide the dish: each is read and its name compared. */
        { title: "Noshery croquetas", url: at.noshery },
        { title: "Laylita's croquetas", url: at.laylita },
        { title: "Sassy croquetas", url: at.sassy },
      ],
    });
    const { chat, calls } = standInChat({
      intent_online_ask: READ,
      intent_online_pick: {
        picks: [{ n: 1, why: "ham", meets: ["A", "C"] }],
      },
    });
    const { result, records } = await run(NICE_ASK, chat);

    expect(inspected(records)).toEqual([at.noshery, at.laylita, at.sassy]);
    expect(heldUrls(records)).toEqual([at.noshery]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.alike?.map((item) => item.url)).toEqual([
      at.laylita,
      at.sassy,
    ]);
    /* A check, not a choice: one page for three asked. No reason kept, so
     * the curator never approves it itself (53b, Db1). */
    const pick = calls.find(
      (call) => call.schemaName === "intent_online_pick",
    )!;
    expect(pick.user).toContain("Pick: 1");
    expect(outcome.proposed[0]).not.toHaveProperty("why");
    expect(outcome.proposed[0]).toMatchObject({
      meets: ["uses bechamel or roux gravy", "saltine crumb coating"],
      misses: ["includes potatoes"],
    });
    expect(result.text).toContain(
      "I found 1 of the 3 you asked for that you don't already have, each a different dish: 2 more pages were the same dish as one of these.",
    );
    expect(result.text).toContain(
      "It does not meet “includes potatoes”, as far as the pages show.",
    );
    /* Case k still fails it: no potato. */
    const scored = await scoreK(records);
    expect(scored.matched).toBe(false);
    expect(scored.notes).toEqual([
      "Croquetas de Jamón | Ham Croquettes: its ingredients name no “potato”",
    ]);
  });

  it("asks the pick as before when the ask names no constraints", async () => {
    await createRecipe(ctx, { name: "Pulled Pork", date: 1_000 });
    const at = await sitesOf({
      carolina: ["Carolina Pulled Pork", ["4 lb pork shoulder"]],
      tacos: ["Pulled Pork Tacos", ["2 lb pork", "tortillas"]],
      oven: ["Oven Pulled Pork Shoulder", ["4 lb pork shoulder"]],
      sandwiches: ["Slow Cooker Pulled Pork Sandwiches", ["4 lb pork", "buns"]],
    });
    const queries = await searchOf({
      "pulled pork recipe": [
        { title: "Carolina Pulled Pork", url: at.carolina },
        { title: "Pulled Pork Tacos", url: at.tacos },
        { title: "Oven Pulled Pork Shoulder", url: at.oven },
        { title: "Slow Cooker Pulled Pork Sandwiches", url: at.sandwiches },
      ],
    });
    const { chat, calls } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 3, constraints: [] },
      intent_online_pick: {
        picks: [
          { n: 2, why: "tacos" },
          { n: 1, why: "vinegar" },
          { n: 4, why: "sandwiches" },
        ],
      },
    });
    const { result, records } = await run(
      "3 pulled pork recipes I don't already have",
      chat,
    );
    expect(queries[0]).toBe("pulled pork recipe");
    const pick = calls.find(
      (call) => call.schemaName === "intent_online_pick",
    )!;
    expect(pick.schema).toEqual(ONLINE_PICK_SCHEMA);
    expect(pick.system).toBe(ONLINE_PICK_SYSTEM);
    expect(pick.user).not.toContain("Ingredients:");
    expect(pick.user).not.toContain("must meet");
    expect(heldUrls(records)).toEqual([at.tacos, at.carolina, at.sandwiches]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome).not.toHaveProperty("constraints");
    expect(outcome.proposed.every((item) => !("meets" in item))).toBe(true);
    expect(result.text).not.toContain("Meets");
  });

  it("weighs a single constraint without a second search", async () => {
    await createRecipe(ctx, { name: "Pulled Pork", date: 1_000 });
    const at = await sitesOf({
      carolina: ["Carolina Pulled Pork", ["4 lb pork shoulder"]],
      tacos: ["Pulled Pork Tacos", ["2 lb pork", "tortillas"]],
    });
    const queries = await searchOf({
      "pulled pork recipe slow cooker": [
        { title: "Carolina Pulled Pork", url: at.carolina },
        { title: "Pulled Pork Tacos", url: at.tacos },
      ],
    });
    const { chat, calls } = standInChat({
      intent_online_ask: {
        subject: "pulled pork",
        count: 2,
        constraints: ["slow cooker"],
      },
      intent_online_pick: {
        picks: [
          { n: 2, why: "tacos", meets: [] },
          { n: 1, why: "carolina", meets: ["A"] },
        ],
      },
    });
    const { result, records } = await run(
      "2 slow cooker pulled pork recipes I don't already have",
      chat,
    );
    /* One constraint: the one query, then the second search for too few. */
    expect(queries).toEqual([
      "pulled pork recipe slow cooker",
      "best pulled pork recipe",
    ]);
    expect(
      calls.find((call) => call.schemaName === "intent_online_pick")!.user,
    ).toContain("A. slow cooker");
    /* The check's order is the model's; no reason kept (Db1). */
    expect(heldUrls(records)).toEqual([at.tacos, at.carolina]);
    expect(result.text).toContain("Misses “slow cooker”.");
    expect(result.text).toContain("Meets “slow cooker”.");
    expect(
      (result.outcome as OnlineOutcome).proposed.some((item) => item.why),
    ).toBe(false);
  });

  it("leaves a pick unjudged when the model names no meets (review, De4-2)", async () => {
    await createRecipe(ctx, { name: "Pulled Pork", date: 1_000 });
    const at = await sitesOf({
      carolina: ["Carolina Pulled Pork", ["4 lb pork shoulder"]],
      tacos: ["Pulled Pork Tacos", ["2 lb pork", "tortillas"]],
    });
    await searchOf({
      "pulled pork recipe slow cooker": [
        { title: "Carolina Pulled Pork", url: at.carolina },
        { title: "Pulled Pork Tacos", url: at.tacos },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "pulled pork",
        count: 2,
        constraints: ["slow cooker"],
      },
      /* No `meets` at all, and one that is not a list. */
      intent_online_pick: {
        picks: [
          { n: 2, why: "tacos" },
          { n: 1, why: "carolina", meets: "A" },
        ],
      },
    });
    const { result, records } = await run(
      "2 slow cooker pulled pork recipes I don't already have",
      chat,
    );
    expect(heldUrls(records)).toEqual([at.tacos, at.carolina]);
    const outcome = result.outcome as OnlineOutcome;
    expect(
      outcome.proposed.every((item) => !("meets" in item || "misses" in item)),
    ).toBe(true);
    /* Nothing made up: no "Misses", no "None of them meets". */
    expect(result.text).not.toContain("Misses");
    expect(result.text).not.toContain("does not meet");
    expect(result.text).not.toContain("None of them meets");
  });

  it("lets a page of the same dish stand in when its twin will not import (review, De1-2)", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const at = await sitesOf({
      laylita: ["Spanish Ham Croquettes (Croquetas de Jamón)", HAM],
      sassy: ["Croquetas de Jamón (Ham Croquettes)", HAM],
      turkey: [
        "Turkey and Gravy Croquettes",
        ["2 cups mashed potatoes", "2 cups turkey", "1 cup gravy"],
      ],
    });
    /* The Noshery's page reads once, then is gone: its dry run fails. */
    let nosheryHits = 0;
    const noshery = `${await serve({
      "/noshery": () =>
        nosheryHits++ === 0
          ? {
              type: "text/html",
              body: recipePage("Croquetas de Jamón | Ham Croquettes", [
                ...HAM,
                "1 sleeve saltine crackers",
              ]),
            }
          : { type: "text/plain", body: "gone", status: 404 },
    })}/noshery`;
    await searchOf({
      [MAIN]: [
        {
          title: "Croquetas de Jamon - Ham Croquettes | The Noshery",
          url: noshery,
        },
        /* Both left out unread by their titles. */
        {
          title: "Spanish Ham Croquettes (Croquetas de Jamón) - Laylita.com",
          url: at.laylita,
        },
        {
          title: "Croquetas de Jamón (Cuban Ham Croquettes) - A Sassy Spoon®",
          url: at.sassy,
        },
        { title: "Turkey and Gravy Croquettes", url: at.turkey },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: READ,
      intent_online_pick: {
        picks: [
          { n: 1, why: "ham", meets: ["A", "C"] },
          { n: 2, why: "turkey", meets: ["A", "B"] },
        ],
      },
    });
    const { result, records } = await run(NICE_ASK, chat);

    /* Laylita is read only once The Noshery's dry run failed, and held in
     * its place, unjudged; A Sassy Spoon stays left out, beside Laylita.
     * 56e (De3): the check orders its pages, so the turkey page, whose
     * lines name potatoes, is held first. */
    expect(inspected(records)).toEqual([noshery, at.turkey, at.laylita]);
    expect(heldUrls(records)).toEqual([at.turkey, at.laylita]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed.map((item) => item.url)).toEqual([
      at.turkey,
      at.laylita,
    ]);
    expect(outcome.proposed[1]).not.toHaveProperty("meets");
    expect(outcome.alike).toEqual([
      {
        url: at.sassy,
        name: "Croquetas de Jamón (Cuban Ham Croquettes)",
        like: {
          url: at.laylita,
          name: "Spanish Ham Croquettes (Croquetas de Jamón)",
          site: expect.any(String),
        },
      },
    ]);
    expect(result.text).toContain(
      "I found 2 of the 3 you asked for that you don't already have, each a different dish: 1 more page was the same dish as one of these.",
    );
  });

  it("leaves out a stand-in whose page can't show a must, on Roger's own words (60b, Db4)", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const at = await sitesOf({
      laylita: ["Spanish Ham Croquettes (Croquetas de Jamón)", HAM],
      sassy: ["Croquetas de Jamón (Ham Croquettes)", HAM],
      turkey: [
        "Turkey and Gravy Croquettes",
        ["2 cups mashed potatoes", "2 cups turkey", "1 cup gravy"],
      ],
    });
    /* The Noshery's page, with potatoes here, reads once, then is gone. */
    let nosheryHits = 0;
    const noshery = `${await serve({
      "/noshery": () =>
        nosheryHits++ === 0
          ? {
              type: "text/html",
              body: recipePage("Croquetas de Jamón | Ham Croquettes", [
                ...HAM,
                "2 cups mashed potatoes",
                "1 sleeve saltine crackers",
              ]),
            }
          : { type: "text/plain", body: "gone", status: 404 },
    })}/noshery`;
    await searchOf({
      [MAIN]: [
        {
          title: "Croquetas de Jamon - Ham Croquettes | The Noshery",
          url: noshery,
        },
        {
          title: "Spanish Ham Croquettes (Croquetas de Jamón) - Laylita.com",
          url: at.laylita,
        },
        {
          title: "Croquetas de Jamón (Cuban Ham Croquettes) - A Sassy Spoon®",
          url: at.sassy,
        },
        { title: "Turkey and Gravy Croquettes", url: at.turkey },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: READ,
      intent_online_pick: {
        picks: [
          { n: 1, why: "ham and potatoes", meets: ["A", "B", "C"] },
          { n: 2, why: "turkey", meets: ["A", "B"] },
        ],
      },
    });
    const { result, records } = await run(ASK, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.wishes?.map((wish) => [wish.text, wish.kind])).toEqual([
      ["uses bechamel or roux gravy", "must"],
      ["includes potatoes", "must"],
      ["saltine crumb coating", "nice"],
      ["variety of mix-ins and methods", "nice"],
    ]);
    /* The Noshery's dry run fails; Laylita stands in, unjudged, and its
     * lines show neither must (a roux is no line the code reads: Db4), so
     * it is left out, never held. */
    expect(inspected(records).slice(0, 3)).toEqual([
      noshery,
      at.turkey,
      at.laylita,
    ]);
    expect(heldUrls(records)).toEqual([at.turkey]);
    expect(outcome.unfit?.[0]).toEqual({
      url: at.laylita,
      name: "Spanish Ham Croquettes (Croquetas de Jamón)",
      misses: ["uses bechamel or roux gravy", "includes potatoes"],
    });
    expect(result.text).toContain(
      "its page doesn't show “uses bechamel or roux gravy” or “includes potatoes”",
    );
  });

  it("reads a page whose title shares only a kept name's prefix (review, De1-1)", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const at = await sitesOf({
      mashed: [
        "Thanksgiving Leftovers: Mashed Potato Croquettes",
        ["3 cups mashed potatoes", "1 cup cheddar"],
      ],
      turkey: ["Turkey Croquettes", ["2 cups turkey", "1 cup mashed potatoes"]],
    });
    await searchOf({
      "Thanksgiving croquettes recipe": [
        {
          title: "Thanksgiving Leftovers: Mashed Potato Croquettes | Blog A",
          url: at.mashed,
        },
        {
          title: "Thanksgiving Leftovers - Turkey Croquettes | Blog B",
          url: at.turkey,
        },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "Thanksgiving croquettes",
        count: 2,
        constraints: [],
      },
    });
    const { result, records } = await run(
      "2 Thanksgiving croquettes recipes I don't already have",
      chat,
    );
    expect(inspected(records)).toEqual([at.mashed, at.turkey]);
    expect(heldUrls(records)).toEqual([at.mashed, at.turkey]);
    expect(result.outcome).not.toHaveProperty("alike");
  });

  it("searches no negated constraint, and spaces the open-web searches (review, De3)", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    vi.stubEnv("RECIPE_SEARCH_GAP_MS", "150");
    /* 67t: the spacing is read where it is decided, on a fake clock that
     * moves only by the waits it asks for, and the stand-in's arrival
     * times are not timed at all: they once read 119 ms of a 150 ms gap on
     * a loaded runner. Every open search after the first asks for the
     * whole gap, and with no gap it asks for none. */
    let clock = 1_000_000;
    const waits: number[] = [];
    vi.spyOn(searchSpacing, "now").mockImplementation(() => clock);
    vi.spyOn(searchSpacing, "pause").mockImplementation(async (ms) => {
      waits.push(ms);
      if (ms > 0) clock += ms;
    });
    const queries = await searchOf({});
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "Thanksgiving croquettes",
        count: 3,
        constraints: ["no dairy", "includes potatoes", "saltine crumb coating"],
      },
    });
    const { result } = await run(
      "3 Thanksgiving croquettes with potatoes and a saltine coating, no dairy",
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(queries).toEqual([
      /* 58g (Dg3): bare with two constraints or more. */
      "Thanksgiving croquettes recipe",
      "Thanksgiving croquettes potatoes recipe",
      "Thanksgiving croquettes saltine crumb coating recipe",
      "best Thanksgiving croquettes recipe",
    ]);
    expect(waits).toEqual([150, 150, 150]);
  });
});

/* ------------------------------------------------------------------ */
/* 53f: when web search is down                                        */
/* ------------------------------------------------------------------ */

/** SearXNG on 2026-11-30: nothing from its own engines, two named down. */
const UNRESPONSIVE = [
  ["duckduckgo", "CAPTCHA"],
  ["google cse", "Suspended: too many requests"],
];

/**
 * A SearXNG stand-in whose default engines are down: `{results: []}` with
 * `unresponsive_engines` unless `engines=` is sent, and then `byEngines`'
 * rows for the query; every request's parameters.
 */
async function downSearch(
  byEngines: Record<string, { title: string; url: string }[]> = {},
) {
  const asked: URLSearchParams[] = [];
  const origin = await serve({
    "/search": (url) => {
      asked.push(url.searchParams);
      const named = url.searchParams.has("engines");
      return {
        type: "application/json",
        body: JSON.stringify({
          results: named
            ? (byEngines[url.searchParams.get("q") ?? ""] ?? [])
            : [],
          unresponsive_engines: named ? [] : UNRESPONSIVE,
        }),
      };
    },
  });
  vi.stubEnv("RECIPE_SEARCH_URL", origin);
  vi.stubEnv("RECIPE_SEARCH_ENGINES", "");
  vi.stubEnv("RECIPE_SEARCH_FALLBACK_ENGINES", "");
  return asked;
}

describe("online: when web search is down (53f)", () => {
  it("says web search returned nothing, flags the outcome, and case e says why", async () => {
    await createRecipe(ctx, { name: "Pulled Pork", date: 1_000 });
    const asked = await downSearch();
    const { chat } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 3, constraints: [] },
    });
    const { result, records } = await run(
      "3 pulled pork recipes I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    /* Each search asked twice: SearXNG's engines, then the fallback's. */
    expect(
      asked.map((params) => [params.get("q"), params.get("engines")]),
    ).toEqual([
      ["pulled pork recipe", null],
      ["pulled pork recipe", "bing,brave,yahoo"],
      ["best pulled pork recipe", null],
      ["best pulled pork recipe", "bing,brave,yahoo"],
    ]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.searchDown).toBe(true);
    expect(outcome.unresponsive).toEqual([
      { engine: "duckduckgo", reason: "CAPTCHA" },
      { engine: "google cse", reason: "Suspended: too many requests" },
    ]);
    expect(outcome.proposed).toEqual([]);
    expect(inspected(records)).toEqual([]);
    expect(result.text).toContain(
      "Web search returned nothing for “pulled pork”, so I could not look for new recipes. That is not “you have them all”",
    );
    expect(result.text).toContain(
      "the search service says these engines did not answer: duckduckgo (CAPTCHA), google cse (Suspended: too many requests)",
    );
    expect(result.text).not.toContain("I found no new");
    expect(result.text).not.toContain("0 of the 3");
    /* The runner's reason is the search, not "0 imports proposed". */
    const scored = checkNewImports({
      calls: callRecords(historyOf(records)),
      count: 3,
      sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
      existing: new Map(),
      bank: [{ slug: "pulled-pork", name: "Pulled Pork" }],
      commits: 0,
      outcome: result.outcome,
    });
    expect(scored.matched).toBe(false);
    expect(scored.notes).toEqual([
      "web search returned nothing (down: duckduckgo (CAPTCHA), google cse (Suspended: too many requests))",
    ]);
  });

  it("finds the pages through the fallback engines, and is no search-down run", async () => {
    await createRecipe(ctx, { name: "Pulled Pork", date: 1_000 });
    const at = await sitesOf({
      carolina: ["Carolina Pulled Pork", ["4 lb pork shoulder"]],
      tacos: ["Pulled Pork Tacos", ["2 lb pork", "tortillas"]],
      sandwiches: ["Slow Cooker Pulled Pork Sandwiches", ["4 lb pork", "buns"]],
    });
    const asked = await downSearch({
      "pulled pork recipe": [
        { title: "Carolina Pulled Pork", url: at.carolina },
        { title: "Pulled Pork Tacos", url: at.tacos },
        { title: "Slow Cooker Pulled Pork Sandwiches", url: at.sandwiches },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 3, constraints: [] },
    });
    const { result, records } = await run(
      "3 pulled pork recipes I don't already have",
      chat,
    );
    expect(asked[1].get("engines")).toBe("bing,brave,yahoo");
    expect(heldUrls(records)).toEqual([at.carolina, at.tacos, at.sandwiches]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome).not.toHaveProperty("searchDown");
    expect(outcome).not.toHaveProperty("unresponsive");
    expect(result.text).not.toContain("Web search returned nothing");
  });

  /* Some engines answer and some refuse, and so do some sites: the run finds
   * a page and is short, and "I found 1 of the 3" alone read as if there were
   * no more to find. */
  it("names the engines and sites that refused when only some results came back", async () => {
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    const at = await sitesOf({
      carolina: ["Carolina Pulled Pork", ["4 lb pork shoulder"]],
    });
    const refused = await refusingSite("smoked");
    const { hostname } = new URL(refused);
    const origin = await serve({
      "/search": () => ({
        type: "application/json",
        body: JSON.stringify({
          results: [
            { title: "Smoked Pulled Pork", url: refused },
            { title: "Carolina Pulled Pork", url: at.carolina },
          ],
          unresponsive_engines: [
            ["brave", "Suspended: too many requests"],
            ["yahoo", "timeout"],
          ],
        }),
      }),
    });
    vi.stubEnv("RECIPE_SEARCH_URL", origin);
    const { chat } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 3, constraints: [] },
    });
    const { result, records } = await run(
      "3 pulled pork recipes I don't already have",
      chat,
    );
    expect(heldUrls(records)).toEqual([at.carolina]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome).not.toHaveProperty("searchDown");
    expect(outcome.unresponsive).toEqual([
      { engine: "brave", reason: "Suspended: too many requests" },
      { engine: "yahoo", reason: "timeout" },
    ]);
    expect(outcome.refusedSites).toHaveLength(1);
    expect(outcome.refusedSites?.[0].status).toBe(402);
    expect(outcome.refusedSites?.[0].site).toContain(hostname);
    expect(result.text).toContain(
      "I found 1 of the 3 you asked for that you don't already have. Brave (too many requests) refused some of my searches, and Yahoo (timeout) did not answer some of my searches, so there may be more to find. ",
    );
    expect(result.text).toContain("would not let me read its recipes.");
    /* The case runner reads no failed search into it. */
    expect(searchDownReason(outcome)).toBeUndefined();
  });

  it("says nothing of an engine or a site that refused when it found them all", async () => {
    await createRecipe(ctx, { name: "Beef Stew", date: 1_000 });
    const at = await sitesOf({
      carolina: ["Carolina Pulled Pork", ["4 lb pork shoulder"]],
    });
    const refused = await refusingSite("smoked");
    const origin = await serve({
      "/search": () => ({
        type: "application/json",
        body: JSON.stringify({
          results: [
            { title: "Smoked Pulled Pork", url: refused },
            { title: "Carolina Pulled Pork", url: at.carolina },
          ],
          unresponsive_engines: [["brave", "Suspended: too many requests"]],
        }),
      }),
    });
    vi.stubEnv("RECIPE_SEARCH_URL", origin);
    const { chat } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 1, constraints: [] },
    });
    const { result } = await run(
      "1 pulled pork recipe I don't already have",
      chat,
    );
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed).toHaveLength(1);
    expect(outcome).not.toHaveProperty("unresponsive");
    expect(outcome).not.toHaveProperty("refusedSites");
    expect(result.text).not.toContain("Heads up");
  });
});

/* ------------------------------------------------------------------ */
/* 53g: the w03 rerun's misses (qwen3.5:9b, 2026-11-30)                */
/* ------------------------------------------------------------------ */

/**
 * A SearXNG stand-in that reads `pageno` (53g, Dg4): rows by "<q>" for the
 * first page and "<q>#<n>" for a later one; every ask, keyed the same way.
 */
async function pagedSearchOf(
  byKey: Record<string, { title: string; url: string }[]>,
) {
  const asked: string[] = [];
  const origin = await serve({
    "/search": (url) => {
      const q = url.searchParams.get("q") ?? "";
      const page = Number(url.searchParams.get("pageno") ?? "1");
      const key = page > 1 ? `${q}#${page}` : q;
      asked.push(key);
      return {
        type: "application/json",
        body: JSON.stringify({
          results: (byKey[key] ?? []).map((row) => ({
            ...row,
            content: "pulled pork",
          })),
        }),
      };
    },
  });
  vi.stubEnv("RECIPE_SEARCH_URL", origin);
  return asked;
}

/** A site that answers every read 402, as Allrecipes and Serious Eats do. */
async function refusingSite(key: string): Promise<string> {
  const origin = await serve({
    [`/${key}`]: () => ({
      type: "text/html",
      body: "<html><body>Payment Required</body></html>",
      status: 402,
    }),
  });
  return `${origin}/${key}`;
}

/** Case e's scorer, as the runner calls it, on the run's records. */
async function scoreE(records: TranscriptRecord[], outcome: unknown) {
  return checkNewImports({
    calls: callRecords(historyOf(records)),
    count: 3,
    sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
    existing: new Map(),
    bank: (await readAllRecipeRows(ctx)).map(({ slug, name }) => ({
      slug,
      name,
    })),
    commits: 0,
    outcome,
  });
}

/* The k rerun's pages (run 01M8PAJJM7RWWWRDK3NXXB3YPS), their ingredient
 * lines as the pages gave them. */
const K_PAGES: Record<string, [string, string[]]> = {
  pioneer: [
    "Turkey Croquettes",
    [
      "2 c. cold leftover mashed potatoes",
      "1/2 c. shredded mozzarella cheese",
      "3/4 c. all-purpose flour",
      "3 large eggs",
      "1 1/2 c. very finely chopped cooked turkey",
      "1 c. leftover stuffing",
      "1 c. seasoned dried breadcrumbs",
      "1/2 c. leftover gravy, warmed",
    ],
  ],
  dennis: [
    "Diner Style Turkey Croquettes",
    [
      "2 cups turkey (finely chopped)",
      "2 cups Stuffing cubes",
      "1/2 cup celery (finely minced)",
      "1/2 cup carrots (finely minced)",
      "4 oz butter",
      "2 cups chicken stock",
      "1 cup flour",
      "1/2 cup milk",
      "1 cup seasoned bread crumbs",
    ],
  ],
  loaded: [
    "Loaded Potato Croquettes",
    [
      "1 cup leftover mashed potatoes",
      "1/2 cup grated Cheddar",
      "1/2 cup finely diced ham",
      "1/2 cup all-purpose flour",
      "2 large eggs, beaten",
      "2/3 cup panko breadcrumbs",
    ],
  ],
  cheap: [
    "Thanksgiving Croquettes",
    [
      "2 cups diced turkey",
      "2 cups mashed potatoes",
      "2 cups leftover stuffing",
      "2 large eggs, lightly beaten",
      "Flour",
      "Panko breadcrumbs",
    ],
  ],
  skinny: [
    "Baked Turkey Croquettes",
    [
      "12 oz cooked turkey breast",
      "3 medium potatoes (peeled, cooked and mashed)",
      "3/4 cup chicken broth",
      "1/2 cup seasoned whole wheat bread crumbs",
      "1 egg",
    ],
  ],
  stuffing: [
    "Crispy Gluten-Free Stuffing Croquettes with Gooey Cheese Centers",
    ["4 cups gluten-free stuffing", "4 oz mozzarella", "2 eggs"],
  ],
};
/* qwen3.5:9b's read of k in that run: its answer's constraint words. */
const K_READ = {
  subject: "Thanksgiving croquettes",
  count: 3,
  constraints: ["bechamel or roux gravy", "potatoes", "saltine crumbs coating"],
};
/* 58g (Dg3): bare, as `MAIN`. */
const K_MAIN = "Thanksgiving croquettes recipe";

describe("the constraints read in code (53g, Dg5)", () => {
  it("reads an ingredient's constraint from the page's own lines", () => {
    expect(constraintIngredients("potatoes")).toEqual(["potatoes"]);
    expect(constraintIngredients("includes potatoes")).toEqual(["potatoes"]);
    expect(constraintIngredients("bacon or ham")).toEqual(["bacon", "ham"]);
    /* The model's: negated, a property, made in the recipe, too long. */
    for (const constraint of [
      "no dairy",
      "dairy-free",
      "vegan",
      "quick",
      "bechamel or roux gravy",
      "uses bechamel or roux gravy",
      "a maple glaze",
      "saltine crumbs coating",
      "slow cooker pulled pork shoulder",
      /* 53g review: more than one word, a kind of ingredient, a method. */
      "with sweet potatoes",
      "leftover turkey",
      "with ham and cheese",
      "ham & cheese",
      "cheese",
      "nuts",
      "berries",
      "fish",
      "seafood",
      "fresh herbs",
      "greens",
      "slow cooker",
      "crock pot",
      "oven",
      "grilled",
      "bacon or cheese",
    ]) {
      expect(constraintIngredients(constraint), constraint).toBeUndefined();
    }
    const [pioneer, dennis] = ["pioneer", "dennis"].map((key) => ({
      name: K_PAGES[key][0],
      lines: K_PAGES[key][1],
    }));
    expect(pageUses(pioneer, ["potatoes"])).toBe(true);
    expect(pageUses(dennis, ["potatoes"])).toBe(false);
    expect(pageUses({ name: "Loaded Potato Croquettes" }, ["potatoes"])).toBe(
      true,
    );
    expect(pageUses({ lines: ["2 cups mixed berries"] }, ["berry"])).toBe(true);
    expect(pageUses({ lines: ["1 sweet potato, diced"] }, ["potatoes"])).toBe(
      true,
    );
    /* 53g review: an ingredient made into something else is not it. */
    for (const [line, word] of [
      ["2 tbsp potato starch", "potatoes"],
      ["1 cup crushed potato chips", "potatoes"],
      ["1 tbsp rice vinegar", "rice"],
      ["2 cups chicken broth", "chicken"],
      ["1 quart chicken stock", "chicken"],
      ["1 tsp onion powder", "onions"],
      ["1 tsp vanilla extract", "vanilla"],
      ["1 tbsp better than bouillon chicken base", "chicken"],
      ["2 tbsp sesame oil", "sesame"],
    ]) {
      expect(pageUses({ lines: [line] }, [word]), line).toBe(false);
    }
    expect(
      pageUses({ lines: ["1 tbsp potato starch", "2 lb russet potatoes"] }, [
        "potatoes",
      ]),
    ).toBe(true);
    /* Checked: a one-word ingredient; "slow cooker" (a method) never is. */
    expect([
      ...checkedConstraints([...K_READ.constraints, "slow cooker"]).keys(),
    ]).toEqual([1]);
    /* 62e (De3): checked whether or not a page read lists it — qwen held
     * the Diner Style croquettes, no potato in their lines, as meeting
     * "potatoes" when no page read listed one (case k, 2026-12-06). */
    expect([...checkedConstraints(["potatoes"])]).toEqual([[0, ["potatoes"]]]);
    expect(pageUses({ lines: dennis.lines }, ["potatoes"])).toBe(false);
    /* 53g review: a page's name never meets it ("Potato Croquettes" with
     * no potato listed). */
    expect(
      pageUses(
        { lines: ["2 cups stuffing"] },
        checkedConstraints(["potatoes"]).get(0)!,
      ),
    ).toBe(false);
    expect(
      draftIngredientLines({
        ingredients: [
          {
            ingredient: '<Multiplyable baseNumber="2" /> cups mashed potatoes',
          },
          "Flour",
          "",
        ],
      }),
    ).toEqual(["2 cups mashed potatoes", "Flour"]);
  });

  it("puts a page that names the ingredient before a pick that does not (case k)", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const at = await sitesOf(K_PAGES);
    await searchOf({
      [K_MAIN]: [
        {
          title: "Turkey Croquettes Recipe - The Pioneer Woman",
          url: at.pioneer,
        },
        {
          title: "Diner Style Turkey Croquettes Recipe | Chef Dennis",
          url: at.dennis,
        },
        {
          title: "Loaded Potato Croquettes Recipe | Food Network",
          url: at.loaded,
        },
        { title: "Thanksgiving Croquettes - Cheap Recipe Blog", url: at.cheap },
        {
          title: "Baked Leftover Turkey Croquettes - Skinnytaste",
          url: at.skinny,
        },
        { title: "Crispy Gluten-Free Stuffing Croquettes", url: at.stuffing },
      ],
    });
    /* qwen3.5:9b's pick in that run: the Diner Style croquettes "with
     * potatoes", which list none. */
    const { chat } = standInChat({
      intent_online_ask: K_READ,
      intent_online_pick: {
        picks: [
          {
            n: 1,
            why: "Uses mashed potatoes and gravy, though lacks bechamel or saltine crumbs specifically.",
            meets: ["B"],
          },
          {
            n: 2,
            why: "Features a roux-based gravy with potatoes but uses standard seasoned breadcrumbs.",
            meets: ["A", "B"],
          },
          {
            n: 4,
            why: "Includes mashed potatoes and explicitly lists panko (saltine-style) crumbs for coating.",
            meets: ["B", "C"],
          },
        ],
      },
    });
    const { result, records } = await run(NICE_ASK, chat);
    expect(result.stopReason).toBe("done");
    expect(inspected(records)).toEqual([
      at.pioneer,
      at.dennis,
      at.loaded,
      at.cheap,
      at.skinny,
      at.stuffing,
    ]);
    /* The Diner Style page gives way to the potato page the model left. */
    expect(heldUrls(records)).toEqual([at.pioneer, at.cheap, at.loaded]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed[0]).toMatchObject({
      meets: ["potatoes"],
      misses: ["bechamel or roux gravy", "saltine crumbs coating"],
    });
    expect(outcome.proposed[1]).toMatchObject({
      meets: ["potatoes", "saltine crumbs coating"],
      misses: ["bechamel or roux gravy"],
    });
    /* Brought in by code: no reason and no meets of the model's (53b Db1). */
    expect(outcome.proposed[2]).not.toHaveProperty("why");
    expect(outcome.proposed[2]).not.toHaveProperty("meets");
    expect(await scoreK(records)).toEqual({ matched: true, notes: [] });
  });

  it("says a checked constraint a pick does not name is missed (a check)", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const at = await sitesOf({
      pioneer: K_PAGES.pioneer,
      dennis: K_PAGES.dennis,
    });
    await searchOf({
      [K_MAIN]: [
        {
          title: "Turkey Croquettes Recipe - The Pioneer Woman",
          url: at.pioneer,
        },
        {
          title: "Diner Style Turkey Croquettes Recipe | Chef Dennis",
          url: at.dennis,
        },
      ],
    });
    /* The model says the Diner Style page meets B and the Pioneer Woman's
     * does not; their lines say the other way round. */
    const { chat } = standInChat({
      intent_online_ask: K_READ,
      intent_online_pick: {
        picks: [
          { n: 2, why: "roux", meets: ["A", "B"] },
          { n: 1, why: "turkey", meets: [] },
        ],
      },
    });
    const { result } = await run(NICE_ASK, chat);
    const outcome = result.outcome as OnlineOutcome;
    /* 56e (De3): a check orders its pages too — the page whose lines name
     * potatoes first. */
    expect(
      outcome.proposed.map((item) => [item.name, item.meets, item.misses]),
    ).toEqual([
      [
        "Turkey Croquettes",
        ["potatoes"],
        ["bechamel or roux gravy", "saltine crumbs coating"],
      ],
      [
        "Diner Style Turkey Croquettes",
        ["bechamel or roux gravy"],
        ["potatoes", "saltine crumbs coating"],
      ],
    ]);
  });

  it("leaves a kind of ingredient and a method to the model (53g review)", async () => {
    const at = await sitesOf({
      crock: [
        "Crock Pot Pulled Pork Carnitas",
        ["4 lb pork shoulder", "1 cup shredded cheddar"],
      ],
      mojo: [
        "Slow Cooker Cuban Mojo Pulled Pork",
        ["3 lb pork shoulder", "1/2 cup grated parmesan"],
      ],
      melt: [
        "Oven Pulled Pork Melts",
        ["2 lb pork shoulder", "2 cups shredded cheese"],
      ],
    });
    await createRecipe(ctx, { name: "Pulled Pork", date: 1_000 });
    await searchOf({
      /* 58g (Dg3): bare with two constraints; each has its own search. */
      "pulled pork recipe": [
        { title: "Crock Pot Pulled Pork Carnitas", url: at.crock },
        { title: "Slow Cooker Cuban Mojo Pulled Pork", url: at.mojo },
        { title: "Oven Pulled Pork Melts", url: at.melt },
      ],
    });
    /* The model's meets are right: cheddar and parmesan are cheese, and a
     * crock pot is a slow cooker. */
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "pulled pork",
        count: 2,
        constraints: ["cheese", "slow cooker"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "Cheddar, in a crock pot.", meets: ["A", "B"] },
          { n: 2, why: "Parmesan, in a slow cooker.", meets: ["A", "B"] },
        ],
      },
    });
    const { result, records } = await run(
      "2 pulled pork recipes with cheese in the slow cooker",
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(heldUrls(records)).toEqual([at.crock, at.mojo]);
    const outcome = result.outcome as OnlineOutcome;
    expect(
      outcome.proposed.map((item) => [item.name, item.meets, item.misses]),
    ).toEqual([
      ["Crock Pot Pulled Pork Carnitas", ["cheese", "slow cooker"], []],
      ["Slow Cooker Cuban Mojo Pulled Pork", ["cheese", "slow cooker"], []],
    ]);
    expect(outcome.proposed.map((item) => item.why)).toEqual([
      "Cheddar, in a crock pot.",
      "Parmesan, in a slow cooker.",
    ]);
  });

  it("drops the reason of a pick its lines show missing a checked ingredient (53g review)", async () => {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const at = await sitesOf({
      pioneer: K_PAGES.pioneer,
      dennis: K_PAGES.dennis,
      stuffing: K_PAGES.stuffing,
    });
    await searchOf({
      [K_MAIN]: [
        {
          title: "Turkey Croquettes Recipe - The Pioneer Woman",
          url: at.pioneer,
        },
        {
          title: "Diner Style Turkey Croquettes Recipe | Chef Dennis",
          url: at.dennis,
        },
        { title: "Crispy Gluten-Free Stuffing Croquettes", url: at.stuffing },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: { ...K_READ, count: 2 },
      intent_online_pick: {
        picks: [
          {
            n: 2,
            why: "Features a roux-based gravy with potatoes.",
            meets: ["A", "B"],
          },
          { n: 1, why: "Uses mashed potatoes.", meets: ["B"] },
        ],
      },
    });
    const { result, records } = await run(
      NICE_ASK.replace("Grab three", "Grab two"),
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(heldUrls(records)).toEqual([at.pioneer, at.dennis]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.proposed[0]).toMatchObject({
      name: "Turkey Croquettes",
      why: "Uses mashed potatoes.",
    });
    /* Its card says it misses potatoes: no reason, so 53b's Db1 holds it. */
    expect(outcome.proposed[1]).toMatchObject({
      name: "Diner Style Turkey Croquettes",
      misses: ["potatoes", "saltine crumbs coating"],
    });
    expect(outcome.proposed[1]).not.toHaveProperty("why");
  });
});

describe("online: more pages when the first fall short (53g, Dg3, Dg4)", () => {
  /** Case e's shape on 2026-11-30: 8 results a search, most of them close
   * to Roger's "Pulled Pork" or a site that refuses reads. */
  async function rerunShape(extra: { title: string; url: string }[] = []) {
    for (const [name, date] of [
      ["Pulled Pork", 1_000],
      ["Lagerstrom Perfect Pulled Pork", 2_000],
      ["Cochinita Pibil (Yucatán-Style Pulled Pork)", 3_000],
    ] as const) {
      await createRecipe(ctx, { name, date });
    }
    const at = await sitesOf({
      ree: ["Pulled Pork", ["4 lb pork shoulder", "1 onion"]],
      tin: [
        "Easy slow cooker BBQ pulled pork",
        ["2 kg pork shoulder", "1 cup BBQ sauce"],
      ],
      belly: ["Pulled Pork", ["4 lb pork butt"]],
      teacher: ["Best Damn Oven Pulled Pork", ["5 lb pork shoulder"]],
      dennis: [
        "Easy Oven Cooked Pulled Pork",
        ["4 lb pork shoulder", "1/4 cup brown sugar"],
      ],
      proper: ["Pulled Pork", ["3 lb pork"]],
    });
    const allrecipes = await refusingSite("slow-cooker-texas-pulled-pork");
    const serious = await refusingSite("easy-oven-pulled-pork-recipe");
    const delish = {
      title: "Best Pulled Pork Recipe - Delish",
      url: "http://127.0.0.1:9/best-pulled-pork-recipe/",
    };
    const asked = await pagedSearchOf({
      "pulled pork recipe": [
        delish,
        {
          title: "Slow Cooker Texas Pulled Pork Recipe (with Video)",
          url: allrecipes,
        },
        {
          title: "15 Top-Rated Pulled Pork Recipes",
          url: "http://127.0.0.1:9/gallery/top-pulled-pork-recipes/",
        },
        {
          title: "Best Pulled Pork Recipe - Taste of Home",
          url: "http://127.0.0.1:8/pulled-pork-recipe/",
        },
        {
          title: "Ree's Pulled Pork Recipe | Ree Drummond | Food Network",
          url: at.ree,
        },
        {
          title: "Easy Slow Cooker BBQ Pulled Pork - RecipeTin Eats",
          url: at.tin,
        },
        {
          title: "Easy Oven-Cooked Pulled Pork Recipe - Serious Eats",
          url: serious,
        },
        ...extra,
      ],
      "best pulled pork recipe": [
        delish,
        {
          title: "Best Pulled Pork {Oven or Slow Cooker} | Belly Full",
          url: at.belly,
        },
        {
          title:
            "Best Damn Oven Pulled Pork Recipe {Tender and Easy, No Smoker ...",
          url: at.teacher,
        },
      ],
      "pulled pork recipe#2": [
        { title: "Pulled Pork - The Modern Proper", url: at.proper },
        {
          title: "Easy Oven Cooked Pulled Pork Recipe - Chef Dennis",
          url: at.dennis,
        },
      ],
    });
    return { at, allrecipes, serious, asked };
  }

  it("reads past the refused pages and asks the next results page (case e)", async () => {
    const { at, allrecipes, serious, asked } = await rerunShape();
    const { chat } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 3, constraints: [] },
    });
    const { result, records } = await run(
      "3 pulled pork recipes I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(asked).toEqual([
      "pulled pork recipe",
      "best pulled pork recipe",
      "pulled pork recipe#2",
    ]);
    /* 62e (De2): Ree's and Belly Full's titles, dressing gone, are close
     * to your "Pulled Pork" before a read: never read. */
    expect(inspected(records)).toEqual([
      allrecipes,
      at.tin,
      serious,
      at.teacher,
      at.dennis,
    ]);
    expect(heldUrls(records)).toEqual([at.tin, at.teacher, at.dennis]);
    const said = JSON.stringify(historyOf(records));
    expect(said).toContain("would not let me read it (HTTP 402)");
    expect(said).toContain(
      "The pages gave 2 of 3: searching for more (“pulled pork recipe”, page 2).",
    );
    expect(result.text).not.toContain("Heads up");
    expect(await scoreE(records, result.outcome)).toEqual({
      matched: true,
      notes: [],
    });
  });

  it("asks the next results page before any video (case j, 53g review)", async () => {
    const VIDEO = "https://www.youtube.com/watch?v=HLnkypjNtvg";
    const { at, allrecipes, serious, asked } = await rerunShape([
      {
        title: "Pulled Pork Party for One: No Slow Cooker Needed!",
        url: VIDEO,
      },
    ]);
    const { chat } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 3, constraints: [] },
    });
    const { result, records } = await run(
      "3 pulled pork recipes I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    /* Page 2 before the video's own dish is searched; the video is never
     * read, since page 2 gave the third. */
    expect(asked).toEqual([
      "pulled pork recipe",
      "best pulled pork recipe",
      "pulled pork recipe#2",
    ]);
    /* 62e (De2): Ree's and Belly Full's titles, dressing gone, are close
     * to your "Pulled Pork" before a read: never read. */
    expect(inspected(records)).toEqual([
      allrecipes,
      at.tin,
      serious,
      at.teacher,
      at.dennis,
    ]);
    expect(heldUrls(records)).toEqual([at.tin, at.teacher, at.dennis]);
    const scored = checkNewImports({
      calls: callRecords(historyOf(records)),
      count: 3,
      sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
      existing: new Map(),
      bank: (await readAllRecipeRows(ctx)).map(({ slug, name }) => ({
        slug,
        name,
      })),
      commits: 0,
      outcome: result.outcome,
      maxVideos: 0,
    });
    expect(scored).toEqual({ matched: true, notes: [] });
  });

  it("still reads no more than the cap and the refusals it forgives", async () => {
    await createRecipe(ctx, { name: "Pulled Pork", date: 1_000 });
    /* Twelve sites that refuse every read, over two searches (a search
     * gives at most 8 rows). */
    const refusing = await Promise.all(
      Array.from({ length: 12 }, (_, index) => refusingSite(`p${index}`)),
    );
    const rows = refusing.map((url, index) => ({
      title: `Pulled Pork Style ${index}`,
      url,
    }));
    const asked = await pagedSearchOf({
      "pulled pork recipe": rows.slice(0, 4),
      "best pulled pork recipe": rows.slice(4),
    });
    const { chat } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 3, constraints: [] },
    });
    const { result, records } = await run(
      "3 pulled pork recipes I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(inspected(records)).toHaveLength(
      ONLINE_INSPECT_MAX + ONLINE_REFUSED_FREE,
    );
    /* The cap was reached: no search for more. */
    expect(asked).toEqual(["pulled pork recipe", "best pulled pork recipe"]);
    expect(heldUrls(records)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* 56e: the read budget (the w03 misses j and k, 2026-12-01)           */
/* ------------------------------------------------------------------ */

/**
 * A loopback site that hangs up on every connection: a read of it fetches
 * nothing. It stays listening (closed with the rest), so its port is never
 * handed to another server of the test (review).
 */
async function hangUpSite(key: string): Promise<string> {
  const server = createServer();
  server.on("connection", (socket) => socket.destroy());
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}/${key}`;
}

/** A page that answers with content but no recipe: a shop's. */
async function shopSite(key: string): Promise<string> {
  const origin = await serve({
    [`/${key}`]: () => ({
      type: "text/html",
      body: '<!doctype html><html><head><title>Pulled Pork Rub - Shop</title><meta property="og:title" content="Pulled Pork Rub"></head><body><h1>Pulled Pork Rub</h1><p>Add to cart. $12.99</p></body></html>',
    }),
  });
  return `${origin}/${key}`;
}

describe("the read budget (56e)", () => {
  it("forgives a read that fetched nothing, and no other error (De2)", () => {
    /* The w03 transcripts' words, as `page_inspect` answered them. */
    expect(
      fetchedNothing(
        "Could not fetch http://go/v1/AUC8EY2T4upHaw8c8AFGZ0dp: Could not resolve go: getaddrinfo ENOTFOUND go",
      ),
    ).toBe(true);
    expect(
      fetchedNothing(
        "Could not fetch https://www.britannica.com/topic/Thanksgiving-Day: britannica.com is dropped for now: refused twice (HTTP 403) at https://www.britannica.com/topic/Thanksgiving-Day",
      ),
    ).toBe(true);
    expect(
      fetchedNothing("Could not fetch http://127.0.0.1:9/x: fetch failed"),
    ).toBe(true);
    expect(fetchedNothing("connect ECONNREFUSED 127.0.0.1:9")).toBe(true);
    expect(
      fetchedNothing("Refused http://10.0.0.1/: a local or private address", {
        error: { code: "url_refused", message: "Refused" },
      }),
    ).toBe(true);
    for (const error of [
      undefined,
      "The run was stopped",
      "busy: another write holds the lock",
      "page_inspect failed: Cannot read properties of undefined",
    ]) {
      expect(fetchedNothing(error), String(error)).toBe(false);
    }
  });

  it("reads every page found when the search also gave rows that resolve nowhere (De1)", async () => {
    /* A corpus with indexes: an empty content directory has none (F30). */
    await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
    const at = await sitesOf({
      tin: [
        "Easy Slow Cooker BBQ Pulled Pork",
        ["2 kg pork shoulder", "1 cup BBQ sauce"],
      ],
      dennis: [
        "Easy Oven Cooked Pulled Pork",
        ["4 lb pork shoulder", "1/4 cup brown sugar"],
      ],
      bayless: ["Red Chile Pulled Pork Tacos", ["3 lb pork shoulder"]],
    });
    /* Bing's redirect rows since 2026-12-01: host "go", no dot. */
    const asked = await pagedSearchOf({
      "pulled pork recipe": [
        {
          title: "Burnt Ends - Food City",
          url: "http://go/v1/AUC8EY2T4upHaw8c8AFGZ0dp_rE5",
        },
        { title: "Easy Slow Cooker BBQ Pulled Pork", url: at.tin },
        {
          title: "Red Chile Pulled Pork Tacos | Rick Bayless",
          url: "http://go/v1/AW0x0xRLH7xXaw8dpAFyFVlX37",
        },
        { title: "Easy Oven Cooked Pulled Pork - Chef Dennis", url: at.dennis },
        {
          title: "Red Chile Pulled Pork Tacos | Rick Bayless",
          url: at.bayless,
        },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 3, constraints: [] },
    });
    const { result, records } = await run(
      "3 pulled pork recipes I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(asked[0]).toBe("pulled pork recipe");
    /* No read of a `go` row, and no `go` host standing in Bayless's way. */
    expect(inspected(records)).toEqual([at.tin, at.dennis, at.bayless]);
    expect(heldUrls(records)).toEqual([at.tin, at.dennis, at.bayless]);
    expect(result.text).not.toContain("go/v1");
  });

  it("forgives reads that fetched nothing up to the cap; a shop page gives its read back (De2, 62e De1)", async () => {
    /* A corpus with indexes: an empty content directory has none (F30). */
    await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
    const closed = await Promise.all(
      ["c1", "c2", "c3", "c4"].map((key) => hangUpSite(key)),
    );
    const shop = await shopSite("rub");
    const at = await sitesOf({
      a: ["Smoked Pulled Pork Shoulder", ["8 lb pork butt", "1 cup rub"]],
      b: ["Carolina Vinegar Pulled Pork", ["4 lb pork shoulder", "vinegar"]],
      c: ["Instant Pot Pulled Pork", ["3 lb pork shoulder", "1 cup stock"]],
      d: ["Hawaiian Kalua Pork", ["5 lb pork butt", "sea salt"]],
      e: ["Cuban Mojo Pork", ["4 lb pork shoulder", "sour orange"]],
    });
    const asked = await pagedSearchOf({
      "pulled pork recipe": [
        ...closed.map((url, index) => ({
          title: `Pulled Pork Gone ${index}`,
          url,
        })),
        { title: "Pulled Pork Rub - Shop", url: shop },
        { title: "Smoked Pulled Pork Shoulder", url: at.a },
        { title: "Carolina Vinegar Pulled Pork", url: at.b },
        { title: "Instant Pot Pulled Pork", url: at.c },
      ],
      "best pulled pork recipe": [
        { title: "Hawaiian Kalua Pork", url: at.d },
        { title: "Cuban Mojo Pork", url: at.e },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: { subject: "pulled pork", count: 5, constraints: [] },
    });
    const { result, records } = await run(
      "5 pulled pork recipes I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    /* Three of the four that fetched nothing are forgiven and the fourth
     * counts; 62e (De1): the shop page, no recipe on it, gives its read
     * back (before, it counted and the cap stopped before Cuban Mojo
     * Pork). */
    expect(inspected(records)).toEqual([
      ...closed,
      shop,
      at.a,
      at.b,
      at.c,
      at.d,
      at.e,
    ]);
    expect(inspected(records)).toHaveLength(
      ONLINE_INSPECT_MAX + ONLINE_REFUSED_FREE + 1,
    );
    expect(asked).toEqual([
      "pulled pork recipe",
      "pulled pork recipe#2",
      "best pulled pork recipe",
    ]);
    expect(heldUrls(records)).toEqual([at.a, at.b, at.c, at.d, at.e]);
  });

  /** Croquettes that miss "potatoes": no potato in their lines. */
  const PARTIAL: Record<string, [string, string[]]> = {
    dennis: K_PAGES.dennis,
    stuffing: K_PAGES.stuffing,
    ham: ["Croquetas de Jamón", HAM],
  };
  const partialRows = (at: Record<string, string>) => [
    {
      title: "Diner Style Turkey Croquettes Recipe | Chef Dennis",
      url: at.dennis,
    },
    { title: "Crispy Gluten-Free Stuffing Croquettes", url: at.stuffing },
    { title: "Croquetas de Jamón - The Noshery", url: at.ham },
  ];
  /* The model's pick (a choice or a check): the three partial pages, said
   * to meet nothing. */
  const pickPartials = {
    picks: [
      { n: 1, why: "turkey and stuffing", meets: [] },
      { n: 2, why: "stuffing and cheese", meets: [] },
      { n: 3, why: "ham", meets: [] },
    ],
  };

  it("reads on past three pages that miss an ingredient, and picks the fits (case k, De3)", async () => {
    /* A corpus with indexes: an empty content directory has none (F30). */
    await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
    const at = await sitesOf({
      ...PARTIAL,
      skinny: K_PAGES.skinny,
      pioneer: K_PAGES.pioneer,
      cheap: K_PAGES.cheap,
    });
    const best = "best Thanksgiving croquettes recipe";
    const asked = await pagedSearchOf({
      [K_MAIN]: partialRows(at),
      /* 62e review (De4-1): the dish first is the first search for more,
       * in place of the open query's next page. */
      [DISH_FIRST]: [
        {
          title: "Baked Leftover Turkey Croquettes - Skinnytaste",
          url: at.skinny,
        },
        {
          title: "Turkey Croquettes Recipe - The Pioneer Woman",
          url: at.pioneer,
        },
      ],
      [`${best}#2`]: [
        { title: "Thanksgiving Croquettes - Cheap Recipe Blog", url: at.cheap },
      ],
    });
    const { chat, calls } = standInChat({
      intent_online_ask: K_READ,
      intent_online_pick: pickPartials,
    });
    const { result, records } = await run(NICE_ASK, chat);
    expect(result.stopReason).toBe("done");
    /* Before 56e reading stopped at three pages read. */
    expect(asked).toContain(DISH_FIRST);
    expect(asked).not.toContain(`${K_MAIN}#2`);
    expect(asked).toContain(`${best}#2`);
    expect(inspected(records)).toEqual([
      at.dennis,
      at.stuffing,
      at.ham,
      at.skinny,
      at.pioneer,
      at.cheap,
    ]);
    const said = JSON.stringify(historyOf(records));
    expect(said).toContain(
      "The pages gave 0 of 3 that name “potatoes”: searching for more",
    );
    /* Six read for three: a choice, and the potato pages go first. */
    expect(calls.at(-1)?.user).toContain("Pick: 3");
    expect(heldUrls(records)).toEqual([at.skinny, at.pioneer, at.cheap]);
    const outcome = result.outcome as OnlineOutcome;
    for (const item of outcome.proposed) {
      expect(item.misses ?? []).not.toContain("potatoes");
    }
  });

  it("reads on the same way when the ask's own words make the potatoes must (60b, Db1)", async () => {
    await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
    const at = await sitesOf({
      ...PARTIAL,
      skinny: K_PAGES.skinny,
      pioneer: K_PAGES.pioneer,
      cheap: K_PAGES.cheap,
    });
    const best = "best Thanksgiving croquettes recipe";
    const asked = await pagedSearchOf({
      [K_MAIN]: partialRows(at),
      /* 62e review (De4-1): the dish first is the first search for more,
       * in place of the open query's next page. */
      [DISH_FIRST]: [
        {
          title: "Baked Leftover Turkey Croquettes - Skinnytaste",
          url: at.skinny,
        },
        {
          title: "Turkey Croquettes Recipe - The Pioneer Woman",
          url: at.pioneer,
        },
      ],
      [`${best}#2`]: [
        { title: "Thanksgiving Croquettes - Cheap Recipe Blog", url: at.cheap },
      ],
    });
    /* The judge picks the three potato pages, each meeting the gravy and
     * the potatoes. */
    const { chat, calls } = standInChat({
      intent_online_ask: K_READ,
      intent_online_pick: {
        picks: [
          { n: 4, why: "baked, with potatoes", meets: ["A", "B"] },
          { n: 5, why: "a roux and potatoes", meets: ["A", "B"] },
          { n: 6, why: "mashed potatoes and gravy", meets: ["A", "B"] },
        ],
      },
    });
    const { result, records } = await run(ASK, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(
      outcome.wishes?.map((wish) => [wish.text, wish.kind, wish.by]),
    ).toEqual([
      ["bechamel or roux gravy", "must", "ask"],
      ["potatoes", "must", "ask"],
      ["saltine crumbs coating", "nice", "ask"],
    ]);
    /* 56e's `fitting` reads on as before: the musts change what is held,
     * not how far the reads go. */
    expect(asked).toContain(DISH_FIRST);
    expect(asked).not.toContain(`${K_MAIN}#2`);
    expect(asked).toContain(`${best}#2`);
    expect(inspected(records)).toEqual([
      at.dennis,
      at.stuffing,
      at.ham,
      at.skinny,
      at.pioneer,
      at.cheap,
    ]);
    expect(JSON.stringify(historyOf(records))).toContain(
      "The pages gave 0 of 3 that name “potatoes”: searching for more",
    );
    expect(calls.at(-1)?.user).toContain("Pick: 3");
    expect(heldUrls(records)).toEqual([at.skinny, at.pioneer, at.cheap]);
    expect(outcome.unfit).toBeUndefined();
    expect(result.text).toContain(
      "3 new “Thanksgiving croquettes” recipes, held for your OK:",
    );
  });

  it("offers the partial pages, fits first and marked, when no more fit (De3)", async () => {
    /* A corpus with indexes: an empty content directory has none (F30). */
    await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
    const at = await sitesOf({ ...PARTIAL, loaded: K_PAGES.loaded });
    const asked = await pagedSearchOf({
      [K_MAIN]: [
        ...partialRows(at).slice(0, 2),
        { title: "Loaded Potato Croquettes Recipe", url: at.loaded },
      ],
    });
    const { chat, calls } = standInChat({
      intent_online_ask: K_READ,
      intent_online_pick: pickPartials,
    });
    const { result, records } = await run(NICE_ASK, chat);
    expect(result.stopReason).toBe("done");
    /* It searched for more, found none, and checked the three it had. */
    expect(asked).toContain(DISH_FIRST);
    expect(inspected(records)).toEqual([at.dennis, at.stuffing, at.loaded]);
    expect(calls.at(-1)?.user).toContain("Pick: 3");
    /* A check orders its pages too (De3): the potato page first — and
     * 63c (F12): a page that meets none of the three wishes is no partial
     * fit, so it is left out and said, never held with every wish missed. */
    expect(heldUrls(records)).toEqual([at.loaded]);
    const outcome = result.outcome as OnlineOutcome;
    expect(
      outcome.proposed.map((item) => [item.name, item.meets, item.misses]),
    ).toEqual([
      [
        "Loaded Potato Croquettes",
        ["potatoes"],
        ["bechamel or roux gravy", "saltine crumbs coating"],
      ],
    ]);
    const none =
      "it meets none of “bechamel or roux gravy”, “potatoes”, “saltine crumbs coating”";
    expect(outcome.offAsk).toEqual([
      { url: at.dennis, name: "Diner Style Turkey Croquettes", why: none },
      {
        url: at.stuffing,
        name: "Crispy Gluten-Free Stuffing Croquettes with Gooey Cheese Centers",
        why: none,
      },
    ]);
    expect(result.text).toContain("**Left out: not what you asked for**");
  });

  it("reads no video past partial pages that make N, and stays in the cap (56e review)", async () => {
    /* A corpus with indexes: an empty content directory has none (F30). */
    await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
    const at = await sitesOf(PARTIAL);
    const asked = await pagedSearchOf({
      [K_MAIN]: [
        ...partialRows(at),
        {
          title: "Thanksgiving Leftover Croquettes (VIDEO)",
          url: "https://www.youtube.com/watch?v=HLnkypjNtvg",
        },
        {
          title: "Turkey and Potato Croquettes",
          url: "https://vimeo.com/123456789",
        },
      ],
    });
    const { chat } = standInChat({
      intent_online_ask: K_READ,
      intent_online_pick: pickPartials,
    });
    const { result, records } = await run(NICE_ASK, chat);
    expect(result.stopReason).toBe("done");
    /* The three pages are read; no video, and no stand-in search for a
     * video's dish (each would read up to three pages outside the cap).
     * Only the searches for more pages, inside it. */
    expect(inspected(records)).toEqual([at.dennis, at.stuffing, at.ham]);
    expect(asked).toEqual([
      K_MAIN,
      BY_ROUX,
      BY_POTATO,
      BY_SALTINE_K,
      "best Thanksgiving croquettes recipe",
      DISH_FIRST,
      "best Thanksgiving croquettes recipe#2",
    ]);
    /* 63c (F12): each of the three meets none of the wishes, so none is
     * held; the reads above are what this test is about. */
    expect(heldUrls(records)).toEqual([]);
    expect(
      (result.outcome as OnlineOutcome).offAsk?.map((item) => item.url),
    ).toEqual([at.dennis, at.stuffing, at.ham]);
  });

  it("forgives a dropped site's read by what inspect really says (De2)", async () => {
    /* A site another process dropped: the read stops before any fetch. */
    const url = "https://www.dropped-56e.example/croquettes/";
    await writeSiteDrop(siteResource(paceKey(url)!), {
      until: Date.now() + 60_000,
      reason: "refused twice (HTTP 403)",
    });
    const error = await inspectUrl(url, { llm: "off" }).then(
      () => undefined,
      (failed: unknown) => failed,
    );
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toMatch(/is dropped for now/);
    expect(fetchedNothing(message)).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* 60b: "ones that use X" in an ask is a must (Roger's 59 k01)          */
/* ------------------------------------------------------------------ */

describe("60b (Db1): what the ask attaches to the recipe is a must", () => {
  /** Case k's three pages: two with potatoes, the Diner Style one without. */
  async function kThree() {
    await createRecipe(ctx, { name: "Potato Croquettes", date: 1_000 });
    const at = await sitesOf({
      pioneer: K_PAGES.pioneer,
      dennis: K_PAGES.dennis,
      cheap: K_PAGES.cheap,
    });
    await searchOf({
      [K_MAIN]: [
        {
          title: "Turkey Croquettes Recipe - The Pioneer Woman",
          url: at.pioneer,
        },
        {
          title: "Diner Style Turkey Croquettes Recipe | Chef Dennis",
          url: at.dennis,
        },
        { title: "Thanksgiving Croquettes - Cheap Recipe Blog", url: at.cheap },
      ],
    });
    /* The judge says all three meet the gravy and the potatoes; the
     * Diner Style page's own lines name no potato (53g, Dg5). */
    const { chat } = standInChat({
      intent_online_ask: K_READ,
      intent_online_pick: {
        picks: [
          { n: 1, why: "turkey and potatoes", meets: ["A", "B"] },
          { n: 2, why: "a roux", meets: ["A", "B"] },
          { n: 3, why: "mashed potatoes", meets: ["A", "B"] },
        ],
      },
    });
    return { at, chat };
  }

  it("holds only the picks that meet every must, says 2 of 3, and leaves the third out", async () => {
    const { at, chat } = await kThree();
    const { result, records } = await run(ASK, chat);
    expect(result.stopReason).toBe("done");
    expect(heldUrls(records)).toEqual([at.pioneer, at.cheap]);
    const outcome = result.outcome as OnlineOutcome;
    /* The chips: the gravy and the potatoes must, read from the ask; the
     * saltine coating nice (Db2). */
    expect(
      outcome.wishes?.map((wish) => [wish.text, wish.kind, wish.by]),
    ).toEqual([
      ["bechamel or roux gravy", "must", "ask"],
      ["potatoes", "must", "ask"],
      ["saltine crumbs coating", "nice", "ask"],
    ]);
    expect(outcome.unfit).toEqual([
      {
        url: at.dennis,
        name: "Diner Style Turkey Croquettes",
        misses: ["potatoes"],
        judged: true,
      },
    ]);
    expect(result.text).toContain(
      "2 of 3 new “Thanksgiving croquettes” recipes, held for your OK:",
    );
    expect(result.text).toContain("**Left out: misses what you asked for**");
    expect(result.text).toMatch(
      /- \[Diner Style Turkey Croquettes\]\([^)]+\)[^\n]*: misses “potatoes”/,
    );
    expect(result.text).toContain(
      "Only 2 of the pages I read meet what you asked for (“bechamel or roux gravy”, “potatoes”); I left out 1 that doesn't.",
    );
    expect(JSON.stringify(historyOf(records))).toMatch(
      /Leaving out “Diner Style Turkey Croquettes” from [^:]+:\d+: it misses “potatoes”, which you asked for\./,
    );
    /* Case k's scorer: each held pick names potato. */
    expect((await scoreK(records)).matched).toBe(true);
  });

  it("weighs the potatoes again once the chip is the person's, nice (by: you)", async () => {
    const { at, chat } = await kThree();
    const { result, records } = await run(ASK, chat, {
      wishes: [
        { id: "w1", text: "bechamel or roux gravy", kind: "must", by: "ask" },
        { id: "w2", text: "potatoes", kind: "nice", by: "you" },
        { id: "w3", text: "saltine crumbs coating", kind: "nice", by: "ask" },
      ] as Wish[],
    });
    expect(result.stopReason).toBe("done");
    /* Used as written: the Diner Style page held, marked with its miss. */
    expect(heldUrls(records)).toEqual([at.pioneer, at.cheap, at.dennis]);
    const outcome = result.outcome as OnlineOutcome;
    expect(
      outcome.wishes?.map((wish) => [wish.text, wish.kind, wish.by]),
    ).toEqual([
      ["bechamel or roux gravy", "must", "ask"],
      ["potatoes", "nice", "you"],
      ["saltine crumbs coating", "nice", "ask"],
    ]);
    expect(outcome.wishesGiven).toBe(true);
    expect(outcome.unfit).toBeUndefined();
    expect(outcome.proposed[2]).toMatchObject({
      name: "Diner Style Turkey Croquettes",
      misses: ["potatoes", "saltine crumbs coating"],
    });
  });
});
