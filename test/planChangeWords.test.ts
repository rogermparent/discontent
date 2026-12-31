import { describe, expect, it } from "vitest";
import type { GroupItem } from "recipe-website-common/controller/types";
import {
  dishWords,
  moveWords,
  refusedWords,
  swapDays,
} from "recipe-website-common/util/planChangeWords";
import {
  pushMeal,
  replaceDish,
  skipDish,
  swapMeals,
} from "recipe-website-common/util/planMove";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const row = (
  recipe: string,
  day: number,
  meal = "dinner",
  rest: Partial<GroupItem> = {},
) =>
  ({
    recipe,
    day,
    meal,
    portions: 2,
    label: `${DAYS[(day - 1) % 7]} · ${meal}`,
    ...rest,
  }) as GroupItem;
/* Day 1 is a Sunday. */
const START = "2026-12-06";
const said = (items: GroupItem[], start: string | undefined = START) => ({
  items,
  names: items.map(({ recipe }) => recipe!),
  start,
});

describe("moveWords", () => {
  const push = (items: GroupItem[], at = 0) => {
    const change = pushMeal(items, at, START);
    return change.ok
      ? moveWords(said(items), change)
      : refusedWords(said(items), change);
  };

  it("says each day that changed, and a day more", () => {
    expect(push([row("Chili", 1), row("Cornbread", 1), row("Tacos", 2)])).toBe(
      "Monday is Chili and Cornbread now. Tuesday is Tacos now. The plan runs a day longer.",
    );
  });

  it("names a meal that isn't dinner, and leftovers", () => {
    expect(
      push([
        row("Chili", 1, "lunch", { cook: "c1" }),
        row("Chili", 1, "dinner", { from: "c1" }),
        row("Soup", 4),
      ]),
    ).toBe("Monday lunch is Chili now. Monday has the leftover Chili.");
  });

  it("says why it can't, and what can", () => {
    const week = DAYS.map(
      (day) => ({ recipe: `${day} dish`, label: day }) as GroupItem,
    );
    const change = pushMeal(week, 0);
    expect(change.ok ? "" : refusedWords(said(week, undefined), change)).toBe(
      "Every day after it is taken. Swap it with another day instead.",
    );
  });
});

describe("dishWords", () => {
  const items = [
    row("Chili", 1, "dinner", { cook: "c1" }),
    row("Chili", 3, "lunch", { from: "c1" }),
    row("Chili Mac", 4, "dinner", { cook: "c2", from: "c1" }),
  ];

  it("says what a skipped dish leaves", () => {
    expect(
      dishWords(said(items), 0, skipDish(items, 0, { start: START })),
    ).toBe(
      "Chili is off the plan, and so are its leftovers. It was to go into Chili Mac too.",
    );
    expect(
      dishWords(
        said(items),
        0,
        skipDish(items, 0, { start: START, leftovers: "cook" }),
      ),
    ).toContain("Chili is skipped and cooked on Tuesday instead.");
  });

  it("says when a cook now makes more than is eaten", () => {
    expect(
      dishWords(said(items), 1, skipDish(items, 1, { start: START })),
    ).toBe(
      "The leftover Chili is off the plan. Chili still makes 6 portions, and 4 are eaten now.",
    );
  });

  it("names both dishes of a trade", () => {
    expect(
      dishWords(said(items), 0, replaceDish(items, 0, "stew"), "Stew"),
    ).toBe(
      "Stew instead of Chili. Its leftovers take the place of Chili's. It was to go into Chili Mac too.",
    );
  });
});

describe("swapDays", () => {
  it("lists every other day at that meal, the free ones too", () => {
    const items = [row("Chili", 1), row("Toast", 2, "lunch"), row("Tacos", 3)];
    expect(swapDays(said(items), 0)).toEqual([
      { day: 2, name: "Monday", rows: [] },
      { day: 3, name: "Tuesday", rows: [2] },
    ]);
    const change = swapMeals(items, 0, 3, START);
    expect(change.ok && moveWords(said(items), change)).toBe(
      "Tuesday is Chili now. Sunday is Tacos now.",
    );
  });
});
