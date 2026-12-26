// @vitest-environment node
//
// "Your usual week" (`usualWeek.ts`): a weekday's line read, checked and
// matched to recipes; the planner's nights (`DaysInput.usual`); and what an
// ask says otherwise (`usualNights.ts`). Pure: synthetic recipes, no model.

import { describe, expect, it } from "vitest";
import {
  parseUsualWeek,
  readUsualNight,
  usualDishes,
  usualNightWords,
  usualReportLine,
} from "../websites/recipe-website/common/util/usualWeek";
import {
  readBook,
  type SuggestRecipe,
} from "../websites/recipe-website/common/util/suggestPicker";
import {
  planDays,
  type DaysInput,
  type DaysPlan,
  type PlanRole,
  type PlanUsualNight,
  type PoolDish,
} from "../websites/recipe-website/common/util/planDays";
import {
  readUsualAsk,
  usualNights,
  usualOnlyDishes,
  usualPool,
} from "../websites/recipe-website/editor/controller/agent/intents/usualNights";

describe("a weekday's line", () => {
  it("is a night out, leftovers, or a dish", () => {
    for (const line of [
      "eating out",
      "Eat out",
      "we're out",
      "takeout",
      "take-out night",
      "ordering in",
      "Date night",
      "no cooking",
    ]) {
      expect(readUsualNight(line), line).toEqual({ is: "out" });
    }
    for (const line of ["leftovers", "Left overs", "leftover night"]) {
      expect(readUsualNight(line), line).toEqual({ is: "leftovers" });
    }
    expect(readUsualNight("fish")).toEqual({
      is: "dish",
      all: [[{ words: "fish", kind: "seafood", without: false }]],
    });
    expect(readUsualNight("Taco Tuesday")).toEqual({
      is: "dish",
      all: [[{ words: "taco", without: false }]],
    });
    expect(readUsualNight("Meatless Monday")).toMatchObject({
      all: [[{ kind: "vegetarian" }]],
    });
  });

  it("takes a time, several things and a choice", () => {
    for (const line of [
      "30 minutes or less",
      "30 min",
      "under 30 minutes",
      "quick",
      "something quick",
      "half an hour",
    ]) {
      expect(readUsualNight(line), line).toEqual({
        is: "dish",
        all: [],
        minutes: 30,
      });
    }
    const both = readUsualNight("pasta or pizza, 45 minutes, no mushrooms")!;
    expect(both).toMatchObject({
      minutes: 45,
      all: [
        [{ kind: "pasta" }, { words: "pizza" }],
        [{ words: "mushrooms", without: true }],
      ],
    });
    expect(usualNightWords(both)).toBe(
      "pasta or pizza, no mushrooms, in 45 minutes or less",
    );
    expect(readUsualNight("quick fish")).toMatchObject({
      minutes: 30,
      all: [[{ kind: "seafood" }]],
    });
    expect(readUsualNight("sun-dried tomato pasta")).toMatchObject({
      all: [[{ words: "sun-dried tomato pasta" }]],
    });
    /* A dish's own "and" is not two things. */
    expect(readUsualNight("rice and beans")).toMatchObject({
      all: [[{ words: "rice and beans" }]],
    });
  });

  it("says nothing it can't read, and the check names the day", () => {
    for (const line of ["", "  ", "dinner", "something", "!!", "Tuesday"]) {
      expect(readUsualNight(line), line).toBeUndefined();
    }
    expect(
      parseUsualWeek({ tue: "  Tacos ", wed: "", sat: "eating out" }),
    ).toEqual({ tue: "Tacos", sat: "eating out" });
    expect(() => parseUsualWeek({ tue: "something" })).toThrow(/^Tuesday: /);
    expect(() => parseUsualWeek({ tue: "x".repeat(61) })).toThrow(/Tuesday/);
    expect(() => parseUsualWeek({ tuesday: "tacos" })).toThrow(/Unknown day/);
    expect(() => parseUsualWeek({ fri: 5 })).toThrow(/Friday/);
    expect(() => parseUsualWeek([])).toThrow();
  });
});

const TERMS = [
  { slug: "course", label: "Course" },
  { slug: "main", label: "Mains", parent: "course" },
  { slug: "dessert", label: "Desserts", parent: "course" },
  { slug: "seafood", label: "Fish & seafood" },
] as Parameters<typeof readBook>[1];

const RECIPES: SuggestRecipe[] = [
  {
    slug: "fish-tacos",
    name: "Fish Tacos",
    tags: ["main", "seafood"],
    totalTime: 25,
  },
  {
    slug: "beef-tacos",
    name: "Beef Tacos",
    tags: ["main", "beef"],
    totalTime: 60,
  },
  {
    slug: "stew",
    name: "Beef Stew",
    tags: ["main", "beef"],
    totalTime: 180,
    ingredients: ["2 tsp taco seasoning"],
  },
  { slug: "pizza", name: "Margherita Pizza", tags: ["pizza"], totalTime: 90 },
  { slug: "fast-bowl", name: "Rice Bowl", tags: ["main", "quick"] },
  { slug: "taco-cookies", name: "Taco Cookies", tags: ["dessert"] },
  {
    slug: "pancakes",
    name: "Fluffy Pancakes",
    tags: ["breakfast"],
    totalTime: 20,
  },
];

describe("the recipes a line fits", () => {
  const book = readBook(RECIPES, TERMS);
  const fits = (line: string) => {
    const night = readUsualNight(line);
    if (night?.is !== "dish") throw new Error(line);
    return usualDishes(book, night).sort();
  };

  it("matches tags and names, and a line only when nothing else does", () => {
    expect(fits("tacos")).toEqual(["beef-tacos", "fish-tacos"]);
    expect(fits("fish")).toEqual(["fish-tacos"]);
    expect(fits("pizza")).toEqual(["pizza"]);
    expect(fits("taco seasoning")).toEqual(["stew"]);
    expect(fits("sushi")).toEqual([]);
  });

  it("holds a time, both halves of a comma, and a leaving-out", () => {
    /* No times but tagged quick; never a breakfast for a bare time. */
    expect(fits("30 minutes or less")).toEqual(["fast-bowl", "fish-tacos"]);
    expect(fits("tacos, 30 minutes")).toEqual(["fish-tacos"]);
    expect(fits("tacos, no beef")).toEqual(["fish-tacos"]);
    expect(fits("pizza or fish")).toEqual(["fish-tacos", "pizza"]);
  });

  it("takes a dish of another course when no dinner says it", () => {
    expect(fits("pancakes")).toEqual(["pancakes"]);
  });
});

function dish(
  slug: string,
  roles: PlanRole[],
  extra: Partial<PoolDish> = {},
): PoolDish {
  return {
    slug,
    name: slug.replace(/-/g, " "),
    roles,
    per: { kcal: 650, protein: 40 },
    counted: true,
    coverage: 1,
    servings: 4,
    ...extra,
  };
}

const NAMES = [
  "ziti",
  "pernil",
  "gyudon",
  "schnitzel",
  "goulash",
  "bulgogi",
  "moussaka",
  "katsu",
  "biryani",
  "cassoulet",
];
const POOL: PoolDish[] = [
  ...NAMES.map((name) => dish(name, ["dinner", "lunch"])),
  dish("tacos", ["dinner", "lunch"]),
  dish("salmon", ["dinner", "lunch"], { fresh: true, kinds: ["seafood"] }),
  dish("pizza", []),
];

/* Monday to Sunday, dinners for 2. */
const WEEK: DaysInput = {
  days: 7,
  start: "2026-12-07",
  slots: ["dinner"],
  people: 2,
  targets: [],
  fixed: [],
  components: [],
  leftovers: true,
  leftoverDays: 4,
  noRepeatDays: 7,
  seed: 7,
};
const night = (
  day: number,
  text: string,
  slugs?: string[],
): PlanUsualNight => ({
  day,
  meal: "dinner",
  text,
  is:
    text === "eating out" ? "out" : text === "leftovers" ? "leftovers" : "dish",
  ...(slugs ? { slugs } : {}),
});
const USUAL = [
  night(2, "tacos", ["tacos"]),
  night(4, "leftovers"),
  night(5, "pizza", ["pizza"]),
  night(6, "eating out"),
];
const dinner = (plan: DaysPlan, day: number) =>
  plan.days[day - 1].meals.find((meal) => meal.meal === "dinner")?.dishes[0];
const how = (plan: DaysPlan) =>
  Object.fromEntries(
    (plan.usual ?? []).map((each) => [each.weekday, each.how]),
  );

describe("a plan on your usual week", () => {
  it("keeps every night, on any seed, and still has seven days", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const plan = planDays({ ...WEEK, seed, usual: USUAL }, POOL);
      expect(plan.days).toHaveLength(7);
      expect(dinner(plan, 2)?.slug).toBe("tacos");
      expect(dinner(plan, 4)?.from).toBeDefined();
      expect(dinner(plan, 4)?.cook).toBeUndefined();
      expect(dinner(plan, 5)?.slug).toBe("pizza");
      expect(dinner(plan, 6)).toBeUndefined();
      expect(plan.days[5].out).toEqual(["dinner"]);
      expect(how(plan)).toEqual({
        Tue: "met",
        Thu: "met",
        Fri: "met",
        Sat: "out",
      });
      /* The pizza is Friday's alone: no other night may take it. */
      for (const day of [1, 3, 7]) {
        expect(dinner(plan, day)?.slug).not.toBe("pizza");
      }
    }
  });

  it("plans exactly as before with no usual week", () => {
    expect(planDays({ ...WEEK, usual: [] }, POOL)).toEqual(
      planDays(WEEK, POOL),
    );
  });

  it("eats leftovers on their night with leftovers off everywhere else", () => {
    const plan = planDays(
      { ...WEEK, leftovers: false, usual: [night(4, "leftovers")] },
      POOL,
    );
    expect(
      plan.days.filter((day) => day.meals[0].dishes[0].from !== undefined),
    ).toHaveLength(1);
    expect(dinner(plan, 4)?.from).toBeDefined();
  });

  it("says a night it couldn't meet, and plans it all the same", () => {
    const plan = planDays(
      {
        ...WEEK,
        usual: [
          night(1, "leftovers"),
          night(3, "sushi", []),
          night(5, "tacos", ["tacos"]),
        ],
        exclude: ["tacos"],
      },
      POOL,
    );
    expect(plan.days.every((day) => day.meals[0].dishes.length > 0)).toBe(true);
    expect(how(plan)).toEqual({ Mon: "short", Wed: "short", Fri: "short" });
    const [mon, wed, fri] = plan.usual!.map(usualReportLine);
    expect(mon).toMatch(/^Mon, leftovers: not this time\. No dinner before it/);
    expect(wed).toMatch(/None of your dinners fits it\. It's \w+ instead\.$/);
    expect(fri).toMatch(/None of the recipes that fit it could be used\./);
  });

  it("gives way to a dish the ask placed, and finds a dish with no day a free night", () => {
    const placed = planDays(
      {
        ...WEEK,
        usual: USUAL,
        fixed: [
          { slug: "goulash", day: 2 },
          { slug: "moussaka", day: 6 },
        ],
      },
      POOL,
    );
    expect(dinner(placed, 2)?.slug).toBe("goulash");
    expect(dinner(placed, 6)?.slug).toBe("moussaka");
    expect(how(placed)).toMatchObject({ Tue: "asked", Sat: "asked" });
    expect(usualReportLine(placed.usual![0])).toBe(
      "Tue, tacos: set aside for goulash.",
    );
    const free = planDays(
      {
        ...WEEK,
        usual: [night(1, "tacos", ["tacos"]), night(2, "eating out")],
        fixed: [{ slug: "goulash" }],
      },
      POOL,
    );
    expect(dinner(free, 1)?.slug).toBe("tacos");
    expect(dinner(free, 3)?.slug).toBe("goulash");
    /* A dish named with no day goes to the night it is usual on. */
    const taco = planDays(
      {
        ...WEEK,
        usual: [night(5, "tacos", ["tacos"])],
        fixed: [{ slug: "tacos" }],
      },
      POOL,
    );
    expect(dinner(taco, 1)?.slug).toBe("tacos");
  });

  it("holds a day with a meal out only to a target's ceiling", () => {
    const plan = planDays(
      {
        ...WEEK,
        days: 2,
        slots: ["lunch", "dinner"],
        targets: [
          {
            id: "t",
            text: "about 1,300",
            nutrient: "kcal",
            min: 1235,
            max: 1365,
            per: "day",
          },
        ],
        usual: [night(2, "eating out")],
      },
      POOL,
    );
    expect(plan.days[0].meets).toEqual({ t: true });
    /* Its lunch alone is short of the day, and nothing says it misses. */
    expect(plan.days[1].meets).toEqual({});
    expect(plan.shortfalls).toEqual([]);
  });

  it("holds the nights over a cook budget, and says it went over", () => {
    const plan = planDays(
      {
        ...WEEK,
        cookBudget: 1,
        usual: [
          night(2, "tacos", ["tacos"]),
          night(4, "gyudon", ["gyudon"]),
          night(6, "pizza", ["pizza"]),
        ],
      },
      POOL,
    );
    expect([2, 4, 6].map((day) => dinner(plan, day)?.slug)).toEqual([
      "tacos",
      "gyudon",
      "pizza",
    ]);
    expect(plan.shortfalls.join(" ")).toMatch(/over the 1 asked for/);
  });

  it("keeps a follow-up's kept meals, and says what they were", () => {
    const first = planDays({ ...WEEK, usual: USUAL }, POOL);
    const again = planDays(
      {
        ...WEEK,
        usual: USUAL,
        pinned: [{ day: 2, meal: "dinner", main: { cook: "ziti" } }],
      },
      POOL,
    );
    expect(dinner(first, 2)?.slug).toBe("tacos");
    expect(dinner(again, 2)?.slug).toBe("ziti");
    expect(again.usual![0]).toMatchObject({
      how: "short",
      why: "This dinner is kept from the plan before.",
    });
  });
});

describe("what an ask says of the week", () => {
  const SAVED = { tue: "tacos", fri: "fish", sat: "eating out" };
  const on = (ask: string, days = 7) =>
    usualNights({ days, start: "2026-12-07" }, SAVED, readUsualAsk(ask)).map(
      (each) => `${each.day} ${each.text}`,
    );

  it("follows it when the ask says nothing of it", () => {
    for (const ask of [
      "Plan my week",
      "Plan 7 dinners starting Monday, for 2",
      "plan Monday to Sunday with fish twice",
      "my usual week, please",
      "Plan my week, and don't forget my usual week",
      "Plan my week and do not skip my usual nights",
      "Plan my week, not more expensive than usual",
      "Plan my week, but not as heavy as my usual",
      "Plan my week without the usual heavy sauces",
      "Plan dinner for Tuesday",
      "Plan 3 dinners for 2 for Tuesday, Friday and Saturday",
      "Plan my week, I skip lunch on Friday",
      "plan my week with sun-dried tomatoes and under 20 g sat fat on every day",
    ]) {
      expect(on(ask), ask).toEqual(["2 tacos", "5 fish", "6 eating out"]);
    }
    expect(on("Plan my week", 3)).toEqual(["2 tacos"]);
  });

  it("leaves it out when told to", () => {
    for (const ask of [
      "Plan my week, ignore my usual week",
      "plan my week without my usual nights",
      "Plan my week. Not my usual this time.",
      "Plan my week, don't follow my usual week",
      "Plan my week, forget about the usual nights",
      "Plan my week, something new instead of our usual",
    ]) {
      expect(on(ask), ask).toEqual([]);
    }
  });

  it("sets a weekday aside when the ask speaks of it, and reads a night out", () => {
    expect(on("Plan my week, burgers on Tuesday")).toEqual([
      "5 fish",
      "6 eating out",
    ]);
    expect(on("Plan my week, we're home on Saturday")).toEqual([
      "2 tacos",
      "5 fish",
    ]);
    expect(on("plan my week; eating out Tuesday and Thursday")).toEqual([
      "2 eating out",
      "4 eating out",
      "5 fish",
      "6 eating out",
    ]);
    expect(on("plan my week, leftovers on Friday")).toEqual([
      "2 tacos",
      "5 leftovers",
      "6 eating out",
    ]);
    /* Not the whole week for one day's words. */
    expect(on("plan my week, not my usual tacos on Tuesday")).toEqual([
      "5 fish",
      "6 eating out",
    ]);
  });
});

describe("a usual night's recipes in the pool", () => {
  it("keeps an untagged one to its night, and judges a night's own under a diet", async () => {
    const pool = [dish("pizza", ["dinner", "lunch"]), dish("ziti", ["dinner"])];
    const own = usualOnlyDishes(
      pool,
      ["pizza", "ziti"],
      (slug) => slug === "ziti",
    );
    expect(own.map((each) => each.roles)).toEqual([[], ["dinner"]]);
    const asked: string[][] = [];
    const nights = [
      night(2, "pizza", ["pizza", "gone"]),
      night(3, "pizza", ["pizza"]),
      night(4, "ziti", ["ziti"]),
    ];
    const out = await usualPool(nights, own, [own[1]], async (dishes) => {
      asked.push(dishes.map((each) => each.slug));
      return dishes;
    });
    /* Each night's words once, only what the diet's own draw left unread. */
    expect(asked).toEqual([["pizza"]]);
    expect(out.map((each) => [each.slug, each.roles])).toEqual([
      ["ziti", ["dinner"]],
      ["pizza", []],
    ]);
  });
});
