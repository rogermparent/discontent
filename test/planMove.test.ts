import { describe, expect, it } from "vitest";
import type { GroupItem } from "recipe-website-common/controller/types";
import {
  carryTicks,
  planSlots,
  pushMeal,
  replaceDish,
  skipDish,
  swapMeals,
  tickRenames,
} from "recipe-website-common/util/planMove";
import { insteadOf } from "recipe-website-common/util/planInstead";
import { planLinkProblem } from "recipe-website-common/util/planDayItems";
import { tickKeys } from "recipe-website-common/util/planPage";
import {
  readBook,
  type SuggestRecipe,
} from "recipe-website-common/util/suggestPicker";

const at = (recipe: string, label: string, rest: Partial<GroupItem> = {}) =>
  ({ recipe, label, ...rest }) as GroupItem;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** A whole-day plan's row, as the planner writes it; day 1 is a Sunday. */
const row = (
  recipe: string,
  day: number,
  meal: string,
  rest: Partial<GroupItem> = {},
) =>
  at(
    recipe,
    `${DAYS[(day - 1) % 7]} · ${meal.charAt(0).toUpperCase()}${meal.slice(1)}`,
    { day, meal, portions: 2, ...rest },
  );

const said = (items: readonly GroupItem[]) =>
  items.map(({ recipe, label }) => `${label}: ${recipe}`);
/** A change's rows, or a failure that shows why. */
const made = <T extends { ok: boolean }>(change: T) => {
  if (!change.ok) throw new Error(JSON.stringify(change));
  return change as Extract<T, { ok: true }>;
};

describe("the day a row is eaten", () => {
  it("is its day, its weekday, or its day number", () => {
    expect(planSlots([row("a", 3, "lunch")])).toEqual([
      { day: 3, name: "Tuesday", meal: "lunch" },
    ]);
    expect(
      planSlots([at("a", "Wed · dinner"), at("b", "Mon"), at("c", "Extras")]),
    ).toEqual([
      { day: 1, name: "Wednesday", meal: "dinner" },
      { day: 6, name: "Monday", meal: "dinner" },
      undefined,
    ]);
    expect(planSlots([at("a", "Day 2"), at("b", "Starter")])).toEqual([
      { day: 2, name: "day 2", meal: "dinner" },
      undefined,
    ]);
  });

  it("counts weekdays from the plan's first day, where it has one", () => {
    /* 28 December 2026 is a Monday. */
    expect(
      planSlots([at("a", "Wed"), at("b", "Mon")], "2026-12-28").map(
        (slot) => slot?.day,
      ),
    ).toEqual([3, 1]);
  });
});

describe("tomorrow instead", () => {
  it("moves the later dinners along to the first free night", () => {
    const items = [
      at("tacos", "Mon · dinner"),
      at("soup", "Tuesday · dinner"),
      at("pasta", "Thu · dinner"),
    ];
    const change = made(pushMeal(items, 0));
    expect(said(change.items)).toEqual([
      "Tue · dinner: tacos",
      "Wednesday · dinner: soup",
      "Thu · dinner: pasta",
    ]);
    expect(change.moved.map(({ row, why }) => [row, why])).toEqual([
      [0, "asked"],
      [1, "along"],
    ]);
    /* The rows handed in are the Undo. */
    expect(said(items)[0]).toBe("Mon · dinner: tacos");
  });

  it("takes a dinner's sides with it, and leaves lunch", () => {
    const change = made(
      pushMeal(
        [
          row("salad", 1, "lunch"),
          row("roast", 1, "dinner"),
          row("carrots", 1, "dinner"),
        ],
        1,
      ),
    );
    expect(change.items.map(({ recipe, day }) => [recipe, day])).toEqual([
      ["salad", 1],
      ["roast", 2],
      ["carrots", 2],
    ]);
    expect(change.extraDay).toBe(2);
  });

  it("numbers days on", () => {
    const change = made(pushMeal([at("a", "Day 1"), at("b", "Day 2")], 0));
    expect(said(change.items)).toEqual(["Day 2: a", "Day 3: b"]);
    expect(change.extraDay).toBe(3);
  });

  it("won't run a week of labels into the next one", () => {
    const items = DAYS.map((day) => at(day.toLowerCase(), day));
    expect(pushMeal(items, 5)).toEqual({
      ok: false,
      why: "no-room",
      rows: [6],
    });
  });

  it("needs a day to move from", () => {
    expect(pushMeal([at("a", "Starter")], 0)).toEqual({
      ok: false,
      why: "no-day",
      rows: [0],
    });
  });
});

describe("two nights swapped", () => {
  it("changes those two and nothing else, and keeps the list by day", () => {
    const change = made(
      swapMeals([at("a", "Mon"), at("b", "Tue"), at("c", "Wed")], 0, 3),
    );
    expect(said(change.items)).toEqual(["Mon: c", "Tue: b", "Wed: a"]);
    expect(change.order).toEqual([2, 1, 0]);
  });

  it("leaves a row that says no day where it is", () => {
    const change = made(
      swapMeals([at("a", "Mon"), at("bread", "Extras"), at("b", "Tue")], 0, 2),
    );
    expect(said(change.items)).toEqual(["Mon: b", "Extras: bread", "Tue: a"]);
  });

  it("keeps a list that wasn't by day in its own order", () => {
    const change = made(
      swapMeals([at("b", "Tue"), at("a", "Mon")], 0, 1, "2026-12-28"),
    );
    expect(said(change.items)).toEqual(["Mon: b", "Tue: a"]);
  });
});

describe("leftovers of a dinner that moves", () => {
  it("move along with it where their meal is free", () => {
    const change = made(
      pushMeal(
        [
          row("chili", 1, "dinner", { cook: "c1", portions: 2 }),
          row("chili", 2, "lunch", { from: "c1", note: "Leftovers from Sun" }),
          row("tacos", 3, "dinner"),
        ],
        0,
      ),
    );
    /* Monday's lunch comes before Monday's dinner. */
    expect(said(change.items)).toEqual([
      "Mon · Dinner: chili",
      "Tue · Lunch: chili",
      "Tue · Dinner: tacos",
    ]);
    expect(change.items[1].note).toBe("Leftovers from Mon");
    expect(change.moved.at(-1)).toEqual({
      row: 1,
      from: 2,
      to: 3,
      why: "leftovers",
    });
    expect(planLinkProblem(change.items)).toBeUndefined();
  });

  it("swap with leftovers that can take their place", () => {
    const change = made(
      swapMeals(
        [
          row("chili", 1, "dinner", { cook: "c1" }),
          row("chili", 2, "lunch", { from: "c1" }),
          row("curry", 2, "dinner", { cook: "c2" }),
          row("curry", 3, "lunch", { from: "c2" }),
        ],
        0,
        2,
      ),
    );
    expect(said(change.items)).toEqual([
      "Sun · Dinner: curry",
      "Mon · Lunch: curry",
      "Mon · Dinner: chili",
      "Tue · Lunch: chili",
    ]);
  });

  it("stop the move, by name, when there is nowhere for them", () => {
    expect(
      pushMeal(
        [
          row("chili", 1, "dinner", { cook: "c1" }),
          row("chili", 2, "lunch", { from: "c1" }),
        ],
        0,
      ),
    ).toEqual({ ok: false, why: "before-cook", rows: [1] });
  });

  it("stop a swap that would eat them the night before", () => {
    const items = [
      row("chili", 1, "dinner", { cook: "c1" }),
      row("chili", 3, "dinner", { from: "c1" }),
    ];
    expect(swapMeals(items, 0, 3)).toEqual({
      ok: false,
      why: "before-cook",
      rows: [1],
    });
  });

  it("are named when they get old", () => {
    const items = [
      row("chili", 1, "dinner", { cook: "c1" }),
      row("chili", 5, "dinner", { from: "c1" }),
    ];
    expect(made(pushMeal(items, 1)).old).toEqual([1]);
    expect(made(pushMeal(items, 0)).old).toEqual([]);
  });
});

describe("any plan, any move", () => {
  it("keeps every row, and no leftovers before their cook", () => {
    let state = 7;
    const pick = (n: number) => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return (state >>> 8) % n;
    };
    let moved = 0;
    for (let plan = 0; plan < 400; plan++) {
      const items: GroupItem[] = [];
      const cooks: Array<{ id: string; recipe: string; day: number }> = [];
      for (let day = 1; day <= 6; day++) {
        for (const meal of ["lunch", "dinner"]) {
          if (pick(5) === 0) continue;
          const old = cooks.filter((cook) => cook.day < day);
          if (old.length > 0 && pick(2) === 0) {
            const { id, recipe } = old[pick(old.length)];
            items.push(row(recipe, day, meal, { from: id }));
            continue;
          }
          const id = `c${cooks.length}`;
          cooks.push({ id, recipe: `dish-${id}`, day });
          items.push(row(`dish-${id}`, day, meal, { cook: id }));
        }
      }
      if (items.length === 0) continue;
      const at = pick(items.length);
      const change = pick(2)
        ? pushMeal(items, at)
        : swapMeals(items, at, 1 + pick(6));
      if (!change.ok) {
        expect(change.why).toBe("before-cook");
        continue;
      }
      moved += 1;
      expect(planLinkProblem(change.items)).toBeUndefined();
      expect([...change.order].sort((a, b) => a - b)).toEqual(
        items.map((_, index) => index),
      );
      const slots = planSlots(change.items);
      /* Still one dish a meal, in order, each label on its day. */
      const places = slots.map((slot) => `${slot!.day} ${slot!.meal}`);
      expect(new Set(places).size).toBe(items.length);
      change.items.forEach(({ day, label }) =>
        expect(label).toMatch(DAYS[(day! - 1) % 7]),
      );
      expect(slots.map((slot) => slot!.day)).toEqual(
        slots.map((slot) => slot!.day).sort((a, b) => a - b),
      );
    }
    expect(moved).toBeGreaterThan(200);
  });
});

describe("skipping a dish", () => {
  const week = [
    row("chili", 1, "dinner", {
      cook: "c1",
      scale: "2",
      note: "Cook 6 portions",
    }),
    row("chili", 2, "lunch", { from: "c1", note: "Leftovers from Sun" }),
    row("tacos", 2, "dinner"),
    row("chili", 3, "lunch", { from: "c1", note: "Leftovers from Sun" }),
  ];

  it("takes its leftovers off too, and names them", () => {
    const change = skipDish(week, 0);
    expect(said(change.items)).toEqual(["Mon · Dinner: tacos"]);
    expect(change.leftovers).toEqual([1, 3]);
  });

  it("or cooks it at the first of them instead", () => {
    const change = skipDish(week, 0, { leftovers: "cook" });
    expect(change.items).toEqual([
      row("chili", 2, "lunch", { cook: "c1", scale: "2" }),
      week[2],
      row("chili", 3, "lunch", { from: "c1", note: "Leftovers from Mon" }),
    ]);
    expect(change.spare).toEqual({ row: 0, makes: 6, eaten: 4 });
  });

  it("says what a cook makes too much of when leftovers are skipped", () => {
    const change = skipDish(week, 1);
    expect(change.spare).toEqual({ row: 0, makes: 6, eaten: 4 });
    expect(change.items[0]).toEqual(week[0]);
  });

  it("names a dish that was to be made with it, which stands by itself", () => {
    const change = skipDish(
      [
        row("chili", 1, "dinner", { cook: "c1" }),
        row("chili-mac", 2, "dinner", { from: "c1" }),
      ],
      0,
    );
    expect(change.uses).toEqual([1]);
    expect(change.items).toEqual([row("chili-mac", 2, "dinner")]);
  });
});

describe("something else instead", () => {
  it("is scaled for the portions the plan gives, leftovers and all", () => {
    const change = replaceDish(
      [
        row("chili", 1, "dinner", {
          cook: "c1",
          scale: "1/2",
          variation: { picks: { beans: "black" } },
        }),
        row("chili", 2, "lunch", { from: "c1" }),
      ],
      0,
      "curry",
      { now: { servings: 2 } },
    );
    expect(change.items).toEqual([
      row("curry", 1, "dinner", { cook: "c1", scale: "2" }),
      row("curry", 2, "lunch", { from: "c1" }),
    ]);
    expect(change.replaced).toEqual([0, 1]);
  });

  it("feeds as many as the old dish did, where the plan says no portions", () => {
    const items = [at("chili", "Mon", { scale: "2", note: "Sam is over" })];
    expect(
      replaceDish(items, 0, "curry", {
        was: { servings: 4 },
        now: { servings: 4 },
      }).items,
    ).toEqual([at("curry", "Mon", { scale: "2", note: "Sam is over" })]);
    /* Nothing says how many: as written, never the old dish's 2×. */
    expect(replaceDish(items, 0, "curry").items[0].scale).toBeUndefined();
  });

  it("cooks a night that was leftovers", () => {
    const change = replaceDish(
      [
        row("chili", 1, "dinner", { cook: "c1" }),
        row("chili", 2, "dinner", { from: "c1", note: "Leftovers from Sun" }),
      ],
      1,
      "curry",
    );
    expect(change.items[1]).toEqual(row("curry", 2, "dinner"));
    expect(change.spare).toEqual({ row: 0, makes: 4, eaten: 2 });
  });
});

describe("ticks after a change", () => {
  it("stay on the batch that was made when two swap nights", () => {
    const items = [at("bread", "Mon"), at("soup", "Tue"), at("bread", "Wed")];
    const change = made(swapMeals(items, 0, 3));
    expect(tickKeys(items)).toEqual([
      "recipe:bread",
      "recipe:soup",
      "recipe:bread#1",
    ]);
    /* Monday's bread was made; it is Wednesday's now, second in the list. */
    expect(carryTicks(["recipe:bread", "group:x"], items, change)).toEqual([
      "recipe:bread#1",
      "group:x",
    ]);
  });

  it("go when the row cooks something else, though its key is the same", () => {
    const items = [row("chili", 1, "dinner", { cook: "c1" })];
    const change = replaceDish(items, 0, "curry");
    expect(tickKeys(change.items)).toEqual(["cook:c1"]);
    expect(carryTicks(["cook:c1"], items, change)).toEqual([]);
  });

  it("go with a skipped dish, and not to its leftovers", () => {
    const items = [
      row("chili", 1, "dinner", { cook: "c1" }),
      row("chili", 2, "lunch", { from: "c1" }),
    ];
    const change = skipDish(items, 0, { leftovers: "cook" });
    expect([...tickRenames(items, change).values()]).toEqual([
      undefined,
      undefined,
    ]);
  });
});

describe("what to cook instead", () => {
  const r = (
    slug: string,
    tags: string[],
    totalTime?: number,
  ): SuggestRecipe => ({
    slug,
    name: slug,
    tags,
    ...(totalTime ? { totalTime } : {}),
  });
  const BOOK = readBook([
    r("chicken-tacos", ["main", "chicken"], 40),
    r("beef-stew", ["main", "beef"], 45),
    r("salmon", ["main", "seafood"], 30),
    r("ragu", ["main", "beef"], 240),
    r("tofu-bowl", ["main", "tofu", "vegetarian"], 35),
    r("bean-chili", ["main", "beans", "vegetarian"], 50),
    r("rice", ["side"], 25),
    r("quinoa-pilaf", ["side"], 20),
    r("green-salad", ["side", "salad"], 15),
    r("cake", ["dessert"], 40),
    r("negroni", ["drink"], 5),
  ]);
  const slugs = (
    items: GroupItem[],
    options: Partial<Parameters<typeof insteadOf>[3]> = {},
  ) =>
    insteadOf(BOOK, items, 0, { seed: 1, count: 9, ...options })
      .map(({ slug }) => slug)
      .sort();

  it("is the same part of the meal, no more than about as long", () => {
    expect(slugs([at("chicken-tacos", "Mon")])).toEqual([
      "bean-chili",
      "beef-stew",
      "salmon",
      "tofu-bowl",
    ]);
    expect(slugs([at("rice", "Mon")])).toEqual(["quinoa-pilaf"]);
  });

  it("offers three, and never what is on the plan or was offered", () => {
    const items = [at("chicken-tacos", "Mon"), at("salmon", "Tue")];
    const first = insteadOf(BOOK, items, 0, { seed: 1 });
    expect(first).toHaveLength(3);
    expect(
      insteadOf(BOOK, items, 0, {
        seed: 1,
        leaveOut: new Set(first.map(({ slug }) => slug)),
      }),
    ).toEqual([]);
  });

  it("puts what was had lately last, and says so", () => {
    const recent = new Map([["beef-stew", 0.5]]);
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(
        insteadOf(BOOK, [at("chicken-tacos", "Mon")], 0, {
          seed,
          recent,
          count: 4,
        }).at(-1),
      ).toEqual({
        slug: "beef-stew",
        name: "beef-stew",
        minutes: 45,
        lately: true,
      });
    }
  });

  it("keeps a vegetarian plan vegetarian", () => {
    expect(slugs([at("tofu-bowl", "Mon"), at("rice", "Mon")])).toEqual([
      "bean-chili",
    ]);
    expect(slugs([at("tofu-bowl", "Mon"), at("salmon", "Tue")])).toContain(
      "beef-stew",
    );
  });

  it("offers no fish for a cook that feeds a later meal", () => {
    expect(
      slugs([
        row("chicken-tacos", 1, "dinner", { cook: "c1" }),
        row("chicken-tacos", 2, "lunch", { from: "c1" }),
      ]),
    ).not.toContain("salmon");
  });
});
