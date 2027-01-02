// @vitest-environment node
import { rm } from "fs-extra";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import {
  foldLine,
  planCalendarOffer,
  planEvents,
  planIcs,
  type IcsPlan,
} from "recipe-website-common/util/planIcs";
import type { PlanRowView } from "recipe-website-common/util/planPage";
import type { GroupItem } from "recipe-website-common/controller/types";
import { GET } from "../websites/recipe-website/editor/src/app/(recipes)/group/[slug]/calendar/route";
import * as groups from "../websites/recipe-website/editor/controller/curation/groups";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";

/* The cached readers fix their directory when they load. */
const { contentDirectory } = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const dir = fs.mkdtempSync(`${os.tmpdir()}/plan-ics-`);
  process.env.CONTENT_DIRECTORY = dir;
  return { contentDirectory: dir };
});

/* No Next render here: the cached readers read. */
vi.mock("next/cache", async (original) => ({
  ...(await original<object>()),
  unstable_cache: (read: unknown) => read,
}));

const NYE = Date.UTC(2026, 11, 31);
const NOW = Date.UTC(2026, 11, 25, 4, 15);

type Row = Partial<GroupItem> & {
  name?: string | null;
  prep?: NonNullable<PlanRowView["recipe"]>["prep"];
  picked?: string;
};

function plan(rows: Row[], rest: Partial<IcsPlan> = {}): IcsPlan {
  return {
    slug: "new-years-eve",
    name: "New Year's Eve",
    date: NYE,
    rows: rows.map(({ name = "Chili", prep, picked, ...item }): PlanRowView => {
      const slug = (name ?? "gone").toLowerCase().replace(/ /g, "-");
      return {
        item: { recipe: slug, ...item } as GroupItem,
        ...(name === null
          ? { missing: "Recipe not found: gone" }
          : {
              recipe: {
                slug,
                name,
                date: 0,
                ingredientCount: 1,
                drink: false,
                times: { extras: [] },
                ...(prep ? { prep } : {}),
              } as unknown as PlanRowView["recipe"],
            }),
        ...(picked ? { variation: { label: picked } } : {}),
      };
    }),
    ...rest,
  };
}

/** An ics text's lines, unfolded. */
const unfolded = (text: string) => text.replace(/\r\n /g, "").split("\r\n");

describe("a plan's events", () => {
  it("is one, by the plan's name, for a plan of one day", () => {
    expect(
      planEvents(
        plan([
          { name: "Ham", label: "Main", scale: "2" },
          {
            name: "Linzer Cookies",
            picked: "pistachios",
            note: "Chill\nfirst",
          },
          { name: null },
        ]),
      ),
    ).toEqual([
      {
        uid: "plan-new-years-eve-0@recipe-website",
        day: "2026-12-31",
        title: "New Year's Eve",
        lines: ["Main: Ham (2×)", "Linzer Cookies (pistachios). Chill first"],
      },
    ]);
  });

  it("is one a day, by its dishes, for a week", () => {
    const events = planEvents(
      plan(
        [
          { name: "Fish Tacos", label: "Sat · dinner" },
          { name: "Chili", label: "Thu · dinner" },
          { name: "Cornbread", label: "Thu · dinner" },
          { name: "Slaw", label: "Thu" },
          { name: "Greens", label: "Thu" },
          { name: "Granola", label: "Extras" },
        ],
        { name: "Week of Dec 31" },
      ),
    );
    expect(events.map(({ day, title }) => [day, title])).toEqual([
      ["2026-12-31", "Chili, Cornbread and 2 more"],
      ["2027-01-02", "Fish Tacos"],
    ]);
    /* A dish the plan gives no day isn't lost. */
    expect(events[0].lines).toEqual([
      "Week of Dec 31",
      "Dinner: Chili",
      "Dinner: Cornbread",
      "Slaw",
      "Greens",
      "No day set: Granola",
    ]);
    expect(events[1].lines).toEqual(["Week of Dec 31", "Dinner: Fish Tacos"]);
  });

  it("reads a whole-day plan by its meals, leftovers said", () => {
    const events = planEvents(
      plan(
        [
          { name: "Chili", day: 1, meal: "dinner", cook: "c1", scale: "2" },
          { name: "Oats", day: 1, meal: "breakfast" },
          { name: "Chili", day: 2, meal: "lunch", from: "c1", scale: "2" },
        ],
        {
          days: {
            days: [
              {
                meals: [
                  { meal: "breakfast", rows: [1] },
                  { meal: "dinner", rows: [0] },
                ],
              },
              { meals: [{ meal: "lunch", rows: [2] }] },
            ],
            cooking: [],
          } as unknown as IcsPlan["days"],
        },
      ),
    );
    expect(events.map(({ lines }) => lines.slice(1))).toEqual([
      ["Breakfast: Oats", "Dinner: Chili (2×)"],
      ["Lunch: Chili (leftovers)"],
    ]);
  });

  it("falls on the holiday, for a plan filed under one with no date set", () => {
    const events = planEvents(
      plan([{}], {
        date: Date.UTC(2026, 11, 20, 12),
        holiday: { slug: "christmas", label: "Christmas", rule: "christmas" },
      }),
      { now: NOW },
    );
    expect(events.map(({ day }) => day)).toEqual(["2026-12-25"]);
  });

  it("makes none for a plan with no day, or nothing left on it", () => {
    const undated = plan([{}], { date: Date.UTC(2026, 11, 20, 12) });
    expect(planEvents(undated, { now: NOW })).toEqual([]);
    expect(planCalendarOffer(undated, NOW)).toBeUndefined();
    expect(planEvents(plan([{ name: null }]))).toEqual([]);
    expect(planCalendarOffer(plan([{ name: null }]))).toBeUndefined();
    expect(planCalendarOffer(plan([{}]))).toEqual({ prep: false });
  });

  it("keeps its ids through a new date and a rename", () => {
    const ids = (made: IcsPlan) => planEvents(made).map(({ uid }) => uid);
    const rows: Row[] = [
      { name: "A", day: 1 },
      { name: "B", day: 3 },
    ];
    const before = ids(plan(rows));
    expect(before).toHaveLength(2);
    expect(ids(plan(rows, { date: NYE + 7 * 86_400_000 }))).toEqual(before);
    expect(
      ids(plan(rows, { slug: "party", formerSlugs: ["new-years-eve", "nye"] })),
    ).toEqual(before);
  });

  it("adds the days to start things, only when asked", () => {
    const made = plan([
      {
        name: "Linzer Cookies",
        prep: [
          { kind: "chill", overnight: true, step: 2 },
          { kind: "rest", min: 60, step: 4 },
        ],
      },
    ]);
    expect(planEvents(made)).toHaveLength(1);
    expect(planCalendarOffer(made)).toEqual({ prep: true });
    expect(planEvents(made, { prep: true })).toEqual([
      {
        uid: "prep-new-years-eve--1@recipe-website",
        day: "2026-12-30",
        title: "Start today: Linzer Cookies",
        lines: [
          "For New Year's Eve",
          "Linzer Cookies: Chill overnight (step 2)",
        ],
      },
      expect.objectContaining({ day: "2026-12-31", title: "New Year's Eve" }),
    ]);
  });
});

describe("the calendar text", () => {
  const event = {
    uid: "plan-x-0@recipe-website",
    day: "2026-12-31",
    title: "Ham, rolls; and a \\ pie",
    lines: ["Main: Ham", "Rolls"],
  };

  it("is an all-day event that ends the next day and keeps the day free", () => {
    const text = planIcs([event], {
      now: NOW,
      url: "https://r.example/group/x",
    });
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(unfolded(text)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//recipe-website//Meal plan//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:plan-x-0@recipe-website",
      "DTSTAMP:20261225T041500Z",
      `SEQUENCE:${NOW / 60_000}`,
      "DTSTART;VALUE=DATE:20261231",
      "DTEND;VALUE=DATE:20270101",
      "SUMMARY:Ham\\, rolls\\; and a \\\\ pie",
      "DESCRIPTION:Main: Ham\\nRolls\\n\\nhttps://r.example/group/x",
      "URL:https://r.example/group/x",
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("lets no text start a line of its own", () => {
    const text = planIcs(
      [{ ...event, title: "Ham\r\nEND:VEVENT\u0007", lines: ["a\rb"] }],
      { now: NOW },
    );
    expect(text.match(/^END:VEVENT/gm)).toHaveLength(1);
    expect(text).toContain("SUMMARY:Ham\\nEND:VEVENT \r\n");
    expect(text).toContain("DESCRIPTION:a\\nb\r\n");
  });

  it("folds long lines at 75 octets, never inside a character", () => {
    const line = `DESCRIPTION:${"Crème brûlée 🍮 ".repeat(20)}`;
    const folded = foldLine(line);
    for (const part of folded.split("\r\n")) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
      expect(part).not.toContain("\ufffd");
    }
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });
});

describe("GET /group/<slug>/calendar", () => {
  beforeAll(async () => {
    await createRecipe(
      { contentDirectory },
      {
        name: "Dill Rolls",
        ingredients: ["3 cups flour"],
        instructions: [{ text: "Chill the dough overnight. Bake 20 minutes." }],
      },
    );
  });

  afterAll(async () => {
    await closeCachedEnvironments();
    await rm(contentDirectory, { recursive: true, force: true });
  });

  const make = (name: string, date?: number) =>
    groups.createGroup(
      { contentDirectory },
      {
        name,
        kind: "meal-plan",
        ...(date === undefined ? {} : { date }),
        items: [{ recipe: "dill-rolls", label: "Bread" }] as never,
      },
      { force: true },
    );
  const get = (slug: string, query = "", headers = {}) =>
    GET(
      new Request(`http://localhost:3000/group/${slug}/calendar${query}`, {
        headers,
      }),
      { params: Promise.resolve({ slug }) },
    );

  it("answers a dated plan's file, its link on the address asked", async () => {
    const { slug } = await make("New Year's Eve", NYE);
    const response = await get(slug, "?prep=1", {
      "x-forwarded-host": "cook.example:8443",
      "x-forwarded-proto": "https",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/calendar; charset=utf-8",
    );
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="${slug}.ics"`,
    );
    const lines = unfolded(await response.text());
    expect(lines).toContain("DTSTART;VALUE=DATE:20261231");
    expect(lines).toContain("DTSTART;VALUE=DATE:20261230");
    expect(lines).toContain("SUMMARY:Start today: Dill Rolls");
    expect(lines).toContain(`URL:https://cook.example:8443/group/${slug}`);
    expect(lines.join("\n")).toContain("Bread: Dill Rolls");
  });

  it("gives no link for a host that isn't one", async () => {
    const { slug } = await make("Eve", NYE);
    const response = await get(slug, "", {
      "x-forwarded-host": "a.example/x?y",
    });
    const text = await response.text();
    expect(text).toContain("SUMMARY:Eve");
    expect(text).not.toContain("URL:");
  });

  it("says so for a plan with no day", async () => {
    const { slug } = await make("Some day");
    const response = await get(slug);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("no day set");
  });
});
