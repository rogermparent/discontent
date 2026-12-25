import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PartyDrink } from "../websites/recipe-website/common/util/partyAmounts";
import { PartyPlanner } from "../websites/recipe-website/editor/src/drinkParty/PartyPlanner";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));

const fluid = (qty: number) => ({
  parts: [
    {
      qty,
      unit: "fl oz",
      family: "us-volume" as const,
      ounces: true as const,
    },
  ],
});
const DRINKS: PartyDrink[] = [
  {
    id: "gimlet",
    name: "Gimlet",
    zeroProof: false,
    glasses: 1,
    needs: [
      { kind: "bottle", key: "gin", name: "gin", amount: fluid(2) },
      { kind: "fruit", key: "lime", juice: 1 },
    ],
  },
];
const CHOICES = [
  {
    slug: "gimlet",
    name: "Gimlet",
    menuName: "Gimlet",
    in: ["Gin"],
    meta: [],
    zeroProof: false,
  },
];
const add = vi.fn(async (_list: string, input: unknown) => ({
  added: (input as { items: string[] }).items,
}));
const show = () =>
  render(
    <PartyPlanner
      choices={CHOICES}
      drinks={DRINKS}
      made={{}}
      add={add as never}
    />,
  );
const type = async (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, value);
};
const buying = () => screen.getByTestId("party-buy");

afterEach(async () => {
  const over = screen.queryByRole("button", { name: "Start over" });
  if (over) await userEvent.click(over);
  cleanup();
  localStorage.clear();
  add.mockClear();
});

describe("planning a party's drinks", () => {
  it("goes from people and hours to the shopping list", async () => {
    show();
    expect(screen.getByTestId("party-total")).toHaveTextContent(
      "60 drinks in all: about 5 each",
    );
    await type("People", "20");
    await type("Not drinking alcohol", "4");
    await type("Hours", "3");
    expect(screen.getByTestId("party-total")).toHaveTextContent(
      "80 drinks in all, 16 without alcohol: about 4 each",
    );
    expect(buying()).toHaveTextContent("16 cans soft drinks");

    await userEvent.click(
      within(buying()).getByRole("checkbox", { name: /beer/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Add 6 to the shopping list" }),
    );
    expect(add).toHaveBeenCalledWith("main", {
      items: [
        "5 bottles wine",
        "2 bottles spirits",
        "3 liters mixers",
        "3 limes",
        "16 cans soft drinks",
        "40 lb ice",
      ],
    });
    expect(screen.getByTestId("shopping-add-result")).toHaveTextContent(
      "6 items added to the shopping list.",
    );
  });

  it("serves his own drinks, and keeps the party over a reload", async () => {
    show();
    for (const name of ["Wine", "Beer", "Spirits and mixers"]) {
      await userEvent.click(
        screen.getByRole("button", { name: `Take off ${name}` }),
      );
    }
    expect(
      screen.getByText("Nothing with alcohol is being served."),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Add your own drinks" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Add Gimlet" }));
    expect(buying()).toHaveTextContent("5 bottles gin (for 120 oz)");
    expect(buying()).toHaveTextContent("60 limes (for 60 oz of juice)");

    await type("How many Gimlet", "50");
    expect(
      screen.getByText(/10 drinks with alcohol short of what the hours/),
    ).toBeVisible();
    cleanup();
    show();
    expect(screen.getByLabelText("How many Gimlet")).toHaveValue("50");
    await userEvent.click(
      screen.getByRole("button", { name: /Back to an even share/ }),
    );
    expect(screen.getByLabelText("How many Gimlet")).toHaveValue("60");
  });

  it("says whose the amounts are and lets each be changed", async () => {
    show();
    const rules = screen.getByTestId("party-rules");
    expect(within(rules).getAllByRole("link")).toHaveLength(3);
    await type("Pounds of ice each", "1.5");
    expect(buying()).toHaveTextContent("18 lb ice");
    await type("Pounds of ice each", "lots");
    expect(screen.getByLabelText("Pounds of ice each")).toBeInvalid();
    expect(buying()).toHaveTextContent("18 lb ice");
    await userEvent.click(
      screen.getByRole("button", { name: "Back to these rules" }),
    );
    expect(buying()).toHaveTextContent("24 lb ice");
  });
});
