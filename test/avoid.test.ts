// @vitest-environment node
import { readdirSync, readFileSync } from "fs";
import { join, resolve } from "path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AVOID_CAVEAT,
  AVOID_KINDS,
  avoidLine,
  readAvoid,
  type AvoidKey,
} from "recipe-website-common/util/avoid";
import {
  LABEL_FOODS,
  PLAIN_FOODS,
  TOOLS,
} from "recipe-website-common/util/avoidWords";
import { AvoidAnswer } from "recipe-website-common/components/AvoidAnswer";
import type { Recipe } from "recipe-website-common/controller/types";

const KEYS = AVOID_KINDS.map(({ key }) => key);

function dish(lines: string[], rest: Partial<Recipe> = {}): Partial<Recipe> {
  return { ingredients: lines.map((ingredient) => ({ ingredient })), ...rest };
}

/** What one line says of one thing: the level, and the words. */
function line(key: AvoidKey, text: string): string {
  const [{ level, findings }] = readAvoid(dish([text]), [key]);
  return findings.length > 0 ? `${level}: ${findings[0].words}` : level;
}

const NOTHING = "nothing-found";

describe("a line that names it", () => {
  it.each<[AvoidKey, string, string]>([
    ["milk", "1 cup (240ml) heavy cream, cold", "cream"],
    ["milk", "2 Tbsp Crème fraîche", "Crème fraîche"],
    ["milk", "1/2 cup half & half", "half & half"],
    ["milk", "Parmigiano-Reggiano, for serving", "Parmigiano"],
    [
      "milk",
      '<Multiplyable baseNumber="1/4" /> cup [ghee](https://example.com/oat)',
      "ghee",
    ],
    ["egg", "3 large yolks", "yolks"],
    ["egg", "2 Tbsp Kewpie", "Kewpie"],
    ["gluten", "2 cups all-purpose flour", "all purpose"],
    ["gluten", "1/4 cup soy sauce", "soy sauce"],
    ["gluten", "12 oz lager", "lager"],
    ["gluten", "8 oz orzo", "orzo"],
    ["peanut", "1 cup creamy peanut butter", "peanut"],
    ["peanut", "1/2 cup chopped nuts", "nuts"],
    ["tree-nut", "1/2 cup chopped nuts", "nuts"],
    ["tree-nut", "2 cups almond milk", "almond"],
    ["tree-nut", "3/4 oz orgeat", "orgeat"],
    ["soy", "14 oz firm tofu", "tofu"],
    ["sesame", "1 tsp za’atar", "za’atar"],
    ["sesame", "1/4 cup tahini", "tahini"],
    ["fish", "2 cups dashi", "dashi"],
    ["fish", "4 anchovies", "anchovies"],
    ["shellfish", "2 Tbsp oyster sauce", "oyster sauce"],
    ["meat", "1 packet unflavored gelatin", "gelatin"],
    ["meat", "4 boneless thighs", "thighs"],
    ["pork", "1/4 cup lard", "lard"],
    ["alcohol", "1 Tbsp mirin", "mirin"],
  ])("%s: %s", (key, text, words) => {
    expect(line(key, text)).toBe(`named: ${words}`);
  });
});

describe("a line with a word that only looks like it", () => {
  it.each<[AvoidKey, string]>([
    ["milk", "1 can coconut milk"],
    ["milk", "1/2 cup peanut butter"],
    ["milk", "1 head butter lettuce"],
    ["milk", "1/4 tsp cream of tartar"],
    ["milk", "15 oz butter beans"],
    ["milk", "1 bunch Swiss chard"],
    ["egg", "1 large eggplant"],
    ["gluten", "1 cup buckwheat"],
    ["gluten", "2 cups glutinous rice flour"],
    ["gluten", "8 oz rice noodles"],
    ["gluten", "4 oz ginger beer"],
    ["peanut", "1/4 tsp nutmeg"],
    ["tree-nut", "1 butternut squash"],
    ["tree-nut", "1 can water chestnuts"],
    ["tree-nut", "1 cup peanuts"],
    ["shellfish", "8 oz oyster mushrooms"],
    ["meat", "2 celery ribs"],
    ["meat", "2 ribs celery"],
    ["meat", "2 beefsteak tomatoes"],
    ["meat", "4 cups vegetable broth"],
    ["alcohol", "1 Tbsp red wine vinegar"],
    ["alcohol", "1 scotch bonnet"],
  ])("%s: %s", (key, text) => {
    expect(line(key, text)).toBe(NOTHING);
  });

  it("keeps two foods apart at a comma", () => {
    /* Not butter beans, not butter lettuce. */
    expect(line("milk", "Butter, beans and rice")).toBe("named: Butter");
    expect(line("milk", "butter (lettuce on the side)")).toBe("named: butter");
  });
});

describe("a line it can't tell from is one to check", () => {
  it.each<[AvoidKey, string, string]>([
    ["tree-nut", "1/4 cup pesto", "usually made with nuts"],
    ["fish", "1 tsp Worcestershire sauce", "usually has anchovy"],
    ["meat", "4 cups broth", "unless it says vegetable"],
    ["gluten", "1 cup old-fashioned oats", "share mills"],
    ["tree-nut", "1 cup shredded coconut", "off the FDA's list"],
    ["soy", "2 Tbsp vegetable oil", "soybean oil"],
    ["sesame", "4 hamburger buns", "often has sesame"],
    ["egg", "1 cup salad dressing", "its label"],
    ["milk", "Toppings of your choice", "doesn't say what is in it"],
    ["shellfish", "1 batch filling (see note)", "doesn't say what is in it"],
    ["gluten", "2 cups gluten-free flour", "called gluten free"],
    ["milk", "1/4 cup vegan butter", "called vegan"],
    ["milk", "2 Tbsp nondairy creamer", "called nondairy"],
    ["milk", "1/4 cup olive oil or butter", "the line says"],
    ["shellfish", "2 shrimpburgers", "has “shrimp” in it"],
    ["tree-nut", "1/2 cup wallnuts", "misspelling of “walnut”"],
  ])("%s: %s", (key, text, why) => {
    const [{ level, findings }] = readAvoid(dish([text]), [key]);
    expect(level).toBe("check");
    expect(findings[0].why).toContain(why);
  });

  it("says named when both sides of an or have it", () => {
    expect(line("milk", "1/4 cup butter or ghee")).toMatch(/^named/);
  });

  it("keeps the wheat flour beside the gluten-free one", () => {
    expect(
      line("gluten", "1 cup all-purpose flour (or gluten-free flour)"),
    ).toMatch(/^named/);
  });
});

describe("what only the rest of the recipe says", () => {
  it("is one to check: a step, a heading, the name", () => {
    const [step] = readAvoid(
      dish(["2 zucchini"], {
        instructions: [
          { text: "Slice them." },
          {
            name: "Fry",
            instructions: [{ text: "Fry in plenty of butter." }],
          },
        ],
      }),
      ["milk"],
    );
    expect(step).toEqual({
      key: "milk",
      level: "check",
      findings: [
        {
          level: "check",
          words: "butter",
          why: "no ingredient line names it",
          where: { step: 1 },
        },
      ],
    });

    const [name] = readAvoid(dish(["8 oz rice"], { name: "Shrimp Rice" }), [
      "shellfish",
    ]);
    expect(name.findings[0].where).toEqual({ part: "name" });

    const [heading] = readAvoid(
      {
        ingredients: [
          { ingredient: "For the peanut sauce", type: "heading" },
          { ingredient: "1 lime" },
        ],
      },
      ["peanut"],
    );
    expect(heading.level).toBe("check");
  });

  it("adds nothing once a line has named it", () => {
    const [{ findings }] = readAvoid(
      dish(["1 stick butter"], {
        name: "Butter Cake",
        instructions: [{ text: "Melt the butter and the cream." }],
      }),
      ["milk"],
    );
    expect(findings.map(({ where }) => where)).toEqual([{ line: 0 }]);
  });

  it("knows a cook's verbs and tools in a step", () => {
    const steps = (text: string, keys: AvoidKey[]) =>
      readAvoid({ instructions: [{ text }] }, keys).map(({ level }) => level);
    expect(
      steps(
        "Roll it out, then toast the seeds. Sprinkle with salt on a cookie sheet, poke holes, and strain through cheesecloth until it thickens.",
        KEYS,
      ),
    ).toEqual(KEYS.map(() => NOTHING));
    expect(steps("Serve with whipped cream.", ["milk"])).toEqual(["check"]);
  });

  it("reads a drink's garnish", () => {
    const [{ level, findings }] = readAvoid(
      { ingredients: [], drink: { garnish: "crushed almonds" } },
      ["tree-nut"],
    );
    expect([level, findings[0].where]).toEqual(["named", { part: "garnish" }]);
  });
});

describe("a line made from another recipe", () => {
  const pie = dish(["1 [pastry](/recipe/pastry)", "4 apples"], {
    name: "Pie",
  });

  it("is one to check when nobody handed it over", () => {
    const [{ level, findings }] = readAvoid(
      dish(["1 cup [green stuff](/recipe/green-stuff)"]),
      ["tree-nut"],
    );
    expect(level).toBe("check");
    expect(findings[0].why).toContain("another recipe");
  });

  it("says what that recipe names, and doesn't go in circles", () => {
    const books: Record<string, Partial<Recipe>> = {
      pastry: dish(["1 cup lard", "[pastry](/recipe/pastry)"], {
        name: "Pastry",
      }),
    };
    const [{ level, findings }] = readAvoid(pie, ["pork"], {
      linked: (slug) => books[slug] as Recipe,
    });
    expect(level).toBe("named");
    expect(findings[0]).toMatchObject({
      words: "lard, in Pastry",
      where: { line: 0 },
    });
  });
});

describe("the words shown", () => {
  it("says what was found, never that a dish is safe", () => {
    const [milk, nuts, sesame] = readAvoid(
      dish(["1 cup milk", "butter", "1 cup cream", "2 oz feta", "pesto"]),
      ["milk", "tree-nut", "sesame"],
    );
    expect(avoidLine(milk)).toBe("Names milk: milk, butter, cream and 1 more");
    expect(avoidLine(nuts)).toBe(
      "Check for tree nuts: pesto (usually made with nuts)",
    );
    expect(avoidLine(sesame)).toBe("Found no words for sesame");
    expect(AVOID_CAVEAT).toContain("it can miss things");

    const said = KEYS.map((key) =>
      avoidLine(readAvoid(dish(["1 cup water"]), [key])[0]),
    ).join(" ");
    expect(said).not.toMatch(
      /\b(?:safe|free|ok|fine|suitable|without|no)\b(?! words)/i,
    );
  });

  it("finds nothing in an empty recipe, and says only that", () => {
    expect(readAvoid({}, KEYS).every(({ level }) => level === NOTHING)).toBe(
      true,
    );
  });
});

describe("brands, shapes and names in other languages", () => {
  it.each<[string, readonly AvoidKey[], string]>([
    /* What a review found missing, 25 December. */
    ["1 cup M&M's", ["peanut", "tree-nut", "milk", "soy"], "M & M's"],
    ["1 cup M&amp;M’s", ["peanut", "milk"], "M & M’s"],
    ["1/2 cup mini M&Ms", ["peanut", "milk"], "M & Ms"],
    ["1/2 cup Nutella", ["tree-nut", "milk", "soy", "peanut"], "Nutella"],
    ["8 Reese's cups", ["peanut", "milk", "soy"], "Reese's"],
    ["1 lb gemelli", ["gluten", "egg"], "gemelli"],
    ["12 oz medium shells", ["gluten", "egg"], "medium shells"],
    ["8 oz shells", ["gluten"], "shells"],
    ["2 bundles somen", ["gluten"], "somen"],
    ["1/4 cup pinenuts", ["tree-nut"], "pinenuts"],
    ["2 sea bream fillets", ["fish"], "sea bream"],
    ["8 oz ahi", ["fish"], "ahi"],
    ["4 slices chashu", ["pork", "meat"], "chashu"],
    ["3 oz coppa", ["pork", "meat"], "coppa"],
    ["3 oz speck", ["pork", "meat"], "speck"],
    /* Others of the same kinds. */
    ["2 Kit Kat bars", ["milk", "gluten", "peanut", "tree-nut"], "Kit Kat"],
    ["1 cup chopped Snickers", ["peanut", "milk", "soy"], "Snickers"],
    ["6 Ferrero Rocher", ["tree-nut", "milk"], "Ferrero"],
    ["2 Tbsp Jif", ["peanut"], "Jif"],
    ["8 oz cavatelli", ["gluten", "egg"], "cavatelli"],
    ["1 lb campanelle", ["gluten"], "campanelle"],
    ["1 package potstickers", ["gluten", "pork", "shellfish"], "potstickers"],
    ["1 tsp Marmite", ["gluten"], "Marmite"],
    ["4 slices jamón", ["pork", "meat"], "jamón"],
    ["2 Tbsp 'nduja", ["pork", "meat"], "nduja"],
    ["2 yellowtail fillets", ["fish"], "yellowtail"],
    ["2 Tbsp patis", ["fish"], "patis"],
    ["1 lb camarones", ["shellfish"], "camarones"],
    ["1 Tbsp bagoong", ["shellfish"], "bagoong"],
    ["12 oz Guinness", ["alcohol", "gluten"], "Guinness"],
    ["2 oz Jack Daniel's", ["alcohol"], "Jack Daniel's"],
    ["1/4 cup Miracle Whip", ["egg"], "Miracle Whip"],
    ["1 Tbsp Bragg's", ["soy"], "Bragg's"],
  ])("%s", (text, keys, words) => {
    for (const { key, level, findings } of readAvoid(dish([text]), keys)) {
      expect(level, key).not.toBe(NOTHING);
      expect(
        findings.map((each) => each.words),
        key,
      ).toContain(words);
    }
  });

  it("a brand it doesn't know is one to check, whatever is avoided", () => {
    for (const text of ["1 box Annie's shapes", "2 cups Wonderpuff®"]) {
      const read = readAvoid(dish([text]), KEYS);
      expect(read.map(({ level }) => level)).toEqual(KEYS.map(() => "check"));
      expect(read[0].findings[0].why).toContain("read its label");
    }
    expect(line("milk", "1 onion (see Cook's Note)")).toBe(NOTHING);
    expect(line("milk", "1 cup confectioners' sugar")).toBe(NOTHING);
  });

  it("other things with those words in them are left alone", () => {
    expect(line("gluten", "12 clams in the shell")).toBe(NOTHING);
    expect(line("fish", "1 cup Goldfish crackers")).toBe(NOTHING);
    expect(line("meat", "4 oz goat cheese")).toBe(NOTHING);
    expect(line("meat", "1 can kidney beans")).toBe(NOTHING);
    expect(line("alcohol", "2 slices rye bread")).toBe(NOTHING);
    const [step] = readAvoid(
      { instructions: [{ text: "Cut in until specks of it show." }] },
      ["pork"],
    );
    expect(step.level).toBe(NOTHING);
  });
});

describe("where an answer is shown", () => {
  it("says it can miss things, whatever was found", () => {
    for (const text of ["1 cup water", "1 cup milk", "1/4 cup pesto"]) {
      const html = renderToStaticMarkup(
        createElement(AvoidAnswer, {
          readings: readAvoid(dish([text]), ["milk"]),
        }),
      );
      expect(html).toContain("it can miss things");
      expect(html).toContain("mean a dish is safe");
    }
  });

  it("every page or component that reads it shows it that way", () => {
    const root = resolve(__dirname, "../websites/recipe-website");
    const files = ["common/components", "editor/src", "export/src"].flatMap(
      (folder) =>
        readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
          .filter((file) => /\.tsx?$/.test(file))
          .map((file) => join(root, folder, file)),
    );
    expect(files.length).toBeGreaterThan(100);
    const alone = files.filter((file) => {
      const text = readFileSync(file, "utf8");
      return (
        /from\s+["'][^"']*util\/avoid["']/.test(text) &&
        !/<AvoidAnswer\b|function AvoidAnswer\b/.test(text)
      );
    });
    expect(alone).toEqual([]);
  });
});

describe("the word list", () => {
  const words = (list: string) =>
    list.split(",").map((word) => word.replace(/\s+/g, " ").trim());

  it("reads every word it names as named, in the plural too", () => {
    for (const { key, named } of AVOID_KINDS) {
      for (const word of words(named)) {
        expect(line(key, word), `${key}: ${word}`).toMatch(/^named/);
        if (/s$|\b\w{1,3}$/.test(word)) continue;
        const many = /(?:x|ch|sh)$/.test(word)
          ? `${word}es`
          : word.replace(/([^aeiou])y$/, "$1ie") + "s";
        expect(line(key, many), `${key}: ${many}`).toMatch(/^named/);
      }
    }
  });

  it("flags every word it says to check, and nothing it says is not", () => {
    for (const { key, check, not } of AVOID_KINDS) {
      for (const word of check.flatMap(([, list]) => words(list))) {
        expect(line(key, word), `${key}: ${word}`).not.toBe(NOTHING);
      }
      for (const word of words(not).filter(Boolean)) {
        const [{ findings }] = readAvoid(dish([word]), [key]);
        /* A label to read is still one to read. */
        expect(
          findings.filter(({ level }) => level === "named"),
          `${key}: ${word}`,
        ).toEqual([]);
      }
    }
  });

  it("no phrase to check hides a word that names it", () => {
    /* "clam chowder" as one to check would keep "clam" from being named. */
    const meant = new Set([
      "marshmallow creme",
      "coconut milk powder",
      "cookie butter",
      "egg substitute",
      "egg replacer",
      "egg beater",
      "rice cracker",
      "potato pancake",
      "spring roll",
      "summer roll",
      "oat flour",
      "kola nut",
      "imitation crab",
      "crab boil",
      "seafood seasoning",
      "rum extract",
    ]);
    for (const { key, named, check } of AVOID_KINDS) {
      const names = new Set(words(named));
      for (const phrase of check.flatMap(([, list]) => words(list))) {
        if (meant.has(phrase)) continue;
        expect(names.has(phrase), `${key}: ${phrase} is in both`).toBe(false);
        const parts = phrase.split(" ");
        const inner = parts.flatMap((_, from) =>
          parts.slice(from).map((__, n) => parts.slice(from, from + n + 1)),
        );
        expect(
          inner.map((each) => each.join(" ")).filter((each) => names.has(each)),
          `${key}: ${phrase}`,
        ).toEqual([]);
      }
    }
  });

  it("is laid out to be read", async () => {
    const list = (text: string) =>
      words(text)
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b))
        .join(", ");
    const page = [
      "# The word list for who can't eat what",
      "Written by `test/avoid.test.ts` from `common/util/avoidWords.ts`; change it there, then run `pnpm exec vitest run test/avoid.test.ts -u`. How it is used is in `who-cant-eat-what.md`.",
      "**It can miss things.** Reading it means looking for what isn't here, as much as for what is wrong.",
      ...AVOID_KINDS.flatMap(({ label, named, check, not, free }) => [
        `## ${label[0].toUpperCase()}${label.slice(1)}`,
        `**Names it:** ${list(named)}.`,
        ...check.map(([why, text]) => `**Check, ${why}:** ${list(text)}.`),
        ...(not ? [`**Something else:** ${list(not)}.`] : []),
        `**Still check when it says:** ${list(free)}.`,
      ]),
      "## Foods with a label of their own",
      ...LABEL_FOODS.map(
        ({ why, words: text, keys }) =>
          `**Check, ${why}** (${keys.length === KEYS.length ? "everything" : keys.join(", ")}): ${list(text)}.`,
      ),
      `**Plain enough to read as written:** ${list(PLAIN_FOODS)}.`,
      `**Kitchen things, never the food:** ${list(TOOLS)}.`,
    ].join("\n\n");
    await expect(`${page}\n`).toMatchFileSnapshot(
      resolve("websites/recipe-website/docs/avoid-word-list.md"),
    );
  });
});
