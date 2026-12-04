import { describe, expect, it } from "vitest";

/*
 * 58d (D11; Roger's 57 d01 note): wishes as a construct — read in code from
 * their words, merged with a follow-up's as proposals, checked when a
 * client sends them, and read back from outcomes made before 58d.
 */
import {
  activeWishes,
  askBoundMust,
  boundInAsk,
  boundSpans,
  checkWishes,
  labelFacts,
  labelNotPerServing,
  mergeWishes,
  mustTexts,
  nutrientNumbersMust,
  nutrientWithNumber,
  outcomeWishes,
  pageMeetsNutrient,
  readWish,
  readWishes,
  toggledWishKind,
  wishesFromStrings,
  wishFromFlag,
  WISH_TEXT_MAX,
  WISHES_MAX,
  WHOLE_RECIPE_KCAL_MAX,
  type Wish,
} from "../websites/recipe-website/editor/controller/agent/wishes";
import { asksForVariety } from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  mergeFollowRead,
  type OnlineFollowUp,
} from "../websites/recipe-website/editor/controller/agent/intents/onlineFollow";
import { agentCommand } from "../websites/recipe-website/editor/cli/commands/agent";
import type { CommandRunContext } from "../websites/recipe-website/editor/cli/commands/types";

describe("a wish's words, read in code (readWish)", () => {
  it.each([
    [
      "at least 30 g protein",
      {
        about: "nutrient",
        value: { op: "at least", amount: 30, unit: "g", nutrient: "protein" },
      },
    ],
    [
      "with at least 30g protein",
      {
        about: "nutrient",
        value: { op: "at least", amount: 30, unit: "g", nutrient: "protein" },
      },
    ],
    [
      "under 600 calories",
      {
        about: "nutrient",
        value: { op: "at most", amount: 600, unit: "kcal", nutrient: "kcal" },
      },
    ],
    [
      "between 400 and 600 calories",
      {
        about: "nutrient",
        value: {
          op: "between",
          amount: 400,
          upTo: 600,
          unit: "kcal",
          nutrient: "kcal",
        },
      },
    ],
    [
      "less than 2,300 mg sodium",
      {
        about: "nutrient",
        value: { op: "at most", amount: 2300, unit: "mg", nutrient: "sodium" },
      },
    ],
    [
      "low sodium",
      { about: "nutrient", value: { op: "at most", nutrient: "sodium" } },
    ],
    [
      "high-protein",
      { about: "nutrient", value: { op: "at least", nutrient: "protein" } },
    ],
    [
      "no added sugar",
      { about: "nutrient", value: { op: "not", nutrient: "addedSugar" } },
    ],
    [
      "sugar-free",
      { about: "nutrient", value: { op: "not", nutrient: "sugar" } },
    ],
    [
      "low saturated fat",
      { about: "nutrient", value: { op: "at most", nutrient: "satFat" } },
    ],
    [
      "high fiber",
      { about: "nutrient", value: { op: "at least", nutrient: "fiber" } },
    ],
    ["vegetarian", { about: "diet", value: { op: "is", item: "vegetarian" } }],
    ["vegan", { about: "diet", value: { op: "is", item: "vegan" } }],
    ["no dairy", { about: "diet", value: { op: "not", item: "dairy" } }],
    ["dairy-free", { about: "diet", value: { op: "not", item: "dairy" } }],
    ["gluten free", { about: "diet", value: { op: "not", item: "gluten" } }],
    [
      "skip breakfast",
      { about: "slot", value: { op: "not", item: "breakfast" } },
    ],
    ["no snacks", { about: "slot", value: { op: "not", item: "snack" } }],
    [
      "two meals a day",
      { about: "slot", value: { op: "is", amount: 2, unit: "meals" } },
    ],
    ["5 days", { about: "days", value: { op: "is", amount: 5, unit: "days" } }],
    ["use leftovers for lunch", { about: "leftovers" }],
    ["make a big batch of chili", { about: "component" }],
    [
      "3 recipes",
      { about: "count", value: { op: "is", amount: 3, unit: "recipe" } },
    ],
    [
      "for breakfast",
      { about: "course", value: { op: "is", item: "breakfast" } },
    ],
    [
      "includes potatoes",
      { about: "ingredient", value: { op: "is", item: "potatoes" } },
    ],
    /* A sweetener named as an ingredient is not a nutrient wish. */
    [
      "uses brown sugar",
      { about: "ingredient", value: { op: "is", item: "brown sugar" } },
    ],
    [
      "no mushrooms",
      { about: "ingredient", value: { op: "not", item: "mushrooms" } },
    ],
    ["made in the oven", { about: "other" }],
    ["makes the pizza dough from scratch", { about: "other" }],
    /* Not iron the nutrient. */
    ["cast-iron skillet", { about: "other" }],
  ])("%s", (text, expected) => {
    expect(readWish(text)).toEqual(expected);
  });

  /* 60a review: how many meals one cook feeds is leftovers only as the
   * plan's read says it (`mealsPerCookIn`) — a pot, a batch or a cook
   * beside "meals" says no number of meals a cook feeds. */
  it.each([
    "each cook should last 3 meals",
    "no more than 2 meals from one pot",
    "4 meals per cook",
    "cook once, eat up to 3 times",
    "leftovers for 3 days",
  ])("%s is leftovers", (text) => {
    expect(readWish(text).about).toBe("leftovers");
  });
  it.each([
    "one pot meals",
    "a batch of soup for weekday meals",
    "one cook per day, simple meals",
    "a cook book recipe for meals",
    "make them one pot meals",
  ])("%s is not leftovers", (text) => {
    expect(readWish(text).about).not.toBe("leftovers");
  });
});

describe("the model's wishes as objects (readWishes)", () => {
  it("cleans, dedupes and caps them, each read in code", () => {
    const wishes = readWishes(
      ["  no   dairy ", "No dairy.", "", 7, "x".repeat(WISH_TEXT_MAX + 10)],
      { by: "ask", kind: "nice" },
    );
    expect(wishes.map((wish) => wish.text)).toEqual([
      "no dairy",
      `${"x".repeat(WISH_TEXT_MAX - 1)}…`,
    ]);
    expect(wishes[0]).toEqual({
      id: "w1",
      text: "no dairy",
      kind: "nice",
      about: "diet",
      value: { op: "not", item: "dairy" },
      by: "ask",
    });
    expect(
      readWishes(
        Array.from({ length: 20 }, (_, n) => `wish ${n}`),
        { by: "ask", kind: "nice" },
      ),
    ).toHaveLength(WISHES_MAX);
    expect(readWishes("no dairy", { by: "ask", kind: "nice" })).toEqual([]);
  });
});

/** A follow-up's conversation whose newest run read `wishes`. */
function followOf(wishes: Wish[]): OnlineFollowUp {
  return {
    first: "3 pulled pork recipes",
    read: {
      subject: "pulled pork",
      count: 3,
      constraints: wishes.map((wish) => wish.text),
      ...(mustTexts(wishes).length > 0 ? { wishes: mustTexts(wishes) } : {}),
      wishList: wishes,
    },
    shown: [],
  };
}

/** The follow-up `prompt`, read as `constraints`, merged as the run does. */
function merged(earlier: Wish[], prompt: string, constraints: string[]) {
  const follow = followOf(earlier);
  return mergeWishes(
    earlier,
    mergeFollowRead(
      { subject: "pulled pork", count: 3, constraints },
      follow,
      prompt,
    ),
  );
}

const states = (list: Wish[]) =>
  list.map((wish) => [wish.text, wish.kind, wish.state ?? ""]);

describe("a follow-up's wishes as proposals (mergeWishes, 57e's rules)", () => {
  const nice = (texts: string[]) =>
    readWishes(texts, { by: "ask", kind: "nice" });

  it("adds the follow-up's own as must, keeping the earlier ones as they were", () => {
    const list = merged(nice(["no dairy"]), "ones made in the oven", [
      "made in the oven",
    ]);
    expect(states(list)).toEqual([
      ["made in the oven", "must", "proposed-add"],
      ["no dairy", "nice", ""],
    ]);
    expect(list[0]).toMatchObject({ by: "follow-up", id: "w2" });
    expect(list[1]).toMatchObject({ by: "ask", id: "w1" });
  });

  it("drops the earlier ones when the follow-up says “instead”", () => {
    const list = merged(
      nice(["no dairy", "includes potatoes"]),
      "something smoked instead",
      ["smoked"],
    );
    expect(states(list)).toEqual([
      ["smoked", "must", "proposed-add"],
      ["no dairy", "nice", "proposed-drop"],
      ["includes potatoes", "nice", "proposed-drop"],
    ]);
    expect(activeWishes(list).map((wish) => wish.text)).toEqual(["smoked"]);
  });

  it("keeps “no dairy” when the follow-up says dairy is fine now (57d's Dd4: the chip is where to drop it)", () => {
    const list = merged(nice(["no dairy"]), "dairy is fine now", []);
    expect(states(list)).toEqual([["no dairy", "nice", ""]]);
  });

  it("makes a reworded earlier wish must, a change from its earlier words (57e's De1)", () => {
    const list = merged(nice(["includes potatoes"]), "ones that use potatoes", [
      "uses potatoes",
    ]);
    expect(states(list)).toEqual([
      ["uses potatoes", "must", "proposed-change"],
    ]);
    expect(list[0]).toMatchObject({ was: "includes potatoes", id: "w1" });
    /* The run uses the new words alone. */
    expect(activeWishes(list).map((wish) => wish.text)).toEqual([
      "uses potatoes",
    ]);
  });

  it("keeps an earlier follow-up's must wish binding, and an earlier nice one nice (57e's De6)", () => {
    const earlier: Wish[] = [
      ...nice(["no dairy"]),
      {
        id: "w2",
        text: "makes the dough from scratch",
        kind: "must",
        about: "other",
        by: "follow-up",
      },
    ];
    const list = merged(earlier, "2 more", ["makes the dough from scratch"]);
    expect(states(list)).toEqual([
      ["makes the dough from scratch", "must", ""],
      ["no dairy", "nice", ""],
    ]);
  });

  it("drops what a new dish leaves behind", () => {
    const list = merged(nice(["no dairy"]), "calzones instead", []);
    expect(states(list)).toEqual([["no dairy", "nice", "proposed-drop"]]);
  });
});

describe("wishes a client sends (checkWishes: never trusted)", () => {
  it("takes known shapes, reads about and value again, drops a dropped proposal and duplicates", () => {
    const checked = checkWishes([
      {
        id: "w1",
        text: "  no   dairy ",
        kind: "must",
        about: "other",
        value: { op: "at least", amount: 9 },
        by: "ask",
      },
      { text: "includes potatoes", kind: "nice", state: "proposed-drop" },
      { text: "No dairy.", kind: "nice" },
      {
        id: "w1",
        text: "under 600 calories",
        kind: "nice",
        state: "proposed-add",
      },
      { text: "smoked", kind: "must" },
    ]);
    expect(checked).toEqual({
      ok: true,
      wishes: [
        {
          id: "w1",
          text: "no dairy",
          kind: "must",
          about: "diet",
          value: { op: "not", item: "dairy" },
          by: "ask",
        },
        {
          id: "w2",
          text: "under 600 calories",
          kind: "nice",
          about: "nutrient",
          value: { op: "at most", amount: 600, unit: "kcal", nutrient: "kcal" },
          by: "you",
        },
        { id: "w3", text: "smoked", kind: "must", about: "other", by: "you" },
      ],
    });
    expect(checkWishes([])).toEqual({ ok: true, wishes: [] });
  });

  it.each([
    ["not a list", { text: "a", kind: "must" }, /a list of at most 12/],
    [
      "too many",
      Array.from({ length: WISHES_MAX + 1 }, (_, n) => ({
        text: `w ${n}`,
        kind: "nice",
      })),
      /13 wishes, over the 12/,
    ],
    ["not an object", ["no dairy"], /wish 1 is not an object/],
    ["no text", [{ kind: "must" }], /wish 1 has no text/],
    ["empty", [{ text: "   ", kind: "must" }], /wish 1 is empty/],
    [
      "too long",
      [{ text: "x".repeat(81), kind: "must" }],
      /81 characters, over the 80/,
    ],
    ["control", [{ text: "no\u0000dairy", kind: "must" }], /control character/],
    ["kind", [{ text: "a", kind: "maybe" }], /kind is "must" or "nice"/],
    ["by", [{ text: "a", kind: "must", by: "model" }], /by is/],
    ["about", [{ text: "a", kind: "must", about: "mood" }], /about is one of/],
    [
      "value",
      [{ text: "a", kind: "must", value: { op: "around" } }],
      /value op is/,
    ],
    [
      "amount",
      [{ text: "a", kind: "must", value: { op: "is", amount: -1 } }],
      /amount is a number/,
    ],
    [
      "nutrient",
      [{ text: "a", kind: "must", value: { op: "is", nutrient: "vibes" } }],
      /nutrient is one of/,
    ],
    ["state", [{ text: "a", kind: "must", state: "maybe" }], /state is one of/],
    ["id", [{ text: "a", kind: "must", id: "<b>" }], /id is 1–32/],
    [
      "unknown key",
      [{ text: "a", kind: "must", html: "<b>" }],
      /unknown key "html"/,
    ],
  ])("refuses %s", (_name, input, words) => {
    const checked = checkWishes(input);
    expect(checked.ok).toBe(false);
    expect(checked.ok ? "" : checked.error).toMatch(words);
  });

  it("keeps the marks of a stored outcome read back", () => {
    const checked = checkWishes(
      [
        {
          id: "w1",
          text: "uses potatoes",
          kind: "must",
          state: "proposed-change",
          was: "includes potatoes",
        },
        { id: "w2", text: "no dairy", kind: "nice", state: "proposed-drop" },
      ],
      { keepStates: true },
    );
    expect(checked.ok && states(checked.wishes)).toEqual([
      ["uses potatoes", "must", "proposed-change"],
      ["no dairy", "nice", "proposed-drop"],
    ]);
    expect(checked.ok && checked.wishes[0].was).toBe("includes potatoes");
  });
});

describe("outcomes from before 58d still read (the migration)", () => {
  it("reads words as wishes: the constraints nice, a follow-up's (57e) must", () => {
    expect(
      states(
        wishesFromStrings({
          constraints: ["made in the oven", "no dairy"],
          wishes: ["made in the oven"],
        }),
      ),
    ).toEqual([
      ["made in the oven", "must", ""],
      ["no dairy", "nice", ""],
    ]);
    /* 53e's first search: constraints, no wishes. */
    expect(states(outcomeWishes({ constraints: ["includes greens"] }))).toEqual(
      [["includes greens", "nice", ""]],
    );
    expect(outcomeWishes({})).toEqual([]);
  });

  it("reads 58d's objects as stored, marks and all", () => {
    const stored: Wish[] = [
      {
        id: "w1",
        text: "smoked",
        kind: "must",
        about: "other",
        by: "follow-up",
        state: "proposed-add",
      },
      {
        id: "w2",
        text: "no dairy",
        kind: "nice",
        about: "diet",
        value: { op: "not", item: "dairy" },
        by: "ask",
        state: "proposed-drop",
      },
    ];
    expect(outcomeWishes({ wishes: stored, constraints: ["smoked"] })).toEqual(
      stored,
    );
    expect(mustTexts(outcomeWishes({ wishes: stored }))).toEqual(["smoked"]);
  });

  it("reads a stored outcome past the run's cap (6 used + 7 dropped), and an empty one as none", () => {
    const stored: Wish[] = Array.from({ length: WISHES_MAX + 1 }, (_, n) => ({
      id: `w${n + 1}`,
      text: `wish number ${String.fromCharCode(97 + n)}`,
      kind: "must" as const,
      about: "other" as const,
      by: "ask" as const,
      ...(n >= 6 ? { state: "proposed-drop" as const } : {}),
    }));
    expect(outcomeWishes({ wishes: stored })).toHaveLength(WISHES_MAX + 1);
    expect(mustTexts(outcomeWishes({ wishes: stored }))).toHaveLength(6);
    /* A client's list is still capped. */
    expect(checkWishes(stored).ok).toBe(false);
    /* A run that used none (all framing) stores [] and shows no chips. */
    expect(outcomeWishes({ wishes: [], constraints: ["recipes"] })).toEqual([]);
  });

  it("makes duplicate ids unique", () => {
    const checked = checkWishes([
      { id: "you-1", text: "no dairy", kind: "must" },
      { id: "you-1", text: "smoked", kind: "nice" },
    ]);
    expect(checked.ok && new Set(checked.wishes.map((w) => w.id)).size).toBe(2);
  });
});

describe("the CLI's --wish", () => {
  it.each([
    ["must: no dairy", { text: "no dairy", kind: "must" }],
    ["NICE:under 30 minutes", { text: "under 30 minutes", kind: "nice" }],
    ["vegetarian", { text: "vegetarian", kind: "must" }],
  ])("%s", (flag, expected) => {
    expect(wishFromFlag(flag)).toEqual(expected);
  });

  /** `recipes agent` with a backend that keeps what it was asked. */
  async function asked(options: Record<string, string | string[]>) {
    const inputs: unknown[] = [];
    const backend = {
      kind: "local",
      runAgent: async (input: unknown) => {
        inputs.push(input);
        return { job: "j", status: "done" };
      },
    } as unknown as CommandRunContext["backend"];
    await agentCommand.run({
      backend,
      positionals: ["3 pulled pork recipes"],
      options,
      json: true,
    });
    return inputs[0];
  }

  it("sends --wish as wishes on an online search, implying --intent online", async () => {
    expect(
      await asked({ wish: ["must: no dairy", "nice: under 30 minutes"] }),
    ).toEqual({
      prompt: "3 pulled pork recipes",
      intent: "online",
      wishes: [
        { text: "no dairy", kind: "must" },
        { text: "under 30 minutes", kind: "nice" },
      ],
    });
    expect(await asked({ wish: "vegetarian", intent: "online" })).toMatchObject(
      { intent: "online", wishes: [{ text: "vegetarian", kind: "must" }] },
    );
    /* 58e1 (De7): a plan takes them too; another intent doesn't. */
    expect(await asked({ wish: "vegetarian", intent: "plan" })).toMatchObject({
      intent: "plan",
      wishes: [{ text: "vegetarian", kind: "must" }],
    });
    await expect(asked({ wish: "vegetarian", intent: "mine" })).rejects.toThrow(
      /--wish goes with a search online or a plan/,
    );
  });
});

describe("58h (Dh1): a nutrient number is a must", () => {
  const wish = (text: string) => readWish(text);

  it("knows a nutrient with a number from one without", () => {
    for (const text of [
      "at least 25 g protein a serving",
      "at least 25g protein per serving",
      "under 400 calories",
      "less than 600 mg sodium",
      "between 20 and 30 g protein",
      "25 g protein",
    ]) {
      expect(nutrientWithNumber(wish(text)), text).toBe(true);
    }
    for (const text of [
      "high protein",
      "low sodium",
      "no added sugar",
      "make-ahead friendly",
      "uses brown sugar",
    ]) {
      expect(nutrientWithNumber(wish(text)), text).toBe(false);
    }
  });

  it("makes the words' nutrient numbers must, and leaves a chip's kind alone", () => {
    const read = readWishes(
      ["at least 25 g protein a serving", "make-ahead friendly"],
      { by: "ask", kind: "nice" },
    );
    expect(
      nutrientNumbersMust(read).map((each) => [each.text, each.kind]),
    ).toEqual([
      ["at least 25 g protein a serving", "must"],
      ["make-ahead friendly", "nice"],
    ]);
    /* A follow-up's words too; the person's nice chip stays nice. */
    const mine: Wish = {
      ...read[0],
      id: "w3",
      by: "you",
      kind: "nice",
    };
    const follow: Wish = { ...read[0], id: "w4", by: "follow-up" };
    expect(
      nutrientNumbersMust([mine, follow]).map((each) => each.kind),
    ).toEqual(["nice", "must"]);
  });

  it("checks a page's own label against the number, in code", () => {
    const label = { kcal: 250, protein: 12, sodium: 480, sugars: 9 };
    expect(
      pageMeetsNutrient(wish("at least 25 g protein a serving"), label),
    ).toEqual({ meets: false, stated: "12 g protein" });
    expect(pageMeetsNutrient(wish("at least 10 g protein"), label)).toEqual({
      meets: true,
      stated: "12 g protein",
    });
    expect(pageMeetsNutrient(wish("under 400 calories"), label)).toEqual({
      meets: true,
      stated: "250 kcal",
    });
    expect(pageMeetsNutrient(wish("under 200 calories"), label)?.meets).toBe(
      false,
    );
    /* Units: "2 g sodium" is 2,000 mg. */
    expect(pageMeetsNutrient(wish("under 2 g sodium"), label)).toEqual({
      meets: true,
      stated: "480 mg sodium",
    });
    expect(pageMeetsNutrient(wish("under 400 mg sodium"), label)?.meets).toBe(
      false,
    );
    /* "sugar" is the page's "sugars". */
    expect(pageMeetsNutrient(wish("at most 10 g sugar"), label)?.meets).toBe(
      true,
    );
    expect(
      pageMeetsNutrient(wish("between 10 and 15 g protein"), label)?.meets,
    ).toBe(true);
    expect(
      pageMeetsNutrient(wish("between 20 and 30 g protein"), label)?.meets,
    ).toBe(false);
    /* A whole-number ask is met by a label's rounding: 24.6 g is "25 g". */
    expect(
      pageMeetsNutrient(wish("at least 25 g protein"), { protein: 24.6 })
        ?.meets,
    ).toBe(true);
    expect(
      pageMeetsNutrient(wish("at least 25 g protein"), { protein: 24.4 })
        ?.meets,
    ).toBe(false);
  });

  it("leaves the judge's word when the code can't tell", () => {
    const label = { kcal: 250, protein: 12 };
    /* No label, or not that nutrient. */
    expect(
      pageMeetsNutrient(wish("at least 25 g protein"), undefined),
    ).toBeUndefined();
    expect(
      pageMeetsNutrient(wish("at least 5 g fiber"), label),
    ).toBeUndefined();
    /* Not a floor, a ceiling or a range; no number; added sugars, which no
     * page states. */
    expect(pageMeetsNutrient(wish("25 g protein"), label)).toBeUndefined();
    expect(pageMeetsNutrient(wish("high protein"), label)).toBeUndefined();
    expect(
      pageMeetsNutrient(wish("under 10 g added sugar"), { sugars: 4 }),
    ).toBeUndefined();
  });

  it("tells the judge the label's numbers for the nutrients the wishes name", () => {
    const label = { kcal: 250, protein: 12.04, fat: 9 };
    expect(
      labelFacts(label, ["at least 25 g protein", "make-ahead friendly"]),
    ).toBe("the page's label: 12 g protein a serving");
    expect(labelFacts(label, ["high protein", "under 400 calories"])).toBe(
      "the page's label: 12 g protein, 250 kcal a serving",
    );
    expect(labelFacts(label, ["make-ahead friendly"])).toBe("");
    expect(labelFacts(label, ["at least 5 g fiber"])).toBe("");
  });
});

describe("58h review: a nutrient number only beside its nutrient", () => {
  it.each([
    /* A stray number never becomes the nutrient's: the wish stays "low"
     * or "high", nice on a first search as before 58h. */
    ["low calorie, ready in 30 minutes", { op: "at most", nutrient: "kcal" }],
    ["low-calorie 30-minute dinner", { op: "at most", nutrient: "kcal" }],
    /* Not "at most 5 g protein": "or fewer" is the ingredients'. */
    [
      "high protein, 5 ingredients or fewer",
      { op: "at least", nutrient: "protein" },
    ],
    ["high-protein for 4 people", { op: "at least", nutrient: "protein" }],
    ["high protein 20-30 minutes", { op: "at least", nutrient: "protein" }],
    ["low calorie for 2 to 4 servings", { op: "at most", nutrient: "kcal" }],
    ["sugar-free, under 30 minutes", { op: "not", nutrient: "sugar" }],
  ])("%s has no number", (text, value) => {
    const read = readWish(text);
    expect(read).toEqual({ about: "nutrient", value });
    expect(nutrientWithNumber(read)).toBe(false);
    expect(
      nutrientNumbersMust(readWishes([text], { by: "ask", kind: "nice" }))[0]
        .kind,
    ).toBe("nice");
  });

  it.each([
    ["protein of 25 g", { op: "is", amount: 25, unit: "g" }],
    ["calories under 400", { op: "at most", amount: 400, unit: "kcal" }],
    ["25+ g protein", { op: "at least", amount: 25, unit: "g" }],
    ["a 1,800-calorie day", { op: "is", amount: 1800, unit: "kcal" }],
    ["high protein, 30 g a serving", { op: "at least", amount: 30, unit: "g" }],
    [
      "between 20 g and 30 g protein",
      { op: "between", amount: 20, upTo: 30, unit: "g" },
    ],
  ])("%s keeps the number beside its nutrient", (text, value) => {
    expect(readWish(text).value).toMatchObject(value);
    expect(nutrientWithNumber(readWish(text))).toBe(true);
  });

  it("reads a number with no nutrient beside it as an ingredient's", () => {
    expect(readWish("with 2 cups sugar")).toEqual({
      about: "ingredient",
      value: { op: "is", item: "2 cups sugar" },
    });
  });
});

describe("58h review: a chip the person set stays theirs", () => {
  it("toggling Must makes the chip theirs, so no reading lifts it again", () => {
    const [read] = nutrientNumbersMust(
      readWishes(["at least 25 g protein a serving"], {
        by: "ask",
        kind: "nice",
      }),
    );
    expect([read.kind, read.by]).toEqual(["must", "ask"]);
    const unticked = toggledWishKind(read);
    expect([unticked.kind, unticked.by]).toEqual(["nice", "you"]);
    expect(nutrientNumbersMust([unticked])[0].kind).toBe("nice");
    /* Ticked again: must, still theirs. */
    expect(toggledWishKind(unticked)).toMatchObject({
      kind: "must",
      by: "you",
    });
    /* A Settings wish stays Settings'. */
    expect(toggledWishKind({ ...read, by: "settings" }).by).toBe("settings");
  });
});

describe("58h review: a label that is the whole recipe's", () => {
  const label = (servingSize?: string, kcal = 450) => ({
    perServing: { kcal, protein: 30 },
    ...(servingSize ? { servingSize } : {}),
  });

  it.each([
    ["1 recipe", "4 servings"],
    ["whole recipe", undefined],
    ["1 batch", "24 cookies"],
    ["Entire Pan", undefined],
    ["per recipe", undefined],
    ["total", undefined],
  ])("“%s” is no serving", (size, yielded) => {
    expect(labelNotPerServing(label(size), yielded)).toBe(
      `its serving size is “${size}”`,
    );
  });

  it("knows the whole yield, and more calories than a recipe holds", () => {
    expect(labelNotPerServing(label("12 cookies"), "12 cookies")).toBe(
      "its serving size is the whole recipe (“12 cookies”)",
    );
    expect(WHOLE_RECIPE_KCAL_MAX).toBe(20_000);
    expect(labelNotPerServing(label(undefined, 3_000), "8 servings")).toBe(
      "3000 kcal a serving for 8 servings is more than a recipe holds",
    );
  });

  it.each([
    ["1 slice (1/12 of the cake)", "12 slices"],
    ["1 whole egg", "6 eggs"],
    ["2 cookies", "24 cookies"],
    ["1 serving", "4 servings"],
    [undefined, "4 servings"],
    [undefined, undefined],
  ])("“%s” is a serving", (size, yielded) => {
    expect(labelNotPerServing(label(size), yielded)).toBeUndefined();
  });
});

describe("60b (Db1–Db3): what the ask attaches to the recipe is a must", () => {
  /* Roger's croquettes ask (case k). */
  const K =
    "Find new recipes for Thanksgiving croquettes, I'm interested in ones that use a bechamel or roux gravy, potatoes, and a variety of different mix ins and methods. I'm also interested in using saltine crumbs for the coating. Grab three different recipes if you can find them";
  const read = (constraints: string[]) =>
    readWishes(constraints, { by: "ask", kind: "nice" });
  const kinds = (list: Wish[]) => list.map((wish) => [wish.text, wish.kind]);

  it("reads both of case k's sentences: the use list must, the coating nice, the variety the set's", () => {
    expect(boundSpans(K)).toEqual([
      "a bechamel or roux gravy, potatoes, and a variety of different mix ins and methods",
    ]);
    /* qwen3.5:9b's read of the ask (59's w03 runs). */
    expect(
      kinds(
        askBoundMust(
          read([
            "bechamel or roux gravy",
            "potatoes",
            "saltine crumbs coating",
            "variety of mix-ins and methods",
          ]),
          K,
          { aboutTheSet: asksForVariety },
        ),
      ),
    ).toEqual([
      ["bechamel or roux gravy", "must"],
      ["potatoes", "must"],
      /* "I'm also interested in using …": what Roger means to do (Db2). */
      ["saltine crumbs coating", "nice"],
      /* About the set, not one recipe (Db3). */
      ["variety of mix-ins and methods", "nice"],
    ]);
    /* Claude's read of the same ask: its framing words, and "potato". */
    expect(
      kinds(
        askBoundMust(
          read([
            "uses bechamel or roux gravy",
            "includes potato",
            "saltine crumb coating",
          ]),
          K,
          { aboutTheSet: asksForVariety },
        ),
      ),
    ).toEqual([
      ["uses bechamel or roux gravy", "must"],
      ["includes potato", "must"],
      ["saltine crumb coating", "nice"],
    ]);
  });

  it.each<[string, string, boolean]>([
    /* Attached to the recipe: must. */
    ["Find 2 soups made with white beans and kale", "kale", true],
    ["Find 2 soups made with white beans and kale", "white beans", true],
    ["Find mac and cheese with a cracker topping", "cracker topping", true],
    ["Find pinwheels using spinach", "spinach", true],
    ["Find stews that have lentils and carrots", "carrots", true],
    ["Find recipes which call for buttermilk", "buttermilk", true],
    ["Find a tomato-based soup", "tomato", true],
    [
      "Find 3 recipes that use leftover chili as an ingredient, like chili mac or Frito pie",
      "uses leftover chili as an ingredient",
      true,
    ],
    /* Examples, what the person means to do, a preference or a hedge: nice. */
    [
      "Find 3 recipes that use leftover chili as an ingredient, like chili mac or Frito pie",
      "chili mac",
      false,
    ],
    [
      "I'd like to try smoked paprika in some chili recipes",
      "smoked paprika",
      false,
    ],
    ["Find chili recipes, maybe with smoked paprika", "smoked paprika", false],
    [
      "Find chili recipes with beans, ideally with smoked paprika",
      "smoked paprika",
      false,
    ],
    ["Find chili recipes with beans if possible", "beans", false],
    ["Find chili, I'm thinking of using chipotles", "chipotles", false],
    [
      "Find stews that have lentils, but I'd like to try fennel too",
      "fennel",
      false,
    ],
    ["Find stews that have lentils, and I'd love some fennel", "fennel", false],
    /* A "with" that is not the recipe's. */
    ["Find a side to serve with turkey", "turkey", false],
    ["Find a dinner I can cook with my kids", "kids", false],
    ["Find a soup with a side of bread, ones that are vegan", "vegan", false],
  ])("“%s”: “%s” is bound: %s", (ask, wish, bound) => {
    expect(boundInAsk(wish, ask)).toBe(bound);
    expect(askBoundMust(read([wish]), ask)[0].kind).toBe(
      bound ? "must" : "nice",
    );
  });

  it("leaves a chip the person set, Settings', the default, a follow-up's and a dropped one as they are", () => {
    const [potatoes] = read(["potatoes"]);
    const list: Wish[] = [
      { ...potatoes, id: "w1", by: "you" },
      { ...potatoes, id: "w2", by: "settings" },
      { ...potatoes, id: "w3", by: "default" },
      { ...potatoes, id: "w4", by: "follow-up" },
      { ...potatoes, id: "w5", state: "proposed-drop" },
    ];
    expect(askBoundMust(list, K)).toEqual(list);
    /* A chip the person unticked is theirs: no reading lifts it again. */
    const [lifted] = askBoundMust([potatoes], K);
    expect([lifted.kind, lifted.by]).toEqual(["must", "ask"]);
    const unticked = toggledWishKind(lifted);
    expect(askBoundMust([unticked], K)[0]).toMatchObject({
      kind: "nice",
      by: "you",
    });
  });

  it("carries a first search's must down a follow-up (57e), and “… instead” lifts it", () => {
    const earlier = askBoundMust(
      read(["potatoes", "saltine crumbs coating"]),
      K,
    );
    expect(kinds(earlier)).toEqual([
      ["potatoes", "must"],
      ["saltine crumbs coating", "nice"],
    ]);
    const list = merged(earlier, "and no dairy", ["no dairy"]);
    expect(states(list)).toEqual([
      ["no dairy", "must", "proposed-add"],
      ["potatoes", "must", ""],
      ["saltine crumbs coating", "nice", ""],
    ]);
    expect(list[1]).toMatchObject({ by: "ask", id: "w1" });
    expect(
      states(merged(earlier, "something smoked instead", ["smoked"])),
    ).toEqual([
      ["smoked", "must", "proposed-add"],
      ["potatoes", "must", "proposed-drop"],
      ["saltine crumbs coating", "nice", "proposed-drop"],
    ]);
  });

  it("keeps a nutrient number must, and binds no wish with no words of its own", () => {
    const list = askBoundMust(
      nutrientNumbersMust(
        read(["at least 25 g protein a serving", "make-ahead friendly"]),
      ),
      "Find 4 high-protein breakfast recipes, at least 25 g protein a serving; make-ahead friendly is a plus",
    );
    expect(kinds(list)).toEqual([
      ["at least 25 g protein a serving", "must"],
      ["make-ahead friendly", "nice"],
    ]);
    expect(boundInAsk("uses the", "Find recipes that use the oven")).toBe(
      false,
    );
  });
});

describe("60b review (Db9–Db11): a choice, a hedge after, and the set", () => {
  const K =
    "Find new recipes for Thanksgiving croquettes, I'm interested in ones that use a bechamel or roux gravy, potatoes, and a variety of different mix ins and methods. I'm also interested in using saltine crumbs for the coating. Grab three different recipes if you can find them";

  it.each<[string, string, boolean]>([
    /* Db9: one alternative of a choice is no must; the whole choice is. */
    ["Find soups with beans or lentils", "beans", false],
    ["Find soups with beans or lentils", "lentils", false],
    ["Find soups with beans or lentils", "beans or lentils", true],
    ["Find chili that uses either beef or turkey", "beef", false],
    ["Find chili that uses either beef or turkey", "beef or turkey", true],
    ["Find recipes that use pumpkin, cinnamon, or nutmeg", "pumpkin", false],
    ["Find recipes that use pumpkin, cinnamon, or nutmeg", "nutmeg", false],
    ["Find recipes that use pumpkin, cinnamon or nutmeg", "cinnamon", false],
    [K, "bechamel", false],
    [K, "roux gravy", false],
    [K, "bechamel or roux gravy", true],
    /* Db10: "with or without", "or not", a hedge after its item. */
    ["Find soups with kale, with or without sausage", "sausage", false],
    ["Find soups with kale, with or without sausage", "kale", true],
    ["Find brownies with or without nuts", "nuts", false],
    ["Find brownies with nuts or not", "nuts", false],
    ["Find salsas with cilantro, if you have any", "cilantro", false],
    ["Find salsas with tomatillos, cilantro, optional", "tomatillos", true],
    ["Find salsas with tomatillos, cilantro, optional", "cilantro", false],
    /* A side, and a relative clause that ends the list. */
    ["Find sandwiches with a side of soup", "soup", false],
    ["Find pastas with tomato sauce that are quick", "quick", false],
    ["Find pastas with tomato sauce that are quick", "tomato sauce", true],
    /* Db3: the item a wish matched is about the set. */
    [K, "mix-ins", false],
    [K, "mix-ins and methods", false],
    [K, "methods", false],
    /* Db11: a 57a ":" list is lines of their own. */
    ["Find soups that use:\n- white beans\n- kale", "kale", false],
  ])("“%s”: “%s” is bound: %s", (ask, wish, bound) => {
    expect(boundInAsk(wish, ask, asksForVariety)).toBe(bound);
    expect(
      askBoundMust(readWishes([wish], { by: "ask", kind: "nice" }), ask, {
        aboutTheSet: asksForVariety,
      })[0].kind,
    ).toBe(bound ? "must" : "nice");
  });
});
