// @vitest-environment node
//
// 62j: Roger's takoyaki ask (2026-12-07, Claude, intent online, job
// 01M9742B6FF0CBW2Q9JZHS2N6B): "Find a few varied recipes that use a
// takoyaki and/or aebleskiver pan. Get some traditional recipes as well as
// non-standard ones that make the most of the pan. Find at least two
// standard and two non-standard recipes."
//
// - the count was 3 ("a few" won over 2 + 2);
// - "at least two traditional recipes" and "at least two non-standard
//   recipes using the pan creatively" were judged on every page, so each
//   traditional pick "missed" the other;
// - the pan was searched as a dish ("takoyaki or aebleskiver pan recipe"),
//   and its "You have" was panna cotta and pancakes (the prefix "pan").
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
  checkGroup,
  checkPicks,
  onlineAnswer,
  setWishes,
  withGroupField,
  ONLINE_PICK_SCHEMA,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  equipmentGroup,
  equipmentOf,
  equipmentQueries,
  equipmentRoundups,
  namesEquipmentDish,
  restatesEquipment,
  restatesGroup,
  setWishText,
  splitCount,
  splitTotal,
  usesListTitle,
  wholeWordRows,
  yoursQuery,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineSets";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import {
  askBoundMust,
  checkWishes,
  makeWish,
  quotaOf,
  readWish,
  readWishes,
  subjectBoundMust,
} from "../websites/recipe-website/editor/controller/agent/wishes";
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
  inCaseGroup,
  namesAnyWord,
  parseCases,
} from "../websites/recipe-website/editor/scripts/agentMeasure";

const MODEL_URL = "http://model.test:11434";

const TAKO_ASK =
  "Find a few varied recipes that use a takoyaki and/or aebleskiver pan. Get some traditional recipes as well as non-standard ones that make the most of the pan. Find at least two standard and two non-standard recipes.";

/* The run's read (Claude): the quotas as wishes on each recipe. */
const CLAUDE_READ = {
  subject: "takoyaki or aebleskiver pan",
  count: 3,
  constraints: [
    "at least two traditional recipes",
    "at least two non-standard recipes using the pan creatively",
    "varied",
  ],
};

const CASES_FILE = resolve(
  __dirname,
  "../websites/recipe-website/editor/scripts/curator-cases.json",
);

/* ------------------------------------------------------------------ */
/* A split count is quotas over the set                                 */
/* ------------------------------------------------------------------ */

describe("a split count is quotas over the set (62j)", () => {
  it("reads the takoyaki ask's split: 2 + 2 = 4, not the three of “a few”", () => {
    const split = splitCount(TAKO_ASK);
    expect(split?.groups).toEqual([
      { amount: 2, label: "standard", op: "at least" },
      { amount: 2, label: "non-standard", op: "at least" },
    ]);
    expect(splitTotal(split!)).toBe(4);
  });

  it("reads other splits, and a larger total stated beside them", () => {
    const veg = splitCount("Find 6 recipes: 2 vegetarian and 1 with chicken");
    expect(veg?.groups.map((group) => [group.amount, group.label])).toEqual([
      [2, "vegetarian"],
      [1, "with chicken"],
    ]);
    expect(splitTotal(veg!)).toBe(6);
    const sweet = splitCount("muffins: one sweet, two savory");
    expect(sweet?.groups.map((group) => [group.amount, group.label])).toEqual([
      [1, "sweet"],
      [2, "savory"],
    ]);
    expect(splitTotal(sweet!)).toBe(3);
    /* A smaller total stated loses to the sum. */
    expect(
      splitTotal(splitCount("3 soups: two vegetarian and two with beans")!),
    ).toBe(4);
  });

  it("reads no split in a plain count, a range, units or one part", () => {
    for (const ask of [
      "3 pulled pork recipes I don't already have",
      "two to three soups for 4 people",
      "2 cups flour and 3 eggs recipes",
      "Find 3 recipes, 2 of them vegetarian",
      "2 pulled pork recipes with cheese in the slow cooker",
      "2 more",
    ]) {
      expect(splitCount(ask), ask).toBeUndefined();
    }
  });

  it("reads a quota wish as about the set, in the plan's words and a read's", () => {
    expect(readWish("2 × standard")).toEqual({
      about: "set",
      value: { op: "at least", amount: 2, item: "standard" },
    });
    expect(readWish("at least two traditional recipes")).toEqual({
      about: "set",
      value: { op: "at least", amount: 2, item: "traditional" },
    });
    expect(
      readWish("at least two non-standard recipes using the pan creatively"),
    ).toEqual({
      about: "set",
      value: {
        op: "at least",
        amount: 2,
        item: "non-standard using the pan creatively",
      },
    });
    expect(quotaOf("1 × with chicken")).toEqual({
      amount: 1,
      kind: "with chicken",
    });
    /* Unchanged: a count, units, an ingredient. */
    expect(readWish("3 recipes").about).toBe("count");
    expect(readWish("5 days").about).toBe("days");
    expect(readWish("with 2 cups sugar").about).not.toBe("set");
    expect(readWish("includes potatoes").about).toBe("ingredient");
    expect(quotaOf("varied")).toBeUndefined();
  });

  it("keeps a quota through a client's check, and never makes it a must", () => {
    const checked = checkWishes([
      { text: setWishText({ amount: 2, label: "standard" }), kind: "nice" },
    ]);
    expect(checked.ok && checked.wishes[0].about).toBe("set");
    const wishes = askBoundMust(
      readWishes(["at least two non-standard recipes using the pan"], {
        by: "ask",
        kind: "nice",
      }),
      TAKO_ASK,
    );
    expect(wishes[0].kind).toBe("nice");
  });

  it("drops the read's quotas and its restated groups for the code's quotas (setWishes)", () => {
    /* 62f's subject-bound must reads "uses takoyaki" from "use a takoyaki
     * … pan" — no recipe lists the pan's dish as an ingredient. */
    const bound = subjectBoundMust(
      readWishes(CLAUDE_READ.constraints, { by: "ask", kind: "nice" }),
      TAKO_ASK,
      CLAUDE_READ.subject,
    );
    expect(bound.map((wish) => wish.text)).toContain("uses takoyaki");
    const list = setWishes(bound, {
      groups: splitCount(TAKO_ASK)!.groups,
      equipment: equipmentOf(CLAUDE_READ.subject, TAKO_ASK),
    });
    expect(
      list.map(({ id, text, kind, about }) => [id, text, kind, about]),
    ).toEqual([
      ["w1", "2 × standard", "nice", "set"],
      ["w2", "2 × non-standard", "nice", "set"],
      ["w3", "varied", "nice", "other"],
    ]);
    /* qwen's words for the groups are the groups too. */
    const groups = splitCount(TAKO_ASK)!.groups;
    expect(restatesGroup("traditional takoyaki", groups)).toBe(true);
    expect(restatesGroup("creative uses of the pan", groups)).toBe(true);
    expect(restatesGroup("varied", groups)).toBe(false);
    expect(restatesGroup("no dairy", groups)).toBe(false);
    /* With no split and no equipment, the list as it was. */
    const plain = readWishes(["no dairy", "smoked"], {
      by: "ask",
      kind: "nice",
    });
    expect(setWishes(plain, {})).toEqual(plain);
  });

  it("checks a pick's group: G2, 2, or none", () => {
    expect(checkGroup("G2", 2)).toBe(1);
    expect(checkGroup("g1", 2)).toBe(0);
    expect(checkGroup(2, 2)).toBe(1);
    expect(checkGroup("", 2)).toBeUndefined();
    expect(checkGroup("G3", 2)).toBeUndefined();
    expect(checkGroup("standard", 2)).toBeUndefined();
    expect(
      checkPicks(
        {
          picks: [
            { n: 1, why: "classic", group: "G1" },
            { n: 2, why: "brownies", group: "G9" },
          ],
        },
        2,
        2,
        [],
        2,
      ),
    ).toEqual([
      { n: 1, why: "classic", group: 0 },
      { n: 2, why: "brownies" },
    ]);
    const schema = withGroupField(ONLINE_PICK_SCHEMA) as {
      properties: {
        picks: { items: { properties: object; required: string[] } };
      };
    };
    expect(schema.properties.picks.items.required).toEqual([
      "n",
      "why",
      "group",
    ]);
  });

  it("answers per group, never a miss on each recipe", () => {
    const outcome: OnlineOutcome = {
      kind: "online",
      subject: "takoyaki or aebleskiver pan",
      count: 4,
      proposed: [
        { url: "https://a.test/takoyaki", name: "Takoyaki", group: "standard" },
        {
          url: "https://b.test/aebleskiver",
          name: "Danish Aebleskiver",
          group: "standard",
        },
      ],
      groups: [
        { label: "standard", amount: 2, held: 2, read: 3 },
        { label: "non-standard", amount: 2, held: 0, read: 0 },
      ],
      close: [],
      had: [],
    };
    const text = onlineAnswer(outcome, [], [], true);
    expect(text).toContain(
      "1. [Takoyaki](https://a.test/takoyaki) — a.test. Fits “standard”.",
    );
    expect(text).toContain(
      "By group: 2 of 2 standard; 0 of 2 non-standard (none of the pages I read was one).",
    );
    expect(text).toContain("I found 2 of the 4 you asked for");
    expect(text).not.toContain("misses");
    expect(text).not.toContain("None of them meets");
  });
});

/* ------------------------------------------------------------------ */
/* Equipment                                                            */
/* ------------------------------------------------------------------ */

describe("an equipment ask searches for the pan's uses (62j)", () => {
  const takoPans = equipmentOf("takoyaki or aebleskiver pan")!;

  it("reads the pan, its dishes and their other names", () => {
    expect(takoPans).toEqual({
      head: "pan",
      pans: ["takoyaki pan", "aebleskiver pan"],
      dishes: ["takoyaki", "aebleskiver"],
      aliases: [
        "takoyaki",
        "aebleskiver",
        "ebelskiver",
        "ebleskiver",
        "pancake puffs",
      ],
    });
    /* From the ask when the read's subject is the dish alone (qwen). */
    expect(equipmentOf("takoyaki", TAKO_ASK)).toEqual(takoPans);
    expect(equipmentOf("waffle iron")?.dishes).toEqual(["waffle"]);
    expect(equipmentOf("milk frother")).toMatchObject({
      pans: ["milk frother"],
      dishes: [],
    });
    /* A pie iron's pie is a mountain pie, never any pie. */
    expect(equipmentQueries(equipmentOf("pie iron")!).main).toBe(
      "mountain pie recipe",
    );
  });

  it("reads no equipment in a dish cooked a way", () => {
    expect(equipmentOf("hot pot")).toBeUndefined();
    expect(equipmentOf("pulled pork")).toBeUndefined();
    expect(equipmentOf("slow cooker pulled pork")).toBeUndefined();
    expect(equipmentOf("pulled pork slow cooker")).toBeUndefined();
    expect(equipmentOf("pancakes in a takoyaki pan")).toBeUndefined();
    expect(
      equipmentOf(
        "pulled pork",
        "2 pulled pork recipes with cheese in the slow cooker",
      ),
    ).toBeUndefined();
    expect(equipmentOf("pulled pork", "ones made in the oven")).toBeUndefined();
  });

  it("searches the dish, then the pan's uses and ideas", () => {
    expect(equipmentQueries(takoPans)).toEqual({
      main: "takoyaki recipe",
      more: [
        "aebleskiver recipe",
        "takoyaki pan recipes",
        "what to make in an aebleskiver pan",
        "aebleskiver pan recipe ideas",
      ],
    });
    expect(equipmentQueries(equipmentOf("milk frother")!)).toEqual({
      main: "milk frother recipes",
      more: ["what to make in a milk frother", "milk frother recipe ideas"],
    });
  });

  it("follows a list of the pan's uses as a roundup", () => {
    expect(usesListTitle("What to Make in a Takoyaki Pan")).toBe(true);
    expect(usesListTitle("15 Things You Can Make in an Aebleskiver Pan")).toBe(
      true,
    );
    expect(usesListTitle("Aebleskiver Pan Recipe Ideas")).toBe(true);
    expect(usesListTitle("Takoyaki Recipe (Octopus Balls)")).toBe(false);
    const rows = [
      { title: "10 Best Muffin Recipes" },
      { title: "What to Make in a Takoyaki Pan" },
      { title: "25 Ebelskiver Recipes" },
      { title: "More Things to Make in a Takoyaki Pan" },
    ];
    expect(equipmentRoundups(rows, takoPans)).toEqual([rows[1], rows[2]]);
  });

  it("tells the pan's dish from a page that only uses the pan", () => {
    const groups = [{ label: "standard" }, { label: "non-standard" }];
    for (const name of [
      "Takoyaki (Grilled Octopus Balls)",
      "Danish Ebelskiver",
      "Æbleskiver",
      "Pancake Puffs",
      "Aebleskivers with Jam",
    ]) {
      expect(namesEquipmentDish(name, takoPans), name).toBe(true);
      expect(equipmentGroup(name, groups, takoPans), name).toBe(0);
    }
    for (const name of ["Takoyaki Pan Brownie Bites", "Mini Frittata Bites"]) {
      expect(namesEquipmentDish(name, takoPans), name).toBe(false);
      expect(equipmentGroup(name, groups, takoPans), name).toBe(1);
    }
    /* Groups that are no usual/other pair: the judge's to say. */
    expect(
      equipmentGroup(
        "Takoyaki",
        [{ label: "sweet" }, { label: "savory" }],
        takoPans,
      ),
    ).toBeUndefined();
  });

  it("drops a wish that only restates the pan", () => {
    expect(restatesEquipment("uses takoyaki", takoPans)).toBe(true);
    expect(restatesEquipment("makes the most of the pan", takoPans)).toBe(true);
    expect(restatesEquipment("uses a takoyaki pan", takoPans)).toBe(true);
    expect(restatesEquipment("uses octopus", takoPans)).toBe(false);
    expect(restatesEquipment("varied", takoPans)).toBe(false);
  });

  it("finds what you have by whole words, never “pan” in panna cotta", () => {
    const rows = [
      { slug: "panna-cotta", name: "Vegan Coconut Panna Cotta" },
      { slug: "eggnog-pancakes", name: "Eggnog Pancakes" },
      { slug: "hanky-panky", name: "Hanky Panky" },
      { slug: "pancit", name: "Pancit Canton" },
      { slug: "takoyaki", name: "Takoyaki" },
      { slug: "ebelskivers", name: "Danish Ebelskivers" },
      {
        slug: "party",
        name: "Party Platter",
        description: "Pancake puffs and fruit.",
      },
    ];
    const mine = yoursQuery("takoyaki or aebleskiver pan", takoPans);
    expect(mine.query).toBe(
      "takoyaki aebleskiver ebelskiver ebleskiver pancake puffs",
    );
    expect(wholeWordRows(rows, mine.terms).map((row) => row.slug)).toEqual([
      "takoyaki",
      "ebelskivers",
      "party",
    ]);
    /* With no equipment, the subject's words, whole. */
    const plain = yoursQuery("takoyaki or aebleskiver pan");
    expect(wholeWordRows(rows, plain.terms).map((row) => row.slug)).toEqual([
      "takoyaki",
    ]);
    expect(
      wholeWordRows(
        [
          { slug: "pulled-pork", name: "Pulled Pork" },
          { slug: "pullman", name: "Pullman Loaf" },
          {
            slug: "carnitas",
            name: "Carnitas",
            ingredients: ["3 lb pork shoulder"],
          },
        ],
        yoursQuery("pulled pork").terms,
      ).map((row) => row.slug),
    ).toEqual(["pulled-pork", "carnitas"]);
  });
});

/* ------------------------------------------------------------------ */
/* Case y's scorer                                                      */
/* ------------------------------------------------------------------ */

describe("case y: the takoyaki ask's scorer (62j)", () => {
  const cases = parseCases(JSON.parse(readFileSync(CASES_FILE, "utf8")));
  const y = cases.find((entry) => entry.id === "y");
  if (y?.kind !== "new-imports") throw new Error("case y is new-imports");
  const traditional = y.groups![0];
  const other = y.groups![1];

  it("is Roger's ask, verbatim, as online: up to 4, two of each group", () => {
    expect(y.ask).toBe(TAKO_ASK);
    expect(y).toMatchObject({
      intent: "online",
      count: 4,
      minCount: 2,
      distinct: true,
    });
    expect(traditional).toMatchObject({ label: "traditional", count: 2 });
    expect(other).toMatchObject({ label: "non-standard", count: 2 });
  });

  it("puts a name in its group by its own words, the pan's name aside", () => {
    for (const name of [
      "Takoyaki (Octopus Balls)",
      "Danish Aebleskiver",
      "Æbleskiver",
      "Ebelskivers with Jam",
      "Pancake Puffs",
    ]) {
      expect(inCaseGroup(name, traditional), name).toBe(true);
      expect(inCaseGroup(name, other), name).toBe(false);
    }
    for (const name of ["Takoyaki Pan Brownie Bites", "Mini Frittata Bites"]) {
      expect(inCaseGroup(name, traditional), name).toBe(false);
      expect(inCaseGroup(name, other), name).toBe(true);
    }
    expect(namesAnyWord("Eggnog Pancakes", y.yoursNameHas ?? [])).toBe(false);
    expect(namesAnyWord("Danish Ebelskivers", y.yoursNameHas ?? [])).toBe(true);
  });

  it("fails a short group the answer doesn't say, and “You have” panna cotta", () => {
    const notes = checkNewImports({
      calls: [],
      count: y.count,
      minCount: y.minCount,
      sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
      existing: new Map(),
      bank: [{ slug: "lemon-bars", name: "Lemon Bars" }],
      commits: 0,
      groups: y.groups,
      yoursNameHas: y.yoursNameHas,
      text: "None of them meets “at least two non-standard recipes using the pan creatively”, as far as the pages show.",
      outcome: {
        kind: "online",
        yours: [
          {
            slug: "vegan-coconut-panna-cotta",
            name: "Vegan Coconut Panna Cotta with Mixed Berries",
          },
        ],
      },
    }).notes;
    expect(notes).toEqual(
      expect.arrayContaining([
        "0 of 2 traditional held, and the answer does not say “0 of 2 standard”",
        "0 of 2 non-standard held, and the answer does not say “0 of 2 non-standard”",
      ]),
    );
    expect(
      notes.some((note) =>
        note.startsWith(
          "“You have” lists Vegan Coconut Panna Cotta with Mixed Berries",
        ),
      ),
    ).toBe(true);
    /* Said, a short group passes. */
    const said = checkNewImports({
      calls: [],
      count: y.count,
      sourceKey: () => undefined,
      existing: new Map(),
      bank: [{ slug: "lemon-bars", name: "Lemon Bars" }],
      commits: 0,
      groups: y.groups,
      text: "By group: 0 of 2 standard; 0 of 2 non-standard (none of the pages I read was one).",
    }).notes;
    expect(
      said.filter((note) => note.includes(" held, and the answer")),
    ).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Whole runs on a stand-in search and model                            */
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
    totalTime: "PT1H",
    recipeIngredient: ingredients,
    recipeInstructions: [
      { "@type": "HowToStep", text: "Mix it." },
      { "@type": "HowToStep", text: "Cook it in the pan." },
    ],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** One site on 127.0.0.1 answering a page at `/p`; its URL. */
async function site(html: string): Promise<string> {
  /* Each page its own path: a source is keyed without its port. */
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
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;
}
let pageCount = 0;

type Row = { title: string; url: string; snippet?: string };

/** A SearXNG stand-in answering each query from `rowsFor`; the queries asked. */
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
  dir = await mkdtemp(join(tmpdir(), "online-quotas-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "online-quotas-content-"));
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
  /* A corpus with indexes (F30), and the run's "You have" noise. */
  await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
  await createRecipe(ctx, { name: "Vegan Coconut Panna Cotta", date: 1_001 });
  await createRecipe(ctx, { name: "Eggnog Pancakes", date: 1_002 });
  await createRecipe(ctx, { name: "Hanky Panky", date: 1_003 });
  await createRecipe(ctx, {
    name: "Ebelskivers with Lingonberry Jam",
    date: 1_004,
  });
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
): Promise<{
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

/** The inputs a run passed to `tool`, in order. */
const inputsOf = (records: TranscriptRecord[], tool: string) =>
  historyOf(records).flatMap((message) =>
    message.role === "assistant"
      ? message.toolCalls
          .filter((call) => call.name === tool)
          .map((call) => call.input as Record<string, unknown>)
      : [],
  );
const heldUrls = (records: TranscriptRecord[]) =>
  heldCalls(records).map((call) => (call.input as { url: string }).url);

/** Case y's scorer, as the runner calls it, on the run's records. */
async function scoreY(records: TranscriptRecord[], result: AgentJobResult) {
  const y = parseCases(JSON.parse(readFileSync(CASES_FILE, "utf8"))).find(
    (entry) => entry.id === "y",
  );
  if (y?.kind !== "new-imports") throw new Error("no case y");
  return checkNewImports({
    calls: callRecords(historyOf(records)),
    count: y.count,
    sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
    existing: new Map(),
    bank: (await readAllRecipeRows(ctx)).map(({ slug, name }) => ({
      slug,
      name,
    })),
    commits: 0,
    outcome: result.outcome,
    ...(y.minCount !== undefined ? { minCount: y.minCount } : {}),
    ...(y.distinct ? { distinct: true } : {}),
    ...(y.groups ? { groups: y.groups } : {}),
    ...(y.yoursNameHas ? { yoursNameHas: y.yoursNameHas } : {}),
    text: result.text,
  });
}

const TAKO_LINES = [
  "1 cup all-purpose flour",
  "1 1/2 cups dashi",
  "4 oz boiled octopus, diced",
  "2 tbsp pickled red ginger",
];
const AEBLE_LINES = [
  "2 cups flour",
  "2 cups buttermilk",
  "3 eggs, separated",
  "1 tsp cardamom",
];

describe("case y: the takoyaki ask as quotas, on the pan's uses (62j)", () => {
  it("looks for 4, searches the dish and the pan's uses, and holds two of each group", async () => {
    const tako = await site(recipePage("Takoyaki (Octopus Balls)", TAKO_LINES));
    const shrimp = await site(recipePage("Takoyaki with Shrimp", TAKO_LINES));
    const aeble = await site(recipePage("Danish Aebleskiver", AEBLE_LINES));
    const brownie = await site(
      recipePage("Takoyaki Pan Brownie Bites", [
        "1 box brownie mix",
        "2 eggs",
        "1/3 cup oil",
      ]),
    );
    const frittata = await site(
      recipePage("Mini Frittata Bites", [
        "6 eggs",
        "1/2 cup spinach",
        "1/4 cup feta",
      ]),
    );
    const list = await site("<html><head><title>Uses</title></head></html>");
    const asked = await searchOf(
      (key) =>
        ({
          "takoyaki recipe": [
            {
              title: "Takoyaki Recipe (Octopus Balls) - Just Cooking",
              url: tako,
            },
            { title: "Takoyaki with Shrimp - Sea Kitchen", url: shrimp },
          ],
          "aebleskiver recipe": [
            { title: "Danish Aebleskiver - Nordic Table", url: aeble },
          ],
          "takoyaki pan recipes": [
            {
              title: "Takoyaki Pan Brownie Bites - Sweet Rounds",
              url: brownie,
            },
          ],
          "what to make in an aebleskiver pan": [
            {
              title: "What to Make in an Aebleskiver Pan - Pan Notes",
              url: list,
            },
          ],
          "aebleskiver pan recipe ideas": [
            {
              title: "Mini Frittata Bites in an Aebleskiver Pan - Egg Days",
              url: frittata,
            },
          ],
        })[key] ?? [],
    );
    /* The judge says the brownie bites are takoyaki (its name says so):
     * the code reads them as using the pan for something else. */
    const { chat, calls } = standInChat({
      intent_online_ask: CLAUDE_READ,
      intent_online_pick: {
        picks: [
          { n: 1, why: "The classic octopus balls.", group: "G1" },
          { n: 2, why: "Danish pancake puffs.", group: "G1" },
          { n: 3, why: "Brownies in the pan.", group: "G1" },
          { n: 4, why: "Eggs in the wells.", group: "G2" },
          { n: 5, why: "Another takoyaki.", group: "G1" },
        ],
      },
    });
    const { result, records } = await run(TAKO_ASK, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;

    /* 2 + 2, not "a few". */
    expect(outcome.count).toBe(4);
    expect(
      outcome.wishes?.map(({ text, kind, about }) => [text, kind, about]),
    ).toEqual([
      ["2 × standard", "nice", "set"],
      ["2 × non-standard", "nice", "set"],
      ["varied", "nice", "other"],
    ]);
    /* No quota, nor "uses takoyaki", is what each recipe must meet. */
    expect(outcome.constraints).toBeUndefined();

    /* The dish and the pan's uses, never the pan as a dish. */
    expect(asked).toEqual(
      expect.arrayContaining([
        "takoyaki recipe",
        "aebleskiver recipe",
        "takoyaki pan recipes",
        "what to make in an aebleskiver pan",
        "aebleskiver pan recipe ideas",
      ]),
    );
    expect(asked).not.toContain("takoyaki or aebleskiver pan recipe");

    /* What you have: the dishes' names, whole words. */
    expect(inputsOf(records, "recipe_search")[0]).toMatchObject({
      query: "takoyaki aebleskiver ebelskiver ebleskiver pancake puffs",
    });
    expect(outcome.yours?.map((row) => row.name)).toEqual([
      "Ebelskivers with Lingonberry Jam",
    ]);

    /* The list of the pan's uses is a roundup, never read as a recipe. */
    const read = inputsOf(records, "page_inspect").map((input) => input.url);
    expect(read).not.toContain(list);

    /* The judge saw the groups, and no must. */
    const pick = calls.find((call) => call.schemaName === "intent_online_pick");
    expect(pick?.user).toContain("G1. standard (2)");
    expect(pick?.user).toContain("G2. non-standard (2)");
    expect(pick?.user).not.toContain("What each recipe must meet");

    expect(heldUrls(records)).toEqual([tako, aeble, brownie, frittata]);
    expect(outcome.proposed.map((item) => [item.name, item.group])).toEqual([
      ["Takoyaki (Octopus Balls)", "standard"],
      ["Danish Aebleskiver", "standard"],
      ["Takoyaki Pan Brownie Bites", "non-standard"],
      ["Mini Frittata Bites", "non-standard"],
    ]);
    expect(outcome.proposed.every((item) => !item.misses)).toBe(true);
    expect(outcome.groups).toEqual([
      { label: "standard", amount: 2, held: 2, read: 3 },
      { label: "non-standard", amount: 2, held: 2, read: 2 },
    ]);
    expect(result.text).toContain(
      "By group: 2 of 2 standard; 2 of 2 non-standard.",
    );
    expect(result.text).not.toContain("misses");
    expect(result.text).not.toContain("Panna Cotta");
    expect(await scoreY(records, result)).toEqual({ matched: true, notes: [] });
  });

  it("on qwen's read, says the group it could not fill rather than a miss on each", async () => {
    const tako = await site(recipePage("Takoyaki (Octopus Balls)", TAKO_LINES));
    const aeble = await site(recipePage("Danish Aebleskiver", AEBLE_LINES));
    const shrimp = await site(recipePage("Takoyaki with Shrimp", TAKO_LINES));
    const asked = await searchOf(
      (key) =>
        ({
          "takoyaki recipe": [
            {
              title: "Takoyaki Recipe (Octopus Balls) - Just Cooking",
              url: tako,
            },
          ],
          "aebleskiver recipe": [
            { title: "Danish Aebleskiver - Nordic Table", url: aeble },
          ],
          "best takoyaki recipe": [
            { title: "Takoyaki with Shrimp - Sea Kitchen", url: shrimp },
          ],
        })[key] ?? [],
    );
    /* qwen's shape: the dish as the subject, the groups in its own words. */
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "takoyaki",
        count: 3,
        constraints: ["traditional takoyaki", "creative uses of the pan"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "Classic.", group: "G1" },
          { n: 2, why: "Classic too.", group: "G1" },
          { n: 3, why: "Shrimp.", group: "G1" },
        ],
      },
    });
    const { result, records } = await run(TAKO_ASK, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.count).toBe(4);
    expect(outcome.wishes?.map(({ text }) => text)).toEqual([
      "2 × standard",
      "2 × non-standard",
    ]);
    expect(asked).toEqual(
      expect.arrayContaining([
        "takoyaki pan recipes",
        "aebleskiver pan recipe ideas",
      ]),
    );
    /* The standard group is full: the third takoyaki is not held. */
    expect(heldUrls(records)).toEqual([tako, aeble]);
    expect(outcome.groups).toEqual([
      { label: "standard", amount: 2, held: 2, read: 3 },
      { label: "non-standard", amount: 2, held: 0, read: 0 },
    ]);
    expect(result.text).toContain(
      "By group: 2 of 2 standard; 0 of 2 non-standard (none of the pages I read was one).",
    );
    expect(result.text).toContain("I found 2 of the 4 you asked for");
    expect(result.text).not.toContain("misses");
    expect(result.text).not.toContain("None of them meets");
    expect(await scoreY(records, result)).toEqual({ matched: true, notes: [] });
  });
});

describe("a split with no equipment: the judge's groups, code's where it reads them (62j)", () => {
  it("holds 2 vegetarian and 1 with chicken, the chicken read on the lines", async () => {
    const minestrone = await site(
      recipePage("Minestrone", [
        "1 can cannellini beans",
        "2 carrots",
        "1 zucchini",
      ]),
    );
    const lentil = await site(
      recipePage("Red Lentil Soup", [
        "1 cup red lentils",
        "1 onion",
        "1 tsp cumin",
      ]),
    );
    const noodle = await site(
      recipePage("Chicken Noodle Soup", [
        "1 lb chicken thighs",
        "8 oz egg noodles",
        "2 carrots",
      ]),
    );
    const bean = await site(
      recipePage("Black Bean Soup", ["2 cans black beans", "1 onion"]),
    );
    const asked = await searchOf((key) =>
      key === "soup recipe"
        ? [
            { title: "Minestrone Soup - Garden Pot", url: minestrone },
            { title: "Red Lentil Soup - Spice Shelf", url: lentil },
            { title: "Chicken Noodle Soup - Sunday Bowl", url: noodle },
            { title: "Black Bean Soup - Bean Bowl", url: bean },
          ]
        : [],
    );
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "soup",
        count: 6,
        constraints: ["vegetarian", "with chicken"],
      },
      /* The judge puts the chicken soup with the vegetarian ones. */
      intent_online_pick: {
        picks: [
          { n: 3, why: "Chicken and noodles.", group: "G1" },
          { n: 1, why: "Beans and vegetables.", group: "G1" },
          { n: 2, why: "Lentils.", group: "G1" },
          { n: 4, why: "Black beans.", group: "G1" },
        ],
      },
    });
    const { result, records } = await run(
      "Find 3 soup recipes: 2 vegetarian and 1 with chicken",
      chat,
    );
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.count).toBe(3);
    /* Each quota whose kind is a modifier has a search of its own. */
    expect(asked).toEqual(
      expect.arrayContaining(["soup vegetarian recipe", "soup chicken recipe"]),
    );
    expect(heldUrls(records)).toEqual([noodle, minestrone, lentil]);
    expect(outcome.proposed.map((item) => item.group)).toEqual([
      "with chicken",
      "vegetarian",
      "vegetarian",
    ]);
    expect(result.text).toContain(
      "By group: 2 of 2 vegetarian; 1 of 1 with chicken.",
    );
  });
});

describe("a quota chip given back runs as a quota (62j)", () => {
  it("counts a given quota into the total and never judges it on a page", () => {
    const wish = makeWish("3 × non-standard", {
      id: "w1",
      kind: "must",
      by: "you",
    });
    expect(wish.about).toBe("set");
    expect(quotaOf(wish.text)).toEqual({ amount: 3, kind: "non-standard" });
  });
});
