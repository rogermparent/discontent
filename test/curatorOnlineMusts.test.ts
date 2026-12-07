// @vitest-environment node
//
// 62f: the w03 misses of the 2026-12-06 qwen3.5:9b rerun after 62b and 62e
// (SearXNG badly degraded: Brave, DuckDuckGo and Google CSE down, Bing
// matching the first word only):
//
// - case v (jobs 01M9758AVV2M4YH7RWRJGJMQ98 and two more) held
//   carlsbadcravings' Pepperoni Pizza Pinwheels as meeting "makes the pizza
//   dough from scratch" and "no store-bought dough", on the judge's word —
//   its first line is "13 oz. pkg. refrigerated pizza dough" (Df1);
// - case x (01M975PPE0CA30DXSEV7TW7BZM and two more) never made the ask's
//   own chili a must — the read named only the dishes of its examples —
//   and held Taste of Home's Frito Pie, which has no chili (Df2);
// - case k2 (01M974S005KY1QMJST4106DM8M): one page a site kept the site's
//   first row, so Food Network's "Good Eats Roast Turkey" took its read
//   from Ree's "Loaded Potato Croquettes" on the same results page (Df3);
// - smalls: lines with no letters ("\"") said "lacks", and a Microsoft
//   sign-in page was read twice (Df4).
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
import { closeDishTitle } from "recipe-website-common/util/closeRecipeName";
import { sourceUrlKey } from "recipe-website-common/util/roundupPage";

import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  askFoodWords,
  chiliConstraint,
  chiliVerdict,
  fitsChecks,
  ingredientVerdict,
  mustCheck,
  mustChecks,
  readableLines,
  replacesSiteRow,
  scratchDoughConstraint,
  scratchDoughVerdict,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  foodWords,
  junkResult,
  junkUrl,
  titleNamesFood,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineSearch";
import { titleDish } from "../websites/recipe-website/editor/controller/agent/intents/text";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import {
  askBoundMust,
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
  parseCases,
} from "../websites/recipe-website/editor/scripts/agentMeasure";

const MODEL_URL = "http://model.test:11434";

/* carlsbadcravings' Pepperoni Pizza Pinwheels, as case v's runs read them. */
const CARLSBAD_LINES = [
  "1 13 oz. pkg. refrigerated pizza dough",
  "OR 1 Recipe Homemade Pizza Dough (prepared through step 4*)",
  "2 cups marinara sauce",
  "1/2 tsp EACH (onion powder, dried basil, dried parsley)",
  "1/4 tsp EACH dried oregano (garlic powder, salt, pepper, crushed red pepper)",
  "1 cup freshly grated mozzarella cheese",
  "1/3 cup freshly grated Parmesan cheese",
  "32 pepperonis",
  "1/2 cup finely chopped green peppers ((or combo of your fav chopped toppings))",
];

/* A pinwheel that makes its own dough. */
const SCRATCH_LINES = [
  "2 1/4 tsp active dry yeast",
  "1 cup warm water",
  "2 1/2 cups all-purpose flour",
  "1 cup mozzarella",
  "1/2 cup pizza sauce",
];

/* Taste of Home's Frito Pie, as case x's runs read it: no chili. */
const TOH_FRITO_LINES = [
  "1 pound ground beef",
  "1 medium onion, chopped",
  "2 cans (15 ounces each) Ranch Style beans (pinto beans in seasoned tomato sauce)",
  "1 package (9-1/4 ounces) Frito corn chips",
  "2 cans (10 ounces each) enchilada sauce",
  "2 cups shredded cheddar cheese",
  "Thinly sliced green onions, optional",
];

/* The Pioneer Woman's Chili Mac and Cheese: a pot of chili made, none used. */
const PW_CHILI_MAC_LINES = [
  "2 tbsp. olive oil",
  "1 lb. ground beef",
  "1 small yellow onion, diced",
  "2 tbsp. chili powder",
  "2 tsp. ground cumin",
  "3 c. beef broth",
  "12 oz. large elbow macaroni",
  "1 (15-oz.) can pinto beans, drained",
];

/* ------------------------------------------------------------------ */
/* The readings in code                                                */
/* ------------------------------------------------------------------ */

describe("a dough made from scratch is read from the lines (62f, Df1)", () => {
  const V_MUSTS = [
    "makes the pizza dough from scratch",
    "no store-bought dough",
  ];

  it("reads case v's musts as a scratch dough, and not an ingredient or a method", () => {
    for (const constraint of [
      ...V_MUSTS,
      "not store-bought dough",
      "homemade crust",
      "makes its own dough",
      "not ones that just have pizza dough as an ingredient",
    ]) {
      expect(scratchDoughConstraint(constraint), constraint).toBe(true);
    }
    for (const constraint of [
      "made with puff pastry",
      "no-knead dough",
      "pizza dough",
      "includes greens",
      "from scratch",
    ]) {
      expect(scratchDoughConstraint(constraint), constraint).toBe(false);
    }
  });

  it("says carlsbadcravings' pinwheels lack it, though the judge said they meet it", () => {
    for (const constraint of V_MUSTS) {
      const check = mustCheck(constraint, "pizza pinwheels");
      expect(check, constraint).toBeDefined();
      expect(check!({ lines: CARLSBAD_LINES }), constraint).toBe("lacks");
      expect(check!({ lines: SCRATCH_LINES }), constraint).toBe("uses");
    }
  });

  it("reads a bought dough's line, and a risen dough with no leavening", () => {
    const risen = { leavened: true };
    for (const line of [
      "1 tube (13.8 oz) refrigerated pizza crust",
      "1 lb store-bought pizza dough",
      "1 can (8 oz) crescent rolls",
      "1 sheet frozen puff pastry, thawed",
    ]) {
      expect(
        scratchDoughVerdict({ lines: [line, ...SCRATCH_LINES] }, risen),
        line,
      ).toBe("lacks");
    }
    /* No bought line, but no yeast, baking powder or self-rising flour. */
    expect(
      scratchDoughVerdict(
        { lines: ["1 lb pizza dough", "1 cup cheese"] },
        risen,
      ),
    ).toBe("lacks");
    /* Self-rising flour and Greek yogurt: a scratch dough (58h). */
    expect(
      scratchDoughVerdict(
        { lines: ["1 1/2 cups self-rising flour", "1 cup Greek yogurt"] },
        risen,
      ),
    ).toBe("uses");
  });

  it("leaves the judge's word where the page gives a choice, or can't say (Df1-1)", () => {
    /* "Or homemade" on the bought line itself: the page offers both. */
    expect(
      scratchDoughVerdict(
        {
          lines: [
            "1 lb pizza dough, store-bought or homemade",
            "2 1/4 tsp yeast",
          ],
        },
        { leavened: true },
      ),
    ).toBe("unsure");
    /* A pie crust needs no leavening: flour and butter may be either. */
    expect(
      scratchDoughVerdict(
        { lines: ["2 1/2 cups flour", "1 cup cold butter", "ice water"] },
        { leavened: false },
      ),
    ).toBe("unsure");
    /* …but a bought one is still read. */
    expect(
      scratchDoughVerdict(
        { lines: ["1 refrigerated pie crust", "4 apples"] },
        { leavened: false },
      ),
    ).toBe("lacks");
    /* What a crust is made of is no bought crust. */
    expect(
      scratchDoughVerdict(
        {
          lines: ["1 package graham crackers, for the crust", "1/2 cup butter"],
        },
        { leavened: false },
      ),
    ).toBe("unsure");
    expect(scratchDoughVerdict({}, { leavened: true })).toBe("unsure");
    expect(scratchDoughVerdict({ lines: ['"'] }, { leavened: true })).toBe(
      "unsure",
    );
    /* A pie's homemade crust is not held to a pizza's leavening. */
    expect(
      mustCheck("homemade pie crust", "apple pie")!({
        lines: ["2 1/2 cups flour", "1 cup cold butter"],
      }),
    ).toBe("unsure");
  });
});

describe("chili as an ingredient is read from the lines (62f, Df2)", () => {
  it("reads the subject's chili as a must the code can check", () => {
    expect(chiliConstraint("uses leftover chili", "leftover chili")).toBe(true);
    expect(
      chiliConstraint("uses leftover chili as an ingredient", "leftover chili"),
    ).toBe(true);
    expect(chiliConstraint("uses chili", "leftover chili")).toBe(true);
    expect(chiliConstraint("leftover chili con carne")).toBe(true);
    /* A named dish, a pepper's dish, a negation: the judge's. */
    for (const [constraint, subject] of [
      ["chili mac", "leftover chili"],
      ["Frito pie", "leftover chili"],
      ["chili", "noodles"],
      ["no chili", "leftover chili"],
    ]) {
      expect(chiliConstraint(constraint, subject), constraint).toBe(false);
    }
  });

  it("says Taste of Home's Frito Pie and a chili mac of chili powder lack chili", () => {
    expect(chiliVerdict({ lines: TOH_FRITO_LINES })).toBe("lacks");
    expect(chiliVerdict({ lines: PW_CHILI_MAC_LINES })).toBe("lacks");
    /* A pot of chili is not a recipe that uses one: its name is not read. */
    expect(
      chiliVerdict({
        name: "The Best Chili Recipe",
        lines: ["1 tablespoon chili powder", "2 pounds lean ground beef"],
      }),
    ).toBe("lacks");
    for (const line of [
      "1 tbsp chili powder",
      "1.25 oz. packet chili seasoning mix",
      "1 can (4 oz) diced green chiles",
      "2 Thai chilies",
      "1 can chili beans",
      "1/2 tsp red chili flakes",
    ]) {
      expect(chiliVerdict({ lines: [line] }), line).toBe("lacks");
    }
    for (const line of [
      "3 cups leftover chili",
      "1 (15 oz) can chili with beans",
      "2 cups chili con carne",
      "2 cups chilli, warmed",
    ]) {
      expect(chiliVerdict({ lines: [line] }), line).toBe("uses");
    }
    expect(chiliVerdict({})).toBe("unsure");
    expect(chiliVerdict({ lines: ['"', '"'] })).toBe("unsure");
  });

  /* The ask of case x, as 2026-12-06's runs asked it. */
  const X_ASK =
    "Find 3 recipes that I don't already have that use leftover chili as an ingredient, like chili mac, chili-stuffed baked potatoes or Frito pie";

  it("adds the ask's own chili as a must when the read named only its examples", () => {
    const read = askBoundMust(
      readWishes(["chili mac", "chili-stuffed baked potatoes", "Frito pie"], {
        by: "ask",
        kind: "nice",
      }),
      X_ASK,
    );
    const list = subjectBoundMust(read, X_ASK, "leftover chili");
    expect(list.map(({ text, kind, by }) => [text, kind, by])).toEqual([
      ["chili mac", "nice", "ask"],
      ["chili-stuffed baked potatoes", "nice", "ask"],
      ["Frito pie", "nice", "ask"],
      ["uses leftover chili", "must", "ask"],
    ]);
    expect(new Set(list.map((wish) => wish.id)).size).toBe(4);
    /* …and the code reads it on every page with lines. */
    const checks = mustChecks(
      list.map((wish) => wish.text),
      "leftover chili",
    );
    expect([...checks.keys()]).toEqual([3]);
    expect(fitsChecks({ lines: TOH_FRITO_LINES }, checks.values())).toBe(false);
    expect(
      fitsChecks({ lines: ["3 cups leftover chili"] }, checks.values()),
    ).toBe(true);
  });

  it("adds the subject's bound food once, never one a wish already names", () => {
    /* 58f's read named it: nothing added. */
    const named = askBoundMust(
      readWishes(["uses leftover chili as an ingredient"], {
        by: "ask",
        kind: "nice",
      }),
      X_ASK,
    );
    expect(subjectBoundMust(named, X_ASK, "leftover chili")).toEqual(named);
    /* Case k2's read put the potatoes in the subject: a must again. */
    const k2 =
      "Find 3 Thanksgiving croquette recipes with potatoes that I don't already have";
    expect(
      subjectBoundMust([], k2, "Thanksgiving potato croquettes").map(
        ({ text, kind }) => [text, kind],
      ),
    ).toEqual([["uses potatoes", "must"]]);
    /* A bound food that is not the subject's is 60b's, not this. */
    expect(subjectBoundMust([], k2, "Thanksgiving croquettes")).toEqual([]);
    /* No binding words, a hedge, a choice: nothing. */
    expect(
      subjectBoundMust(
        [],
        "3 pulled pork recipes I don't already have",
        "pulled pork",
      ),
    ).toEqual([]);
    expect(
      subjectBoundMust(
        [],
        "Find chili recipes, maybe with leftover chili",
        "leftover chili",
      ),
    ).toEqual([]);
    expect(
      subjectBoundMust([], "Find soups made with beans or lentils", "beans"),
    ).toEqual([]);
  });
});

describe("one page a site: the row that names the ask's food (62f, Df3)", () => {
  it("reads a title's food words, its other forms counting", () => {
    const food = foodWords("Thanksgiving potato croquettes");
    expect(titleNamesFood("Good Eats Roast Turkey | Food Network", food)).toBe(
      false,
    );
    expect(
      titleNamesFood("Loaded Potato Croquettes | Ree Drummond", food),
    ).toBe(true);
    expect(titleNamesFood("Croquetas de Papa - Blog", food)).toBe(true);
    expect(titleNamesFood("Thanksgiving Dinner Ideas", food)).toBe(false);
  });
});

describe("the smalls (62f, Df4)", () => {
  it("says unsure, never lacks, on lines with no letters", () => {
    /* realcajunrecipes.com's croquettes, as case k's first run parsed them. */
    const lines = Array.from({ length: 11 }, () => '"');
    expect(readableLines(lines)).toBe(false);
    expect(readableLines(["2 cups crab"])).toBe(true);
    expect(ingredientVerdict({ lines }, ["potatoes"])).toBe("unsure");
    expect(ingredientVerdict({ lines: ["2 cups crab"] }, ["potatoes"])).toBe(
      "lacks",
    );
  });

  it("drops sign-in and account pages unread", () => {
    const food = foodWords("Thanksgiving croquettes");
    for (const url of [
      "https://myaccount.microsoft.com/login",
      "https://www.microsoft.com/?msockid=0e5d73481a4c64593d366b601bbc6540",
      "https://login.live.com/",
      "https://accounts.google.com/v3/signin/identifier",
      "https://example.com/account/orders",
      "https://example.com/auth/callback",
      "https://example.com/sign-in",
      "https://example.com/oauth2/authorize",
    ]) {
      expect(junkUrl(url), url).toBe(true);
      expect(
        junkResult({ title: "Sign in to your account", url }, food),
        url,
      ).toBe("site");
    }
    for (const url of [
      "https://example.com/author/ree-drummond",
      "https://example.com/recipes/potato-croquettes",
      "https://www.foodnetwork.com/recipes/loaded-potato-croquettes",
    ]) {
      expect(junkUrl(url), url).toBe(false);
    }
  });
});

/* ------------------------------------------------------------------ */
/* The review's findings: when unsure, "unsure" — never a false "lacks" */
/* ------------------------------------------------------------------ */

describe("62f review: a scratch page's own lines never read as a bought dough", () => {
  it("reads a qualifier only within three words before the dough, and never a leavening's line", () => {
    for (const line of [
      "1 (1/4 oz) package active dry yeast, for the pizza dough",
      "Dough: 1 (1/4-ounce) package active dry yeast",
      "1 can pizza sauce, spread on the crust",
      "1 package pepperoni, for topping the crust",
      "1 cup frozen butter, cubed, for a flaky crust",
    ]) {
      /* A risen dough whose lines name yeast: "uses". */
      expect(
        scratchDoughVerdict(
          { lines: [line, ...SCRATCH_LINES] },
          { leavened: true },
        ),
        line,
      ).toBe("uses");
      /* A pastry's, with nothing bought: the judge's word. */
      expect(
        scratchDoughVerdict(
          { lines: [line, "2 cups flour"] },
          { leavened: false },
        ),
        line,
      ).toBe("unsure");
    }
  });

  it("still reads a bought dough, its qualifier before it or a bought word just after", () => {
    for (const line of [
      "1 13 oz. pkg. refrigerated pizza dough",
      "1 tube (13.8 oz) refrigerated pizza crust",
      "1 (8 oz) can refrigerated crescent dough",
      "1 lb pizza dough, store-bought",
      "1 refrigerated pie crust",
    ]) {
      expect(
        scratchDoughVerdict(
          { lines: [line, "2 cups flour"] },
          { leavened: false },
        ),
        line,
      ).toBe("lacks");
    }
  });

  it("counts a sourdough discard, RapidRise, instant, a poolish and a biga as leavening", () => {
    for (const line of [
      "1/4 cup sourdough discard",
      "1 packet RapidRise yeast",
      "1 packet Rapid Rise",
      "2 1/4 tsp instant",
      "1 cup poolish (made the night before)",
      "200 g biga",
    ]) {
      expect(
        scratchDoughVerdict(
          { lines: [line, "3 cups bread flour", "1 cup water"] },
          { leavened: true },
        ),
        line,
      ).toBe("uses");
    }
    /* "Instant" with a food after it is no leavening. */
    expect(
      scratchDoughVerdict(
        { lines: ["1 tbsp instant coffee", "3 cups flour"] },
        { leavened: true },
      ),
    ).toBe("lacks");
  });
});

describe("62f review: a negation must govern the bought word (Df1-2)", () => {
  it("reads no scratch must where the bought dough is asked for or allowed", () => {
    for (const constraint of [
      "uses store-bought pie crust, not homemade",
      "store-bought dough is fine, no need to make your own",
      "no canned soup in the crust",
      "refrigerated pizza dough",
    ]) {
      expect(scratchDoughConstraint(constraint), constraint).toBe(false);
      expect(mustCheck(constraint, "pizza pinwheels"), constraint).toBe(
        undefined,
      );
    }
  });

  it("reads one where the negation governs it", () => {
    for (const constraint of [
      "no store-bought dough",
      "doesn't use refrigerated dough",
      "without any store-bought crust",
      "no store-bought or frozen pie crust",
      "homemade crust, not store-bought",
      "not ones that just have pizza dough as an ingredient",
    ]) {
      expect(scratchDoughConstraint(constraint), constraint).toBe(true);
    }
  });
});

describe("62f review: chili the dish and chili the pepper", () => {
  it("reads a can's or a cup's hot or mild chili, and chili verde, as the dish", () => {
    for (const line of [
      "1 can Hormel hot chili",
      "1 can mild chili",
      "2 cups leftover chili verde",
    ]) {
      expect(chiliVerdict({ lines: [line] }), line).toBe("uses");
    }
  });

  it("reads a counted chile with a knife's word, a chile verde salsa and hot chilies as a pepper", () => {
    for (const line of [
      "1 large chile, seeded",
      "1 chili, chopped",
      "2 hot chilies",
      "1 jar chile verde salsa",
    ]) {
      expect(chiliVerdict({ lines: [line] }), line).toBe("lacks");
    }
  });
});

describe("62f review: subjectBoundMust adds no twin and no negated food", () => {
  const ASK =
    "Find 3 recipes that use leftover chili as an ingredient, like chili mac";

  it("takes a wish naming the food without leftover or cooked as naming it", () => {
    const have = readWishes(["uses chili"], { by: "ask", kind: "must" });
    expect(
      subjectBoundMust(have, ASK, "leftover chili").map((wish) => wish.text),
    ).toEqual(["uses chili"]);
    /* With no such wish, it is added. */
    expect(
      subjectBoundMust([], ASK, "leftover chili").map((wish) => wish.text),
    ).toEqual(["uses leftover chili"]);
  });

  it("never binds a food the ask rules out", () => {
    expect(
      subjectBoundMust([], "Find 3 chicken recipes with no chicken", "chicken"),
    ).toEqual([]);
    expect(
      subjectBoundMust(
        [],
        "Find 3 chicken recipes with no chicken skin",
        "chicken skin",
      ),
    ).toEqual([]);
  });
});

describe("62f review: one page a site (Df3)", () => {
  it("reads no how-it's-made word as the ask's food", () => {
    const food = askFoodWords(
      "pizza pinwheels",
      [],
      ["makes the pizza dough from scratch", "no store-bought dough"],
    );
    for (const word of ["from", "scratch", "homemade", "made", "store"]) {
      expect(food, word).not.toContain(word);
    }
    expect(food).toContain("pizza");
    expect(titleNamesFood("Homemade Granola From Scratch | A Site", food)).toBe(
      false,
    );
    expect(
      askFoodWords("homemade croquettes", [], ["homemade", "from scratch"]),
    ).not.toContain("homemade");
  });

  it("never replaces a row already queued or read (settled)", () => {
    const food = askFoodWords("Thanksgiving potato croquettes", [], []);
    const turkey = { title: "Good Eats Roast Turkey | Food Network" };
    const croquettes = "Loaded Potato Croquettes | Food Network";
    /* Not yet queued: the row that names the food takes its place. */
    expect(
      replacesSiteRow({ index: 2, ...turkey }, croquettes, {
        settled: 2,
        food,
      }),
    ).toBe(true);
    /* Queued or read (before `settled`): it stays. */
    expect(
      replacesSiteRow({ index: 1, ...turkey }, croquettes, {
        settled: 2,
        food,
      }),
    ).toBe(false);
    /* A kept row that names the food, or a new one that names none: stays. */
    expect(
      replacesSiteRow(
        { index: 3, title: "Potato Croquettes" },
        "Loaded Potato Croquettes",
        { settled: 0, food },
      ),
    ).toBe(false);
    expect(
      replacesSiteRow({ index: 3, ...turkey }, "Cranberry Sauce", {
        settled: 0,
        food,
      }),
    ).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Whole runs on a stand-in search and model                           */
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
      { "@type": "HowToStep", text: "Bake it." },
    ],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** One site on 127.0.0.1 answering each page at `/<key>`; the URLs by key. */
async function site(
  pages: Record<string, string>,
): Promise<Record<string, string>> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const html = pages[url.pathname.slice(1)];
    if (html === undefined) {
      response.writeHead(404).end("not found");
      return;
    }
    response.writeHead(200, { "content-type": "text/html" }).end(html);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return Object.fromEntries(
    Object.keys(pages).map((key) => [key, `${base}/${key}`]),
  );
}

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
        unresponsive_engines: [["brave", "Suspended: too many requests"]],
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
  dir = await mkdtemp(join(tmpdir(), "online-musts-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "online-musts-content-"));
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
  /* A corpus with indexes: an empty content directory has none (F30). */
  await createRecipe(ctx, { name: "Lemon Bars", date: 1_000 });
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

describe("case x: the ask's chili is a must, read on the lines (Df2)", () => {
  const X_ASK =
    "Find 3 recipes that I don't already have that use leftover chili as an ingredient, like chili mac, chili-stuffed baked potatoes or Frito pie";

  it("leaves out the Frito Pie with no chili and reads the Frito pie it once set aside", async () => {
    const toh = (
      await site({ "frito-pie": recipePage("Frito Pie", TOH_FRITO_LINES) })
    )["frito-pie"];
    const mac = (
      await site({
        "chili-mac": recipePage("Chili Mac", [
          "8 oz elbow macaroni",
          "3 cups leftover chili",
          "1 cup shredded cheddar",
        ]),
      })
    )["chili-mac"];
    const southern = (
      await site({
        "frito-pie-recipe": recipePage("Frito Pie Recipe", [
          "1 bag Fritos",
          "3 cups leftover chili",
          "1/2 onion, chopped",
        ]),
      })
    )["frito-pie-recipe"];
    const fries = (
      await site({
        fries: recipePage("Chili Cheese Fries", [
          "1 lb frozen fries",
          "2 cups leftover chili",
          "1 cup cheddar",
        ]),
      })
    )["fries"];
    const SOUTHERN_TITLE = "Frito Pie Recipe - Southern Living";
    /* Before 62f, its title was Taste of Home's dish: set aside, unread. */
    expect(closeDishTitle(titleDish(SOUTHERN_TITLE), "Frito Pie")).toBe(true);
    await searchOf((key) =>
      key === "leftover chili recipe"
        ? [
            {
              title: "Frito Pie Recipe: How to Make It - Taste of Home",
              url: toh,
            },
            { title: "Chili Cheese Fries - Game Day Eats", url: fries },
          ]
        : key === "chili mac recipe"
          ? [{ title: "Chili Mac - Weeknight Kitchen", url: mac }]
          : key === "frito pie recipe"
            ? [{ title: SOUTHERN_TITLE, url: southern }]
            : [],
    );
    /* qwen3.5:9b's read in all three runs: the examples only, all nice;
     * its pick held Taste of Home's as using leftover chili. */
    const { chat, calls } = standInChat({
      intent_online_ask: {
        subject: "leftover chili",
        count: 3,
        constraints: ["chili mac", "chili-stuffed baked potatoes", "Frito pie"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "Uses leftover chili over Fritos.", meets: ["C", "D"] },
          { n: 2, why: "Macaroni in the chili.", meets: ["A", "D"] },
          { n: 3, why: "Fritos and chili.", meets: ["C", "D"] },
        ],
      },
    });
    const { result, records } = await run(X_ASK, chat);
    expect(result.stopReason).toBe("done");

    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.constraints).toEqual([
      "chili mac",
      "chili-stuffed baked potatoes",
      "Frito pie",
      "uses leftover chili",
    ]);
    expect(
      outcome.wishes?.map(({ text, kind }) => [text, kind]),
    ).toContainEqual(["uses leftover chili", "must"]);
    const pick = calls.find((call) => call.schemaName === "intent_online_pick");
    expect(pick?.user).toContain("D. uses leftover chili");

    /* Taste of Home's has no chili: no twin, so Southern Living's is read. */
    const read = urlsOf(records, "page_inspect");
    expect(read).toEqual([toh, mac, southern, fries]);
    /* The judge's first pick, with no chili in its lines, goes last (it
     * meets no must the code reads) and is never held. */
    expect(heldUrls(records)).toEqual([mac, southern, fries]);
    expect(outcome.proposed.map((item) => item.url)).not.toContain(toh);
    expect(await score("x", records, result.outcome)).toEqual({
      matched: true,
      notes: [],
    });
  });
});

describe("case k2: a site's row that names the dish is read (Df3)", () => {
  const K2_ASK =
    "Find 3 Thanksgiving croquette recipes with potatoes that I don't already have";

  it("reads Ree's croquettes, not the site's first row, and holds the potato as a must", async () => {
    const network = await site({
      "good-eats-roast-turkey": recipePage("Good Eats Roast Turkey", [
        "1 (14 to 16 pound) turkey",
        "1 cup kosher salt",
      ]),
      "loaded-potato-croquettes": recipePage("Loaded Potato Croquettes", [
        "2 cups mashed potatoes",
        "4 slices bacon, crumbled",
        "1 cup panko",
      ]),
    });
    const cocktail = (
      await site({
        cocktail: recipePage("Mashed Potato Croquettes with Cranberry Mayo", [
          "2 cups mashed potatoes",
          "1/2 cup cranberry sauce",
        ]),
      })
    )["cocktail"];
    const owl = (
      await site({
        owl: recipePage("Leftover Turkey & Mashed Potato Croquettes", [
          "2 cups mashed potatoes",
          "1 cup diced turkey",
        ]),
      })
    )["owl"];
    const asked = await searchOf((key) =>
      key.startsWith("Thanksgiving potato croquettes recipe")
        ? [
            {
              title:
                "Good Eats Roast Turkey Recipe | Alton Brown | Food Network",
              url: network["good-eats-roast-turkey"],
            },
            {
              title:
                "Mashed Potato Croquettes with Cranberry Mayo - A Cocktail Blog",
              url: cocktail,
            },
            {
              title:
                "Loaded Potato Croquettes Recipe | Ree Drummond | Food Network",
              url: network["loaded-potato-croquettes"],
            },
            {
              title:
                "Leftover Turkey & Mashed Potato Croquettes - The Night Owl",
              url: owl,
            },
          ]
        : [],
    );
    /* The rerun's read: the potatoes folded into the subject. */
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "Thanksgiving potato croquettes",
        count: 3,
        constraints: [],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "potato", meets: ["A"] },
          { n: 2, why: "potato", meets: ["A"] },
          { n: 3, why: "potato", meets: ["A"] },
        ],
      },
    });
    const { result, records } = await run(K2_ASK, chat);
    expect(result.stopReason).toBe("done");
    expect(asked[0]).toMatch(/^Thanksgiving potato croquettes recipe\b/);

    /* Before 62f, the turkey took the site's one read. */
    const read = urlsOf(records, "page_inspect");
    expect(read).not.toContain(network["good-eats-roast-turkey"]);
    expect(read).toEqual([network["loaded-potato-croquettes"], cocktail, owl]);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.constraints).toEqual(["uses potatoes"]);
    expect(outcome.wishes?.map(({ text, kind }) => [text, kind])).toEqual([
      ["uses potatoes", "must"],
    ]);
    expect(heldUrls(records)).toEqual([
      network["loaded-potato-croquettes"],
      cocktail,
      owl,
    ]);
    expect(await score("k2", records, result.outcome)).toEqual({
      matched: true,
      notes: [],
    });
  });
});
