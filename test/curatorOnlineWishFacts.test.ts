// @vitest-environment node
//
// 63b: Roger's /curator runs of 2026-12-09 (Claude, each ask a part):
//
// - F2 — "2 ground turkey weeknight dinners I don't already have": a
//   15-minute Korean Ground Turkey "Misses “weeknight”" (the judge looked
//   for the word). A weeknight is a time, read against the page's own times.
// - F3 — "3 things to make in a takoyaki pan, savory or sweet, …": “savory
//   or sweet” became a wish a dessert takoyaki "missed". It states none.
// - F4 — "You have" listed White Russian for "white fish", dinner rolls for
//   "dinner", sheet pan shrimp for "takoyaki pan", Vanilla Bean Panna Cotta
//   and a green bean casserole for "bean dinners". It matches the food.
// - F9 — a salad whose yield says "serves 4 as a side" passed "works as a
//   whole meal".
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
  mustCheck,
  onlineAnswer,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  askTimeWish,
  draftTime,
  factCheck,
  judgeWords,
  statedNote,
  timeReadingNote,
  timeVerdict,
  timeWish,
  timeWords,
  WEEKNIGHT_MINUTES,
  wholeMealVerdict,
  wholeMealWish,
  withoutTimeWords,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineFacts";
import { mergeFollowRead } from "../websites/recipe-website/editor/controller/agent/intents/onlineFollow";
import {
  yoursFoods,
  yoursQuery,
  yoursRows,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineSets";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import {
  readWishes,
  statesNoConstraint,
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
  namesPhrase,
  parseCases,
  type NewImportsCase,
} from "../websites/recipe-website/editor/scripts/agentMeasure";

const MODEL_URL = "http://model.test:11434";

const CASES_FILE = resolve(
  __dirname,
  "../websites/recipe-website/editor/scripts/curator-cases.json",
);

const caseOf = (id: string): NewImportsCase => {
  const found = parseCases(JSON.parse(readFileSync(CASES_FILE, "utf8"))).find(
    (entry) => entry.id === id,
  );
  if (found?.kind !== "new-imports") throw new Error(`no case ${id}`);
  return found;
};

/* ------------------------------------------------------------------ */
/* F3: words that state no constraint                                   */
/* ------------------------------------------------------------------ */

describe("words that state no constraint are no wish (63b, F3)", () => {
  it("reads both sides of an either-or, and no preference, as none", () => {
    for (const text of [
      "savory or sweet",
      "sweet or savory",
      "Savoury or sweet",
      "can be savory or sweet",
      "either sweet or savory is fine",
      "hot or cold",
      "spicy or mild",
      "either",
      "any kind",
      "any style",
      "either one",
      "no preference",
      "doesn't matter",
      "open to anything",
    ]) {
      expect(statesNoConstraint(text), text).toBe(true);
    }
  });

  it("keeps a flavour, a choice a recipe meets, and every other wish", () => {
    for (const text of [
      "sweet and savory",
      "savory",
      "sweet",
      "chicken or beef",
      "uses bacon or ham",
      "with or without nuts",
      "no dairy",
      "one dish",
      "one pot",
      "weeknight",
      "any kind of fish",
      "kid friendly",
      "",
    ]) {
      expect(statesNoConstraint(text), text).toBe(false);
    }
  });

  it("makes no wish of them, in a first read or a follow-up's", () => {
    expect(
      readWishes(["savory or sweet", "crispy", "any kind"], {
        by: "ask",
        kind: "nice",
      }).map((wish) => [wish.id, wish.text]),
    ).toEqual([["w1", "crispy"]]);
    const merged = mergeFollowRead(
      { subject: "takoyaki", count: 2, constraints: ["either", "with cheese"] },
      {
        first: "3 takoyaki recipes",
        shown: [],
        read: { subject: "takoyaki", count: 3, constraints: [] },
      } as unknown as Parameters<typeof mergeFollowRead>[1],
      "2 more with cheese, either kind",
    );
    expect(merged.constraints).toEqual(["with cheese"]);
    expect(merged.added).toEqual(["with cheese"]);
  });
});

/* ------------------------------------------------------------------ */
/* F2: a weeknight is a time                                            */
/* ------------------------------------------------------------------ */

describe("a weeknight is a time (63b, F2)", () => {
  it("reads weeknight words as 45 minutes or less, and the ask's own numbers", () => {
    expect(WEEKNIGHT_MINUTES).toBe(45);
    expect(timeWish("weeknight")).toEqual({ max: 45, word: "weeknight" });
    expect(timeWish("Weeknight-friendly")).toEqual({
      max: 45,
      word: "weeknight",
    });
    expect(timeWish("good for a busy night")?.max).toBe(45);
    expect(timeWish("busy weeknight")?.word).toBe("busy weeknight");
    expect(timeWish("school night")?.max).toBe(45);
    expect(timeWish("week night dinners")?.max).toBe(45);
    expect(timeWish("under 30 minutes")).toEqual({ max: 30 });
    expect(timeWish("ready in 20 min")).toEqual({ max: 20 });
    expect(timeWish("30 minutes or less")).toEqual({ max: 30 });
    expect(timeWish("no more than 40 minutes")).toEqual({ max: 40 });
    expect(timeWish("30-minute meals")).toEqual({ max: 30 });
    expect(timeWish("within an hour")).toEqual({ max: 60 });
    expect(timeWish("under 1.5 hours")).toEqual({ max: 90 });
    /* The ask's number wins over the word's. */
    expect(timeWish("weeknight, under 30 minutes")).toEqual({ max: 30 });
  });

  it("takes the lower of the ask's number and a weeknight's, and whole lengths of time (63b review)", () => {
    expect(timeWish("30-minute weeknight dinners")).toEqual({ max: 30 });
    expect(timeWish("weeknight, under 2 hours")).toEqual({
      max: 45,
      word: "weeknight",
    });
    expect(timeWish("under 1 hour 30 minutes")).toEqual({ max: 90 });
    expect(timeWish("an hour and a half or less")).toEqual({ max: 90 });
    expect(timeWish("1 hour 15 minutes or less")).toEqual({ max: 75 });
    expect(timeWish("in 1 hour and 10 minutes")).toEqual({ max: 70 });
    expect(timeWish("restaurant-style, under 30 minutes")).toEqual({
      max: 30,
    });
  });

  it("reads no limit on the whole in a part's time, “takes N” or “or more” (63b review)", () => {
    for (const text of [
      "under 15 minutes of prep",
      "cook time under 20 minutes",
      "hands-on time under 20 minutes",
      "under 10 minutes active time",
      "takes 30 minutes",
      "ready in 2 hours or more",
      "30 minutes or longer",
    ]) {
      expect(timeWish(text), text).toBeUndefined();
    }
    /* The weeknight still stands beside a part's number. */
    expect(timeWish("weeknight, under 15 minutes of prep")).toEqual({
      max: 45,
      word: "weeknight",
    });
  });

  it("is never read as an ingredient (63b review)", () => {
    /* One word, in no word list: 53g would look for it on the lines. */
    expect(mustCheck("weeknight")).toBeUndefined();
    expect(mustCheck("under 30 minutes")).toBeUndefined();
    expect(mustCheck("works as a whole meal")).toBeUndefined();
    expect(mustCheck("potatoes")).toBeDefined();
  });

  it("lifts a time the read left in the subject (63b review)", () => {
    expect(
      askTimeWish("2 ground turkey weeknight dinners I don't already have"),
    ).toBe("weeknight");
    expect(askTimeWish("3 busy-night pastas that I don't have")).toBe(
      "busy night",
    );
    expect(
      askTimeWish("3 chicken dinners I don't already have, under 30 minutes"),
    ).toBe("under 30 minutes");
    expect(
      askTimeWish("3 stews, not just weeknight food, that I don't have"),
    ).toBeUndefined();
    expect(askTimeWish("3 roasts that take at least 3 hours")).toBeUndefined();
    expect(
      askTimeWish("3 pulled pork recipes I don't already have"),
    ).toBeUndefined();
    expect(withoutTimeWords("ground turkey weeknight dinners")).toBe(
      "ground turkey dinners",
    );
    expect(withoutTimeWords("busy weeknight pasta")).toBe("pasta");
    expect(withoutTimeWords("weeknight")).toBe("weeknight");
    expect(withoutTimeWords("pulled pork")).toBe("pulled pork");
  });

  it("reads no limit in a negation, a least, a step's time or another wish", () => {
    for (const text of [
      "not a weeknight thing",
      "at least 8 hours in the slow cooker",
      "marinate 30 minutes",
      "rests for an hour",
      "quick",
      "easy",
      "slow cooker",
      "uses 30 minutes of sunshine",
      "midnight snack",
      "overnight oats",
      "in a minute",
      "",
    ]) {
      expect(timeWish(text), text).toBeUndefined();
    }
  });

  it("reads a page's time: its total, else prep + cook, one alone a least", () => {
    expect(draftTime({ totalTime: 25, prepTime: 10, cookTime: 40 })).toEqual({
      minutes: 25,
      from: "total",
    });
    expect(draftTime({ prepTime: 10, cookTime: 20 })).toEqual({
      minutes: 30,
      from: "prep + cook",
    });
    expect(draftTime({ cookTime: 20 })).toEqual({
      minutes: 20,
      from: "prep + cook",
      atLeast: true,
    });
    expect(draftTime({ totalTime: 0 })).toBeUndefined();
    expect(draftTime({})).toBeUndefined();
    expect(timeWords({ minutes: 25, from: "total" })).toBe("25 min");
    expect(timeWords({ minutes: 30, from: "prep + cook" })).toBe(
      "30 min prep + cook",
    );
    expect(timeWords({ minutes: 130, from: "total" })).toBe("2 h 10 min");
    expect(timeWords({ minutes: 120, from: "total" })).toBe("2 h");
  });

  it("checks the time against the limit, and leaves an unknown to the judge", () => {
    const weeknight = timeWish("weeknight")!;
    expect(timeVerdict(weeknight, { minutes: 15, from: "total" })).toEqual({
      meets: true,
      stated: "takes 15 min",
    });
    expect(timeVerdict(weeknight, { minutes: 45, from: "total" })?.meets).toBe(
      true,
    );
    expect(timeVerdict(weeknight, { minutes: 70, from: "total" })).toEqual({
      meets: false,
      stated: "takes 70 min",
    });
    expect(
      timeVerdict(weeknight, { minutes: 30, from: "prep + cook" }),
    ).toEqual({ meets: true, stated: "takes 30 min prep + cook" });
    /* Only the cook time, within the limit: the prep is unknown. */
    expect(
      timeVerdict(weeknight, {
        minutes: 20,
        from: "prep + cook",
        atLeast: true,
      }),
    ).toBeUndefined();
    /* Only the cook time, already past it: a miss. */
    expect(
      timeVerdict(weeknight, {
        minutes: 90,
        from: "prep + cook",
        atLeast: true,
      }),
    ).toEqual({ meets: false, stated: "takes at least 1 h 30 min" });
    expect(timeVerdict(weeknight, undefined)).toBeUndefined();
    expect(factCheck("weeknight")?.({})).toBeUndefined();
    expect(factCheck("crispy")).toBeUndefined();
  });

  it("tells the judge and the person how the word was read", () => {
    expect(judgeWords("weeknight")).toContain(
      "a time: ready in about 45 minutes or less",
    );
    expect(judgeWords("under 30 minutes")).toBe("under 30 minutes");
    expect(judgeWords("crispy")).toBe("crispy");
    expect(timeReadingNote(["vegetarian", "weeknight"])).toBe(
      "I read “weeknight” as ready in 45 minutes or less, by each page's own times.",
    );
    expect(timeReadingNote(["under 30 minutes", "crispy"])).toBeUndefined();
    /* A time or a yield is said as it is; a nutrient's is a serving's. */
    expect(statedNote("takes 70 min")).toBe("takes 70 min");
    expect(statedNote("12 g protein")).toBe("12 g protein a serving");
  });

  it("says the reading in the answer, and a miss with the page's time", () => {
    const outcome: OnlineOutcome = {
      kind: "online",
      subject: "ground turkey dinner",
      count: 2,
      proposed: [
        {
          url: "https://a.example/korean",
          name: "Korean Ground Turkey",
          meets: ["weeknight"],
          misses: [],
        },
      ],
      close: [],
      had: [],
      constraints: ["weeknight"],
      wishes: [
        {
          id: "w1",
          text: "weeknight",
          kind: "must",
          about: "other",
          by: "you",
        },
      ],
      wishesGiven: true,
      unfit: [
        {
          url: "https://b.example/chili",
          name: "All-Day Turkey Chili",
          misses: ["weeknight"],
          stated: { weeknight: "takes 4 h" },
        },
      ],
    };
    const text = onlineAnswer(outcome, [], [], true);
    expect(text).toContain("Meets “weeknight”.");
    expect(text).toContain("misses “weeknight” (takes 4 h)");
    expect(text).not.toContain("a serving");
    expect(text).toContain(
      "I read “weeknight” as ready in 45 minutes or less, by each page's own times.",
    );
  });
});

/* ------------------------------------------------------------------ */
/* F9: a side is no whole meal                                          */
/* ------------------------------------------------------------------ */

describe("a yield that says “as a side” is no whole meal (63b, F9)", () => {
  it("reads a wish for a whole meal or a main", () => {
    for (const text of [
      "works as a whole meal",
      "a full meal",
      "meal-sized",
      "hearty enough for a main",
      "as a main course",
      "main dish",
    ]) {
      expect(wholeMealWish(text), text).toBe(true);
    }
    for (const text of [
      "not a whole meal",
      "one pot meals",
      "meal prep friendly",
      "for a dinner party",
      "for a meal train",
      "for the dinner table",
      "good for a meal prep Sunday",
      "as a side",
      "whole wheat",
    ]) {
      expect(wholeMealWish(text), text).toBe(false);
    }
  });

  it("reads the yield's own words, and nothing in a plain one", () => {
    expect(wholeMealVerdict("serves 4 as a side")).toEqual({
      meets: false,
      stated: "its yield says “serves 4 as a side”",
    });
    expect(wholeMealVerdict("6 side servings")?.meets).toBe(false);
    expect(wholeMealVerdict("Serves 2 as a main or 4 as a side")?.meets).toBe(
      true,
    );
    expect(wholeMealVerdict("4 servings")).toBeUndefined();
    expect(wholeMealVerdict(undefined)).toBeUndefined();
    expect(
      factCheck("works as a whole meal")?.({ yielded: "serves 4 as a side" })
        ?.meets,
    ).toBe(false);
    expect(statedNote("its yield says “serves 4 as a side”")).toBe(
      "its yield says “serves 4 as a side”",
    );
  });
});

/* ------------------------------------------------------------------ */
/* F4: "You have" matches the food                                      */
/* ------------------------------------------------------------------ */

describe("“You have” matches the subject's food (63b, F4)", () => {
  it("reads the foods of a subject: no meal, equipment or narrowing word", () => {
    expect(yoursFoods("salmon or white fish dinner")).toEqual([
      { head: "salmon", modifiers: [] },
      { head: "fish", modifiers: ["white"] },
    ]);
    expect(yoursFoods("ground turkey dinner")).toEqual([
      { head: "turkey", modifiers: ["ground"] },
    ]);
    expect(yoursFoods("shrimp dinner")).toEqual([
      { head: "shrimp", modifiers: [] },
    ]);
    expect(yoursFoods("bean dinners")).toEqual([
      { head: "bean", modifiers: [] },
    ]);
    expect(yoursFoods("lentil or chickpea dinner")).toEqual([
      { head: "lentil", modifiers: [] },
      { head: "chickpea", modifiers: [] },
    ]);
    expect(yoursFoods("takoyaki pan dishes")).toEqual([
      { head: "takoyaki", modifiers: [] },
    ]);
    expect(yoursFoods("dinners with leafy greens")).toEqual([
      { head: "greens", modifiers: ["leafy"] },
    ]);
    expect(yoursFoods("chicken with rice")).toEqual([
      { head: "chicken", modifiers: [] },
    ]);
    expect(yoursFoods("pulled pork")).toEqual([
      { head: "pork", modifiers: ["pulled"] },
    ]);
    /* 63b review: two kinds of one food are one food, each kind kept. */
    expect(yoursFoods("black beans or white beans")).toEqual([
      {
        head: "beans",
        modifiers: ["black", "white"],
        kinds: [["black"], ["white"]],
      },
    ]);
    expect(yoursFoods("bean or beans")).toEqual([
      { head: "bean", modifiers: [], kinds: [[], []] },
    ]);
    /* No food named: the subject's words, as before. */
    expect(yoursFoods("weeknight dinners")).toEqual([]);
    expect(yoursFoods("sheet pan dinners")).toEqual([]);
    expect(yoursQuery("weeknight dinners")).toEqual({
      query: "weeknight dinners",
      terms: ["weeknight", "dinners"],
    });
    expect(yoursQuery("salmon or white fish dinner")).toMatchObject({
      query: "salmon white fish",
      terms: ["salmon", "fish"],
    });
    expect(yoursQuery("ground turkey dinner").query).toBe("ground turkey");
  });

  it("lists fish for “salmon or white fish dinner”, never a White Russian or dinner rolls", () => {
    const rows = [
      { slug: "boiled-dinner", name: "New England Boiled Dinner" },
      {
        slug: "chowder",
        name: "Helen's Maine Haddock Fish Chowder",
        ingredients: ["2 lb haddock"],
      },
      { slug: "white-russian", name: "White Russian (A Couple Cooks)" },
      {
        slug: "panna-cotta",
        name: "White Chocolate Cranberry Panna Cotta",
      },
      { slug: "sage-rolls", name: "Brown Butter Sage Dinner Rolls" },
      {
        slug: "pad-thai",
        name: "Pad Thai",
        ingredients: ["2 tbsp fish sauce", "8 oz rice noodles"],
      },
      {
        slug: "cod",
        name: "Baked Cod",
        ingredients: ["4 white fish fillets, such as cod"],
      },
      { slug: "sushi-salad", name: "Salmon Sushi Salad" },
    ];
    expect(
      yoursRows(rows, yoursQuery("salmon or white fish dinner")).map(
        (row) => row.slug,
      ),
    ).toEqual(["cod", "sushi-salad", "chowder"]);
  });

  it("lists beans for “bean dinners”, never a vanilla bean or green beans", () => {
    const rows = [
      {
        slug: "casserole",
        name: "BA’s Best Green Bean Casserole",
        ingredients: ["2 lb green beans, trimmed"],
      },
      {
        slug: "vanilla",
        name: "Vanilla Bean Panna Cotta",
        ingredients: ["1 vanilla bean, split"],
      },
      { slug: "baked", name: "Bean-Hole Baked Beans" },
      { slug: "tacos", name: "Black Bean Tacos" },
      {
        slug: "chili",
        name: "Weeknight Chili",
        ingredients: ["1 can kidney beans", "1 lb ground beef"],
      },
      {
        slug: "stir-fry",
        name: "Tofu Stir Fry",
        ingredients: ["2 cups bean sprouts"],
      },
      { slug: "rolls", name: "Soft Dinner Rolls Recipe" },
      { slug: "espresso", name: "Chocolate-Covered Coffee Beans" },
    ];
    expect(
      yoursRows(rows, yoursQuery("bean dinners")).map((row) => row.slug),
    ).toEqual(["baked", "tacos", "chili"]);
    /* 63b review: either kind the ask names counts, and comes first. */
    expect(
      yoursRows(rows, yoursQuery("green beans or wax beans")).map(
        (row) => row.slug,
      ),
    ).toEqual(["casserole", "baked", "tacos", "chili"]);
    expect(
      yoursRows(rows, yoursQuery("black beans or kidney beans")).map(
        (row) => row.slug,
      ),
    ).toEqual(["tacos", "chili", "baked"]);
    /* An ask for green beans means them. */
    expect(
      yoursRows(rows, yoursQuery("green beans")).map((row) => row.slug),
    ).toEqual(["casserole", "baked", "tacos", "chili"]);
  });

  it("puts the rows that name the whole food first, and never broth for the bird", () => {
    const rows = [
      { slug: "pie", name: "Turkey Dinner Pie" },
      {
        slug: "soup",
        name: "Vegetable Soup",
        ingredients: ["4 cups turkey stock"],
      },
      {
        slug: "skillet",
        name: "Turkey Taco Skillet",
        ingredients: ["1 lb ground turkey"],
      },
      { slug: "rolls", name: "Soft Dinner Rolls Recipe" },
      {
        slug: "beef",
        name: "Beef Tacos",
        ingredients: ["1 lb ground beef"],
      },
    ];
    expect(
      yoursRows(rows, yoursQuery("ground turkey dinner")).map(
        (row) => row.slug,
      ),
    ).toEqual(["skillet", "pie"]);
  });

  it("never lists what is made from the food, nor black pepper for peppers (63b review)", () => {
    const rows = [
      {
        slug: "tacos",
        name: "Beef Tacos",
        ingredients: ["1 tbsp chili powder", "1/2 tsp black pepper"],
      },
      {
        slug: "noodles",
        name: "Spicy Noodles",
        ingredients: ["1 tsp chili flakes", "2 tbsp chili sauce"],
      },
      { slug: "chili", name: "Turkey Sweet Potato Chili" },
      {
        slug: "stuffed",
        name: "Stuffed Peppers",
        ingredients: ["4 bell peppers", "1 tsp black pepper"],
      },
      { slug: "cookies", name: "Chocolate Chip Cookies" },
    ];
    expect(yoursRows(rows, yoursQuery("chili")).map((row) => row.slug)).toEqual(
      ["chili"],
    );
    expect(
      yoursRows(rows, yoursQuery("bell peppers")).map((row) => row.slug),
    ).toEqual(["stuffed"]);
    expect(
      yoursRows(rows, yoursQuery("chocolate")).map((row) => row.slug),
    ).toEqual(["cookies"]);
  });

  it("lists takoyaki for “takoyaki pan dishes”, never a sheet pan or pan-seared salmon", () => {
    const rows = [
      { slug: "takoyaki", name: "Takoyaki (Japanese Octopus Balls)" },
      { slug: "sheet-pan-shrimp", name: "Sheet Pan Shrimp" },
      { slug: "salmon", name: "Pan-Seared Salmon with Beurre Blanc" },
      { slug: "panna", name: "Vegan Coconut Panna Cotta" },
      { slug: "pizza", name: "Detroit Pan Pizza" },
    ];
    expect(
      yoursRows(rows, yoursQuery("takoyaki pan dishes")).map((row) => row.slug),
    ).toEqual(["takoyaki"]);
  });
});

/* ------------------------------------------------------------------ */
/* Cases z3, z4, z5: the scorer                                         */
/* ------------------------------------------------------------------ */

describe("cases z3, z4 and z5: the scorer (63b)", () => {
  const base = {
    calls: [],
    sourceKey: (url: string) =>
      URL.canParse(url) ? sourceUrlKey(url) : undefined,
    existing: new Map<string, string>(),
    bank: [{ slug: "lemon-bars", name: "Lemon Bars" }],
    commits: 0,
  };

  it("are Roger's asks, verbatim", () => {
    expect(caseOf("z3").ask).toBe(
      "2 ground turkey weeknight dinners I don't already have",
    );
    expect(caseOf("z3").wishMet).toEqual(["weeknight"]);
    expect(caseOf("z4").ask).toBe(
      "3 things to make in a takoyaki pan, savory or sweet, that I don't already have",
    );
    expect(caseOf("z4")).toMatchObject({
      skipImports: true,
      noWish: ["savory or sweet", "sweet or savory"],
    });
    expect(caseOf("z5").ask).toBe(
      "3 bean dinners with black beans, white beans or kidney beans that I don't already have",
    );
    expect(caseOf("z5").skipImports).toBe(true);
    expect(caseOf("z5").yoursNameLacks).toContain("vanilla bean");
  });

  it("refuses skipImports with nothing else to score", () => {
    expect(() =>
      parseCases({
        cases: [
          {
            id: "zz",
            kind: "new-imports",
            ask: "3 things",
            count: 3,
            skipImports: true,
          },
        ],
      }),
    ).toThrow(/skipImports goes with/);
  });

  it("names a phrase by whole words, a plural counting", () => {
    expect(namesPhrase("BA’s Best Green Bean Casserole", "green bean")).toBe(
      true,
    );
    expect(namesPhrase("Green Beans Almondine", "green bean")).toBe(true);
    expect(namesPhrase("Greens and Beans", "green bean")).toBe(false);
    expect(namesPhrase("Soft Dinner Rolls Recipe", "dinner rolls")).toBe(true);
    expect(namesPhrase("Black Bean Tacos", "vanilla bean")).toBe(false);
  });

  it("z3 fails Roger's run — every pick misses “weeknight” — and passes one that meets it", () => {
    const z3 = caseOf("z3");
    const facts = { ...base, count: z3.count, wishMet: z3.wishMet };
    const missed = checkNewImports({
      ...facts,
      skipImports: true,
      outcome: {
        kind: "online",
        wishes: [{ text: "weeknight" }],
        proposed: [
          { name: "Korean Ground Turkey", meets: [], misses: ["weeknight"] },
          { name: "Ground Turkey Pasta", meets: [], misses: ["weeknight"] },
        ],
      },
    });
    expect(missed.matched).toBe(false);
    expect(missed.notes).toEqual([
      "every held import misses “weeknight” (2 judged)",
    ]);
    expect(
      checkNewImports({
        ...facts,
        skipImports: true,
        outcome: {
          kind: "online",
          wishes: [{ text: "weeknight" }],
          proposed: [
            { name: "Korean Ground Turkey", meets: ["weeknight"], misses: [] },
            { name: "Turkey Chili", meets: [], misses: ["weeknight"] },
          ],
        },
      }),
    ).toEqual({ matched: true, notes: [] });
    /* 63b review: left in the subject, the word is no wish — a miss. */
    expect(
      checkNewImports({
        ...facts,
        skipImports: true,
        outcome: {
          kind: "online",
          subject: "ground turkey weeknight dinners",
          wishes: [],
          proposed: [{ name: "Korean Ground Turkey" }],
        },
      }).notes,
    ).toEqual(["no wish names “weeknight”"]);
  });

  it("z4 fails Roger's run — “savory or sweet” a wish, a dessert missing it", () => {
    const z4 = caseOf("z4");
    const scored = checkNewImports({
      ...base,
      count: z4.count,
      skipImports: true,
      noWish: z4.noWish,
      outcome: {
        kind: "online",
        wishes: [{ text: "savory or sweet" }],
        proposed: [
          {
            name: "Nutella Dessert Takoyaki",
            meets: [],
            misses: ["savory or sweet"],
          },
        ],
      },
    });
    expect(scored.notes).toEqual([
      "“savory or sweet” is a wish, and states no constraint",
      "Nutella Dessert Takoyaki is judged against “savory or sweet”, which states no constraint",
    ]);
    /* With no such wish it passes, whatever was held (63c's). */
    expect(
      checkNewImports({
        ...base,
        count: z4.count,
        skipImports: true,
        noWish: z4.noWish,
        outcome: { kind: "online", wishes: [], proposed: [] },
      }),
    ).toEqual({ matched: true, notes: [] });
  });

  it("z5 fails Roger's “You have” — a vanilla bean, green beans — and passes beans", () => {
    const z5 = caseOf("z5");
    const facts = {
      ...base,
      count: z5.count,
      skipImports: true,
      yoursNameLacks: z5.yoursNameLacks,
    };
    expect(
      checkNewImports({
        ...facts,
        outcome: {
          kind: "online",
          yours: [
            { slug: "a", name: "BA’s Best Green Bean Casserole" },
            { slug: "b", name: "Vanilla Bean Panna Cotta" },
            { slug: "c", name: "Black Bean Tacos" },
          ],
        },
      }).notes,
    ).toEqual([
      "“You have” lists BA’s Best Green Bean Casserole, which names “green bean”",
      "“You have” lists Vanilla Bean Panna Cotta, which names “vanilla bean”",
    ]);
    expect(
      checkNewImports({
        ...facts,
        outcome: {
          kind: "online",
          yours: [
            { slug: "c", name: "Black Bean Tacos" },
            { slug: "d", name: "Bean-Hole Baked Beans" },
          ],
        },
      }),
    ).toEqual({ matched: true, notes: [] });
  });
});

/* ------------------------------------------------------------------ */
/* The runs, on a stand-in                                              */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;
const servers: Server[] = [];
let pageCount = 0;

/** A JSON-LD recipe page with its own times and yield. */
function recipePage(
  name: string,
  ingredients: string[],
  facts: {
    totalTime?: string;
    prepTime?: string;
    cookTime?: string;
    recipeYield?: string;
  } = {},
): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    description: `${name}, done well.`,
    recipeYield: "4 servings",
    ...facts,
    recipeIngredient: ingredients,
    recipeInstructions: [
      { "@type": "HowToStep", text: "Mix it." },
      { "@type": "HowToStep", text: "Cook it." },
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

type Row = { title: string; url: string };

/** A SearXNG stand-in answering the first page of every query with `rows`. */
async function searchOf(rows: Row[]) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const first = (url.searchParams.get("pageno") ?? "1") === "1";
    asked.push(url.searchParams.get("q") ?? "");
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        results: (first ? rows : []).map((row) => ({ ...row, content: "" })),
      }),
    );
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv(
    "RECIPE_SEARCH_URL",
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  );
  return asked;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "online-facts-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "online-facts-content-"));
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
  /* Roger's "You have" noise, as his runs listed it. */
  await createRecipe(ctx, { name: "New England Boiled Dinner", date: 1_000 });
  await createRecipe(ctx, { name: "Soft Dinner Rolls Recipe", date: 1_001 });
  await createRecipe(ctx, { name: "Sheet Pan Shrimp", date: 1_002 });
  await createRecipe(ctx, { name: "Vanilla Bean Panna Cotta", date: 1_003 });
  await createRecipe(ctx, {
    name: "BA’s Best Green Bean Casserole",
    date: 1_004,
    ingredients: ["2 lb green beans, trimmed"],
  });
  await createRecipe(ctx, { name: "Black Bean Tacos", date: 1_005 });
  await createRecipe(ctx, { name: "Turkey Dinner Pie", date: 1_006 });
  await createRecipe(ctx, {
    name: "Sweet Potato Skillet",
    date: 1_007,
    ingredients: ["1 lb ground turkey", "2 sweet potatoes"],
  });
  await createRecipe(ctx, {
    name: "Takoyaki (Japanese Octopus Balls)",
    date: 1_008,
  });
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

/** A case's scorer, as the runner calls it, on the run's records. */
async function score(
  id: string,
  records: TranscriptRecord[],
  result: AgentJobResult,
) {
  const entry = caseOf(id);
  return checkNewImports({
    calls: callRecords(historyOf(records)),
    count: entry.count,
    sourceKey: (url) => (URL.canParse(url) ? sourceUrlKey(url) : undefined),
    existing: new Map(),
    bank: (await readAllRecipeRows(ctx)).map(({ slug, name }) => ({
      slug,
      name,
    })),
    commits: 0,
    outcome: result.outcome,
    ...(entry.minCount !== undefined ? { minCount: entry.minCount } : {}),
    ...(entry.distinct ? { distinct: true } : {}),
    ...(entry.yoursNameLacks ? { yoursNameLacks: entry.yoursNameLacks } : {}),
    ...(entry.wishMet ? { wishMet: entry.wishMet } : {}),
    ...(entry.noWish ? { noWish: entry.noWish } : {}),
    ...(entry.skipImports ? { skipImports: true } : {}),
    text: result.text,
  });
}

const TURKEY = ["1 lb ground turkey", "2 tbsp soy sauce", "1 tbsp gochujang"];

describe("case z3: a weeknight is read from the page's times (63b, F2)", () => {
  it("meets “weeknight” at 15 minutes and at 10 + 20, whatever the judge says of the word", async () => {
    const korean = await site(
      recipePage("Korean Ground Turkey", TURKEY, { totalTime: "PT15M" }),
    );
    const pasta = await site(
      recipePage(
        "Ground Turkey Pasta",
        ["1 lb ground turkey", "12 oz pasta shells", "1 jar marinara"],
        { prepTime: "PT10M", cookTime: "PT20M" },
      ),
    );
    await searchOf([
      { title: "Korean Ground Turkey - Fit Kitchen", url: korean },
      { title: "Ground Turkey Pasta - Corner Table", url: pasta },
    ]);
    /* The judge reads the word, as Claude did: neither page says it. */
    const { chat, calls } = standInChat({
      intent_online_ask: {
        subject: "ground turkey dinner",
        count: 2,
        constraints: ["weeknight"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "", meets: [] },
          { n: 2, why: "", meets: [] },
        ],
      },
    });
    const { result, records } = await run(caseOf("z3").ask, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.subject).toBe("ground turkey dinner");
    expect(outcome.constraints).toEqual(["weeknight"]);

    /* The judge is told the reading, and shown each page's time. */
    const pick = calls.find((call) => call.schemaName === "intent_online_pick");
    expect(pick?.user).toContain(
      "A. weeknight (a time: ready in about 45 minutes or less",
    );
    expect(pick?.user).toContain("(15 min,");
    expect(pick?.user).toContain("(30 min prep + cook,");

    expect(heldUrls(records)).toEqual([korean, pasta]);
    expect(
      outcome.proposed.map((item) => [item.name, item.meets, item.misses]),
    ).toEqual([
      ["Korean Ground Turkey", ["weeknight"], []],
      ["Ground Turkey Pasta", ["weeknight"], []],
    ]);
    expect(result.text).toContain("Meets “weeknight”.");
    expect(result.text).not.toContain("Misses “weeknight”");
    expect(result.text).not.toContain("None of them meets");
    expect(result.text).toContain(
      "I read “weeknight” as ready in 45 minutes or less, by each page's own times.",
    );

    /* F4: what you have is turkey — ground turkey first — never a dinner. */
    expect(inputsOf(records, "recipe_search")[0]).toMatchObject({
      query: "ground turkey",
    });
    expect(outcome.yours?.map((row) => row.name)).toEqual([
      "Sweet Potato Skillet",
      "Turkey Dinner Pie",
    ]);
    expect(result.text).not.toContain("Dinner Rolls");
    expect(result.text).not.toContain("Boiled Dinner");
    expect(await score("z3", records, result)).toEqual({
      matched: true,
      notes: [],
    });
  });

  it("lifts “weeknight” from a read that left it in the subject (63b review)", async () => {
    const korean = await site(
      recipePage("Korean Ground Turkey", TURKEY, { totalTime: "PT15M" }),
    );
    const asked = await searchOf([
      { title: "Korean Ground Turkey - Fit Kitchen", url: korean },
    ]);
    /* qwen's likely read: the word in the subject, no constraint. */
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "ground turkey weeknight dinners",
        count: 2,
        constraints: [],
      },
      intent_online_pick: { picks: [{ n: 1, why: "", meets: [] }] },
    });
    const { result, records } = await run(caseOf("z3").ask, chat);
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.subject).toBe("ground turkey dinners");
    expect(outcome.constraints).toEqual(["weeknight"]);
    expect(
      outcome.wishes?.map(({ text, kind, by }) => [text, kind, by]),
    ).toEqual([["weeknight", "nice", "ask"]]);
    expect(asked.every((query) => query.includes("ground turkey"))).toBe(true);
    expect(outcome.proposed.map((item) => item.meets)).toEqual([["weeknight"]]);
    expect(await score("z3", records, result)).toEqual({
      matched: true,
      notes: [],
    });
  });

  it("marks a two-hour page as missing it, though the judge says it meets", async () => {
    const korean = await site(
      recipePage("Korean Ground Turkey", TURKEY, { totalTime: "PT15M" }),
    );
    const chili = await site(
      recipePage(
        "Slow Simmered Turkey Chili",
        ["1 lb ground turkey", "2 cans tomatoes", "1 onion"],
        { totalTime: "PT2H" },
      ),
    );
    await searchOf([
      { title: "Korean Ground Turkey - Fit Kitchen", url: korean },
      { title: "Slow Simmered Turkey Chili - Sunday Pot", url: chili },
    ]);
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "ground turkey dinner",
        count: 2,
        constraints: ["weeknight"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "", meets: ["A"] },
          { n: 2, why: "", meets: ["A"] },
        ],
      },
    });
    const { result } = await run(caseOf("z3").ask, chat);
    const outcome = result.outcome as OnlineOutcome;
    expect(
      outcome.proposed.map((item) => [item.name, item.meets, item.misses]),
    ).toEqual([
      ["Korean Ground Turkey", ["weeknight"], []],
      ["Slow Simmered Turkey Chili", [], ["weeknight"]],
    ]);
    expect(result.text).toContain("Misses “weeknight”.");
  });
});

describe("case z4: “savory or sweet” is no wish (63b, F3)", () => {
  it("has no chip and nothing to meet or miss; “You have” is takoyaki", async () => {
    const nutella = await site(
      recipePage("Nutella Dessert Takoyaki", [
        "1 cup pancake mix",
        "1/2 cup Nutella",
      ]),
    );
    const eggs = await site(
      recipePage("Takoyaki Pan Egg Bites", ["6 eggs", "1/4 cup cheddar"]),
    );
    await searchOf([
      { title: "Nutella Dessert Takoyaki - Sweet Rounds", url: nutella },
      { title: "Takoyaki Pan Egg Bites - Egg Days", url: eggs },
    ]);
    const { chat, calls } = standInChat({
      intent_online_ask: {
        subject: "takoyaki pan dishes",
        count: 3,
        constraints: ["savory or sweet"],
      },
    });
    const { result, records } = await run(caseOf("z4").ask, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.wishes).toEqual([]);
    expect(outcome.constraints).toBeUndefined();
    /* Nothing to weigh: the judge is never asked. */
    expect(calls.some((call) => call.schemaName === "intent_online_pick")).toBe(
      false,
    );
    expect(outcome.proposed.length).toBeGreaterThan(0);
    expect(outcome.proposed.every((item) => !item.meets && !item.misses)).toBe(
      true,
    );
    expect(result.text).not.toContain("savory or sweet");
    /* F4: takoyaki, never the sheet pan or the panna cotta. */
    expect(outcome.yours?.map((row) => row.name)).toEqual([
      "Takoyaki (Japanese Octopus Balls)",
    ]);
    expect(await score("z4", records, result)).toEqual({
      matched: true,
      notes: [],
    });
  });
});

describe("case z5: “You have” for bean dinners is beans (63b, F4)", () => {
  it("lists the black bean tacos, never the vanilla bean or the green beans", async () => {
    const skillet = await site(
      recipePage("Creamy Skillet White Beans", [
        "2 cans white beans",
        "2 cups kale",
      ]),
    );
    await searchOf([
      { title: "Creamy Skillet White Beans - Family Table", url: skillet },
    ]);
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "bean dinners",
        count: 3,
        constraints: ["uses black beans, white beans, or kidney beans"],
      },
      intent_online_pick: { picks: [{ n: 1, why: "", meets: ["A"] }] },
    });
    const { result, records } = await run(caseOf("z5").ask, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(inputsOf(records, "recipe_search")[0]).toMatchObject({
      query: "bean",
    });
    expect(outcome.yours?.map((row) => row.name)).toEqual(["Black Bean Tacos"]);
    expect(result.text).toContain("You have: [Black Bean Tacos]");
    expect(await score("z5", records, result)).toEqual({
      matched: true,
      notes: [],
    });
  });
});

describe("a side is no whole meal, on the page's own yield (63b, F9)", () => {
  it("marks “serves 4 as a side” as missing “works as a whole meal”", async () => {
    const fall = await site(
      recipePage("The Ultimate Fall Salad", [
        "6 cups kale",
        "1 can chickpeas",
        "1 cup farro",
      ]),
    );
    const green = await site(
      recipePage("Green Vegan Salad", ["4 cups lettuce", "1 cucumber"], {
        recipeYield: "serves 4 as a side",
      }),
    );
    await searchOf([
      { title: "The Ultimate Fall Salad - Thyme Table", url: fall },
      { title: "Green Vegan Salad - Lazy Kitchen", url: green },
    ]);
    const { chat } = standInChat({
      intent_online_ask: {
        subject: "hearty green salads",
        count: 2,
        constraints: ["works as a whole meal"],
      },
      /* The judge passes both, as Claude did. */
      intent_online_pick: {
        picks: [
          { n: 1, why: "", meets: ["A"] },
          { n: 2, why: "", meets: ["A"] },
        ],
      },
    });
    const { result } = await run(
      "2 hearty salads of greens that work as a whole meal that I don't already have",
      chat,
    );
    const outcome = result.outcome as OnlineOutcome;
    const byName = new Map(
      [...outcome.proposed, ...(outcome.unfit ?? [])].map((item) => [
        item.name,
        item,
      ]),
    );
    expect(byName.get("The Ultimate Fall Salad")?.misses ?? []).toEqual([]);
    expect(byName.get("Green Vegan Salad")?.misses).toEqual([
      "works as a whole meal",
    ]);
  });
});
