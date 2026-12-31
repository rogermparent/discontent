//
// The next holiday on the homepage: with a plan it leads with that plan's
// recipes, and the holiday's own dishes are suggestions under them, never one
// the plan has. With no plan it is the menu by course, as it was.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import {
  Feasts,
  type FeastView,
  type PlanView,
} from "../websites/recipe-website/common/components/Homepage/Feasts";
import { HomeDayProvider } from "../websites/recipe-website/common/components/Homepage/HomeDay";
import { distinctLines } from "../websites/recipe-website/common/components/Homepage/planLines";
import {
  homepageDay,
  type DayFeast,
} from "../websites/recipe-website/common/controller/homepageDay";
import { mayLead } from "../websites/recipe-website/common/controller/homepagePlans";

const at = (year: number, month: number, day: number) =>
  Date.UTC(year, month - 1, day, 12);
const nov9 = { year: 2026, month: 11, day: 9 };
const lines = (...slugs: string[]) =>
  slugs.map((slug) => ({ href: `/recipe/${slug}`, name: slug, slug }));

describe("which plan leads the next holiday", () => {
  const thanksgiving: DayFeast = {
    slug: "thanksgiving",
    rule: "thanksgiving",
    cards: [
      { slug: "main", picks: ["turkey", "breast"] },
      { slug: "bread", picks: ["rolls"] },
      { slug: "drinks", picks: ["cider"] },
    ],
    top: ["turkey"],
  };
  const dayOf = (plans: DayFeast["plans"], extra = {}) =>
    homepageDay({
      today: nov9,
      feasts: [{ ...thanksgiving, plans }],
      featured: [],
      featuredLimit: 6,
      fresh: ["turkey", "soup"],
      freshLimit: 6,
      ...extra,
    });

  it("this year's, with suggestions it doesn't have", () => {
    const day = dayOf([
      { slug: "last", date: at(2025, 11, 20), lines: lines("breast") },
      {
        slug: "dinner",
        date: at(2026, 11, 1),
        lines: lines("turkey", "rolls"),
      },
    ]);
    expect(day.next!.lead).toBe("dinner");
    /* The turkey is on the plan, so another main; no other bread: none. */
    expect(day.next!.cards).toEqual([
      { slug: "main", pick: "breast" },
      { slug: "bread" },
      { slug: "drinks", pick: "cider" },
    ]);
    /* A recipe shows once on the page: the plan's not again under New. */
    expect(day.fresh).toEqual(["soup"]);
  });

  it("the latest earlier year's when this year has none", () => {
    const day = dayOf([
      { slug: "last", date: at(2025, 11, 20), lines: lines("breast") },
    ]);
    expect(day.next!.lead).toBe("last");
    expect(day.next!.planYears.pastYear).toBe(2025);
  });

  it("the one dated for the holiday before one saved later", () => {
    const eve = {
      slug: "eve",
      date: Date.parse("2026-11-25"),
      shape: true,
      start: "2026-11-25",
      end: "2026-11-25",
      holidays: ["thanksgiving"],
    };
    const day = dayOf(
      [
        { slug: "eve", date: eve.date, lines: lines("breast") },
        { slug: "typed-later", date: at(2026, 11, 26), lines: lines("rolls") },
      ],
      { plans: [eve] },
    );
    expect(day.next!.lead).toBe("eve");
    expect(day.next!.plans).toEqual(["eve", "typed-later"]);
  });

  it("none with no plan, or with one that has nothing on it", () => {
    const cards = [
      { slug: "main", pick: "turkey" },
      { slug: "bread", pick: "rolls" },
      { slug: "drinks", pick: "cider" },
    ];
    expect(dayOf([]).next).toMatchObject({ cards, plans: [] });
    expect(dayOf([]).next).not.toHaveProperty("lead");
    const empty = dayOf([{ slug: "dinner", date: at(2026, 11, 1), lines: [] }]);
    expect(empty.next).toMatchObject({ cards, plans: ["dinner"] });
    expect(empty.next).not.toHaveProperty("lead");
  });

  it("the server draws pictures for the plans that may lead, and no more", () => {
    const rows = [
      { slug: "y2024", date: at(2024, 11, 1) },
      { slug: "y2025", date: at(2025, 11, 1) },
      { slug: "y2026", date: at(2026, 11, 1) },
      { slug: "typo", date: at(2027, 11, 1) },
    ];
    const may = (from: typeof rows) => [...mayLead(from, "thanksgiving", nov9)];
    expect(may(rows)).toEqual(["y2026", "typo"]);
    expect(may(rows.slice(0, 2))).toEqual(["y2025"]);
    expect(may([])).toEqual([]);
  });

  it("lists a recipe once, whatever its scale", () => {
    expect(
      distinctLines([
        { href: "/recipe/ham" },
        { href: "/recipe/ham?scale=2" },
        { href: "/group/ham" },
      ]),
    ).toEqual([{ href: "/recipe/ham" }, { href: "/group/ham" }]);
  });
});

describe("Next up on the page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 9, 12));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const feast: FeastView = {
    slug: "thanksgiving",
    rule: "thanksgiving",
    label: "Thanksgiving",
    counts: "3 dishes",
    cards: [
      { slug: "main", label: "Mains", count: 2, picks: ["turkey", "breast"] },
      { slug: "bread", label: "Breads", count: 1, picks: ["rolls"] },
    ],
    also: [],
    top: ["turkey"],
    plans: [],
  };
  const plan = (count: number): PlanView => ({
    slug: "dinner",
    name: "Thanksgiving Dinner",
    count: `${count} recipes`,
    date: at(2026, 11, 1),
    start: "2026-11-01",
    end: "2026-11-01",
    lines: [
      { ...lines("turkey")[0], name: "Roast Turkey", label: "Mains" },
      ...lines(...Array.from({ length: count - 1 }, (_, i) => `side-${i}`)),
    ],
  });
  const show = (plans: PlanView[], showShopping = false) => {
    const feasts = [{ ...feast, plans: plans.map((one) => one.slug) }];
    const views = Object.fromEntries(plans.map((one) => [one.slug, one]));
    render(
      <HomeDayProvider
        serverDay="2026-11-09"
        feasts={feasts}
        planViews={views}
        plans={[]}
        featured={[]}
        featuredLimit={6}
        fresh={[]}
        freshLimit={6}
        thumbs={{}}
        cards={{}}
        names={{
          turkey: "Roast Turkey",
          breast: "Turkey Breast",
          rolls: "Rolls",
        }}
      >
        <Feasts feasts={feasts} plans={views} showShopping={showShopping} />
      </HomeDayProvider>,
    );
    return screen.getByTestId("next-feast");
  };

  it("leads with the plan's recipes, then more ideas from the menu", () => {
    const next = show([plan(3)]);
    const dishes = within(
      within(next).getByRole("list", { name: "On Thanksgiving Dinner" }),
    ).getAllByRole("link");
    expect(dishes.map((link) => link.getAttribute("href"))).toEqual([
      "/recipe/turkey",
      "/recipe/side-0",
      "/recipe/side-1",
    ]);
    expect(dishes[0]).toHaveTextContent("MainsRoast Turkey");
    expect(within(next).queryAllByTestId("feast-course")).toEqual([]);
    const ideas = within(next).getByTestId("feast-suggestions");
    expect(
      within(ideas)
        .getAllByRole("listitem")
        .map((item) => within(item).getByRole("link").getAttribute("href")),
    ).toEqual(["/recipe/breast", "/recipe/rolls"]);
    expect(ideas).toHaveTextContent("Turkey Breast · Rolls");
    /* The plan first in the page, then the ideas. */
    expect(
      dishes[2].compareDocumentPosition(ideas) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(next).getByRole("link", { name: "Open the plan" }),
    ).toHaveAttribute("href", "/group/dinner");
    /* Three recipes: nothing to unfold. The shopping list is the editor's. */
    expect(within(next).queryByRole("button")).toBeNull();
    expect(
      within(next).queryByRole("link", { name: /shopping list/ }),
    ).toBeNull();
  });

  it("unfolds a long plan on a phone, and says how many are left past twelve", () => {
    const next = show([plan(14)], true);
    const dishes = () => within(next).getAllByTestId("lead-dish");
    const folded = () =>
      dishes().filter((dish) => dish.className.includes("hidden")).length;
    expect(dishes()).toHaveLength(12);
    expect(folded()).toBe(6);
    expect(next).toHaveTextContent("and 2 more on the plan");
    const more = within(next).getByRole("button", { name: "Show 6 more" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(folded()).toBe(0);
    expect(more).toHaveTextContent("Show fewer");
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(
      within(next).getByRole("link", { name: "Put it on the shopping list" }),
    ).toHaveAttribute("href", "/group/dinner#plan-shopping-heading");
  });

  it("is the menu by course with no plan", () => {
    const next = show([]);
    expect(within(next).getAllByTestId("feast-course")).toHaveLength(2);
    expect(within(next).queryByTestId("feast-suggestions")).toBeNull();
    expect(within(next).queryAllByTestId("lead-dish")).toEqual([]);
  });
});
