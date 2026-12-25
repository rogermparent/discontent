import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GoesWithRows } from "recipe-website-common/components/View/GoesWith/GoesWithRows";
import { groupPrefill } from "recipe-website-common/controller/groupPrefill";

afterEach(cleanup);

const pick = (slug: string, name: string, why: string, detail?: string) => ({
  slug,
  name,
  why,
  detail,
  picture: null,
});

const rows = (startPlan: boolean) => (
  <GoesWithRows
    main={{ slug: "pernil", name: "Pernil" }}
    startPlan={startPlan}
    slots={[
      {
        slot: "side",
        picks: [
          pick(
            "rice",
            "Yellow Rice",
            "On two of your plans with this",
            "40 min",
          ),
          pick("mash", "Mashed Potatoes", "Both are Puerto Rican"),
        ],
      },
      { slot: "drink", picks: [pick("rickey", "Rickey", "Lime is in both")] },
    ]}
  />
);

describe("What goes with this", () => {
  it("shows a dish a slot with why, and Swap where there is another", () => {
    render(rows(false));
    expect(
      screen.getByRole("link", { name: /Yellow Rice/ }).textContent,
    ).toContain("Side · 40 minOn two of your plans with this");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Another side instead of Yellow Rice",
      }),
    );
    expect(screen.queryByText("Yellow Rice")).toBeNull();
    expect(screen.getByText("Both are Puerto Rican")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(
      "Side: Mashed Potatoes. Both are Puerto Rican.",
    );
    /* Round to the first again. */
    fireEvent.click(
      screen.getByRole("button", {
        name: "Another side instead of Mashed Potatoes",
      }),
    );
    expect(screen.getByText("Yellow Rice")).toBeTruthy();
  });

  it("starts a plan with the dishes shown, for the owner only", () => {
    const { rerender } = render(rows(false));
    expect(screen.queryByText(/Start a plan/)).toBeNull();
    rerender(rows(true));
    fireEvent.click(screen.getByRole("button", { name: /Another side/ }));
    const href = screen
      .getByRole("link", { name: "Start a plan with these 3" })
      .getAttribute("href")!;
    const query = new URL(href, "http://x").searchParams;
    expect(
      groupPrefill({
        name: query.getAll("name"),
        recipe: query.getAll("recipe"),
        label: query.getAll("label"),
      }),
    ).toEqual({
      name: "Pernil",
      items: [
        { recipe: "pernil", label: "Main" },
        { recipe: "mash", label: "Side" },
        { recipe: "rickey", label: "Drink" },
      ],
    });
  });
});
