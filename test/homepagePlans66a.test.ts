// @vitest-environment node
//
// 66a: the homepage's plans (Roger, 2026-12-18: "For each holiday, show all
// plans tagged with that holiday made in the latest year (e.g. all 2026
// Christmas tagged or all 2025 if no Christmas tag in 2026) and plans that
// have an explicit date show up in order along with holiday groups") — the
// latest year's pick, a holiday's subtree, a plan's span, and the day's
// order of holidays and dated plans, a plan both dated and tagged shown once.

import { describe, expect, it } from "vitest";
import type { GroupListEntry } from "../websites/recipe-website/common/controller/groupPaginationConfig";
import {
  PLAN_LIMIT,
  datedCandidates,
  datedEntry,
  explicitShape,
  holidayPlanYears,
  planDay,
  planSpan,
  planYear,
  upcomingPlans,
  type DayPlan,
} from "../websites/recipe-website/common/controller/homepagePlans";
import {
  holidayPlans,
  holidaysOfPlan,
} from "../websites/recipe-website/common/controller/homepageHolidayPlans";
import {
  homepageDay,
  type DayFeast,
} from "../websites/recipe-website/common/controller/homepageDay";

const at = (year: number, month: number, day: number) =>
  Date.UTC(year, month - 1, day, 12);

function group(
  slug: string,
  date: number,
  kind: GroupListEntry["kind"] = "meal-plan",
): GroupListEntry {
  return { slug, date, name: slug, kind, itemCount: 3, groupCount: 0 };
}

describe("a holiday's plans: by year (67a replaced the latest year's)", () => {
  const dec17 = { year: 2026, month: 12, day: 17 };
  const slugs = (rows: GroupListEntry[]) => rows.map((plan) => plan.slug);

  it("takes every 2026 plan first, newest first, and the latest earlier year's", () => {
    const picked = holidayPlanYears(
      [
        group("baking-2025", at(2025, 12, 1)),
        group("dinner-2026", at(2026, 12, 20)),
        group("cookies-2026", at(2026, 12, 2)),
        group("eve-2024", at(2024, 12, 24)),
      ],
      "christmas",
      dec17,
    );
    expect(picked.year).toBe(2026);
    expect(slugs(picked.current)).toEqual(["dinner-2026", "cookies-2026"]);
    expect(picked.pastYear).toBe(2025);
    expect(slugs(picked.past)).toEqual(["baking-2025"]);
  });

  it("takes every 2025 plan as the past when none is from 2026", () => {
    const picked = holidayPlanYears(
      [
        group("baking-2025", at(2025, 12, 1)),
        group("eve-2025", at(2025, 12, 24)),
        group("eve-2024", at(2024, 12, 24)),
      ],
      "christmas",
      dec17,
    );
    expect(picked.current).toEqual([]);
    expect(picked.pastYear).toBe(2025);
    expect(slugs(picked.past)).toEqual(["eve-2025", "baking-2025"]);
  });

  it("has no past year and no plans when none is filed under it", () => {
    expect(holidayPlanYears([], "christmas", dec17)).toEqual({
      year: 2026,
      current: [],
      later: [],
      past: [],
    });
  });

  it("reads the year and the day in UTC, as the plan page does", () => {
    /* 31 December 23:30 UTC is New Year's Eve's plan, whatever the zone. */
    const late = Date.UTC(2025, 11, 31, 23, 30);
    expect(planYear(late)).toBe(2025);
    expect(planDay(late)).toBe("2025-12-31");
  });

  it("follows the holiday's subtree, and a group filed twice counts once", () => {
    const tree = {
      holidays: { label: "Holidays", children: ["christmas", "easter"] },
      christmas: {
        label: "Christmas",
        parent: "holidays",
        children: ["christmas-cookies"],
      },
      "christmas-cookies": {
        label: "Christmas Cookies",
        parent: "christmas",
        children: [],
      },
      easter: { label: "Easter", parent: "holidays", children: [] },
    };
    const cookies = group("cookie-swap", at(2026, 12, 12));
    const dinner = group("christmas-dinner", at(2025, 12, 25));
    const rows: Record<string, GroupListEntry[]> = {
      "christmas-cookies": [cookies],
      christmas: [dinner, cookies],
      easter: [group("easter-brunch", at(2026, 4, 5))],
    };
    const [christmas, easter] = holidayPlans({
      tree,
      holidays: ["christmas", "easter"],
      groupRows: (key) => rows[key],
    });
    /* The cookie swap, under a child term, is a Christmas plan. */
    expect(christmas.filed.map((plan) => plan.slug)).toEqual([
      "cookie-swap",
      "christmas-dinner",
    ]);
    expect(easter.filed.map((plan) => plan.slug)).toEqual(["easter-brunch"]);
    expect(
      holidaysOfPlan(
        "cookie-swap",
        ["christmas", "easter"],
        [christmas.filed, easter.filed],
      ),
    ).toEqual(["christmas"]);
    expect(
      holidaysOfPlan(
        "weeknights",
        ["christmas", "easter"],
        [christmas.filed, easter.filed],
      ),
    ).toEqual([]);
  });
});

describe("a dated plan's days", () => {
  it("is its date, through a whole-day plan's last day", () => {
    expect(planSpan(at(2026, 12, 21), [])).toEqual({
      start: "2026-12-21",
      end: "2026-12-21",
    });
    expect(
      planSpan(at(2026, 12, 28), [{ day: 1 }, { day: 7 }, { day: 3 }, {}]),
    ).toEqual({ start: "2026-12-28", end: "2027-01-03" });
  });

  it("counts a set date at render time, never the moment a plan was saved", () => {
    const dec17 = { year: 2026, month: 12, day: 17 };
    const entry = (date: number, end: string, wholeDay = false) => ({
      date,
      end,
      shape: explicitShape(date),
      wholeDay,
    });
    /* A form date of Dec 24 18:00 (UTC), rendered on Dec 17: shown. */
    expect(
      datedEntry(
        entry(Date.UTC(2026, 11, 24, 18), "2026-12-24"),
        Date.UTC(2026, 11, 17, 12),
        dec17,
      ),
    ).toBe(true);
    /* An undated save at Dec 17 10:00, rendered at 10:05: not shown. */
    expect(
      datedEntry(
        entry(Date.UTC(2026, 11, 17, 10), "2026-12-17"),
        Date.UTC(2026, 11, 17, 10, 5),
        dec17,
      ),
    ).toBe(false);
    /* The curator's day plan for Dec 17 (midnight UTC), rendered at 20:00:
     * shown until its day ends. */
    expect(
      datedEntry(
        entry(Date.parse("2026-12-17"), "2026-12-17"),
        Date.UTC(2026, 11, 17, 20),
        dec17,
      ),
    ).toBe(true);
    /* Whole days begun in a save's moment, not over: shown. */
    expect(
      datedEntry(
        entry(Date.UTC(2026, 11, 14, 9, 31), "2026-12-20", true),
        Date.UTC(2026, 11, 17, 12),
        dec17,
      ),
    ).toBe(true);
    /* A hand-set time earlier today, passed: off (a10's edge). */
    expect(
      datedEntry(
        entry(Date.UTC(2026, 11, 17, 9), "2026-12-17"),
        Date.UTC(2026, 11, 17, 12),
        dec17,
      ),
    ).toBe(false);
    /* The server's first render has no time: only day plans count. */
    expect(
      datedEntry(
        entry(Date.UTC(2026, 11, 24, 18), "2026-12-24"),
        undefined,
        dec17,
      ),
    ).toBe(false);
  });

  it("keeps the ones to come or on now, within the holidays' 180 days", () => {
    const dec17 = { year: 2026, month: 12, day: 17 };
    const plans: DayPlan[] = [
      {
        slug: "past",
        date: Date.parse("2026-12-01"),
        shape: true,
        start: "2026-12-01",
        end: "2026-12-07",
        holidays: [],
      },
      {
        slug: "running",
        date: Date.parse("2026-12-14"),
        shape: true,
        start: "2026-12-14",
        end: "2026-12-20",
        holidays: [],
      },
      {
        slug: "today",
        date: Date.parse("2026-12-17"),
        shape: true,
        start: "2026-12-17",
        end: "2026-12-17",
        holidays: [],
      },
      {
        slug: "soon",
        date: Date.parse("2026-12-21"),
        shape: true,
        start: "2026-12-21",
        end: "2026-12-27",
        holidays: [],
      },
      {
        slug: "far",
        date: Date.parse("2027-08-01"),
        shape: true,
        start: "2027-08-01",
        end: "2027-08-01",
        holidays: [],
      },
    ];
    expect(
      upcomingPlans(plans, dec17).map(({ slug, days, running }) => [
        slug,
        days,
        running,
      ]),
    ).toEqual([
      ["running", 0, true],
      ["today", 0, false],
      ["soon", 4, false],
    ]);
  });
});

describe("the day: holidays and dated plans in one order", () => {
  /* 17 December 2026: Christmas in 8 days, New Year's in 15, Valentine's 59. */
  const dec17 = { year: 2026, month: 12, day: 17 };
  const feasts: DayFeast[] = [
    {
      slug: "christmas",
      rule: "christmas",
      cards: [{ slug: "dessert", picks: ["cookies"] }],
      top: ["cookies"],
      plans: [{ slug: "christmas-baking", date: at(2026, 11, 20) }],
    },
    { slug: "new-years", rule: "new-years", cards: [], top: ["french-75"] },
    { slug: "valentines", rule: "valentines", cards: [], top: ["cake"] },
    { slug: "easter", rule: "easter", cards: [], top: ["ham"] },
  ];
  const base = {
    today: dec17,
    feasts,
    featured: [],
    featuredLimit: 6,
    fresh: [],
    freshLimit: 6,
  };
  const plan = (
    slug: string,
    start: string,
    end = start,
    holidays: string[] = [],
  ): DayPlan => ({
    slug,
    date: Date.parse(start),
    shape: true,
    start,
    end,
    holidays,
  });

  it("puts a plan before the next holiday first, one between holidays among Then", () => {
    const day = homepageDay({
      ...base,
      plans: [
        plan("week-of-the-21st", "2026-12-21", "2026-12-27"),
        plan("new-year-brunch-prep", "2026-12-30"),
        plan("past-week", "2026-12-07", "2026-12-13"),
      ],
    });
    expect(day.before.map((entry) => entry.slug)).toEqual(["week-of-the-21st"]);
    expect(day.next).toMatchObject({ slug: "christmas", days: 8 });
    expect(
      day.then.map((entry) => [entry.kind, entry.slug, entry.days]),
    ).toEqual([
      ["plan", "new-year-brunch-prep", 13],
      ["holiday", "new-years", 15],
      ["holiday", "valentines", 59],
    ]);
    expect(day.after).toMatchObject({ slug: "easter" });
  });

  it("shows a plan both dated and filed under a holiday once, under the holiday, first", () => {
    const day = homepageDay({
      ...base,
      plans: [
        plan("christmas-eve-2026", "2026-12-24", "2026-12-24", ["christmas"]),
      ],
      planGroup: "christmas-eve-2026",
    });
    expect(day.before).toEqual([]);
    expect(day.then.some((entry) => entry.slug === "christmas-eve-2026")).toBe(
      false,
    );
    expect(day.next!.plans).toEqual(["christmas-eve-2026", "christmas-baking"]);
    /* Shown above, so "On the plan" doesn't show it again. */
    expect(day.planShown).toBe(true);
  });

  it("shows a plan filed under two holidays on the page once, under the first", () => {
    const day = homepageDay({
      ...base,
      feasts: [
        {
          ...feasts[0],
          plans: [
            { slug: "holiday-baking", date: Date.parse("2026-12-20") },
            ...feasts[0].plans!,
          ],
        },
        {
          ...feasts[1],
          plans: [{ slug: "holiday-baking", date: Date.parse("2026-12-20") }],
        },
        feasts[2],
        feasts[3],
      ],
      plans: [
        plan("holiday-baking", "2026-12-20", "2026-12-20", [
          "christmas",
          "new-years",
        ]),
      ],
    });
    expect(day.next!.plans).toEqual(["holiday-baking", "christmas-baking"]);
    const newYears = day.then.find((entry) => entry.slug === "new-years");
    expect(newYears).toMatchObject({ kind: "holiday", plans: [] });
    /* No plan of its own left: its dishes show instead. */
    expect(newYears && "picks" in newYears && newYears.picks).toEqual([
      "french-75",
    ]);
  });

  it("gives a plan on a holiday's day its place after the holiday", () => {
    const day = homepageDay({
      ...base,
      plans: [plan("new-years-day-run", "2027-01-01")],
    });
    expect(day.then.map((entry) => entry.slug)).toEqual([
      "new-years",
      "new-years-day-run",
      "valentines",
    ]);
  });

  it("keeps a dated plan filed under a holiday further off as its own entry", () => {
    const day = homepageDay({
      ...base,
      plans: [plan("valentines-prep", "2027-02-13", "2027-02-13", ["easter"])],
    });
    expect(day.then.map((entry) => entry.slug)).toContain("valentines-prep");
  });

  it("drops a plan dated after the After that holiday, and keeps PLAN_LIMIT", () => {
    const later = homepageDay({
      ...base,
      plans: [plan("summer", "2027-05-01")],
    });
    expect(later.then.map((entry) => entry.slug)).not.toContain("summer");
    const many = homepageDay({
      ...base,
      plans: ["18", "19", "20", "21", "22", "23"].map((day) =>
        plan(`plan-${day}`, `2026-12-${day}`),
      ),
    });
    expect(many.before).toHaveLength(PLAN_LIMIT);
  });

  it("shows the plans when no holiday is within the window", () => {
    const day = homepageDay({
      ...base,
      feasts: [],
      plans: [plan("soon", "2026-12-21")],
    });
    expect(day.next).toBeUndefined();
    expect(day.before.map((entry) => entry.slug)).toEqual(["soon"]);
  });

  it("a holiday with plans shows no pictures; one without shows its dishes", () => {
    const day = homepageDay(base);
    expect(day.next!.plans).toEqual(["christmas-baking"]);
    expect(day.then[0]).toMatchObject({
      kind: "holiday",
      slug: "new-years",
      picks: ["french-75"],
      plans: [],
    });
  });
});

describe("the dated candidates the server reads (66a review)", () => {
  const midnight = (year: number, month: number, day: number) =>
    Date.UTC(year, month - 1, day);

  it("knows a set date by its shape, with no clock", () => {
    expect(explicitShape(midnight(2026, 12, 14))).toBe(true);
    expect(explicitShape(at(2026, 12, 14))).toBe(false);
    expect(explicitShape(Number.NaN)).toBe(false);
  });

  it("reads the latest-dated meal plans oldest first; saves and far-off plans crowd out no near one", () => {
    /* The index: newest date first, a dozen undated saves on top. */
    const saves = Array.from({ length: 12 }, (_, index) =>
      group(`saved-${index}`, at(2026, 12, 17) - index * 60_000),
    );
    const rows = [
      group("easter-2027", midnight(2027, 3, 28)),
      group("summer-2027", midnight(2027, 7, 4)),
      group("christmas-eve-dinner", Date.UTC(2026, 11, 24, 18)),
      group("week-of-dec-21", midnight(2026, 12, 21)),
      ...saves,
      group("a-collection", midnight(2026, 12, 10), "collection"),
      group("week-of-dec-7", midnight(2026, 12, 7)),
    ].sort((a, b) => b.date - a.date);
    const candidates = datedCandidates(rows);
    expect(candidates).toHaveLength(17);
    expect(candidates.map((row) => row.slug).slice(0, 2)).toEqual([
      "week-of-dec-7",
      "saved-11",
    ]);
    expect(candidates.at(-1)?.slug).toBe("summer-2027");
    /* The browser, at render time (Dec 17, 12:05): the saves are past,
     * the near plans stay, the summer is beyond the window. */
    const dec17 = { year: 2026, month: 12, day: 17 };
    const asPlans: DayPlan[] = candidates.map((row) => ({
      slug: row.slug,
      date: row.date,
      shape: explicitShape(row.date),
      start: planDay(row.date),
      end: planDay(row.date),
      holidays: [],
    }));
    expect(
      upcomingPlans(
        asPlans,
        dec17,
        undefined,
        Date.UTC(2026, 11, 17, 12, 5),
      ).map((plan) => plan.slug),
    ).toEqual(["week-of-dec-21", "christmas-eve-dinner", "easter-2027"]);
    /* The cap keeps the latest-dated, still oldest first. */
    expect(datedCandidates(rows, 2).map((row) => row.slug)).toEqual([
      "easter-2027",
      "summer-2027",
    ]);
  });
});
