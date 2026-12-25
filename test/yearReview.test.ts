// @vitest-environment node
//
// `/year/<year>`'s pure half (`common/controller/yearReview.ts`): which year
// and month a row is in, what is new, which plans a year had, and that the
// public site has no year pages unless the owner turned them on.

import type { TermTree } from "@discontent/cms/taxonomies/tree";
import { describe, expect, it } from "vitest";
import {
  YEAR_PAGES_ENV,
  exportTimeZone,
  yearPagesPublic,
} from "../websites/recipe-website/common/config/yearPages";
import {
  YEAR_MONTH_PHOTOS,
  YEAR_SOURCE_LIMIT,
  currentReviewYear,
  reviewYears,
  yearDay,
  yearReview,
  type YearGroupRow,
  type YearRecipeRow,
} from "../websites/recipe-website/common/controller/yearReview";
import {
  dayInZone,
  parseTimeZone,
  systemTimeZone,
} from "../websites/recipe-website/common/util/timeZone";
import { exportBuildEnv } from "../websites/recipe-website/editor/controller/exportEnv";

const NEW_YORK = "America/New_York";

function treeOf(
  terms: Array<[slug: string, parent?: string, aliases?: string[]]>,
): TermTree {
  const tree: TermTree = {};
  for (const [slug, parent, aliases] of terms) {
    tree[slug] = {
      label: slug[0].toUpperCase() + slug.slice(1),
      ...(parent ? { parent } : {}),
      ...(aliases ? { aliases } : {}),
      children: terms
        .filter(([, under]) => under === slug)
        .map(([child]) => child),
    };
  }
  return tree;
}

const TREE = treeOf([
  ["cuisine"],
  ["thai", "cuisine", ["siamese"]],
  ["mexican", "cuisine"],
  ["american", "cuisine"],
  ["cajun", "american"],
  ["drink"],
  ["negroni", "drink"],
  ["margarita", "drink"],
  ["shaken", "drink"],
  ["spirit"],
  ["gin", "spirit"],
  ["holidays"],
  ["christmas", "holidays"],
  ["halloween", "holidays"],
  ["new-years-day", "holidays"],
  ["picnics", "holidays"],
]);

let made = 0;
function recipe(
  date: string,
  rest: Partial<YearRecipeRow> = {},
): YearRecipeRow {
  made += 1;
  const slug = rest.slug ?? `recipe-${made}`;
  return { slug, name: slug, date: Date.parse(date), ...rest };
}

function plan(
  slug: string,
  date: string,
  rest: Partial<YearGroupRow> = {},
): YearGroupRow {
  return {
    slug,
    name: slug,
    date: Date.parse(date),
    kind: "meal-plan",
    itemCount: 2,
    ...rest,
  };
}

const review = (
  recipes: YearRecipeRow[],
  groups: YearGroupRow[] = [],
  year = 2026,
) => yearReview({ year, recipes, groups, tree: TREE, timeZone: NEW_YORK });

describe("which day a row is on", () => {
  it("reads a moment on the reader's calendar, not UTC's", () => {
    /* 8 pm on New Year's Eve in New York is already January in UTC. */
    const eve = Date.parse("2027-01-01T01:00:00Z");
    expect(yearDay(eve, NEW_YORK)).toEqual({ year: 2026, month: 12, day: 31 });
    expect(yearDay(eve, "UTC").year).toBe(2027);
    expect(review([recipe("2027-01-01T01:00:00Z")]).months[11].count).toBe(1);
  });

  it("counts New Year's Eve the same on a server on UTC and one in New York", () => {
    const rows = [
      recipe("2026-12-31T23:30:00Z"),
      /* 7:30 pm and 11:59 pm in New York, then midnight. */
      recipe("2027-01-01T00:30:00Z"),
      recipe("2027-01-01T04:59:00Z"),
      recipe("2027-01-01T05:00:00.001Z"),
    ];
    const before = process.env.TZ;
    const counts = (timeZone?: string) =>
      ["UTC", NEW_YORK].map((machine) => {
        process.env.TZ = machine;
        return yearReview({
          year: 2026,
          recipes: rows,
          groups: [],
          tree: TREE,
          timeZone,
        }).months[11].count;
      });
    try {
      expect(counts(NEW_YORK)).toEqual([3, 3]);
      expect(counts("UTC")).toEqual([1, 1]);
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it("opens the owner's year while UTC is already in the next", () => {
    const at = Date.parse("2027-01-01T01:00:00Z");
    expect(dayInZone(at, NEW_YORK)).toEqual({ year: 2026, month: 12, day: 31 });
    expect(dayInZone(at, "UTC")).toEqual({ year: 2027, month: 1, day: 1 });
    const rows = [recipe("2027-01-01T00:30:00Z")];
    expect(reviewYears(rows, [], dayInZone(at, NEW_YORK), NEW_YORK)).toEqual([
      2026,
    ]);
  });

  it("takes only a real time zone", () => {
    expect(parseTimeZone(" America/New_York ")).toBe(NEW_YORK);
    for (const value of ["", "  ", "Mars/Olympus", 5, null, undefined]) {
      expect(parseTimeZone(value)).toBeUndefined();
    }
  });

  it("reads a date given as a day as that day anywhere", () => {
    expect(yearDay(Date.parse("2026-01-01T00:00:00Z"), NEW_YORK)).toEqual({
      year: 2026,
      month: 1,
      day: 1,
    });
  });
});

describe("the years there are", () => {
  it("lists years with a recipe or a plan, newest first, none to come", () => {
    expect(
      reviewYears(
        [recipe("2024-05-05T12:00:00Z"), recipe("2026-05-05T12:00:00Z")],
        [plan("a", "2025-05-05"), plan("b", "2027-01-01")],
        { year: 2026 },
        NEW_YORK,
      ),
    ).toEqual([2026, 2025, 2024]);
  });

  it("opens the year just over in January, and this year after", () => {
    const years = [2027, 2026, 2024];
    const on = (year: number, month: number) =>
      currentReviewYear(years, { year, month, day: 1 });
    expect(on(2026, 12)).toBe(2026);
    expect(on(2027, 1)).toBe(2026);
    expect(on(2027, 2)).toBe(2027);
    expect(on(2026, 1)).toBe(2024);
    expect(currentReviewYear([2026], { year: 2026, month: 1, day: 5 })).toBe(
      2026,
    );
    expect(
      currentReviewYear([], { year: 2026, month: 1, day: 5 }),
    ).toBeUndefined();
  });
});

describe("the recipes", () => {
  it("counts dishes and drinks, by month, in the year only", () => {
    const found = review([
      recipe("2025-12-31T12:00:00Z"),
      recipe("2026-02-01T12:00:00Z"),
      recipe("2026-02-02T12:00:00Z", { tags: ["drink"] }),
      /* A drink's name puts it under Drinks without the root's own tag. */
      recipe("2026-07-02T12:00:00Z", { tags: ["negroni"] }),
      recipe("2027-02-02T12:00:00Z"),
    ]);
    expect(found).toMatchObject({ recipes: 3, dishes: 1, drinks: 2 });
    expect(found.months.map((month) => month.count)).toEqual([
      0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0,
    ]);
  });

  it("spreads a month's photos over it and counts the rest", () => {
    const days = Array.from({ length: 20 }, (_, index) =>
      recipe(`2026-10-${String(index + 1).padStart(2, "0")}T12:00:00Z`, {
        slug: `day-${index + 1}`,
        image: "a.png",
      }),
    );
    const october = review([...days, recipe("2026-10-09T13:00:00Z")]).months[9];
    expect(october.count).toBe(21);
    expect(october.photos).toHaveLength(YEAR_MONTH_PHOTOS);
    expect(october.photos[0].slug).toBe("day-1");
    expect(october.photos.at(-1)?.slug).toBe("day-20");
    expect(new Set(october.photos.map((photo) => photo.slug)).size).toBe(
      YEAR_MONTH_PHOTOS,
    );
    expect(october.morePhotos).toBe(20 - YEAR_MONTH_PHOTOS);
  });

  it("ranks sites by host under their usual name, and sums up the rest", () => {
    const at = "2026-03-03T12:00:00Z";
    const found = review([
      recipe(at, { sourceHost: "a.example", sourceName: "Alpha" }),
      recipe(at, { sourceHost: "a.example", sourceName: "Alpha" }),
      recipe(at, { sourceHost: "a.example", sourceName: "alpha.example" }),
      ...Array.from({ length: YEAR_SOURCE_LIMIT + 1 }, (_, index) =>
        recipe(at, { sourceHost: `s${index}.example` }),
      ),
      recipe(at),
    ]);
    expect(found.sources[0]).toEqual({
      host: "a.example",
      name: "Alpha",
      count: 3,
    });
    expect(found.sources).toHaveLength(YEAR_SOURCE_LIMIT);
    expect(found).toMatchObject({
      sourceCount: YEAR_SOURCE_LIMIT + 2,
      otherSources: 2,
      unsourced: 1,
    });
  });

  it("names the longest and quickest dish, never a drink or one with no time", () => {
    const at = "2026-03-03T12:00:00Z";
    const found = review([
      recipe(at, { slug: "stew", totalTime: 200 }),
      recipe(at, { slug: "eggs", prepTime: 5, cookTime: 5 }),
      recipe(at, { slug: "toast" }),
      recipe(at, { slug: "shot", totalTime: 1, tags: ["drink"] }),
    ]);
    expect(found.longest).toMatchObject({ slug: "stew", minutes: 200 });
    expect(found.quickest).toMatchObject({ slug: "eggs", minutes: 10 });
    expect(review([recipe(at, { totalTime: 5 })]).longest).toBeUndefined();
  });
});

describe("what is new", () => {
  it("is a cuisine with a recipe this year and none before", () => {
    const found = review([
      recipe("2025-01-05T12:00:00Z", { tags: ["mexican"] }),
      recipe("2026-01-05T12:00:00Z", { tags: ["mexican"] }),
      recipe("2026-03-05T12:00:00Z", { slug: "larb", tags: ["thai"] }),
      /* An alias counts as the term it names. */
      recipe("2026-02-05T12:00:00Z", { slug: "satay", tags: ["siamese"] }),
      recipe("2027-02-05T12:00:00Z", { tags: ["thai"] }),
    ]);
    expect(found.newCuisines).toEqual([
      {
        slug: "thai",
        label: "Thai",
        count: 2,
        first: { slug: "satay", name: "satay" },
      },
    ]);
  });

  it("names a new cuisine once, at the widest new term", () => {
    const cajun = recipe("2026-01-05T12:00:00Z", { tags: ["cajun"] });
    expect(review([cajun]).newCuisines.map((term) => term.slug)).toEqual([
      "american",
    ]);
    expect(
      review([
        cajun,
        recipe("2025-01-05T12:00:00Z", { tags: ["american"] }),
      ]).newCuisines.map((term) => term.slug),
    ).toEqual(["cajun"]);
  });

  it("lists new drinks by name, never a style, and the spirits of drinks only", () => {
    const found = review([
      recipe("2025-01-05T12:00:00Z", { tags: ["drink", "margarita"] }),
      recipe("2026-01-05T12:00:00Z", {
        tags: ["drink", "negroni", "gin", "shaken"],
      }),
      recipe("2026-01-06T12:00:00Z", { tags: ["drink", "margarita"] }),
      recipe("2026-01-07T12:00:00Z", { tags: ["gin"] }),
    ]);
    expect(found.newDrinks.map((term) => term.slug)).toEqual(["negroni"]);
    expect(found.spirits).toEqual([{ slug: "gin", label: "Gin", count: 1 }]);
  });
});

describe("the plans", () => {
  it("gives a holiday's plan the year of the holiday it was for", () => {
    const groups = [
      /* Saved after the day: 2025's Christmas. */
      plan("leftovers", "2026-01-02T15:00:00Z", { tags: ["christmas"] }),
      plan("dinner", "2026-12-25", { tags: ["christmas"] }),
      plan("party", "2026-10-31", { tags: ["halloween"] }),
      /* Made this year for next year's day. */
      plan("brunch", "2026-12-22T15:00:00Z", { tags: ["new-years-day"] }),
      plan("park", "2026-06-01", { tags: ["picnics"] }),
      plan("week", "2026-03-02"),
      plan("favourites", "2026-03-03", { kind: "collection" }),
    ];
    const found = review([], groups);
    expect(
      found.holidays.map(({ slug, forYear, plans }) => [
        slug,
        forYear,
        plans.map((each) => each.slug),
      ]),
    ).toEqual([
      ["halloween", undefined, ["party"]],
      ["christmas", undefined, ["dinner"]],
      ["new-years-day", 2027, ["brunch"]],
      ["picnics", undefined, ["park"]],
    ]);
    expect(found.holidayPlans).toBe(4);
    expect(found.otherPlans.map((each) => each.slug)).toEqual(["week"]);

    const next = review([], groups, 2027);
    expect(next.holidays.map((holiday) => holiday.slug)).toEqual([
      "new-years-day",
    ]);
    expect(next.holidays[0].forYear).toBeUndefined();
  });
});

describe("an empty or untagged book", () => {
  it("has nothing to say, and doesn't fail", () => {
    const found = yearReview({
      year: 2026,
      recipes: [recipe("2026-01-05T12:00:00Z", { tags: ["thai"] })],
      groups: [],
      tree: null,
    });
    expect(found).toMatchObject({
      recipes: 1,
      drinks: 0,
      newCuisines: [],
      holidays: [],
      spirits: [],
    });
  });
});

describe("the public site's switch", () => {
  it("is off unless the owner turned it on", async () => {
    const list = async () => [];
    for (const settings of [{}, { shareYearOnExport: false }]) {
      const env = await exportBuildEnv(settings, list);
      expect(env[YEAR_PAGES_ENV]).toBe("");
      expect(yearPagesPublic(env)).toBe(false);
    }
    expect(yearPagesPublic({})).toBe(false);
    expect(yearPagesPublic({ [YEAR_PAGES_ENV]: "0" })).toBe(false);
    const on = await exportBuildEnv({ shareYearOnExport: true }, list);
    expect(yearPagesPublic(on)).toBe(true);
  });

  it("builds on the owner's calendar, else this machine's", async () => {
    const list = async () => [];
    expect(
      exportTimeZone(await exportBuildEnv({ timeZone: NEW_YORK }, list)),
    ).toBe(NEW_YORK);
    expect(exportTimeZone(await exportBuildEnv({}, list))).toBe(
      systemTimeZone(),
    );
    expect(exportTimeZone({})).toBeUndefined();
  });
});
