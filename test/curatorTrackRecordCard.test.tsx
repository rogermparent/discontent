import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { TrackRecordCard } from "../websites/recipe-website/editor/src/curator/TrackRecordCard";

/* R34 on /curator/history: how much of the curator's work was kept. */
describe("TrackRecordCard", () => {
  it("says it in a sentence, by kind, and month by month", () => {
    render(
      <TrackRecordCard
        record={{
          since: "2026-11-20",
          months: [
            {
              month: "2026-12",
              kinds: {
                recipes: { kept: 6, skipped: 2, auto: 3 },
                plans: { changed: 1 },
              },
            },
            { month: "2026-11", kinds: { recipes: { kept: 1 } } },
          ],
        }}
      />,
    );
    const card = screen.getByRole("region", { name: "How much you kept" });
    expect(card.textContent).toContain(
      "You kept 7 of the 10 changes the curator offered, changed 1 first and skipped 2. Counted since 20 November 2026.",
    );
    const rows = within(
      within(card).getByRole("list", { name: "By kind" }),
    ).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "New recipesKept 7, skipped 2",
      "Meal plansChanged 1",
    ]);
    expect(
      [...rows[0].querySelectorAll("[data-share]")].map((bar) =>
        bar.getAttribute("data-share"),
      ),
    ).toEqual(["kept", "skipped"]);
    expect(card.textContent).toContain("It imported 3 recipes on its own");
    expect(card.querySelector("details")?.textContent).toContain(
      "December 2026: kept 6, changed 1, skipped 2",
    );
  });

  it("shows nothing before anything was decided", () => {
    const { container } = render(<TrackRecordCard record={{ months: [] }} />);
    expect(container.innerHTML).toBe("");
  });
});
