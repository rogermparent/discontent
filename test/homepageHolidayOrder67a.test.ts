// @vitest-environment node
//
// 67a (Roger's a09): a holiday's plans by usefulness — this occurrence's
// year first, a later year's next (marked: a mistyped year), then the
// latest earlier year's, in the list when this year has none, else folded.
// "This year" is the year of the holiday's next occurrence on the reader's
// day (a05's "Start a <year> plan" uses it), and a plan made in the run-up
// to a holiday early the next year (New Year's) is that year's.

import { describe, expect, it } from "vitest";
import {
  PLAN_AFTER_DAYS,
  PLAN_LEAD_DAYS,
  holidayPlanYears,
  planOccurrenceYear,
  yearLeads,
  type DayPlan,
} from "../websites/recipe-website/common/controller/homepagePlans";
import {
  homepageDay,
  type DayFeast,
} from "../websites/recipe-website/common/controller/homepageDay";

/* A save moment: noon UTC, not a set day. */
const at = (year: number, month: number, day: number) =>
  Date.UTC(year, month - 1, day, 12);
/* A set day, as the curator writes one: midnight UTC. */
const on = (key: string) => Date.parse(key);
const plan = (slug: string, date: number) => ({ slug, date });
const slugs = (rows: Array<{ slug: string }>) => rows.map((row) => row.slug);

/* Thursday 17 December 2026: Christmas in 8 days, this year's. */
const dec17 = { year: 2026, month: 12, day: 17 };

describe("a holiday's plans by year", () => {
  it("this year only: all of them, newest first", () => {
    const years = holidayPlanYears(
      [plan("cookies", at(2026, 12, 2)), plan("dinner", at(2026, 12, 10))],
      "christmas",
      dec17,
    );
    expect(years.year).toBe(2026);
    expect(slugs(years.current)).toEqual(["dinner", "cookies"]);
    expect(years.later).toEqual([]);
    expect(years.past).toEqual([]);
    expect(years.pastYear).toBeUndefined();
  });

  it("next year only: none this year, the 2027 one a later year's", () => {
    const years = holidayPlanYears(
      [plan("dinner-typo", on("2027-12-25"))],
      "christmas",
      dec17,
    );
    expect(years.current).toEqual([]);
    expect(slugs(years.later)).toEqual(["dinner-typo"]);
    expect(years.past).toEqual([]);
  });

  it("both: this year's first, the later year's after it — never hidden by it", () => {
    const years = holidayPlanYears(
      [
        plan("dinner-typo", on("2027-12-24")),
        plan("dinner", at(2026, 12, 1)),
        plan("baking", at(2026, 11, 20)),
      ],
      "christmas",
      dec17,
    );
    expect(slugs(years.current)).toEqual(["dinner", "baking"]);
    expect(slugs(years.later)).toEqual(["dinner-typo"]);
  });

  it("past only: the latest earlier year's, every one of them", () => {
    const years = holidayPlanYears(
      [
        plan("eve-2024", at(2024, 12, 24)),
        plan("eve-2025", at(2025, 12, 24)),
        plan("baking-2025", at(2025, 11, 1)),
      ],
      "christmas",
      dec17,
    );
    expect(years.current).toEqual([]);
    expect(years.pastYear).toBe(2025);
    expect(slugs(years.past)).toEqual(["eve-2025", "baking-2025"]);
  });

  it("puts the dated plans filed under it first in their year", () => {
    const years = holidayPlanYears(
      [
        plan("dinner", at(2026, 12, 10)),
        plan("eve", on("2026-12-24")),
        plan("cookies", at(2026, 12, 2)),
      ],
      "christmas",
      dec17,
      ["eve"],
    );
    expect(slugs(years.current)).toEqual(["eve", "dinner", "cookies"]);
  });
});

describe("the New Year edge", () => {
  /* Friday 18 December 2026: New Year's Day is 1 January 2027. */
  const dec18 = { year: 2026, month: 12, day: 18 };

  it("this year is the next occurrence's: 2027 for New Year's on 18 December", () => {
    expect(holidayPlanYears([], "new-years", dec18).year).toBe(2027);
    /* Christmas the day after: next year's too. */
    expect(
      holidayPlanYears([], "christmas", { year: 2026, month: 12, day: 26 })
        .year,
    ).toBe(2027);
    /* On the day itself, still this one. */
    expect(
      holidayPlanYears([], "new-years", { year: 2027, month: 1, day: 1 }).year,
    ).toBe(2027);
  });

  it("a plan saved in the run-up to New Year's is that New Year's, one saved after it its own year's", () => {
    /* Saved 10 December 2026, for 1 January 2027. */
    expect(planOccurrenceYear(at(2026, 12, 10), "new-years")).toBe(2027);
    /* Saved 3 January 2026, after New Year's 2026 (what was cooked). */
    expect(planOccurrenceYear(at(2026, 1, 3), "new-years")).toBe(2026);
    /* Christmas: a plan saved 26 December 2025 is 2025's, not 2026's. */
    expect(planOccurrenceYear(at(2025, 12, 26), "christmas")).toBe(2025);
    /* 67a review: what was cooked, logged on 2 January 2026, is Christmas
     * 2025's — not this year's on 17 December 2026. */
    expect(PLAN_AFTER_DAYS).toBe(14);
    expect(planOccurrenceYear(at(2026, 1, 2), "christmas")).toBe(2025);
    expect(planOccurrenceYear(on("2026-01-08"), "christmas")).toBe(2025);
    expect(planOccurrenceYear(on("2026-01-09"), "christmas")).toBe(2026);
    /* A New Year's Eve plan saved at 8 pm in New York on 31 December 2026
     * is 1 January 2027, 01:00 in UTC: still New Year's Eve 2026's. */
    expect(planOccurrenceYear(Date.UTC(2027, 0, 1, 1), "new-years-eve")).toBe(
      2026,
    );
    /* Within the lead, and just past it. */
    expect(PLAN_LEAD_DAYS).toBe(180);
    expect(planOccurrenceYear(on("2026-07-05"), "new-years")).toBe(2027);
    expect(planOccurrenceYear(on("2026-07-04"), "new-years")).toBe(2026);
  });

  it("on 18 December a New Year's plan saved this month is this year's; last January's is the past", () => {
    const years = holidayPlanYears(
      [
        plan("brunch", at(2026, 12, 10)),
        plan("leftovers-log", at(2026, 1, 3)),
        plan("party-2026", at(2025, 12, 20)),
      ],
      "new-years",
      dec18,
    );
    expect(years.year).toBe(2027);
    expect(slugs(years.current)).toEqual(["brunch"]);
    /* Both served New Year's 2026. */
    expect(years.pastYear).toBe(2026);
    expect(slugs(years.past)).toEqual(["leftovers-log", "party-2026"]);
  });

  it("on 2 January the plan just used is the past, and the year to start is 2028", () => {
    const years = holidayPlanYears(
      [plan("brunch", at(2026, 12, 10))],
      "new-years",
      { year: 2027, month: 1, day: 2 },
    );
    expect(years.year).toBe(2028);
    expect(years.current).toEqual([]);
    expect(years.pastYear).toBe(2027);
  });
});

describe("a Christmas log from early January", () => {
  it("is last Christmas's past, never this year's", () => {
    const years = holidayPlanYears(
      [plan("what-we-cooked", at(2026, 1, 2))],
      "christmas",
      dec17,
    );
    expect(years.current).toEqual([]);
    expect(years.pastYear).toBe(2025);
    expect(slugs(years.past)).toEqual(["what-we-cooked"]);
  });
});

describe("the leads the server reads", () => {
  it("is each occurrence year's newest, newest year first", () => {
    const leads = yearLeads(
      [
        plan("eve-2024", at(2024, 12, 24)),
        plan("dinner-2026", at(2026, 12, 10)),
        plan("cookies-2026", at(2026, 12, 2)),
        plan("typo-2027", on("2027-12-25")),
        plan("baking-2025", at(2025, 11, 1)),
      ],
      "christmas",
    );
    expect(slugs(leads)).toEqual([
      "typo-2027",
      "dinner-2026",
      "baking-2025",
      "eve-2024",
    ]);
  });

  it("reads only the highest year and those from fromYear on (67a review)", () => {
    const rows = [
      plan("eve-2022", at(2022, 12, 24)),
      plan("eve-2023", at(2023, 12, 24)),
      plan("baking-2024", at(2024, 11, 1)),
      plan("dinner-2026", at(2026, 12, 10)),
    ];
    expect(slugs(yearLeads(rows, "christmas", 2024))).toEqual([
      "dinner-2026",
      "baking-2024",
    ]);
    /* The highest year always, however old. */
    expect(slugs(yearLeads(rows.slice(0, 2), "christmas", 2024))).toEqual([
      "eve-2023",
    ]);
  });
});

describe("the day: a holiday's list", () => {
  const christmas = (plans: DayFeast["plans"]): DayFeast => ({
    slug: "christmas",
    rule: "christmas",
    cards: [{ slug: "dessert", picks: ["cookies"] }],
    top: ["cookies"],
    plans,
  });
  const base = {
    today: dec17,
    featured: [],
    featuredLimit: 6,
    fresh: [],
    freshLimit: 6,
  };

  const filed = [
    plan("baking-2025", at(2025, 11, 1)),
    plan("eve-2025", at(2025, 12, 24)),
    plan("dinner-2026", at(2026, 12, 10)),
    plan("eve-2024", at(2024, 12, 24)),
  ];

  it("this year's listed, last year's folded and counted as shown", () => {
    const day = homepageDay({
      ...base,
      feasts: [christmas(filed)],
      featured: [{ key: "0-group-other", group: "weeknights" }],
    });
    expect(day.next?.plans).toEqual(["dinner-2026"]);
    expect(day.next?.planYears).toEqual({
      year: 2026,
      thisYear: true,
      current: 1,
      later: [],
      folded: ["eve-2025", "baking-2025"],
      pastYear: 2025,
    });
    expect(day.featured).toEqual(["0-group-other"]);
  });

  it("keeps a featured plan out of the fold: Featured shows it (67a review)", () => {
    const day = homepageDay({
      ...base,
      feasts: [christmas(filed)],
      featured: [{ key: "0-group-baking", group: "baking-2025" }],
    });
    expect(day.next?.planYears.folded).toEqual(["eve-2025"]);
    expect(day.featured).toEqual(["0-group-baking"]);
  });

  it("a plan filed under two holidays is still the second's plan for this year (67a review)", () => {
    /* 20 December 2026: Christmas 2026's and, in its run-up, New Year's
     * 2027's. The second holiday's own list drops it (shown above), but
     * it knows it has a plan this year: no "Start a 2027 plan", and its
     * past is New Year's 2026's, not an older year's. */
    const newYears: DayFeast = {
      slug: "new-years",
      rule: "new-years",
      cards: [],
      top: ["french-75"],
      plans: [
        plan("holiday-baking", at(2026, 12, 20)),
        plan("brunch-log", at(2026, 1, 2)),
        plan("party-2025", at(2024, 12, 30)),
      ],
    };
    const day = homepageDay({
      ...base,
      feasts: [christmas([plan("holiday-baking", at(2026, 12, 20))]), newYears],
    });
    expect(day.next?.plans).toEqual(["holiday-baking"]);
    const entry = day.then.find((row) => row.slug === "new-years");
    expect(entry).toMatchObject({
      kind: "holiday",
      plans: [],
      picks: ["french-75"],
      planYears: { year: 2027, thisYear: true, pastYear: 2026, folded: [] },
    });
  });

  it("no plan this year: a later year's marked first, then last year's, nothing folded", () => {
    const day = homepageDay({
      ...base,
      feasts: [
        christmas([
          plan("baking-2025", at(2025, 11, 1)),
          plan("dinner-typo", on("2027-12-25")),
        ]),
      ],
    });
    expect(day.next?.plans).toEqual(["dinner-typo", "baking-2025"]);
    expect(day.next?.planYears).toMatchObject({
      year: 2026,
      thisYear: false,
      current: 0,
      later: ["dinner-typo"],
      folded: [],
      pastYear: 2025,
    });
  });

  it("a dated plan filed under it leads this year's list, and a later year's dated plan still shows", () => {
    const eve: DayPlan = {
      slug: "eve",
      date: on("2026-12-24"),
      shape: true,
      start: "2026-12-24",
      end: "2026-12-24",
      holidays: ["christmas"],
    };
    const day = homepageDay({
      ...base,
      feasts: [
        christmas([
          plan("dinner", at(2026, 12, 10)),
          plan("next-year", on("2027-12-24")),
        ]),
      ],
      plans: [eve],
    });
    expect(day.next?.plans).toEqual(["eve", "dinner", "next-year"]);
    expect(day.next?.planYears.later).toEqual(["next-year"]);
  });
});
