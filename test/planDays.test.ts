// @vitest-environment node
//
// 58e1 (D8–D10): the whole-day planner (`planDays`), its pool
// (`planPoolDish`, `lineUsesDish`, `planRoles`), the group items' links
// (`planLinkProblem`, `withoutDanglingFrom`) and the plan page by day
// (`planDaysView`). Pure: synthetic pools, no content, no model.

import {
  PAGE_SERVING_KCAL_MIN,
  servingSizeIsOne,
} from "recipe-website-common/util/servings";
import { describe, expect, it } from "vitest";
import {
  BATCH_DAYS_MAX,
  BIG_COOK_MEALS_MAX,
  COOK_SCALE_MAX,
  LIGHT_MAIN_KCAL,
  DINNER_MEALS_MAX,
  MEALS_PER_COOK_DEFAULT,
  MEALS_PER_COOK_MAX,
  MEALS_PER_COOK_MIN,
  PLAN_RESTARTS,
  PLAN_RESTARTS_MIN,
  dishWords,
  mainCookCap,
  mealsPerCookOf,
  planDays,
  sameDish,
  scaleCap,
  slotRoles,
  dayDate,
  type DaysInput,
  type PlanRole,
  type PoolDish,
} from "../websites/recipe-website/common/util/planDays";
import {
  UNDER_WEIGHED_SHARE,
  isStarch,
  lineUsesDish,
  planPoolDish,
  planRoles,
} from "../websites/recipe-website/common/util/planPool";
import { gramsTableOf } from "../websites/recipe-website/common/util/gramsBank";
import { nutritionTableOfBank } from "../websites/recipe-website/common/util/nutritionBank";
import {
  isLeftoverRow,
  planLinkProblem,
  withoutDanglingFrom,
} from "../websites/recipe-website/common/util/planDayItems";
import { planDaysView } from "../websites/recipe-website/common/util/planDayView";
import {
  draftItems,
  tickKeys,
} from "../websites/recipe-website/common/util/planPage";
import type { GroupItem } from "../websites/recipe-website/common/controller/types";

function dish(
  slug: string,
  roles: PlanRole[],
  kcal: number,
  protein: number,
  extra: Partial<PoolDish> = {},
): PoolDish {
  return {
    slug,
    name: slug.replace(/-/g, " "),
    roles,
    per: { kcal, protein },
    counted: true,
    coverage: 1,
    servings: 4,
    ...extra,
  };
}

/** Enough of each, near a 2,000 kcal / 120 g protein day: targets can be met. */
function widePool(): PoolDish[] {
  const out: PoolDish[] = [];
  for (let i = 0; i < 10; i++) {
    out.push(dish(`breakfast-${i}`, ["breakfast"], 380 + i * 10, 25 + i));
    out.push(dish(`lunch-${i}`, ["lunch"], 520 + i * 12, 32 + i));
    out.push(dish(`main-${i}`, ["dinner", "lunch"], 640 + i * 15, 42 + i));
    out.push(dish(`side-${i}`, ["side"], 150 + i * 10, 4 + i));
    out.push(dish(`snack-${i}`, ["snack"], 220 + i * 8, 10 + i));
  }
  return out;
}

const WEEK: DaysInput = {
  days: 7,
  start: "2026-12-07",
  slots: ["breakfast", "lunch", "dinner", "snack"],
  people: 1,
  targets: [],
  fixed: [],
  components: [],
  leftovers: false,
  leftoverDays: 4,
  noRepeatDays: 7,
  seed: 7,
};

const meals = (plan: ReturnType<typeof planDays>) =>
  new Set(plan.days.flatMap((day) => day.meals.map((meal) => meal.meal)));

describe("planDays (58e1)", () => {
  it("dates each day from the start, a Monday", () => {
    expect(dayDate("2026-12-07", 1)).toEqual({
      date: "2026-12-07",
      weekday: "Mon",
    });
    expect(dayDate("2026-12-07", 7)).toEqual({
      date: "2026-12-13",
      weekday: "Sun",
    });
    expect(slotRoles("brunch")).toEqual(["breakfast", "lunch"]);
    expect(slotRoles("pre-workout")).toEqual(["snack"]);
  });

  it("plans only the slots asked: I skip breakfast, and no snacks", () => {
    const plan = planDays({ ...WEEK, slots: ["lunch", "dinner"] }, widePool());
    expect(plan.days).toHaveLength(7);
    expect(meals(plan)).toEqual(new Set(["lunch", "dinner"]));
    for (const day of plan.days) {
      expect(day.meals.map((meal) => meal.meal)).toEqual(["lunch", "dinner"]);
      expect(day.meals.every((meal) => meal.dishes.length > 0)).toBe(true);
    }
  });

  it("gives Saturday and Sunday their own slots (brunch on weekends)", () => {
    const plan = planDays(
      {
        ...WEEK,
        slots: ["breakfast", "lunch", "dinner"],
        weekendSlots: ["brunch", "dinner"],
      },
      widePool(),
    );
    const sat = plan.days.find((day) => day.weekday === "Sat")!;
    expect(sat.meals.map((meal) => meal.meal)).toEqual(["brunch", "dinner"]);
    const mon = plan.days.find((day) => day.weekday === "Mon")!;
    expect(mon.meals.map((meal) => meal.meal)).toEqual([
      "breakfast",
      "lunch",
      "dinner",
    ]);
  });

  it("cooks for two: every meal eats 2 portions, a cook makes what it feeds", () => {
    const plan = planDays(
      {
        ...WEEK,
        days: 5,
        slots: ["lunch", "dinner"],
        people: 2,
        leftovers: true,
      },
      widePool(),
    );
    const dishes = plan.days.flatMap((day) =>
      day.meals.flatMap((meal) => meal.dishes),
    );
    expect(dishes.every((each) => each.portions === 2)).toBe(true);
    for (const cook of plan.cooks) {
      const eaters = dishes.filter(
        (each) => each.cook === cook.id || each.from === cook.id,
      );
      expect(cook.portions).toBe(2 * eaters.length);
    }
    /* Day 1's lunch comes before any dinner: cooked. 59c (Dc1): the rest
     * eat an earlier lunch's or dinner's cook where that scores better —
     * no more cooks than "each lunch the dinner before" (six), each inside
     * the window. */
    const lunches = plan.days.map(
      (day) => day.meals.find((meal) => meal.meal === "lunch")!.dishes[0],
    );
    expect(lunches[0].cook).toBeDefined();
    const mains = dishes.filter((each) => each.part !== "side");
    expect(mains.filter((each) => each.cook).length).toBeLessThanOrEqual(6);
    plan.days.forEach((day) => {
      for (const meal of day.meals) {
        const main = meal.dishes[0];
        if (!main.from) continue;
        const cook = plan.cooks.find((each) => each.id === main.from)!;
        expect(cook.day).toBeLessThan(day.day);
        expect(day.day - cook.day).toBeLessThanOrEqual(WEEK.leftoverDays);
      }
    });
  });

  it("keeps leftovers in the window, and not past it", () => {
    const pool = widePool();
    const within = planDays(
      { ...WEEK, slots: ["lunch", "dinner"], leftovers: true, leftoverDays: 1 },
      pool,
    );
    const byId = new Map(within.cooks.map((cook) => [cook.id, cook]));
    /* Leftovers there are: each lunch after the first eats a dinner. */
    expect(
      within.days.flatMap((day) =>
        day.meals.flatMap((meal) => meal.dishes.filter((each) => each.from)),
      ).length,
    ).toBeGreaterThan(0);
    for (const day of within.days) {
      for (const meal of day.meals) {
        for (const each of meal.dishes) {
          if (!each.from) continue;
          const cook = byId.get(each.from)!;
          expect(day.day - cook.day).toBeGreaterThanOrEqual(0);
          expect(day.day - cook.day).toBeLessThanOrEqual(1);
        }
      }
    }
    /* A window of 0: nothing is eaten another day. */
    const none = planDays(
      { ...WEEK, slots: ["lunch", "dinner"], leftovers: true, leftoverDays: 0 },
      pool,
    );
    expect(
      none.days.every((day) =>
        day.meals.every((meal) => meal.dishes.every((each) => !each.from)),
      ),
    ).toBe(true);
  });

  it("uses a component three ways: cooked on its day, then in the dishes that use it", () => {
    const pool = [
      ...widePool(),
      dish("chili", ["dinner", "lunch"], 600, 40),
      dish("chili-mac", ["dinner", "lunch"], 650, 30, { uses: ["chili"] }),
      dish("chili-dogs", ["dinner", "lunch"], 600, 25, { uses: ["chili"] }),
    ];
    const plan = planDays(
      {
        ...WEEK,
        start: "2026-12-06",
        components: [{ slug: "chili", day: 1, dishes: 3 }],
      },
      pool,
    );
    const chili = plan.cooks.find((cook) => cook.slug === "chili")!;
    expect(chili).toMatchObject({ day: 1, meal: "dinner", component: true });
    const dinners = plan.days.map(
      (day) => day.meals.find((meal) => meal.meal === "dinner")!.dishes[0],
    );
    expect(dinners[0]).toMatchObject({ slug: "chili", cook: chili.id });
    const users = dinners.filter((each) => each.from === chili.id);
    expect(users.map((each) => each.slug).sort()).toEqual([
      "chili-dogs",
      "chili-mac",
    ]);
    /* Each user is cooked itself and eats a portion of the chili. */
    expect(users.every((each) => each.cook !== undefined)).toBe(true);
    expect(chili.portions).toBe(3);
    /* Never on its own: a chili dog without the chili. */
    const all = plan.days.flatMap((day) =>
      day.meals.flatMap((meal) => meal.dishes),
    );
    expect(
      all.filter((each) => each.slug === "chili-mac" && !each.from),
    ).toEqual([]);
    expect(plan.shortfalls).toEqual(
      expect.not.arrayContaining([expect.stringMatching(/use chili/)]),
    );
  });

  it("says when too few dishes use the component, and eats it again as a main", () => {
    const pool = [...widePool(), dish("chili", ["dinner", "lunch"], 600, 40)];
    const plan = planDays(
      {
        ...WEEK,
        start: "2026-12-06",
        components: [{ slug: "chili", day: 1, dishes: 3 }],
      },
      pool,
    );
    const chili = plan.cooks.find((cook) => cook.slug === "chili")!;
    const again = plan.days.flatMap((day) =>
      day.meals.flatMap((meal) =>
        meal.dishes.filter((each) => each.from === chili.id),
      ),
    );
    expect(again).toHaveLength(2);
    expect(again.every((each) => each.slug === "chili")).toBe(true);
    expect(plan.shortfalls).toContain(
      "None of your recipes use chili, so it comes back as a main with a different side.",
    );
  });

  it("meets daily targets on a pool that allows it", () => {
    const plan = planDays(
      {
        ...WEEK,
        targets: [
          {
            id: "w1",
            text: "about 2,000 calories a day",
            nutrient: "kcal",
            min: 1900,
            max: 2100,
            per: "day",
          },
          {
            id: "w2",
            text: "at least 120 g protein",
            nutrient: "protein",
            min: 120,
            per: "day",
          },
        ],
      },
      widePool(),
    );
    for (const day of plan.days) {
      expect(day.meets, day.weekday).toEqual({ w1: true, w2: true });
      expect(day.totals.kcal).toBeGreaterThanOrEqual(1900);
      expect(day.totals.kcal).toBeLessThanOrEqual(2100);
    }
    expect(
      plan.shortfalls.filter((line) => /floor|ceiling/.test(line)),
    ).toEqual([]);
  });

  it("says a shortfall on a thin pool, never hides it", () => {
    const thin = [
      dish("toast", ["breakfast"], 200, 6),
      dish("soup", ["lunch"], 250, 8),
      dish("pasta", ["dinner", "lunch"], 500, 15),
      dish("apple", ["snack"], 90, 0),
    ];
    const plan = planDays(
      {
        ...WEEK,
        days: 3,
        targets: [
          {
            id: "w2",
            text: "at least 120 g protein",
            nutrient: "protein",
            min: 120,
            per: "day",
          },
        ],
      },
      thin,
    );
    expect(plan.days.every((day) => day.meets.w2 === false)).toBe(true);
    for (const day of plan.days) {
      expect(
        plan.shortfalls.some(
          (line) =>
            line.startsWith(`${day.weekday}: `) &&
            /under the 120 g protein floor/.test(line),
        ),
        day.weekday,
      ).toBe(true);
    }
    /* One of each: they repeat, and it says so. */
    expect(
      plan.shortfalls.some((line) => /^Only 1 breakfast recipe/.test(line)),
    ).toBe(true);
  });

  it("plans the same days for the same seed", () => {
    const input = {
      ...WEEK,
      targets: [
        {
          id: "w1",
          text: "about 2,000 calories",
          nutrient: "kcal" as const,
          min: 1900,
          max: 2100,
          per: "day" as const,
        },
      ],
    };
    const a = planDays(input, widePool());
    const b = planDays(input, [...widePool()].reverse());
    expect(b).toEqual(a);
    const c = planDays({ ...input, seed: 8 }, widePool());
    expect(JSON.stringify(c.days)).not.toBe(JSON.stringify(a.days));
  });

  it("measures a leftover's window from its cook's day, not the meal it follows (a cook budget)", () => {
    const plan = planDays(
      {
        ...WEEK,
        days: 6,
        slots: ["lunch", "dinner"],
        leftovers: true,
        leftoverDays: 2,
        cookBudget: 3,
      },
      widePool(),
    );
    const byId = new Map(plan.cooks.map((cook) => [cook.id, cook]));
    let eaten = 0;
    for (const day of plan.days) {
      for (const meal of day.meals) {
        for (const each of meal.dishes) {
          if (!each.from || each.cook) continue;
          eaten++;
          expect(
            day.day - byId.get(each.from)!.day,
            day.weekday,
          ).toBeLessThanOrEqual(2);
        }
      }
    }
    expect(eaten).toBeGreaterThan(0);
  });

  it("counts the component in leftovers of a dish that uses it (De2)", () => {
    const pool = [
      ...widePool(),
      dish("chili", ["dinner", "lunch"], 600, 40),
      dish("chili-mac", ["dinner", "lunch"], 650, 30, { uses: ["chili"] }),
    ];
    const plan = planDays(
      {
        ...WEEK,
        days: 3,
        start: "2026-12-06",
        slots: ["lunch", "dinner"],
        leftovers: true,
        components: [{ slug: "chili", day: 1, dishes: 2 }],
      },
      pool,
    );
    const chili = plan.cooks.find((cook) => cook.slug === "chili")!;
    const mac = plan.cooks.find((cook) => cook.slug === "chili-mac")!;
    expect(mac.day).toBe(2);
    /* Tuesday's lunch is Monday's chili mac, and carries the chili. */
    const tuesdayLunch = plan.days[2].meals.find((m) => m.meal === "lunch")!;
    expect(tuesdayLunch.dishes[0]).toMatchObject({
      slug: "chili-mac",
      from: mac.id,
    });
    expect(tuesdayLunch.dishes[0].cook).toBeUndefined();
    const tuesday = plan.days[2];
    const dinner = tuesday.meals.find((m) => m.meal === "dinner")!.dishes;
    const dinnerKcal = dinner.reduce(
      (sum, each) =>
        sum + (pool.find((d) => d.slug === each.slug)!.per.kcal ?? 0),
      0,
    );
    expect(tuesday.totals.kcal).toBe(
      Math.round((650 + 600 + dinnerKcal) / 10) * 10,
    );
    /* The chili feeds Sunday, Monday's lunch, the mac and the mac's leftovers. */
    expect(chili.portions).toBe(4);
    expect(mac.portions).toBe(2);
  });

  it("makes a dinner the next day's lunch, and a batch breakfast cover the next days (De13, De14)", () => {
    const pool = [
      ...widePool(),
      dish("muffins", ["breakfast"], 420, 30, { servings: 12, batch: true }),
    ];
    const plan = planDays(
      { ...WEEK, slots: ["breakfast", "lunch", "dinner"], leftovers: true },
      pool,
    );
    const cookedMains = (meal: string, from: typeof plan) =>
      from.days.flatMap((day) =>
        day.meals
          .filter((each) => each.meal === meal)
          .flatMap((each) =>
            each.dishes.filter((d) => d.cook && d.part !== "side"),
          ),
      ).length;
    /* 59c (Dc1): a lunch or dinner eats any earlier one's leftovers, the
     * planner choosing by score — 14 lunches and dinners, each cook
     * feeding two, or three (`BIG_COOK_MEALS_MAX`: a recipe of 4 servings
     * feeds three meals for one): at most eight cooks, at least five. */
    const mainCooks = cookedMains("lunch", plan) + cookedMains("dinner", plan);
    expect(mainCooks).toBeLessThanOrEqual(8);
    expect(mainCooks).toBeGreaterThanOrEqual(5);
    for (const cook of plan.cooks.filter((each) => each.meal !== "breakfast")) {
      expect(cook.meals, cook.slug).toBeLessThanOrEqual(BIG_COOK_MEALS_MAX);
    }
    /* A batch breakfast covers more than its own morning. */
    expect(cookedMains("breakfast", plan)).toBeLessThan(7);
    const batch = plan.cooks.filter((cook) => cook.batch);
    for (const cook of batch) {
      expect(cook.meal).toBe("breakfast");
      expect(cook.meals).toBeLessThanOrEqual(BATCH_DAYS_MAX);
    }
    /* No breakfast that isn't a batch cook is eaten twice. */
    for (const cook of plan.cooks.filter((each) => each.meal === "breakfast")) {
      if (!cook.batch) expect(cook.meals).toBe(1);
    }
    /* Said "no leftovers": a cook a meal. */
    const fresh = planDays(
      { ...WEEK, slots: ["breakfast", "lunch", "dinner"], leftovers: false },
      pool,
    );
    for (const meal of ["breakfast", "lunch", "dinner"]) {
      expect(cookedMains(meal, fresh), meal).toBe(7);
    }
  });

  it("still meets the targets with leftovers on (De15)", () => {
    const plan = planDays(
      {
        ...WEEK,
        slots: ["lunch", "dinner", "snack"],
        leftovers: true,
        targets: [
          {
            id: "w1",
            text: "about 2,000 calories a day",
            nutrient: "kcal",
            min: 1900,
            max: 2100,
            per: "day",
          },
          {
            id: "w2",
            text: "at least 120 g protein",
            nutrient: "protein",
            min: 120,
            per: "day",
          },
        ],
      },
      widePool(),
    );
    for (const day of plan.days) {
      expect(day.meets, day.weekday).toEqual({ w1: true, w2: true });
    }
    /* Lunches are leftovers where the targets allow. */
    const leftovers = plan.days.flatMap((day) =>
      day.meals.flatMap((meal) =>
        meal.dishes.filter((each) => each.from && !each.cook),
      ),
    );
    expect(leftovers.length).toBeGreaterThanOrEqual(4);
  });

  it("knows the same dish by its name, and never serves it twice in a day (De16, De17)", () => {
    expect([...dishWords("Gyudon (Japanese Beef Rice Bowl)")]).toEqual([
      "gyudon",
    ]);
    expect(sameDish("Gyudon", "Gyudon (Japanese Beef Rice Bowl)")).toBe(true);
    expect(sameDish("The Best Easy Beef Tacos", "Beef Tacos")).toBe(true);
    expect(sameDish("Chicken Tacos", "Fish Tacos")).toBe(false);
    const pool = [
      dish("gyudon", ["dinner", "lunch"], 700, 40, { name: "Gyudon" }),
      dish("gyudon-bowl", ["dinner", "lunch"], 700, 40, {
        name: "Gyudon (Japanese Beef Rice Bowl)",
      }),
      dish("pasta", ["dinner", "lunch"], 650, 25),
      dish("tacos", ["dinner", "lunch"], 680, 30),
      dish("salad", ["lunch"], 400, 15),
    ];
    const plan = planDays(
      { ...WEEK, days: 2, slots: ["lunch", "dinner"], leftovers: false },
      pool,
    );
    for (const day of plan.days) {
      const names = day.meals.flatMap((meal) =>
        meal.dishes.map((each) => each.name),
      );
      const gyudon = names.filter((name) => /gyudon/i.test(name));
      expect(gyudon.length, day.weekday).toBeLessThanOrEqual(1);
    }
  });

  it("turns a second cook of the same dish in the window into leftovers of the first (De16)", () => {
    /* Two dinners to choose from for five days: some come back. */
    const pool = [
      dish("stew", ["dinner"], 700, 40, { servings: 8 }),
      dish("roast", ["dinner"], 720, 45, { servings: 8 }),
    ];
    /* For three (8 servings, under three meals' worth): each cook feeds
     * two (59c, Dc1: a dinner now eats an earlier dinner); five dinners of
     * two dishes need a third cook, which comes back — said, as a thin
     * pool. */
    const plan = planDays(
      {
        ...WEEK,
        days: 5,
        slots: ["dinner"],
        people: 3,
        leftovers: true,
        leftoverDays: 4,
      },
      pool,
    );
    const again = plan.days.flatMap((day) =>
      day.meals.flatMap((meal) => meal.dishes.filter((each) => each.from)),
    );
    expect(again.length).toBe(2);
    expect(plan.cooks).toHaveLength(3);
    expect(plan.shortfalls).toEqual([
      expect.stringMatching(/^Only 2 dinner recipes to choose from/),
    ]);
    /* For one, 8 servings feed three dinners (59c, `BIG_COOK_MEALS_MAX`):
     * two cooks, no repeat. */
    const one = planDays(
      { ...WEEK, days: 5, slots: ["dinner"], leftovers: true, leftoverDays: 4 },
      pool,
    );
    expect(one.cooks).toHaveLength(2);
    expect(one.cooks.map((cook) => cook.meals).sort()).toEqual([2, 3]);
    expect(one.shortfalls).toEqual([]);
  });

  it("places a named dish on its day and meal", () => {
    const plan = planDays(
      { ...WEEK, fixed: [{ slug: "main-3", day: 4, meal: "dinner" }] },
      widePool(),
    );
    const thursday = plan.days[3].meals.find((meal) => meal.meal === "dinner")!;
    expect(thursday.dishes[0].slug).toBe("main-3");
  });
});

describe("a day plan's ticks (58e1)", () => {
  it("keys a row the same in the whole plan and in the cooks only", () => {
    const rows: GroupItem[] = [
      { recipe: "chili", day: 1, meal: "dinner", portions: 2, cook: "c1" },
      { recipe: "chili", day: 2, meal: "lunch", portions: 2, from: "c1" },
      { recipe: "chili", day: 4, meal: "dinner", portions: 2, cook: "c2" },
      { recipe: "toast", day: 2, meal: "breakfast" },
      { recipe: "toast", day: 3, meal: "breakfast" },
    ];
    const all = tickKeys(rows);
    const cooks = rows.filter((row) => !isLeftoverRow(row, rows));
    const kept = all.filter((_, index) => !isLeftoverRow(rows[index], rows));
    expect(tickKeys(cooks)).toEqual(kept);
    expect(all).toEqual([
      "cook:c1",
      "recipe:chili@c1",
      "cook:c2",
      "recipe:toast",
      "recipe:toast#1",
    ]);
  });
});

describe("the pool (58e1)", () => {
  it("reads roles from course tags", () => {
    expect(planRoles(["breakfast"])).toEqual(["breakfast"]);
    expect(planRoles(["main"])).toEqual(["lunch", "dinner"]);
    expect(planRoles(["salad"])).toEqual(["lunch", "side"]);
    /* 59c (Dc2): an egg dish that is no main is a dinner too, at a cost. */
    expect(planRoles(["eggs"])).toEqual(["breakfast", "dinner"]);
    expect(planRoles(["eggs", "main"])).toEqual(["lunch", "dinner"]);
    expect(planRoles(["dessert"])).toEqual([]);
    expect(planRoles(["dessert"], { desserts: true })).toEqual(["snack"]);
    expect(planRoles(["sauce"])).toEqual([]);
  });

  it("finds a line that uses the dish, not a spice named like it", () => {
    const chili = { slug: "white-chili", names: ["chili", "White Chili"] };
    expect(lineUsesDish("2 cups leftover chili", chili)).toBe(true);
    expect(
      lineUsesDish("1 batch [White Chili](/recipe/white-chili)", chili),
    ).toBe(true);
    expect(lineUsesDish("1 batch [Chili](/recipe/other-chili)", chili)).toBe(
      false,
    );
    expect(lineUsesDish("1 tablespoon chili powder", chili)).toBe(false);
    expect(lineUsesDish("1/2 teaspoon red chili flakes", chili)).toBe(false);
    expect(lineUsesDish("1 red chili, sliced", chili)).toBe(false);
    expect(lineUsesDish("1 chipotle chili in adobo", chili)).toBe(false);
    expect(lineUsesDish("2 tablespoons sweet chili sauce", chili)).toBe(false);
  });
});

describe("a day plan's rows (58e1, D10)", () => {
  const rows: GroupItem[] = [
    {
      recipe: "chili",
      day: 1,
      meal: "dinner",
      portions: 2,
      cook: "c1",
      scale: "2",
    },
    { recipe: "chili", day: 2, meal: "lunch", portions: 2, from: "c1" },
    {
      recipe: "chili-mac",
      day: 3,
      meal: "dinner",
      portions: 2,
      cook: "c2",
      from: "c1",
    },
  ];

  it("checks a plan's cook links", () => {
    expect(planLinkProblem(rows)).toBeUndefined();
    expect(
      planLinkProblem([...rows, { recipe: "x", cook: "c1" }])?.message,
    ).toMatch(/both say `cook: "c1"`/);
    expect(planLinkProblem([{ recipe: "x", from: "c9" }])?.message).toBe(
      'Item 1 eats `from: "c9"`, but no item in this plan says `cook: "c9"`.',
    );
    expect(
      planLinkProblem([
        { recipe: "chili", day: 3, cook: "c1" },
        { recipe: "chili", day: 2, from: "c1" },
      ])?.field,
    ).toBe("from");
  });

  it("drops a from whose cook is gone, and tells leftovers from a component", () => {
    expect(withoutDanglingFrom(rows.slice(1))).toEqual([
      { recipe: "chili", day: 2, meal: "lunch", portions: 2 },
      { recipe: "chili-mac", day: 3, meal: "dinner", portions: 2, cook: "c2" },
    ]);
    expect(isLeftoverRow(rows[1], rows)).toBe(true);
    expect(isLeftoverRow(rows[2], rows)).toBe(false);
    /* The plan page's Save takes the cook off and keeps no dangling link. */
    const saved = draftItems({ order: [1, 2], scales: {} }, rows);
    expect(saved.every((item) => item.from === undefined)).toBe(true);
  });

  it("reads the plan by day: meals, lines, a person's totals, the Cooking list", () => {
    const view = planDaysView(rows, {
      date: Date.parse("2026-12-06T00:00:00Z"),
      names: new Map([
        ["chili", "Chili"],
        ["chili-mac", "Chili Mac"],
      ]),
      nutrition: new Map([
        ["chili", { per: { kcal: 500, protein: 30 }, coverage: 1 }],
        ["chili-mac", { per: { kcal: 400, protein: 20 }, coverage: 0.4 }],
      ]),
    })!;
    expect(view.days.map((day) => day.label)).toEqual([
      "Sun, Dec 6",
      "Mon, Dec 7",
      "Tue, Dec 8",
    ]);
    expect(view.lines).toEqual({
      0: "Cook ×6 portions",
      1: "From Sun's Chili",
      2: "Uses Sun's Chili",
    });
    expect(view.days[0].totals).toEqual({ kcal: 500, protein: 30 });
    /* Tuesday: the chili mac isn't counted (40%), the chili it uses is. */
    expect(view.days[2]).toMatchObject({
      totals: { kcal: 500, protein: 30 },
      uncounted: ["Chili Mac"],
    });
    expect(view.cooking).toEqual([
      {
        day: 1,
        label: "Sun, Dec 6",
        cooks: [
          { row: 0, slug: "chili", name: "Chili", portions: 6, scale: "2" },
        ],
      },
      {
        day: 3,
        label: "Tue, Dec 8",
        cooks: [{ row: 2, slug: "chili-mac", name: "Chili Mac", portions: 2 }],
      },
    ]);
    /* Leftovers of the chili mac carry the chili (De2): a day's totals and
     * the chili's portions. */
    const more: GroupItem[] = [
      ...rows,
      { recipe: "chili-mac", day: 4, meal: "lunch", portions: 2, from: "c2" },
    ];
    const after = planDaysView(more, {
      date: Date.parse("2026-12-06T00:00:00Z"),
      names: new Map([
        ["chili", "Chili"],
        ["chili-mac", "Chili Mac"],
      ]),
      nutrition: new Map([
        ["chili", { per: { kcal: 500, protein: 30 }, coverage: 1 }],
        ["chili-mac", { per: { kcal: 400, protein: 20 }, coverage: 1 }],
      ]),
    })!;
    expect(after.days[3].totals).toEqual({ kcal: 900, protein: 50 });
    expect(after.lines[0]).toBe("Cook ×8 portions");
    expect(after.lines[2]).toBe("Uses Sun's Chili · Cook ×4 portions");
    expect(after.lines[3]).toBe("From Tue's Chili Mac");
    /* A plan of labels only reads as before. */
    expect(
      planDaysView([{ recipe: "chili", label: "Mon · Dinner" }], {
        date: 0,
        names: new Map(),
      }),
    ).toBeUndefined();
  });
});

describe("planDays (59c)", () => {
  const KCAL = {
    id: "w1",
    text: "about 2,000 calories a day",
    nutrient: "kcal" as const,
    min: 1900,
    max: 2100,
    per: "day" as const,
  };

  it("lets a dinner eat an earlier dinner when the plan has no lunch, by score (Dc1)", () => {
    const plan = planDays(
      { ...WEEK, days: 4, slots: ["dinner"], leftovers: true },
      widePool(),
    );
    const dinners = plan.days.map((day) => day.meals[0].dishes[0]);
    const eaten = dinners.filter((each) => each.from && !each.cook);
    expect(eaten.length).toBe(2);
    for (const each of eaten) {
      const cook = plan.cooks.find((c) => c.id === each.from)!;
      expect(cook.meal).toBe("dinner");
      expect(cook.slug).toBe(each.slug);
    }
    /* Each cook feeds two dinners at most. */
    expect(plan.cooks.every((cook) => cook.meals <= 2)).toBe(true);
    /* "No leftovers" still cooks every dinner. */
    const fresh = planDays(
      { ...WEEK, days: 4, slots: ["dinner"], leftovers: false },
      widePool(),
    );
    expect(
      fresh.days.every((day) => day.meals[0].dishes[0].cook !== undefined),
    ).toBe(true);
  });

  it("never gives a dinner a lunch dish's leftovers (Dc1)", () => {
    const pool = [
      dish("salad-a", ["lunch"], 500, 30),
      dish("salad-b", ["lunch"], 520, 31),
      dish("salad-c", ["lunch"], 540, 32),
      dish("stew", ["dinner", "lunch"], 700, 40),
      dish("roast", ["dinner", "lunch"], 720, 42),
      dish("curry", ["dinner", "lunch"], 680, 38),
    ];
    for (const seed of [1, 2, 3, 4, 5]) {
      const plan = planDays(
        {
          ...WEEK,
          days: 5,
          slots: ["lunch", "dinner"],
          leftovers: true,
          seed,
        },
        pool,
      );
      for (const day of plan.days) {
        const dinner = day.meals.find((m) => m.meal === "dinner")!.dishes[0];
        expect(dinner.slug.startsWith("salad"), `seed ${seed}`).toBe(false);
      }
    }
  });

  it("takes an egg dish as a dinner only when no main does better (Dc2)", () => {
    const eggs = dish("frittata", ["breakfast", "dinner"], 640, 40, {
      eggs: true,
    });
    const withMains = planDays(
      { ...WEEK, days: 4, slots: ["dinner"], leftovers: false },
      [...widePool(), eggs],
    );
    expect(
      withMains.days.some((day) =>
        day.meals[0].dishes.some((each) => each.slug === "frittata"),
      ),
    ).toBe(false);
    /* Too few mains: the egg dish fills a dinner rather than a repeat. */
    const fewMains = planDays(
      { ...WEEK, days: 3, slots: ["dinner"], leftovers: false },
      [
        dish("stew", ["dinner"], 700, 40),
        dish("roast", ["dinner"], 700, 42),
        eggs,
      ],
    );
    expect(
      fewMains.days.filter((day) =>
        day.meals[0].dishes.some((each) => each.slug === "frittata"),
      ),
    ).toHaveLength(1);
  });

  it("says a must target's miss as a shortfall, and a nice one's as unmet (Dc4)", () => {
    const thin = [
      dish("toast", ["breakfast"], 200, 6),
      dish("soup", ["lunch"], 250, 8),
      dish("pasta", ["dinner", "lunch"], 500, 15),
      dish("apple", ["snack"], 90, 0),
    ];
    const must = planDays({ ...WEEK, days: 2, targets: [KCAL] }, thin);
    expect(must.shortfalls.filter((line) => /floor/.test(line))).toHaveLength(
      2,
    );
    /* 59c review 1d: how far under, as the amounts are shown. */
    for (const day of must.days) {
      const kcal = must.shortfalls.find((line) =>
        line.startsWith(`${day.weekday}:`),
      )!;
      const [, shown, gap] =
        /^\w{3}: ([\d,]+) kcal, ([\d,]+) kcal under the 1,900 kcal floor \(about 2,000 calories a day\)\.$/.exec(
          kcal,
        )!;
      const number = (text: string) => Number(text.replace(/,/g, ""));
      expect(number(gap)).toBe(1900 - number(shown));
    }
    expect(must.unmet).toBeUndefined();
    const nice = planDays(
      { ...WEEK, days: 2, targets: [{ ...KCAL, kind: "nice" }] },
      thin,
    );
    expect(nice.shortfalls.filter((line) => /floor/.test(line))).toEqual([]);
    expect(nice.unmet).toEqual([
      expect.stringMatching(
        /^“about 2,000 calories a day” \(nice to have\) isn't met on Mon \([\d,]+ kcal, [\d,]+ kcal under\) and Tue \([\d,]+ kcal, [\d,]+ kcal under\)\.$/,
      ),
    ]);
    /* The day's mark is the same fact either way. */
    expect(nice.days.every((day) => day.meets.w1 === false)).toBe(true);
  });

  it("still aims for a nice target where the pool allows it (Dc4)", () => {
    const plan = planDays(
      { ...WEEK, targets: [{ ...KCAL, kind: "nice" }] },
      widePool(),
    );
    for (const day of plan.days) expect(day.meets.w1, day.weekday).toBe(true);
    expect(plan.unmet).toBeUndefined();
  });

  it("weighs a nice wish: a dish that misses it comes only when nothing else will, said (Dc5)", () => {
    const nice = [{ id: "w9", text: "vegetarian" }];
    const pool = [
      dish("lentils", ["dinner"], 700, 40),
      dish("beans", ["dinner"], 700, 40),
      dish("pork", ["dinner"], 700, 40, { misses: ["w9"] }),
    ];
    const two = planDays(
      { ...WEEK, days: 2, slots: ["dinner"], leftovers: false, nice },
      pool,
    );
    expect(
      two.days.flatMap((day) => day.meals[0].dishes.map((each) => each.slug)),
    ).not.toContain("pork");
    expect(two.unmet).toBeUndefined();
    /* Three dinners, no leftovers: a repeat costs more than the miss. */
    const three = planDays(
      { ...WEEK, days: 3, slots: ["dinner"], leftovers: false, nice },
      pool,
    );
    expect(three.unmet).toEqual([
      expect.stringMatching(
        /^“vegetarian” \(nice to have\) isn't met by pork \((Mon|Tue|Wed) dinner\)\.$/,
      ),
    ]);
  });
  it("lets a cook feed a third meal when its recipe makes three meals' servings, at a cost (59c review 2)", () => {
    /* The same dinner a third night never beats a cook (0.1 + 0.15). */
    const dinners = planDays(
      { ...WEEK, slots: ["dinner"], leftovers: true },
      widePool(),
    );
    for (const cook of dinners.cooks) {
      expect(cook.meals, cook.slug).toBeLessThanOrEqual(DINNER_MEALS_MAX);
    }
    /* A dinner the next lunch and a later one: three meals of one cook. */
    const days = planDays(
      { ...WEEK, slots: ["lunch", "dinner"], leftovers: true },
      widePool(),
    );
    expect(days.cooks.some((cook) => cook.meals === BIG_COOK_MEALS_MAX)).toBe(
      true,
    );
    /* For two, 4 servings are two meals: never a third. */
    const two = planDays(
      { ...WEEK, slots: ["lunch", "dinner"], people: 2, leftovers: true },
      widePool(),
    );
    for (const cook of two.cooks) {
      expect(cook.meals, cook.slug).toBeLessThanOrEqual(DINNER_MEALS_MAX);
    }
  });

  it("never merges a second cook into a first with no room left (De16, 59c review 2)", () => {
    /* 2 servings for one: a cook feeds two meals. Wednesday's stew is no
     * repeat (a 2-day window) and stays its own cook. */
    const plan = planDays(
      {
        ...WEEK,
        days: 3,
        slots: ["dinner"],
        leftovers: true,
        noRepeatDays: 2,
      },
      [dish("stew", ["dinner"], 700, 40, { servings: 2 })],
    );
    expect(plan.cooks).toHaveLength(2);
    for (const cook of plan.cooks) {
      expect(cook.meals).toBeLessThanOrEqual(DINNER_MEALS_MAX);
    }
  });

  it("holds a per-meal must on every meal, a miss costing as a day's does (Dc4, 59c review 6)", () => {
    /* Muffins keep for four mornings but have 24.9 g protein, a hair under
     * the floor; seven breakfasts meet it. */
    const pool = [
      dish("muffins", ["breakfast"], 420, 24.9, { servings: 12, batch: true }),
      ...Array.from({ length: 7 }, (_, i) =>
        dish(`eggs-${i}`, ["breakfast"], 400, 30 + i),
      ),
    ];
    const target = {
      id: "w1",
      text: "breakfasts with at least 25 g protein",
      nutrient: "protein" as const,
      min: 25,
      per: "meal" as const,
      meal: "breakfast",
    };
    const ate = (plan: ReturnType<typeof planDays>) =>
      plan.days.filter((day) =>
        day.meals[0].dishes.some((each) => each.slug === "muffins"),
      ).length;
    const input = { ...WEEK, slots: ["breakfast"], leftovers: true };
    /* A must: never the muffins, though they would save three cooks. */
    expect(ate(planDays({ ...input, targets: [target] }, pool))).toBe(0);
    /* Nice to have: the 0.4% miss weighs less than the cooks it saves. */
    expect(
      ate(planDays({ ...input, targets: [{ ...target, kind: "nice" }] }, pool)),
    ).toBeGreaterThan(1);
  });

  it("gives a leftover dinner a fresh side when the targets want one (59c review 1a)", () => {
    const plan = planDays(
      {
        ...WEEK,
        days: 2,
        slots: ["dinner"],
        leftovers: true,
        targets: [
          {
            id: "w1",
            text: "at least 750 calories a day",
            nutrient: "kcal",
            min: 750,
            per: "day",
          },
        ],
      },
      [
        dish("stew", ["dinner"], 500, 30),
        dish("salad-a", ["side"], 300, 5),
        dish("salad-b", ["side"], 300, 5),
      ],
    );
    for (const day of plan.days) expect(day.meets.w1, day.weekday).toBe(true);
    const tuesday = plan.days[1].meals[0].dishes;
    expect(tuesday.find((each) => each.part === "main")?.from).toBeDefined();
    expect(tuesday.some((each) => each.part === "side" && each.cook)).toBe(
      true,
    );
  });

  it("plans the same days from the same seed, in 2 to 6 runs, stopping at a clean plan (59c review 1b)", () => {
    const input = { ...WEEK, slots: ["lunch", "dinner"], leftovers: true };
    const plan = planDays(input, widePool());
    expect(planDays(input, widePool())).toEqual(plan);
    /* No targets, no repeats: clean after the first two runs. */
    expect(plan.runs).toBe(PLAN_RESTARTS_MIN);
    /* A must the pool can't meet: every run is made, the best kept. */
    const thin = planDays(
      {
        ...input,
        days: 2,
        targets: [
          {
            id: "w1",
            text: "about 2,000 calories a day",
            nutrient: "kcal",
            min: 1900,
            max: 2100,
            per: "day",
          },
        ],
      },
      [
        dish("soup", ["lunch", "dinner"], 300, 10),
        dish("toast", ["lunch"], 200, 5),
      ],
    );
    expect(thin.runs).toBe(PLAN_RESTARTS);
    /* A trial run (no search) is one run. */
    expect(planDays({ ...input, iterations: 0 }, widePool()).runs).toBe(1);
  });
});

describe("planDays (60a)", () => {
  const lunchDinner = { ...WEEK, slots: ["lunch", "dinner"], leftovers: true };
  /** The most meals any lunch or dinner cook feeds. */
  const most = (plan: ReturnType<typeof planDays>) =>
    Math.max(
      0,
      ...plan.cooks
        .filter((cook) => cook.meal === "lunch" || cook.meal === "dinner")
        .map((cook) => cook.meals),
    );

  it("caps a cook at 2 to 4 meals, past two only on the recipe's servings (Da3)", () => {
    expect(MEALS_PER_COOK_DEFAULT).toBe(BIG_COOK_MEALS_MAX);
    expect([MEALS_PER_COOK_MIN, MEALS_PER_COOK_MAX]).toEqual([2, 4]);
    expect(mealsPerCookOf(undefined)).toBe(3);
    expect(mealsPerCookOf(1)).toBe(2);
    expect(mealsPerCookOf(9)).toBe(4);
    const cap = (
      mealsPerCook: number | undefined,
      servings: number,
      people = 1,
    ) => mainCookCap({ mealsPerCook, people }, { servings });
    /* Unset: 59c's cap — two, or three on three meals' servings. */
    expect(cap(undefined, 2)).toBe(2);
    expect(cap(undefined, 3)).toBe(3);
    expect(cap(undefined, 8)).toBe(3);
    /* Two: two, whatever the recipe makes. */
    expect(cap(2, 8)).toBe(2);
    expect(cap(2, 1)).toBe(2);
    /* Four: as many as the servings feed, from two to four. */
    expect(cap(4, 2)).toBe(2);
    expect(cap(4, 3)).toBe(3);
    expect(cap(4, 12)).toBe(4);
    expect(cap(4, 6, 2)).toBe(3);
    expect(cap(4, 8, 2)).toBe(4);
    expect(mainCookCap({ mealsPerCook: 4, people: 1 }, undefined)).toBe(2);
  });

  it("holds the cap in a plan: 2 never a third meal, 4 a fourth on enough servings", () => {
    /* Unset, a 4-serving cook feeds three (59c review 2's plan). */
    expect(most(planDays(lunchDinner, widePool()))).toBe(BIG_COOK_MEALS_MAX);
    expect(
      most(planDays({ ...lunchDinner, mealsPerCook: 2 }, widePool())),
    ).toBeLessThanOrEqual(2);
    /* Two mains of 12 servings for a week of lunches and dinners: a fourth
     * meal from one cook saves a cook (or a repeat), and 4 allows it. */
    const big = [
      dish("chili", ["dinner", "lunch"], 700, 40, { servings: 12 }),
      dish("stew", ["dinner", "lunch"], 700, 40, { servings: 12 }),
    ];
    expect(most(planDays(lunchDinner, big))).toBeLessThanOrEqual(3);
    const four = planDays({ ...lunchDinner, mealsPerCook: 4 }, big);
    expect(most(four)).toBe(4);
    /* The servings check, for any cap: 3 servings feed three meals at most. */
    const three = planDays(
      { ...lunchDinner, mealsPerCook: 4 },
      big.map((each) => ({ ...each, servings: 3 })),
    );
    expect(most(three)).toBeLessThanOrEqual(3);
  });

  it("lifts the cap under a cook budget, as before", () => {
    const plan = planDays(
      {
        ...WEEK,
        days: 5,
        slots: ["dinner"],
        leftovers: true,
        mealsPerCook: 2,
        cookBudget: 2,
      },
      widePool(),
    );
    /* Two mains (a leftover dinner may take a side of its own, 59c). */
    expect(
      plan.cooks.filter((cook) => cook.slug.startsWith("main-")),
    ).toHaveLength(2);
    expect(most(plan)).toBeGreaterThan(2);
  });

  it("merges a second cook into the first only while the cap has room (De16)", () => {
    /* One stew, 8 servings, three dinners, a 2-day no-repeat window: unset,
     * Wednesday's cook merges into Monday's (three meals); with a cap of 2
     * it stays its own cook. */
    const input = {
      ...WEEK,
      days: 3,
      slots: ["dinner"],
      leftovers: true,
      noRepeatDays: 2,
    };
    const stew = [dish("stew", ["dinner"], 700, 40, { servings: 8 })];
    expect(planDays(input, stew).cooks).toHaveLength(1);
    const capped = planDays({ ...input, mealsPerCook: 2 }, stew);
    expect(capped.cooks).toHaveLength(2);
    expect(most(capped)).toBe(2);
  });

  it("holds a nice per-meal share near, and says a dinner off it with how far (Da1)", () => {
    const share = {
      id: "w1",
      text: "dinners with 600–800 calories",
      nutrient: "kcal" as const,
      min: 600,
      max: 800,
      per: "meal" as const,
      meal: "dinner",
      kind: "nice" as const,
    };
    const input = {
      ...WEEK,
      days: 4,
      slots: ["dinner"],
      leftovers: false,
      targets: [share],
    };
    /* Light and heavy mains, no sides: the share picks the 700s. */
    const pool = [
      ...Array.from({ length: 4 }, (_, i) =>
        dish(`light-${i}`, ["dinner"], 300 + i * 10, 20),
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        dish(`fit-${i}`, ["dinner"], 700 + i * 10, 40),
      ),
    ];
    const plan = planDays(input, pool);
    for (const day of plan.days) {
      expect(day.meals[0].dishes[0].slug, day.weekday).toMatch(/^fit-/);
    }
    expect(plan.unmet).toBeUndefined();
    expect(plan.shortfalls).toEqual([]);
    /* One soup of 510 kcal: the dinner is planned, its miss said. */
    const soup = planDays({ ...input, days: 1 }, [
      dish("soup", ["dinner"], 510, 20),
    ]);
    expect(soup.unmet).toContain(
      "“dinners with 600–800 calories” (nice to have) isn't met at Mon dinner (510 kcal, 90 kcal under).",
    );
    expect(soup.shortfalls.join(" ")).not.toContain("600–800");
    /* Over, too. */
    const roast = planDays({ ...input, days: 1 }, [
      dish("roast", ["dinner"], 950, 60),
    ]);
    expect(roast.unmet).toContain(
      "“dinners with 600–800 calories” (nice to have) isn't met at Mon dinner (950 kcal, 150 kcal over).",
    );
  });

  it("says an uncounted dinner once, never as a miss, and the share's misses without a thin-pool line (60a review)", () => {
    const share = {
      id: "w1",
      text: "dinners with 600–800 calories",
      nutrient: "kcal" as const,
      min: 600,
      max: 800,
      per: "meal" as const,
      meal: "dinner",
      kind: "nice" as const,
      by: "default" as const,
    };
    const input = {
      ...WEEK,
      days: 1,
      slots: ["dinner"],
      leftovers: false,
      targets: [share],
    };
    const stew = [
      dish("mystery-stew", ["dinner"], 700, 30, {
        counted: false,
        coverage: 0.3,
      }),
    ];
    /* Only the planner's default: the uncounted dinner is said once, as a
     * wish not met — not "0 kcal, 600 kcal under", never a shortfall. */
    const plan = planDays(input, stew);
    expect(plan.shortfalls).toEqual([]);
    expect(plan.unmet).toEqual([
      "Mon: mystery stew isn't counted (under 60% of its ingredients weighed), so its meal's totals leave it out.",
    ]);
    /* A target of someone's own beside it: a shortfall, as before 60a. */
    const protein = planDays(
      {
        ...input,
        targets: [
          share,
          {
            id: "w2",
            text: "at least 10 g protein",
            nutrient: "protein",
            min: 10,
            per: "day",
          },
        ],
      },
      stew,
    );
    expect(protein.shortfalls).toContain(
      "Mon: mystery stew isn't counted (under 60% of its ingredients weighed), so the day's totals leave it out.",
    );
    expect(protein.unmet).toBeUndefined();
    /* The same share, not the default: a shortfall still. */
    const { by: _by, ...asked } = share;
    expect(
      planDays({ ...input, targets: [asked] }, stew).shortfalls,
    ).toHaveLength(1);
    /* One soup off the share: its miss, and no "Only 0 dinners meet" too. */
    expect(planDays(input, [dish("soup", ["dinner"], 510, 20)]).unmet).toEqual([
      "“dinners with 600–800 calories” (nice to have) isn't met at Mon dinner (510 kcal, 90 kcal under).",
    ]);
  });
});

describe("planDays (65c)", () => {
  const share = {
    id: "w1",
    text: "dinners with 600–800 calories",
    nutrient: "kcal" as const,
    min: 600,
    max: 800,
    per: "meal" as const,
    meal: "dinner",
    kind: "nice" as const,
  };
  const dinners = {
    ...WEEK,
    days: 5,
    slots: ["dinner"],
    people: 2,
    leftovers: false,
    targets: [share],
  };
  const kcalOf = (pool: readonly PoolDish[], slug: string) =>
    pool.find((each) => each.slug === slug)?.per.kcal ?? 0;
  /* Names that are different dishes (`sameDish`): "rice 0" and "rice 1"
   * would be one dish, cooked again. */
  const MAINS = [
    "miso-cod",
    "lentil-dal",
    "tofu-stir-fry",
    "shrimp-scampi",
    "bean-chili",
    "veggie-curry",
  ];
  const SIDES = [
    "caesar-salad",
    "green-beans",
    "roasted-carrots",
    "kale-slaw",
    "cucumber-salad",
    "steamed-broccoli",
  ];
  const STARCHES = [
    "steamed-rice",
    "mashed-potatoes",
    "garlic-bread",
    "buttered-noodles",
    "quinoa-pilaf",
  ];
  /** Light mains, sides and starches, all counted. */
  const lightPool = (starch = true): PoolDish[] => [
    ...MAINS.map((slug, i) => dish(slug, ["dinner"], 300 + i * 5, 20)),
    ...SIDES.map((slug, i) => dish(slug, ["side"], 140 + i * 5, 3)),
    ...STARCHES.map((slug, i) =>
      dish(slug, ["side"], 200 + i * 5, 4, starch ? { starch: true } : {}),
    ),
  ];

  it("caps a cook's scale at about twice its servings per eater, one meal always (f06)", () => {
    expect(COOK_SCALE_MAX).toBe(2);
    /* A recipe for 1, two eating: one meal (scale 2), never two (scale 4). */
    expect(scaleCap({ people: 2 }, { servings: 1 })).toBe(1);
    /* For 3: two meals' four portions are scale 4/3, three meals' six scale 2. */
    expect(scaleCap({ people: 2 }, { servings: 3 })).toBe(3);
    expect(scaleCap({ people: 1 }, { servings: 1 })).toBe(2);
    /* Six eating from a recipe for 2: still a meal. */
    expect(scaleCap({ people: 6 }, { servings: 2 })).toBe(1);
    expect(scaleCap({ people: 2 }, undefined)).toBe(Number.POSITIVE_INFINITY);
  });

  it("never cooks a recipe for 1 for two people's two meals (f06, the dandelion greens)", () => {
    const pool = Array.from({ length: 3 }, (_, i) =>
      dish(`skillet-${i}`, ["dinner"], 650, 30, { servings: 1 }),
    );
    const input = { ...dinners, leftovers: true, targets: [] };
    const plan = planDays(input, pool);
    for (const cook of plan.cooks) {
      expect(cook.meals, cook.name).toBe(1);
      expect(cook.portions).toBeLessThanOrEqual(COOK_SCALE_MAX * 1);
    }
    /* A recipe for 3 may still feed two meals (scale 4/3). */
    const three = planDays(
      input,
      pool.map((each) => ({ ...each, servings: 3 })),
    );
    expect(Math.max(...three.cooks.map((cook) => cook.meals))).toBe(2);
  });

  it("gives a light main a side and a starch to reach the share, never a bigger cook (f06)", () => {
    const pool = lightPool();
    const plan = planDays(dinners, pool);
    for (const day of plan.days) {
      const dishes = day.meals[0].dishes;
      expect(
        dishes.map((each) => each.part),
        day.weekday,
      ).toEqual(["main", "side", "side"]);
      expect(dishes.some((each) => STARCHES.includes(each.slug))).toBe(true);
      const kcal = dishes.reduce(
        (sum, each) => sum + kcalOf(pool, each.slug),
        0,
      );
      expect(kcal).toBeGreaterThanOrEqual(600);
      expect(kcal).toBeLessThanOrEqual(800);
    }
    /* Every dinner in the share, so no "Only 0 dinners meet" line. */
    expect(plan.unmet).toBeUndefined();
    /* Without a starch in the pool: a side alone, as before. */
    const before = planDays(dinners, lightPool(false));
    for (const day of before.days) {
      expect(day.meals[0].dishes.length).toBeLessThanOrEqual(2);
    }
  });

  it("puts a starch only beside a light main (f06)", () => {
    const pool = [
      ...Array.from({ length: 6 }, (_, i) =>
        dish(`roast-${"abcdef"[i]}`, ["dinner"], 520 + i * 5, 40),
      ),
      ...lightPool().filter((each) => !MAINS.includes(each.slug)),
    ];
    expect(LIGHT_MAIN_KCAL).toBeLessThanOrEqual(520);
    const plan = planDays(dinners, pool);
    for (const day of plan.days) {
      /* A rice may be its one side, never a second beside a roast. */
      expect(day.meals[0].dishes.length, day.weekday).toBeLessThanOrEqual(2);
    }
  });

  it("cooks one starch a meal, and none beside a starchy main (review 1)", () => {
    /* Sides that are mostly starches: the side and the starch could both be. */
    const pool = [
      ...MAINS.map((slug, i) => dish(slug, ["dinner"], 300 + i * 5, 20)),
      ...SIDES.slice(0, 2).map((slug, i) =>
        dish(slug, ["side"], 140 + i * 5, 3),
      ),
      ...STARCHES.map((slug, i) =>
        dish(slug, ["side"], 230 + i * 5, 4, { starch: true }),
      ),
    ];
    const isStarchy = (slug: string) =>
      pool.find((each) => each.slug === slug)?.starch === true;
    for (const seed of [1, 7, 42]) {
      const plan = planDays({ ...dinners, seed }, pool);
      for (const day of plan.days) {
        const sides = day.meals[0].dishes.filter((d) => d.part === "side");
        expect(
          sides.filter((d) => isStarchy(d.slug)).length,
          `${seed} ${day.weekday}`,
        ).toBeLessThanOrEqual(1);
      }
    }
    /* A light pasta main takes no starch beside its side: one side at
     * most (garlic bread may be that side), though the share wants more. */
    const pasta = [
      dish("garlic-pasta", ["dinner"], 320, 12, { starch: true }),
      ...lightPool().filter((each) => !MAINS.includes(each.slug)),
    ];
    const plan = planDays({ ...dinners, days: 3 }, pasta);
    for (const day of plan.days) {
      expect(day.meals[0].dishes.length, day.weekday).toBeLessThanOrEqual(2);
    }
  });

  it("adds no starch to a kept meal (review 6)", () => {
    const plan = planDays(
      {
        ...dinners,
        days: 1,
        pinned: [
          {
            day: 1,
            meal: "dinner",
            main: { cook: "miso-cod" },
            side: "caesar-salad",
          },
        ],
      },
      lightPool(),
    );
    expect(plan.days[0].meals[0].dishes.map((each) => each.slug)).toEqual([
      "miso-cod",
      "caesar-salad",
    ]);
  });

  it("holds no guessed servings count to the cap, and sits under a cook budget and a 4-meal setting (review 4)", () => {
    expect(
      scaleCap({ people: 2 }, { servings: 1, servingsEstimate: true }),
    ).toBe(Number.POSITIVE_INFINITY);
    const guessed = Array.from({ length: 2 }, (_, i) =>
      dish(`skillet-${"ab"[i]}`, ["dinner"], 650, 30, {
        servings: 1,
        servingsEstimate: true,
      }),
    );
    const input = { ...dinners, days: 4, leftovers: true, targets: [] };
    expect(
      Math.max(...planDays(input, guessed).cooks.map((cook) => cook.meals)),
    ).toBe(2);
    /* Six eating, a recipe for 2, a budget of two cooks over five dinners:
     * the budget lifts the cap, as it lifts every cap. */
    const six = planDays(
      { ...dinners, people: 6, leftovers: true, targets: [], cookBudget: 2 },
      [dish("stew", ["dinner"], 650, 30, { servings: 2 })],
    );
    expect(six.cooks.length).toBeLessThanOrEqual(2);
    expect(Math.max(...six.cooks.map((cook) => cook.meals))).toBeGreaterThan(1);
    /* Four meals a cook: a recipe for 8 feeds two people four (scale 2);
     * a recipe for 3 two (its servings), and a recipe for 1 one. */
    const cap = (servings: number) =>
      Math.min(
        mainCookCap({ mealsPerCook: 4, people: 2 }, { servings }),
        scaleCap({ people: 2 }, { servings }),
      );
    expect([cap(8), cap(3), cap(1)]).toEqual([4, 2, 1]);
    const four = planDays({ ...input, days: 7, mealsPerCook: 4 }, [
      dish("chili", ["dinner"], 650, 30, { servings: 8 }),
    ]);
    expect(Math.max(...four.cooks.map((cook) => cook.meals))).toBe(4);
  });

  it("takes a page-counted dish as uncounted for a nutrient its page doesn't state (review 3)", () => {
    const protein = {
      id: "p1",
      text: "dinners with at least 30 g protein",
      nutrient: "protein" as const,
      min: 30,
      per: "meal" as const,
      meal: "dinner",
    };
    const pool = [
      dish("mujadara", ["dinner"], 386, 0, {
        per: { kcal: 386 },
        uncountedFor: ["protein", "fat"],
      }),
      dish("chicken-bake", ["dinner"], 600, 45),
    ];
    const plan = planDays({ ...dinners, days: 1, targets: [protein] }, pool);
    /* The must picks the dish it can count. */
    expect(plan.days[0].meals[0].dishes[0].slug).toBe("chicken-bake");
    /* Alone, the page-counted dish is said uncounted, never a 0 g miss. */
    const alone = planDays({ ...dinners, days: 1, targets: [protein] }, [
      pool[0],
    ]);
    expect(alone.days[0].uncounted).toEqual(["mujadara"]);
    /* A kcal target is on what its page states: counted. */
    const kcal = planDays({ ...dinners, days: 1 }, [pool[0]]);
    expect(kcal.days[0].uncounted).toEqual([]);
  });

  it("keeps a starch in a follow-up's pinned meal", () => {
    const pool = lightPool();
    const plan = planDays(
      {
        ...dinners,
        days: 1,
        pinned: [
          {
            day: 1,
            meal: "dinner",
            main: { cook: "miso-cod" },
            side: "caesar-salad",
            starch: "steamed-rice",
          },
        ],
      },
      pool,
    );
    expect(plan.days[0].meals[0].dishes.map((each) => each.slug)).toEqual([
      "miso-cod",
      "caesar-salad",
      "steamed-rice",
    ]);
  });
});

describe("the pool's page label (65c)", () => {
  const tables = {
    grams: gramsTableOf([]),
    nutrition: nutritionTableOfBank({ entries: [] } as never),
  };
  const greens = {
    name: "Sautéed Greens with Eggs",
    date: 1,
    tags: ["main", "vegetables"],
    ingredients: [
      { ingredient: "200 g eggs" },
      { ingredient: "30 g butter" },
      { ingredient: "300 g spinach" },
    ],
  };

  it("takes a recipe's servings from its page's label when it gives no yield (f06)", () => {
    const plain = planPoolDish("greens", greens as never, tables)!;
    /* No yield and no page: one serving of ~550 kcal (a main's guess),
     * marked a guess, which the scale cap doesn't hold it to. */
    expect(plain.servings).toBe(1);
    expect(plain.pageServings).toBeUndefined();
    expect(plain.servingsEstimate).toBe(true);
    const total = plain.per.kcal!;
    const paged = planPoolDish(
      "greens",
      {
        ...greens,
        nutrition: { source: "page", perServing: { kcal: 210 }, readAt: 1 },
      } as never,
      tables,
    )!;
    expect(paged.servings).toBe(Math.round(total / 210));
    expect(paged.servings).toBeGreaterThan(1);
    expect(paged.per.kcal).toBeCloseTo(total / paged.servings, 5);
    expect(paged.pageServings).toEqual({ from: 1, page: 210 });
    expect(paged.servingsEstimate).toBeUndefined();
    /* A page serving of pieces or grams is no serving to divide by. */
    for (const servingSize of ["2 rolls", "100 g", "1 slice"]) {
      const sized = planPoolDish(
        "greens",
        {
          ...greens,
          nutrition: {
            source: "page",
            perServing: { kcal: 210 },
            servingSize,
            readAt: 1,
          },
        } as never,
        tables,
      )!;
      expect(sized.pageServings, servingSize).toBeUndefined();
      expect(sized.servings).toBe(1);
    }
    expect(servingSizeIsOne("1 serving")).toBe(true);
    expect(servingSizeIsOne(undefined)).toBe(true);
    /* A whole item is read from the yield, not guessed: the page isn't asked. */
    const pan = planPoolDish(
      "greens",
      {
        ...greens,
        recipeYield: "1 9x13-inch pan",
        nutrition: { source: "page", perServing: { kcal: 210 }, readAt: 1 },
      } as never,
      tables,
    )!;
    expect(pan.pageServings).toBeUndefined();
    expect(pan.servingsEstimate).toBeUndefined();
    expect(pan.servings).toBe(12);
    /* A page's "serving" under the floor is a piece: not used. */
    const piece = planPoolDish(
      "greens",
      {
        ...greens,
        nutrition: {
          source: "page",
          perServing: { kcal: PAGE_SERVING_KCAL_MIN - 1 },
          readAt: 1,
        },
      } as never,
      tables,
    )!;
    expect(piece.servings).toBe(1);
    expect(piece.pageServings).toBeUndefined();
    /* A yield of its own wins: the page is not asked. */
    const yielded = planPoolDish(
      "greens",
      {
        ...greens,
        recipeYield: "2 servings",
        nutrition: { source: "page", perServing: { kcal: 210 }, readAt: 1 },
      } as never,
      tables,
    )!;
    expect(yielded.servings).toBe(2);
    expect(yielded.pageServings).toBeUndefined();
  });

  it("counts an under-weighed dish by its page label (f07, the mujadara)", () => {
    const yielded = { ...greens, recipeYield: "8 servings" };
    const weighed = planPoolDish("greens", yielded as never, tables)!;
    const low = weighed.per.kcal!;
    const page = Math.ceil(low / UNDER_WEIGHED_SHARE) + 50;
    const dish = planPoolDish(
      "greens",
      {
        ...yielded,
        nutrition: {
          source: "page",
          perServing: { kcal: page, protein: 14, transFat: 0 },
          readAt: 1,
        },
      } as never,
      tables,
    )!;
    expect(dish.counted).toBe(true);
    expect(dish.servings).toBe(8);
    expect(dish.per.kcal).toBe(page);
    expect(dish.per.protein).toBe(14);
    /* What the page doesn't state is uncounted: the bank's numbers for it
     * are as short as its calories. */
    expect(dish.per).not.toHaveProperty("fat");
    expect(dish.per).not.toHaveProperty("transFat");
    expect(dish.uncountedFor).toEqual(
      expect.arrayContaining(["fat", "carbs", "addedSugars"]),
    );
    expect(dish.uncountedFor).not.toContain("protein");
    expect(dish.pageLabel).toEqual({ weighed: low, page });
    /* A yield in pieces ("12 egg rolls"), or a page serving of pieces,
     * would multiply the label by the wrong count: the worked-out label. */
    for (const [recipeYield, servingSize] of [
      ["12 egg rolls", undefined],
      ["8 servings", "2 rolls"],
      ["8 servings", "150 g"],
    ] as const) {
      const off = planPoolDish(
        "greens",
        {
          ...yielded,
          recipeYield,
          nutrition: {
            source: "page",
            perServing: { kcal: page },
            ...(servingSize ? { servingSize } : {}),
            readAt: 1,
          },
        } as never,
        tables,
      )!;
      expect(off.pageLabel, `${recipeYield} / ${servingSize}`).toBeUndefined();
    }
    /* "Serves 8" with a page label for a serving of 4 (twice the weighed
     * serving) is not far enough under to be taken. */
    const four = planPoolDish(
      "greens",
      {
        ...yielded,
        nutrition: {
          source: "page",
          perServing: { kcal: low * 2 },
          readAt: 1,
        },
      } as never,
      tables,
    )!;
    expect(four.pageLabel).toBeUndefined();
    /* Near its page: the worked-out label, as before (58c). */
    const near = planPoolDish(
      "greens",
      {
        ...yielded,
        nutrition: {
          source: "page",
          perServing: { kcal: Math.round(low * 1.2) },
          readAt: 1,
        },
      } as never,
      tables,
    )!;
    expect(near.pageLabel).toBeUndefined();
    expect(near.per.kcal).toBe(low);
  });

  it("knows a starch by its tags or its name", () => {
    expect(isStarch("Crispy Roasted Potatoes", ["side"])).toBe(true);
    expect(isStarch("Jamaican Rice and Peas", ["side"])).toBe(true);
    expect(isStarch("My Favorite Cornbread", ["side"])).toBe(true);
    expect(isStarch("Fondant", ["side", "potatoes"])).toBe(true);
    expect(isStarch("Garlic Sautéed Spinach", ["side", "vegetables"])).toBe(
      false,
    );
    expect(isStarch("Roasted Brussels Sprouts", ["side"])).toBe(false);
    const mash = planPoolDish(
      "mash",
      {
        name: "Mashed Potatoes",
        date: 1,
        tags: ["side"],
        recipeYield: "4",
        ingredients: [{ ingredient: "800 g potatoes" }],
      } as never,
      tables,
    );
    expect(mash?.starch).toBe(true);
    /* A main can be a starch too (it then takes none beside it). */
    expect(
      planPoolDish(
        "pasta",
        {
          name: "Garlic Pasta",
          date: 1,
          tags: ["main"],
          recipeYield: "4",
          ingredients: [{ ingredient: "400 g pasta" }],
        } as never,
        tables,
      )?.starch,
    ).toBe(true);
  });
});

describe("68s: a pool dish's counted pieces", () => {
  const tables = {
    grams: gramsTableOf([]),
    nutrition: nutritionTableOfBank({ entries: [] } as never),
  };
  const dish = (recipe: Record<string, unknown>, keep = false) =>
    planPoolDish(
      "dish",
      {
        name: "A Dish",
        date: 1,
        tags: ["main"],
        ingredients: [{ ingredient: "200 g eggs" }],
        ...recipe,
      } as never,
      tables,
      { desserts: true, keep },
    );

  it("is set for a yield of counted pieces", () => {
    expect(dish({ tags: ["dessert"], recipeYield: "36 cookies" })?.pieces).toBe(
      true,
    );
    expect(dish({ recipeYield: "24 egg rolls" })?.pieces).toBe(true);
    expect(dish({ recipeYield: "4 dozen" })?.pieces).toBe(true);
  });

  it("is not set for servings, a whole item, a guessed count or a drink", () => {
    for (const recipeYield of [
      "Serves 12",
      "8 slices",
      "1 9x13-inch pan",
      "One 9-inch pie",
      "1 loaf",
      "Makes 1 batch",
    ]) {
      expect(dish({ recipeYield })?.pieces, recipeYield).toBeUndefined();
    }
    /* No yield: the count is a guess. */
    const guessed = dish({});
    expect(guessed?.servingsEstimate).toBe(true);
    expect(guessed?.pieces).toBeUndefined();
    /* A drink counts drinks, not pieces. */
    const drink = dish({ tags: ["drink"], recipeYield: "4 drinks" }, true);
    expect(drink).toBeDefined();
    expect(drink?.pieces).toBeUndefined();
  });
});

describe("planDays: what was had lately (72a)", () => {
  const dinners = (over: Partial<DaysInput> = {}): DaysInput => ({
    ...WEEK,
    days: 5,
    slots: ["dinner"],
    noRepeatDays: 5,
    ...over,
  });
  const lately = (dishes: PoolDish[], slugs: readonly string[]) =>
    dishes.map((each) =>
      slugs.includes(each.slug)
        ? {
            ...each,
            recent: { date: "2026-12-01", how: "made" as const, weight: 0.8 },
          }
        : each,
    );
  const cooked = (plan: ReturnType<typeof planDays>) =>
    plan.cooks.map((cook) => cook.slug);
  const RECENT = ["main-0", "main-1", "main-2", "main-3", "main-4"];

  it("cooks other dishes while it has them, whatever the seed", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const mains = cooked(
        planDays(dinners({ seed }), lately(widePool(), RECENT)),
      );
      expect(mains.filter((slug) => RECENT.includes(slug))).toEqual([]);
    }
  });

  it("fills a week all the same when little else is left", () => {
    const pool = lately(
      widePool().filter((each) => /^main-[0-5]$/.test(each.slug)),
      RECENT,
    );
    const plan = planDays(dinners(), pool);
    expect(new Set(cooked(plan)).size).toBe(5);
    expect(cooked(plan)).toContain("main-5");
  });

  it("still meets a must, and leaves a named dish and a kept meal alone", () => {
    const pool = lately(
      widePool().map((each) =>
        each.slug === "main-0" ? { ...each, kinds: ["seafood"] } : each,
      ),
      RECENT,
    );
    const fish = planDays(
      dinners({
        kinds: [
          {
            id: "fish",
            text: "fish once",
            kinds: ["seafood"],
            count: 1,
            meals: ["dinner"],
          },
        ],
      }),
      pool,
    );
    expect(cooked(fish)).toContain("main-0");

    const named = planDays(
      dinners({ fixed: [{ slug: "main-1", day: 2, meal: "dinner" }] }),
      pool,
    );
    expect(cooked(named)).toContain("main-1");
    const kept = planDays(
      dinners({
        pinned: [{ day: 3, meal: "dinner", main: { cook: "main-2" } }],
      }),
      pool,
    );
    expect(cooked(kept)).toContain("main-2");
  });
});
