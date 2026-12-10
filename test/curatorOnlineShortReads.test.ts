// @vitest-environment node
//
// 63d: two real Claude runs of 2026-12-09 that read almost nothing, and
// case x's 0/3 on qwen3.5:9b the same night. SearXNG had Brave, DuckDuckGo
// and Google CSE down, and its Bing answered a query's first word.
//
// - R5 part 1 (job 01M9F2R14X7GVBT50EQ6YXSHW3), "3 dinners packed with
//   leafy greens like kale, spinach, chard or collards": the examples
//   became the must ("uses kale, spinach, chard, or collards"), every read
//   of the first search went to pages about chard ("What Is Swiss Chard
//   and How to Cook It", Healthline, Cleveland Clinic) or to sites that
//   answer 402, the lists of kale and spinach recipes were never followed,
//   and the one recipe read — a pasta with a bunch of broccoli rabe — was
//   left out for naming none of the four (Dd1, Dd2, Dd3).
// - R4 part 4 (job 01M9F2R0Z2K4SKSP00BVNH5CM9), "3 lentil dinners that
//   aren't soup": the reads went to pages about lentils, "Best Lentil Soup
//   Recipe" was fetched, both lists followed were on sites that answer
//   402 (one of which had refused a read a minute before), and five
//   readable lists of lentil recipes stayed unread (Dd2, Dd3, Dd4, Dd5).
// - case x (jobs 01M9F2VC40DRY82JST98JF0MWV and two more): every search
//   that led with "leftover" answered dictionaries, and the six pages read
//   from the named dishes' searches each make their chili from the pot up
//   — the lines were read right (pinned below).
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
  asksForVariety,
  chiliConstraint,
  chiliVerdict,
  greenOnLine,
  greensConstraint,
  greensVerdict,
  leafyGreenLine,
  mustCheck,
  negatedConstraint,
  queryTerm,
  noteRefusal,
  refusedBy,
  refusingStatus,
  ruledOutKinds,
  ruledOutList,
  ruledOutTitle,
  type OnlineOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  ONLINE_ROUNDUPS_MAX,
  exampleDish,
  explainerTitle,
  foodWords,
  healthPage,
  junkResult,
  roundupsToFollow,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineSearch";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import {
  askBoundMust,
  boundLists,
  kindInAsk,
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

const GREENS_ASK =
  "3 dinners packed with leafy greens like kale, spinach, chard or collards that I don't already have";
const LENTIL_ASK =
  "3 lentil dinners that aren't soup that I don't already have";

/* littlebitesofjoy.com's "Simple Pasta With Greens (9 variations)", as R5
 * read it on 2026-12-09. */
const PASTA_GREENS_LINES = [
  "6 oz freshly cooked (hot) legume-based pasta (I love chickpea pasta, black bean pasta, etc.)",
  "1 bunch broccoli rabe, or your veggie of choice, cut into 1 inch pieces. Note: After washing the greens, just shake them dry.",
  "1/2 tbsp coconut oil",
  ".25 oz pine nuts",
  "2 garlic cloves, minced",
  "salt & pepper",
  "chili flakes",
];

/* The six pages case x's first run read on 2026-12-09, as page_inspect
 * gave their lines: each makes its chili from the pot up. */
const X_PAGES: Record<string, string[]> = {
  "Frito Pie (tasteofhome.com)": [
    "1 pound ground beef",
    "1 medium onion, chopped",
    "2 cans (15 ounces each) Ranch Style beans (pinto beans in seasoned tomato sauce)",
    "1 package (9-1/4 ounces) Frito corn chips",
    "2 cans (10 ounces each) enchilada sauce",
    "2 cups shredded cheddar cheese",
    "Thinly sliced green onions, optional",
  ],
  "Chili Mac and Cheese (thepioneerwoman.com)": [
    "2 tbsp. olive oil",
    "1 lb. ground beef",
    "3 garlic cloves, minced",
    "1 small yellow onion, diced",
    "2 tbsp. chili powder",
    "2 tsp. ground cumin",
    "Kosher salt and black pepper",
    "3 c. beef broth",
    "1 (8-oz.) can tomato sauce",
    "12 oz. large elbow macaroni",
    "1 (15-oz.) can pinto beans, drained",
    "1 1/2 cups grated cheddar cheese, plus more for serving (about 6 oz.)",
  ],
  "Frito Pie (spendwithpennies.com)": [
    "1 pound lean ground beef",
    "1 yellow onion (finely diced)",
    "1 packet taco seasoning (or 3 tablespoons homemade taco seasoning)",
    "1/2 cup water",
    "1 tablespoon chili powder",
    "1 (10 ounce each) can diced tomatoes with chilies (such as Rotel, or salsa)",
    "1 1/2 cups tomato sauce",
    "1 (15 ounce each) can red kidney beans (drained and rinsed)",
    "1 (9.25 ounce each) bag Fritos® corn chips (divided)",
  ],
  "Chili Mac (thecozycook.com)": [
    "1 lbs. ground beef (80% lean)",
    "1 small onion (diced)",
    "1.25 oz. packet chili seasoning mix (see notes for homemade seasoning)",
    "1 tablespoon tomato paste",
    "8 oz. tomato sauce",
    "14.5 oz. can diced tomatoes (undrained)",
    "1 15 oz. can kidney beans, drained",
    "2 cups macaroni (uncooked)",
  ],
  "Frito Pie (delish.com)": [
    "1 lb. ground beef",
    "1 1/2 tbsp. chili powder",
    "1 tsp. ground cumin",
    "1 (28-oz.) can crushed tomatoes",
    "1 (15-oz.) can pinto beans, drained and rinsed",
    "1 (4-oz.) can green chiles",
    "6 (1-oz) bags Fritos",
    "1 jalapeño, thinly sliced",
  ],
  "Easy One-Pot Chili Mac (onceuponachef.com)": [
    "2 tablespoons vegetable oil",
    "1 large yellow onion, (finely chopped)",
    "1 tablespoon Ancho chile powder",
    "1 tablespoon ground cumin",
    "1 lb 85 or 90% lean ground beef",
    "3 cups chicken broth",
    "1 (8-oz) can tomato sauce",
    "8 oz (about 2 cups) elbow macaroni",
  ],
};

describe("case x on 2026-12-09: the lines were read right (62f's Df2 holds)", () => {
  it("reads chili as an ingredient on a line that measures, opens or names it", () => {
    expect(chiliConstraint("uses leftover chili", "leftover chili")).toBe(true);
    for (const line of [
      "2 cups chili",
      "1 can chili",
      "2 cups prepared chili",
      "3 cups leftover chili",
      "1 (15 oz) can chili with beans",
      "1 (15-ounce) can chili without beans",
      "1 can (15 oz) Hormel chili no beans",
      "2 cups homemade chili",
      "2 cups of your favorite chili",
      "2 cups beef chili",
      "2 cups turkey chili, reheated",
      "2 cups vegetarian chili",
      "2 cups chili, homemade or canned",
      "2 c. leftover or canned chili",
      "2 cups chili (leftover or canned)",
      "4 cups Chili, any kind",
      "1 batch chili (see recipe)",
      "1 recipe Best Chili",
      "chili, for topping",
    ]) {
      expect(
        chiliVerdict({ name: "Chili Mac", lines: ["8 oz macaroni", line] }),
        line,
      ).toBe("uses");
    }
  });

  it("says each page the run read makes its chili, so none uses a pot of it", () => {
    for (const [page, lines] of Object.entries(X_PAGES)) {
      expect(chiliVerdict({ name: page, lines }), page).toBe("lacks");
    }
    for (const line of [
      "1 tablespoon chili powder",
      "1.25 oz. packet chili seasoning mix",
      "1 (4-oz.) can green chiles",
      "1 can chili beans",
      "1 red chili, sliced",
      "2 dried chilies",
    ]) {
      expect(chiliVerdict({ lines: ["1 lb beef", line] }), line).toBe("lacks");
    }
  });
});

describe("leafy greens: the kind is the must, its examples are not (Dd1)", () => {
  it("ends a bound list where its examples start", () => {
    expect(boundLists(GREENS_ASK)).toEqual([
      [
        {
          alternatives: [" leafy greens "],
          item: "leafy greens",
          kind: true,
          examples: "kale, spinach, chard or collards",
        },
      ],
    ]);
    expect(
      boundLists("soups with white fish such as cod or haddock").map((list) =>
        list.map((group) => group.item),
      ),
    ).toEqual([["white fish"]]);
    /* An item that starts with them was a stop already (60b). */
    expect(
      boundLists(
        "recipes that use leftover chili as an ingredient, like chili mac or Frito pie",
      ).map((list) => list.map((group) => group.item)),
    ).toEqual([["leftover chili as an ingredient"]]);
    /* A choice with no examples is a choice still (Db9). */
    expect(
      boundLists("dinners with kale, spinach or chard")[0][0].alternatives.map(
        (text) => text.trim(),
      ),
    ).toEqual(["kale", "spinach", "chard"]);
  });

  it("makes “uses leafy greens” the must and leaves Claude's four examples nice", () => {
    const wishes = subjectBoundMust(
      askBoundMust(
        readWishes(["uses kale, spinach, chard, or collards"], {
          by: "ask",
          kind: "nice",
        }),
        GREENS_ASK,
        { aboutTheSet: asksForVariety },
      ),
      GREENS_ASK,
      "dinners with leafy greens",
      { aboutTheSet: asksForVariety },
    );
    expect(wishes.map(({ text, kind }) => [text, kind])).toEqual([
      ["uses kale, spinach, chard, or collards", "nice"],
      ["uses leafy greens", "must"],
    ]);
  });

  it("reads a constraint of leafy greens as a kind, never green vegetables", () => {
    for (const constraint of [
      "uses leafy greens",
      "packed with leafy greens",
      "dark leafy greens",
      "lots of greens",
    ]) {
      expect(greensConstraint(constraint), constraint).toBe(true);
    }
    for (const constraint of [
      "green vegetables",
      "no leafy greens",
      "greens and beans",
      "uses kale",
      "green",
    ]) {
      expect(greensConstraint(constraint), constraint).toBe(false);
    }
  });

  it("reads a leafy green on real lines", () => {
    for (const line of [
      "1 bunch Swiss chard",
      "4 cups baby spinach",
      "torn kale",
      "5 oz mixed greens",
      "2 bunches collard greens, stems removed",
      "1 bunch lacinato kale (aka dinosaur kale)",
      "10 oz frozen chopped spinach, thawed",
      "1 bunch rainbow chard, leaves and stems separated",
      "1 bunch broccoli rabe, or your veggie of choice",
      "2 cups cavolo nero",
      "1 head escarole, chopped",
      "4 baby bok choy, halved",
      "1 bunch mustard greens",
      "2 cups arugula",
    ]) {
      expect(leafyGreenLine(line), line).toBe(true);
    }
    for (const line of [
      "2 green onions, sliced",
      "1 lb green beans",
      "8 spinach tortillas",
      "12 oz spinach fettuccine",
      "1 green bell pepper",
      "1 bag kale chips",
      "2 tbsp chopped parsley",
    ]) {
      expect(leafyGreenLine(line), line).toBe(false);
    }
  });

  it("says the pasta with broccoli rabe uses leafy greens, and leaves its four examples to the judge", () => {
    const pasta = {
      name: "Simple Pasta With Greens (9 variations)",
      lines: PASTA_GREENS_LINES,
    };
    expect(greensVerdict(pasta)).toBe("uses");
    expect(
      mustCheck("uses leafy greens", "dinners with leafy greens")?.(pasta),
    ).toBe("uses");
    /* Before: "lacks", and the page was left out. */
    const examples = mustCheck("uses kale, spinach, chard, or collards")!;
    expect(examples(pasta)).toBe("unsure");
    expect(examples({ lines: ["1 lb pasta", "1 bunch Swiss chard"] })).toBe(
      "uses",
    );
    expect(examples({ lines: ["1 lb pasta", "5 oz mixed greens"] })).toBe(
      "unsure",
    );
    /* No green at all is still a miss the code can see. */
    expect(examples({ lines: ["1 lb pasta", "2 green onions"] })).toBe("lacks");
    expect(greensVerdict({ lines: ["1 lb pasta", "1 lb green beans"] })).toBe(
      "lacks",
    );
    expect(greensVerdict({ name: "Kale Pasta", lines: ['"'] })).toBe("unsure");
    /* Two greens named are a choice of those two. */
    expect(
      mustCheck("uses kale or spinach")!({
        lines: ["1 lb pasta", "1 bunch Swiss chard"],
      }),
    ).toBe("lacks");
  });
});

describe("a page about the food is no recipe (Dd2)", () => {
  const food = foodWords("lentil dinner");
  it("drops the rows both runs spent their reads on", () => {
    for (const [title, url] of [
      [
        "Lentils: Nutrition, Benefits, and How to Cook Them - Healthline",
        "https://www.healthline.com/nutrition/lentils",
      ],
      [
        "What Happens to Your Body When You Eat Lentils Regularly?",
        "https://www.verywellhealth.com/health-benefits-of-lentils-12034022",
      ],
      [
        "Health Benefits of Swiss Chard",
        "https://health.clevelandclinic.org/swiss-chard-benefits",
      ],
      [
        "What Are Lentils? Varieties, Nutrition, and How to Cook Them",
        "https://www.allrecipes.com/article/what-are-lentils/",
      ],
      [
        "9 Types of Lentils (And How To Use Them!) | Live Eat Learn",
        "https://www.liveeatlearn.com/types-of-lentils/",
      ],
      [
        "7 Types of Lentils and the Best Way To Cook Each One - Parade",
        "https://parade.com/food/7-types-of-lentils-explained",
      ],
      [
        "What Is Swiss Chard and How to Cook It - Simply Recipes",
        "https://www.simplyrecipes.com/what-is-swiss-chard-and-how-to-cook-it-5198028",
      ],
      [
        "What Is Chard? - The Spruce Eats",
        "https://www.thespruceeats.com/rainbow-red-and-swiss-chard-995607",
      ],
      [
        "Kale | Description, Nutrition, & Facts | Britannica",
        "https://www.example.com/plant/kale",
      ],
    ]) {
      expect(junkResult({ title, url }, food), title).toBeDefined();
    }
    expect(
      junkResult(
        {
          title: "What Is Chard? - The Spruce Eats",
          url: "https://www.thespruceeats.com/rainbow-red-and-swiss-chard-995607",
        },
        food,
      ),
    ).toBe("about");
  });

  it("keeps a recipe, a how-to with recipes and a list", () => {
    for (const title of [
      "Easy Garlic Kale Recipe - Allrecipes",
      "How to Cook Lentils Perfectly Every Time (Plus Recipes!)",
      "31 Easy Lentil Recipes - Taste of Home",
      "What Is Chimichurri? (Recipe)",
      "Lentil Bolognese - Rainbow Plant Life",
    ]) {
      expect(explainerTitle(title), title).toBe(false);
      expect(
        junkResult({ title, url: "https://example.com/a" }, food),
        title,
      ).toBeUndefined();
    }
    expect(explainerTitle("What to Make in a Takoyaki Pan")).toBe(false);
  });
});

describe("the lists worth following (Dd3)", () => {
  const titles = (rows: { title: string }[]) => rows.map((row) => row.title);
  it("follows a list of the food without its plain meal word, after one that names both", () => {
    const rows = [
      "31 Easy Lentil Recipes - Taste of Home",
      "92 Dinner Ideas You Can Make in a Flash | Taste of Home",
      "40 Must-Make Lentil Recipes - Rainbow Plant Life",
      "15 Lentil Recipes Perfect for Cozy Fall Dinners - Serious Eats",
      "Healthy lentil recipes - BBC Good Food",
    ].map((title) => ({ title }));
    expect(titles(roundupsToFollow(rows, "lentil dinner"))).toEqual([
      "15 Lentil Recipes Perfect for Cozy Fall Dinners - Serious Eats",
      "31 Easy Lentil Recipes - Taste of Home",
    ]);
    expect(
      titles(roundupsToFollow(rows, "lentil dinner", { limit: 4 })),
    ).toEqual([
      "15 Lentil Recipes Perfect for Cozy Fall Dinners - Serious Eats",
      "31 Easy Lentil Recipes - Taste of Home",
      "40 Must-Make Lentil Recipes - Rainbow Plant Life",
      "Healthy lentil recipes - BBC Good Food",
    ]);
    expect(roundupsToFollow(rows, "lentil dinner")).toHaveLength(
      ONLINE_ROUNDUPS_MAX,
    );
  });

  it("keeps a part of the day or the table a word the list must name", () => {
    const rows = [
      { title: "20 High-Protein Dinners" },
      { title: "25 Lentil Recipes" },
    ];
    expect(roundupsToFollow(rows, "high-protein breakfast")).toEqual([]);
    expect(roundupsToFollow(rows, "lentil side dish")).toEqual([]);
    expect(roundupsToFollow(rows, "lentil salad")).toEqual([]);
  });

  it("follows a list of a food the ask names as an example, last", () => {
    const rows = [
      "92 Dinner Ideas You Can Make in a Flash | Taste of Home",
      "22 Delicious Kale Recipes - Love and Lemons",
      "15 Best Kale Recipes to Make Everyone Love Leafy Greens",
      "30 Easy Spinach Recipes That Use Up the Rest of the Bag",
      "45 Delicious Ways to Eat More Greens - Minimalist Baker",
    ].map((title) => ({ title }));
    expect(
      titles(
        roundupsToFollow(rows, "dinners with leafy greens", {
          dishes: ["kale", "spinach", "chard"],
          limit: 4,
        }),
      ),
    ).toEqual([
      "15 Best Kale Recipes to Make Everyone Love Leafy Greens",
      "22 Delicious Kale Recipes - Love and Lemons",
      "30 Easy Spinach Recipes That Use Up the Rest of the Bag",
    ]);
    /* With no examples, as before. */
    expect(titles(roundupsToFollow(rows, "dinners with leafy greens"))).toEqual(
      ["15 Best Kale Recipes to Make Everyone Love Leafy Greens"],
    );
  });
});

describe("an example that is what the dish has in it (Dd6)", () => {
  it("searches it with the dish, never alone", () => {
    /* Job 01M9FFPAHJZ0HJPZZZQ64C4KYP, parts 1 and 2. */
    expect(
      exampleDish(
        "3 soups with lots of greens like kale, escarole or chard that I don't already have",
        "soup",
      ),
    ).toBe("soup");
    expect(
      exampleDish(
        "2 pasta dinners with lots of greens like broccoli rabe, kale or spinach that I don't already have",
        "pasta with greens",
      ),
    ).toBe("pasta");
    expect(
      exampleDish("stews with white fish such as cod or haddock", "fish stew"),
    ).toBe("stew");
  });

  it("leaves examples that are dishes, or a plain meal, as they were", () => {
    expect(
      exampleDish(
        "Find 3 recipes that I don't already have that use leftover chili as an ingredient, like chili mac, chili-stuffed baked potatoes or Frito pie",
        "leftover chili",
      ),
    ).toBeUndefined();
    expect(
      exampleDish(GREENS_ASK, "dinners with leafy greens"),
    ).toBeUndefined();
    expect(
      exampleDish("soups like minestrone or ribollita", "soup"),
    ).toBeUndefined();
    expect(exampleDish("3 pulled pork recipes", "pulled pork")).toBeUndefined();
  });
});

describe("63d review: the readings that were too wide", () => {
  it("keeps a recipe whose title only sounds like an explainer", () => {
    for (const title of [
      "What's for Dinner: Lentil Bolognese",
      "What's Cooking: One-Pan Chard and Sausage Pasta | Site",
      "Why You Should Be Making Sheet-Pan Gnocchi",
      "Three Types of Cheese Lasagna",
      "Health Benefits Salad",
      "Lentil Soup (Nutrition, Benefits & How to Make It)",
      "What Is Chimichurri? - An Easy Recipe",
    ]) {
      expect(explainerTitle(title), title).toBe(false);
    }
    for (const title of [
      "What Is Escarole, Anyway? - Bon Appétit",
      "What Is Escarole and How Can I Use It? - EatingWell",
      "What Is Escarole And How Does It Compare To Kale?",
      "9 Health Benefits of Kale",
      "Kale: Health benefits, nutrition, eating, and risks",
    ]) {
      expect(explainerTitle(title), title).toBe(true);
    }
    /* An equipment ask reads no title as an explainer. */
    const row = {
      title: "What Is a Takoyaki Pan and What to Make in It",
      url: "https://example.com/takoyaki-pan",
    };
    expect(junkResult(row, ["takoyaki", "pan"])).toBe("about");
    expect(
      junkResult(row, ["takoyaki", "pan"], { explainers: false }),
    ).toBeUndefined();
  });

  it("keeps a health site's recipe, by its path or its title", () => {
    expect(
      healthPage("https://www.health.com/nutrition/lentils", "Lentils 101"),
    ).toBe(true);
    expect(
      healthPage("https://www.health.com/recipes/lentil-salad", "Lentil Salad"),
    ).toBe(false);
    expect(healthPage("https://example.com/nutrition/lentils")).toBe(false);
    expect(
      junkResult(
        {
          title: "High-Protein Lentil Salad Recipe",
          url: "https://www.verywellfit.com/lentil-salad-123",
        },
        ["lentil"],
      ),
    ).toBeUndefined();
    expect(
      junkResult(
        {
          title: "Lentils 101",
          url: "https://www.health.com/nutrition/lentils",
        },
        ["lentil"],
      ),
    ).toBe("site");
  });

  it("reads a kind with examples as a kind, never a word a line must name", () => {
    const seeds = "granola made with seeds like chia or flax";
    expect(boundLists(seeds)[0][0]).toMatchObject({
      item: "seeds",
      kind: true,
      examples: "chia or flax",
    });
    expect(kindInAsk("uses seeds", seeds)).toBe(true);
    expect(kindInAsk("uses seeds (like chia or flax)", seeds)).toBe(true);
    expect(kindInAsk("chia", seeds)).toBe(false);
    /* Before: a code "lacks" on a page with chia and no line saying seeds. */
    expect(mustCheck("seeds", "granola", seeds)).toBeUndefined();
    expect(
      mustCheck(
        "brassicas",
        "sides",
        "sides with brassicas like broccoli or cauliflower",
      ),
    ).toBeUndefined();
    /* With no examples in the ask, a one-word ingredient is read as before. */
    expect(
      mustCheck(
        "seeds",
        "granola",
        "granola with seeds",
      )?.({
        lines: ["2 cups oats", "1 head broccoli"],
      }),
    ).toBe("lacks");
    /* The kind's examples go to the judge in the wish, not to a search. */
    const ask = "seed granola made with seeds like chia or flax";
    expect(
      subjectBoundMust([], ask, "seed granola").map(({ text, kind }) => [
        text,
        kind,
      ]),
    ).toEqual([["uses seeds (like chia or flax)", "must"]]);
    expect(queryTerm("uses seeds (like chia or flax)", "granola")).toBe(
      "seeds",
    );
    /* Leafy greens keep their reader. */
    expect(
      mustCheck(
        "lots of greens",
        "soup",
        "soups with lots of greens like kale, escarole or chard",
      )?.({ lines: ["1 bunch escarole", "6 cups broth"] }),
    ).toBe("uses");
  });

  it("leaves 60b's hedges and the verb “like” as they were", () => {
    /* A hedge in the list: no must, and no cut at its "like". */
    expect(boundLists("cookies with walnuts if you like or pecans")).toEqual(
      [],
    );
    expect(boundLists("soups with cilantro, if you like")).toEqual([]);
    /* "like" as a verb is no examples marker. */
    const sauce = boundLists("dinners with a sauce my kids like and noodles");
    expect(sauce[0].map((group) => group.item)).toEqual([
      "a sauce my kids like and noodles",
      "a sauce my kids like and noodles",
    ]);
    expect(sauce[0].some((group) => group.kind)).toBe(false);
    /* 60b's own list is untouched. */
    expect(
      boundLists(
        "ones that use a bechamel or roux gravy, potatoes and a variety of mix ins",
      )[0].map((group) => group.alternatives.map((text) => text.trim())),
    ).toEqual([
      ["a bechamel", "roux gravy"],
      ["potatoes"],
      ["a variety of mix ins"],
    ]);
    /* Only the item the examples follow is a kind. */
    expect(
      boundLists("soups with beans and greens like kale")[0].map((group) => [
        group.alternatives[0].trim(),
        group.kind ?? false,
      ]),
    ).toEqual([
      ["beans", false],
      ["greens", true],
    ]);
  });

  it("reads greens the code can't place as the judge's, never a false uses or lacks", () => {
    for (const line of [
      "scallion greens, sliced",
      "carrot greens",
      "2 green onions",
    ]) {
      expect(greenOnLine(line), line).toBe("no");
    }
    for (const line of [
      "lettuce leaves, for serving",
      "baby spinach, for serving",
      "2 cups shredded cabbage",
      "9 oz spinach tortellini",
      "1/2 cup arugula pesto",
      "1 head iceberg",
      "2 little gems",
      "8 collard wraps",
    ]) {
      expect(greenOnLine(line), line).toBe("maybe");
    }
    for (const line of [
      "4 baby bok choi",
      "2 heads pak choy",
      "1 bunch silverbeet",
      "5 oz mesclun",
      "beet tops from 1 bunch",
      "2 cups pea shoots",
      "1 bunch gai lan",
    ]) {
      expect(greenOnLine(line), line).toBe("yes");
    }
    expect(
      greensVerdict({ lines: ["1 lb beef", "2 cups shredded cabbage"] }),
    ).toBe("unsure");
    expect(
      greensVerdict({ lines: ["9 oz spinach tortellini", "1 jar marinara"] }),
    ).toBe("unsure");
    expect(
      greensVerdict({ lines: ["1 lb beef", "scallion greens, sliced"] }),
    ).toBe("lacks");
  });

  it("rules a kind out only where it is the title's dish", () => {
    for (const title of [
      "Soup Dumplings",
      "French Onion Soup Burgers",
      "Onion Soup Mix Meatloaf",
      "Cream of Mushroom Soup Chicken Bake",
    ]) {
      expect(ruledOutTitle(title, ["soup"]), title).toBeUndefined();
    }
    expect(ruledOutTitle("Lentil Soup with Sausage", ["soup"])).toBe("soup");
    expect(ruledOutTitle("Red Lentil Soup", ["soup"])).toBe("soup");
    expect(ruledOutTitle("Egg Salad Sandwich", ["salad"])).toBeUndefined();
    expect(ruledOutTitle("Classic Egg Salad", ["salad"])).toBe("salad");
  });

  it("searches an example with the dish only when it is an ingredient's, and follows its list only with the dish", () => {
    expect(
      exampleDish(
        "Mexican dishes made with pork like carnitas or pozole",
        "Mexican dishes",
      ),
    ).toBeUndefined();
    const rows = [
      { title: "22 Delicious Kale Recipes" },
      { title: "15 Kale Salad Recipes" },
    ];
    expect(
      roundupsToFollow(rows, "soup", { dishes: ["kale"], withDish: "soup" }),
    ).toEqual([]);
    expect(
      roundupsToFollow(rows, "dinners with leafy greens", { dishes: ["kale"] }),
    ).toEqual(rows);
  });
});

describe("a kind of dish the ask rules out (Dd5)", () => {
  it("reads the kinds ruled out, never an ingredient or a property", () => {
    expect(ruledOutKinds(["not soup"])).toEqual(["soup"]);
    expect(ruledOutKinds(["aren't soup"])).toEqual(["soup"]);
    expect(negatedConstraint("aren't soup")).toBe(true);
    expect(
      ruledOutKinds(["no salads or sandwiches", "isn't a casserole"]),
    ).toEqual(["salad", "sandwich", "casserole"]);
    expect(
      ruledOutKinds([
        "no dairy",
        "not spicy",
        "no canned soup",
        "uses lentils",
        "soup",
      ]),
    ).toEqual([]);
    /* Never a search word either (53e's De3-1). */
    expect(queryTerm("not soup", "lentil dinner")).toBeUndefined();
  });

  it("reads a title that is one, never one that says it is not", () => {
    const kinds = ["soup"];
    for (const title of [
      "Best Lentil Soup Recipe - Cookie and Kate",
      "Not Your Mama's Lentil Soup",
      "Lentil Soups",
    ]) {
      expect(ruledOutTitle(title, kinds, "lentil dinner"), title).toBe("soup");
    }
    for (const title of [
      "17 Lentil Dinner Ideas That Aren't Soup",
      "23 Lentil Recipes That Go Beyond Soup - Bon Appétit",
      "Lentil Bolognese",
      "Lentil Tacos (Not Soup!)",
    ]) {
      expect(
        ruledOutTitle(title, kinds, "lentil dinner"),
        title,
      ).toBeUndefined();
    }
    /* A kind that is the subject's own word rules nothing out. */
    expect(ruledOutTitle("Taco Soup", ["taco"], "taco soup")).toBeUndefined();
    expect(ruledOutTitle("Lentil Soup", [], "lentil dinner")).toBeUndefined();
  });

  it("reads a list of the kind, never one that only holds some", () => {
    expect(ruledOutList("15 Lentil Soup Recipes", ["soup"])).toBe(true);
    expect(ruledOutList("Our Best Lentil Soups", ["soup"])).toBe(true);
    for (const title of [
      "19 Lentil Recipes, From Soups and Stews to Salads and Pies",
      "23 Lentil Recipes That Go Beyond Soup - Bon Appétit",
      "31 Easy Lentil Recipes - Taste of Home",
    ]) {
      expect(ruledOutList(title, ["soup"]), title).toBe(false);
    }
  });
});

describe("a site that refuses reads (Dd4)", () => {
  it("reads 401, 402, 403 and 429 as a refusal, never a missing page", () => {
    for (const status of [401, 402, 403, 429]) {
      expect(refusingStatus(status), String(status)).toBe(true);
    }
    for (const status of [200, 404, 410, 500, 503]) {
      expect(refusingStatus(status), String(status)).toBe(false);
    }
  });

  it("keeps the sites by job, so the parts of one ask share them and no other run does", () => {
    const job = {};
    noteRefusal(job, "eatingwell.com", 402);
    expect(refusedBy(job, "eatingwell.com")).toBe(402);
    expect(refusedBy(job, "tasteofhome.com")).toBeUndefined();
    expect(refusedBy({}, "eatingwell.com")).toBeUndefined();
    /* The fetch layer's drop (no status) blocks too. */
    noteRefusal(job, "cookieandkate.com", 0);
    expect(refusedBy(job, "cookieandkate.com")).toBe(0);
  });

  it("blocks a site on its second 429, never its first (review)", () => {
    const job = {};
    noteRefusal(job, "sallysbakingaddiction.com", 429);
    expect(refusedBy(job, "sallysbakingaddiction.com")).toBeUndefined();
    noteRefusal(job, "sallysbakingaddiction.com", 429);
    expect(refusedBy(job, "sallysbakingaddiction.com")).toBe(429);
    /* A 403 is a refusal at once; a 429 after it keeps its answer. */
    noteRefusal(job, "seriouseats.com", 403);
    expect(refusedBy(job, "seriouseats.com")).toBe(403);
    noteRefusal(job, "seriouseats.com", 429);
    expect(refusedBy(job, "seriouseats.com")).toBe(403);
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
      { "@type": "HowToStep", text: "Cook it." },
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

/**
 * One site on 127.0.0.1 answering each page at `/<key>` — a number is the
 * HTTP status it refuses with; the URLs by key, and the paths it was asked.
 */
async function site(
  pages: Record<string, string | number>,
): Promise<{ urls: Record<string, string>; hits: string[] }> {
  const hits: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const key = url.pathname.slice(1);
    const page = pages[key];
    if (key !== "robots.txt" && key !== "favicon.ico") hits.push(key);
    if (page === undefined) {
      response.writeHead(404).end("not found");
      return;
    }
    if (typeof page === "number") {
      response
        .writeHead(page, { "content-type": "text/html" })
        .end("<html><body>Payment Required</body></html>");
      return;
    }
    response.writeHead(200, { "content-type": "text/html" }).end(page);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    urls: Object.fromEntries(
      Object.keys(pages).map((key) => [key, `${base}/${key}`]),
    ),
    hits,
  };
}

/** One recipe page on its own site; its URL. */
async function recipeAt(
  key: string,
  name: string,
  ingredients: string[],
): Promise<string> {
  return (await site({ [key]: recipePage(name, ingredients) })).urls[key];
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
  dir = await mkdtemp(join(tmpdir(), "online-short-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "online-short-content-"));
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
      model: "claude-sonnet-5",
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

describe("case z7: lentil dinners that aren't soup (R4 part 4)", () => {
  it("reads no page about lentils and no soup, passes two lists that refuse, and holds three from the third", async () => {
    /* A site that answers 402 to a page and holds a list too (EatingWell,
     * 2026-12-09): after the page, its list is never asked for. */
    const well = await site({
      "how-to-cook-lentils": 402,
      "lentil-dinners": 402,
    });
    /* A list on a site that refuses it (Serious Eats). */
    const serious = await site({ "best-lentil-recipes": 402 });
    const soup = await site({
      "best-lentil-soup": recipePage("Best Lentil Soup", [
        "1 cup brown lentils",
        "4 cups vegetable broth",
      ]),
    });
    const about = await site({
      "what-are-lentils": "<html><body>All about lentils.</body></html>",
    });
    const bolognese = await recipeAt("lentil-bolognese", "Lentil Bolognese", [
      "1 cup brown lentils",
      "12 oz spaghetti",
      "1 can crushed tomatoes",
    ]);
    const tacos = await recipeAt("lentil-tacos", "Lentil Tacos", [
      "1 cup green lentils",
      "8 corn tortillas",
    ]);
    const pie = await recipeAt(
      "lentil-shepherds-pie",
      "Lentil Shepherd's Pie",
      ["1 1/2 cups lentils", "2 lb potatoes"],
    );
    const listedSoup = await site({
      "red-lentil-soup": recipePage("Red Lentil Soup", [
        "1 cup red lentils",
        "4 cups broth",
      ]),
    });
    const taste = await site({
      "lentil-recipes": roundupPage("31 Easy Lentil Recipes", [
        { url: listedSoup.urls["red-lentil-soup"], name: "Red Lentil Soup" },
        { url: bolognese, name: "Lentil Bolognese" },
        { url: tacos, name: "Lentil Tacos" },
        { url: pie, name: "Lentil Shepherd's Pie" },
      ]),
    });
    const asked = await searchOf((key) =>
      key === "lentil dinner recipe"
        ? [
            {
              title:
                "Lentils: Nutrition, Benefits, and How to Cook Them - Healthline",
              url: "https://www.healthline.com/nutrition/lentils",
            },
            {
              title:
                "What Are Lentils? Varieties, Nutrition, and How to Cook Them",
              url: about.urls["what-are-lentils"],
            },
            {
              title: "How to Cook Lentils Perfectly Every Time (Plus Recipes!)",
              url: well.urls["how-to-cook-lentils"],
            },
            {
              title: "Best Lentil Soup Recipe - Cookie and Kate",
              url: soup.urls["best-lentil-soup"],
            },
            {
              title: "15+ High-Protein Lentil Dinner Recipes to Make Forever",
              url: well.urls["lentil-dinners"],
            },
            {
              title:
                "15 Lentil Recipes Perfect for Cozy Fall Dinners - Serious Eats",
              url: serious.urls["best-lentil-recipes"],
            },
            {
              title: "31 Easy Lentil Recipes - Taste of Home",
              url: taste.urls["lentil-recipes"],
            },
          ]
        : [],
    );
    const { chat, calls } = standInChat({
      /* Claude's read on 2026-12-09. */
      intent_online_ask: {
        subject: "lentil dinner",
        count: 3,
        constraints: ["not soup"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "A lentil ragù over pasta.", meets: ["A"] },
          { n: 2, why: "Lentils in tortillas.", meets: ["A"] },
          { n: 3, why: "Lentils under mash.", meets: ["A"] },
        ],
      },
    });
    const { result, records } = await run(LENTIL_ASK, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    expect(outcome.subject).toBe("lentil dinner");
    /* The wish is as read: nice, and no search word. */
    expect(outcome.wishes?.map(({ text, kind }) => [text, kind])).toEqual([
      ["not soup", "nice"],
    ]);
    for (const query of asked) expect(query).not.toMatch(/soup/);

    /* Dd2, Dd5: no page about lentils, and no soup, was fetched. */
    const read = urlsOf(records, "page_inspect");
    expect(about.hits).toEqual([]);
    expect(soup.hits).toEqual([]);
    expect(listedSoup.hits).toEqual([]);
    expect(said(records)).toContain(
      "Left 1 search result unread: soup, which you asked to leave out",
    );
    /* Dd4: the site that refused a page is not asked for its list; the
     * next list refuses and uses up none of the two; the third is read. */
    expect(read[0]).toBe(well.urls["how-to-cook-lentils"]);
    expect(well.hits).toEqual(["how-to-cook-lentils"]);
    expect(urlsOf(records, "page_inspect_list")).toEqual([
      serious.urls["best-lentil-recipes"],
      taste.urls["lentil-recipes"],
    ]);
    expect(said(records)).toMatch(
      /would not let me read its list \(HTTP 402\)/,
    );
    /* Dd3: "31 Easy Lentil Recipes" names no dinner, and is followed. */
    expect(read.slice(1)).toEqual([bolognese, tacos, pie]);
    expect(heldUrls(records)).toEqual([bolognese, tacos, pie]);
    expect(calls.map((call) => call.schemaName)).toEqual([
      "intent_online_ask",
      "intent_online_pick",
    ]);
    expect(await score("z7", records, result.outcome)).toEqual({
      matched: true,
      notes: [],
    });
  });
});

describe("case z6: dinners packed with leafy greens (R5 part 1)", () => {
  it("holds the pasta with broccoli rabe and two from a list of kale recipes, never the page with no greens", async () => {
    const pasta = await recipeAt(
      "simple-pasta-with-greens",
      "Simple Pasta With Greens (9 variations)",
      PASTA_GREENS_LINES,
    );
    const chard = await site({
      "what-is-swiss-chard": "<html><body>About chard.</body></html>",
    });
    const skillet = await recipeAt(
      "kale-white-bean-skillet",
      "Kale and White Bean Skillet",
      ["1 large bunch kale, torn", "2 cans white beans", "4 cloves garlic"],
    );
    const bread = await recipeAt("garlic-bread", "Garlic Bread", [
      "1 baguette",
      "4 tbsp butter",
      "3 cloves garlic",
    ]);
    const sausage = await recipeAt(
      "sausage-chard-pasta",
      "Sausage and Chard Pasta",
      ["1 lb Italian sausage", "1 bunch Swiss chard", "12 oz orecchiette"],
    );
    const kale = await site({
      "kale-recipes": roundupPage("22 Delicious Kale Recipes", [
        { url: skillet, name: "Kale and White Bean Skillet" },
        { url: bread, name: "Garlic Bread" },
        { url: sausage, name: "Sausage and Chard Pasta" },
      ]),
    });
    await searchOf((key) =>
      key === "dinners with leafy greens recipe"
        ? [
            {
              title: "92 Dinner Ideas You Can Make in a Flash | Taste of Home",
              url: "http://127.0.0.1:9/dinner-ideas",
            },
            {
              title: "What Is Swiss Chard and How to Cook It - Simply Recipes",
              url: chard.urls["what-is-swiss-chard"],
            },
            {
              title: "Health Benefits of Swiss Chard",
              url: "https://health.clevelandclinic.org/swiss-chard-benefits",
            },
            {
              title:
                "Simple Pasta With Greens (and 9 variations) - Little Bites Of Joy",
              url: pasta,
            },
          ]
        : key === "kale recipe"
          ? [
              {
                title: "22 Delicious Kale Recipes - Love and Lemons",
                url: kale.urls["kale-recipes"],
              },
            ]
          : [],
    );
    const { chat, calls } = standInChat({
      /* Claude's read on 2026-12-09: the four examples as its one wish. */
      intent_online_ask: {
        subject: "dinners with leafy greens",
        count: 3,
        constraints: ["uses kale, spinach, chard, or collards"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "Pasta under a bunch of greens.", meets: ["B"] },
          { n: 2, why: "A skillet of kale and beans.", meets: ["A", "B"] },
          { n: 3, why: "Garlic bread.", meets: ["A", "B"] },
          { n: 4, why: "Chard with sausage and pasta.", meets: ["A", "B"] },
        ],
      },
    });
    const { result, records } = await run(GREENS_ASK, chat);
    expect(result.stopReason).toBe("done");
    const outcome = result.outcome as OnlineOutcome;
    /* Dd1: the kind is the must; the examples are weighed. */
    expect(outcome.wishes?.map(({ text, kind }) => [text, kind])).toEqual([
      ["uses kale, spinach, chard, or collards", "nice"],
      ["uses leafy greens", "must"],
    ]);
    const pick = calls.find((call) => call.schemaName === "intent_online_pick");
    expect(pick?.user).toContain("B. uses leafy greens");

    /* Dd2: the page about chard is never fetched. */
    expect(chard.hits).toEqual([]);
    /* Dd3: the list of a food the ask names is followed. */
    expect(urlsOf(records, "page_inspect_list")).toEqual([
      kale.urls["kale-recipes"],
    ]);
    expect(urlsOf(records, "page_inspect")).toEqual([
      pasta,
      skillet,
      bread,
      sausage,
    ]);
    /* The judge said the garlic bread meets it; its lines name no green. */
    /* Held in the judge's order of fit: the two that name an example first. */
    expect(heldUrls(records)).toEqual([skillet, sausage, pasta]);
    expect(result.text).toContain(
      "3 new “dinners with leafy greens” recipes, held for your OK:",
    );
    expect(result.text).not.toContain("Garlic Bread");
    expect(await score("z6", records, result.outcome)).toEqual({
      matched: true,
      notes: [],
    });
  });
});

describe("soups with lots of greens (job 01M9FFPAHJZ0HJPZZZQ64C4KYP part 1)", () => {
  it("searches each green with the soup, makes the greens the must, and holds the kale soup", async () => {
    const kaleSoup = await recipeAt("kale-soup", "Tuscan Kale and Bean Soup", [
      "1 bunch lacinato kale, chopped",
      "2 cans cannellini beans",
      "6 cups broth",
    ]);
    const noodle = await recipeAt("chicken-noodle", "Chicken Noodle Soup", [
      "1 lb chicken",
      "8 oz egg noodles",
      "2 carrots",
    ]);
    const escarole = await site({
      "what-is-escarole": "<html><body>About escarole.</body></html>",
    });
    const asked = await searchOf((key) =>
      key === "soup recipe"
        ? [{ title: "Chicken Noodle Soup - Taste of Home", url: noodle }]
        : key === "kale soup recipe"
          ? [
              {
                title: "Tuscan Kale and Bean Soup - Soup Kitchen",
                url: kaleSoup,
              },
            ]
          : key === "escarole soup recipe"
            ? [
                {
                  title: "What Is Escarole? - The Spruce Eats",
                  url: escarole.urls["what-is-escarole"],
                },
              ]
            : [],
    );
    const { chat } = standInChat({
      /* Claude's read on 2026-12-09. */
      intent_online_ask: {
        subject: "soup",
        count: 3,
        constraints: ["lots of greens", "kale, escarole or chard"],
      },
      intent_online_pick: {
        picks: [
          { n: 1, why: "Kale and beans in broth.", meets: ["A", "B"] },
          { n: 2, why: "A classic.", meets: ["A"] },
        ],
      },
    });
    const { result, records } = await run(
      "3 soups with lots of greens like kale, escarole or chard that I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    expect(asked).toEqual(
      expect.arrayContaining([
        "soup recipe",
        "kale soup recipe",
        "escarole soup recipe",
      ]),
    );
    expect(asked).not.toContain("kale recipe");
    expect(asked).not.toContain("escarole recipe");
    const outcome = result.outcome as OnlineOutcome;
    /* Before: the three examples were the must, the greens a nice one. */
    expect(outcome.wishes?.map(({ text, kind }) => [text, kind])).toEqual([
      ["lots of greens", "must"],
      ["kale, escarole or chard", "nice"],
    ]);
    expect(escarole.hits).toEqual([]);
    expect(heldUrls(records)).toEqual([kaleSoup]);
    expect(result.text).toContain("1 of 3");
  });
});

describe("63d review: a refusing site's other pages, and a list's links", () => {
  it("fetches one page of a site that refuses, skips a link to another list, and reads “15 Bean Soup”", async () => {
    /* One site, three recipes, 402 to each (EatingWell's shape). */
    const refuser = await site({ "ham-bean": 402, fagioli: 402, senate: 402 });
    const popular = await site({
      "most-popular-soups": roundupPage("Our 47 Most Popular Soup Recipes", []),
    });
    const fifteen = await recipeAt("15-bean-soup", "15 Bean Soup", [
      "1 bag 15 bean soup mix",
      "1 ham hock",
    ]);
    const tuscan = await recipeAt("tuscan", "Tuscan White Bean Soup", [
      "2 cans cannellini beans",
      "1 bunch kale",
    ]);
    const smoky = await recipeAt("smoky", "Smoky Black Bean Soup", [
      "3 cans black beans",
      "1 chipotle",
    ]);
    const list = await site({
      "bean-soups": roundupPage("20 Bean Soup Recipes", [
        { url: refuser.urls["ham-bean"], name: "Ham and Bean Soup" },
        { url: refuser.urls.fagioli, name: "Pasta e Fagioli" },
        { url: refuser.urls.senate, name: "Senate Navy Bean Soup" },
        {
          url: popular.urls["most-popular-soups"],
          name: "Our 47 Most Popular Soup Recipes",
        },
        { url: fifteen, name: "15 Bean Soup" },
        { url: tuscan, name: "Tuscan White Bean Soup" },
        { url: smoky, name: "Smoky Black Bean Soup" },
      ]),
    });
    await searchOf((key) =>
      key === "bean soup recipe"
        ? [
            {
              title: "20 Bean Soup Recipes - Soup Kitchen",
              url: list.urls["bean-soups"],
            },
          ]
        : [],
    );
    const { chat } = standInChat({
      intent_online_ask: { subject: "bean soup", count: 3, constraints: [] },
    });
    const { result, records } = await run(
      "3 bean soups that I don't already have",
      chat,
    );
    expect(result.stopReason).toBe("done");
    /* One fetch of the refusing site, not three. */
    expect(refuser.hits).toEqual(["ham-bean"]);
    expect(popular.hits).toEqual([]);
    expect(urlsOf(records, "page_inspect")).toEqual([
      refuser.urls["ham-bean"],
      fifteen,
      tuscan,
      smoky,
    ]);
    expect(heldUrls(records)).toEqual([fifteen, tuscan, smoky]);
  });
});
