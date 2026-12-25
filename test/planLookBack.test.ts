// @vitest-environment node
//
// 72b: when a finished plan is asked about, and what the next one starts with.

import { describe, expect, it } from "vitest";
import type { GroupItem } from "recipe-website-common/controller/types";
import { rowDays } from "recipe-website-common/util/planCalendar";
import {
  asksHowItWent,
  holidayDayIn,
  lookBackOf,
  nextHolidayYear,
  nextPlanItems,
  nextPlanLine,
  nextPlanName,
  nextScale,
  planInYear,
  planLastDay,
  planOverDay,
  type LookBackDish,
  type PlanLookBack,
} from "recipe-website-common/util/planLookBack";

const DINNER: GroupItem[] = [{ recipe: "roast" }, { recipe: "potatoes" }];
const at = (year: number, month: number, day: number, hour = 0) =>
  Date.UTC(year, month - 1, day, hour);
const back = (
  dishes: LookBackDish[],
  over: Partial<PlanLookBack> = {},
): PlanLookBack => ({ plan: "christmas", at: "2026-12-26", dishes, ...over });

describe("planOverDay", () => {
  it("is the holiday, the day set, or the last day of a whole-day plan", () => {
    const saved = at(2026, 11, 20, 15);
    expect(planOverDay({ date: saved, rule: "christmas" }, DINNER)).toBe(
      "2026-12-25",
    );
    expect(planOverDay({ date: at(2026, 12, 5) }, DINNER)).toBe("2026-12-05");
    /* Its own day, before the holiday's. */
    expect(
      planOverDay({ date: at(2026, 12, 5), rule: "christmas" }, DINNER),
    ).toBe("2026-12-05");
    expect(
      planOverDay({ date: at(2026, 12, 5) }, [
        { recipe: "a", day: 1 },
        { recipe: "b", day: 4 },
      ]),
    ).toBe("2026-12-08");
  });

  it("is the last tick where the plan says no day, or nothing", () => {
    const saved = at(2026, 11, 20, 15);
    expect(planOverDay({ date: saved }, DINNER)).toBeUndefined();
    expect(planOverDay({ date: saved }, DINNER, "2026-11-22")).toBe(
      "2026-11-22",
    );
  });

  it("never takes a holiday long past when the plan was made", () => {
    /* Saved in September: July 4th was two months ago. */
    expect(
      planOverDay(
        { date: at(2026, 9, 1, 9), rule: "independence-day" },
        DINNER,
      ),
    ).toBeUndefined();
    /* Saved two days after: the one just had. */
    expect(
      planOverDay({ date: at(2026, 12, 27, 9), rule: "christmas" }, DINNER),
    ).toBe("2026-12-25");
  });
});

describe("asksHowItWent", () => {
  it("asks from the day after, for a while", () => {
    const over = "2026-12-25";
    expect(asksHowItWent(over, "2026-12-25")).toBe(false);
    expect(asksHowItWent(over, "2026-12-26")).toBe(true);
    expect(asksHowItWent(over, "2027-01-24")).toBe(true);
    expect(asksHowItWent(over, "2027-01-25")).toBe(false);
    expect(asksHowItWent(undefined, "2026-12-26")).toBe(false);
  });
});

describe("lookBackOf", () => {
  it("finds a renamed plan's, and none from before this one was over", () => {
    const found = back([]);
    const plan = { slug: "xmas", formerSlugs: ["christmas"] };
    expect(lookBackOf([found], plan, "2026-12-25")).toBe(found);
    /* The same plan moved on to next year. */
    expect(lookBackOf([found], plan, "2027-12-25")).toBeUndefined();
    expect(lookBackOf([found], { slug: "easter" }, undefined)).toBeUndefined();
  });

  it("goes by the plan's own days, not by a dish ticked later", () => {
    const week = { date: at(2026, 12, 20, 15) };
    const items: GroupItem[] = [
      { recipe: "roast", label: "Mon" },
      { recipe: "beans", label: "Wed" },
    ];
    expect(planOverDay(week, items, "2026-12-30")).toBe("2026-12-30");
    expect(planLastDay(week, items)).toBeUndefined();
    const found = back([]);
    expect(
      lookBackOf([found], { slug: "christmas" }, planLastDay(week, items)),
    ).toBe(found);
  });
});

describe("planInYear", () => {
  const christmas = (date: number) => ({ date, rule: "christmas" });
  const moved = (date: number, items: GroupItem[], year = 2027) => {
    const next = planInYear(christmas(date), items, year)!;
    return {
      days: rowDays({ date: next.date }, next.items),
      labels: next.items.map(({ label }) => label),
      items: next.items,
    };
  };

  it("keeps a whole-day plan's days around the holiday", () => {
    const { days, labels, items } = moved(at(2026, 12, 23), [
      { recipe: "soup", day: 1, label: "Wed · dinner" },
      { recipe: "ham", day: 2, label: "THURSDAY" },
      { recipe: "roast", day: 3, label: "Fri 25 · dinner", cook: "c1" },
      { recipe: "roast", day: 4, from: "c1", note: "Leftovers from Fri" },
    ]);
    expect(days).toEqual([
      "2027-12-23",
      "2027-12-24",
      "2027-12-25",
      "2027-12-26",
    ]);
    expect(labels).toEqual([
      "Thu · dinner",
      "FRIDAY",
      "Sat 25 · dinner",
      undefined,
    ]);
    expect(items[3].note).toBe("Leftovers from Sat");
  });

  it("keeps day labels on their days, and other labels as they are", () => {
    const { days, labels } = moved(at(2026, 12, 24), [
      { recipe: "ham", label: "thu · dinner" },
      { recipe: "roast", label: "Fri · dinner" },
      { recipe: "salad", label: "Sun-dried tomatoes" },
    ]);
    expect(days.slice(0, 2)).toEqual(["2027-12-24", "2027-12-25"]);
    expect(labels).toEqual([
      "fri · dinner",
      "Sat · dinner",
      "Sun-dried tomatoes",
    ]);
  });

  it("ends an undated week on the holiday", () => {
    const { days, labels } = moved(at(2026, 11, 20, 15), [
      { recipe: "soup", label: "Wed" },
      { recipe: "roast", label: "Fri" },
    ]);
    expect(days).toEqual(["2027-12-23", "2027-12-25"]);
    expect(labels).toEqual(["Thu", "Sat"]);
  });

  it("is the holiday's day where nothing says another", () => {
    /* Undated, then dated the day it was saved, in the autumn. */
    expect(moved(at(2026, 11, 20, 15), DINNER).days[0]).toBe("2027-12-25");
    expect(moved(at(2026, 10, 3), DINNER).days[0]).toBe("2027-12-25");
    /* A cookie day keeps its distance; Thanksgiving moves with its week. */
    expect(moved(at(2026, 12, 12), DINNER, 2028).days[0]).toBe("2028-12-12");
    expect(
      planInYear({ date: at(2026, 11, 25), rule: "thanksgiving" }, DINNER, 2027)
        ?.date,
    ).toBe(at(2027, 11, 24));
    expect(planInYear({ date: at(2026, 12, 25) }, DINNER, 2027)).toBe(
      undefined,
    );
  });
});

describe("the next plan", () => {
  const items: GroupItem[] = [
    { recipe: "roast", label: "Mains", note: "Out at noon" },
    { recipe: "potatoes", scale: "2" },
    { recipe: "beans" },
    { recipe: "rolls" },
    { group: "cookies" },
  ];
  const names = {
    roast: "Prime Rib",
    potatoes: "Mashed Potatoes",
    beans: "Green Bean Casserole",
    rolls: "Rolls",
  };
  const answers = back([
    { row: "recipe:roast", recipe: "roast", answer: "again" },
    {
      row: "recipe:potatoes",
      recipe: "potatoes",
      answer: "change",
      amount: "less",
    },
    { row: "recipe:beans", recipe: "beans", answer: "skip" },
    { row: "recipe:rolls", recipe: "rolls", answer: "change", amount: "more" },
  ]);

  it("leaves out what was skipped and changes the amounts", () => {
    expect(nextPlanItems(items, answers)).toEqual([
      { recipe: "roast", label: "Mains", note: "Out at noon" },
      { recipe: "potatoes" },
      { recipe: "rolls", scale: "1 1/2" },
      { group: "cookies" },
    ]);
    expect(nextPlanItems(items)).toEqual(items);
  });

  it("says so in a line", () => {
    expect(nextPlanLine(items, answers, names)).toBe(
      "4 dishes, half the Mashed Potatoes, more Rolls, no Green Bean Casserole",
    );
    expect(nextPlanLine(items, undefined, names)).toBe("5 dishes");
    const many = back(
      ["roast", "potatoes", "beans", "rolls"].map((recipe) => ({
        row: `recipe:${recipe}`,
        recipe,
        answer: "skip" as const,
      })),
    );
    expect(nextPlanLine(items, many, names)).toBe(
      "1 dish, no Prime Rib, no Mashed Potatoes, no Green Bean Casserole, and 1 more change",
    );
  });

  it("ignores an answer about a dish the row no longer holds", () => {
    const swapped = back([{ row: "cook:c1", recipe: "stew", answer: "skip" }]);
    const week: GroupItem[] = [{ recipe: "chili", cook: "c1" }];
    expect(nextPlanItems(week, swapped)).toEqual(week);
  });

  it("takes a skipped cook's leftovers with it, and frees what used it", () => {
    const week: GroupItem[] = [
      { recipe: "chili", cook: "c1", day: 1 },
      { recipe: "chili", from: "c1", day: 2 },
      { recipe: "chili-mac", from: "c1", day: 3 },
    ];
    const skipped = back([{ row: "cook:c1", recipe: "chili", answer: "skip" }]);
    expect(nextPlanItems(week, skipped)).toEqual([
      { recipe: "chili-mac", day: 3 },
    ]);
  });

  it("scales by half, and by half again", () => {
    expect(nextScale(undefined, "less")).toBe("1/2");
    expect(nextScale("2", "less")).toBeUndefined();
    expect(nextScale("1/2", "more")).toBe("3/4");
    expect(nextScale("nonsense", "more")).toBe("1 1/2");
  });

  it("is named and dated for its year", () => {
    expect(nextPlanName("Christmas 2026", 2027)).toBe("Christmas 2027");
    expect(nextPlanName("Christmas", 2027)).toBe("Christmas 2027");
    expect(nextPlanName("Taco night 2026", 2026)).toBe("Taco night 2026 again");
    expect(holidayDayIn("christmas", 2027)).toBe("2027-12-25");
    expect(holidayDayIn(undefined, 2027)).toBeUndefined();

    const christmas = { date: at(2026, 12, 5), rule: "christmas" };
    expect(nextHolidayYear(christmas, "2026-12-06")).toBe(2027);
    expect(nextHolidayYear(christmas, "2026-12-26")).toBe(2027);
    /* Two years on, the coming one. */
    expect(nextHolidayYear(christmas, "2028-11-01")).toBe(2028);
    expect(nextHolidayYear({ date: 0 }, "2026-12-26")).toBeUndefined();
  });
});
