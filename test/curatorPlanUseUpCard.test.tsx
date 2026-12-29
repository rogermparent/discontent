import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

/* R15 on the plan's card: the foods it uses up, each with its dishes. */

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

const { PlanDaysCard } =
  await import("../websites/recipe-website/editor/src/curator/PlanDaysCard");
type Days = Parameters<typeof PlanDaysCard>[0]["days"];

const days = (useUp?: Days["useUp"]): Days => ({
  start: "2026-12-07",
  people: 2,
  slots: ["dinner"],
  days: [
    {
      day: 1,
      date: "2026-12-07",
      weekday: "Mon",
      meals: [
        {
          meal: "dinner",
          dishes: [
            {
              slug: "green-lasagna",
              name: "Green Lasagna",
              portions: 2,
              cook: "c1",
              part: "main",
            },
          ],
        },
      ],
      totals: {},
      meets: {},
    },
  ],
  cooks: [
    {
      id: "c1",
      slug: "green-lasagna",
      name: "Green Lasagna",
      day: 1,
      meal: "dinner",
      portions: 2,
    },
  ],
  wishes: [],
  targets: [],
  shortfalls: [],
  assumed: [],
  ...(useUp ? { useUp } : {}),
});

describe("what a plan uses up, on its card", () => {
  it("names each food's dishes, and the foods nothing uses", () => {
    render(
      <PlanDaysCard
        days={days({
          used: [
            {
              food: "spinach",
              dishes: [
                { slug: "green-lasagna", name: "Green Lasagna", where: "Mon" },
              ],
            },
          ],
          unused: [{ food: "yogurt" }, { food: "quince", none: true }],
        })}
      />,
    );
    const section = screen.getByRole("region", { name: "Uses up" });
    expect(within(section).getByRole("listitem").textContent).toBe(
      "spinach: Green Lasagna (Mon)",
    );
    expect(section.textContent).toContain("Not used: yogurt.");
    expect(section.textContent).toContain("uses quince.");
  });

  it("is not there when nothing was asked", () => {
    render(<PlanDaysCard days={days()} />);
    expect(screen.queryByTestId("curator-plan-uses-up")).toBeNull();
  });
});
