import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RoundMaker } from "../websites/recipe-website/editor/src/drinkRound/RoundMaker";
import type { RoundDrink } from "../websites/recipe-website/common/util/round";

window.scrollTo = vi.fn();

const x = (amount: string) => `<Multiplyable baseNumber="${amount}" />`;
const drink = (
  slug: string,
  name: string,
  line: string,
  rest: Partial<RoundDrink>,
): RoundDrink => ({
  slug,
  name,
  makes: 1,
  yield: "1 drink",
  glass: "coupe",
  ice: "up",
  garnish: "",
  fizzy: false,
  lines: [{ text: line, name: line.replace(/^.*oz /, "") }],
  first: [],
  steps: ["Mix it."],
  ...rest,
});
const DRINKS = [
  drink("daiquiri", "Daiquiri", `${x("2")} oz white rum`, { method: "shake" }),
  drink("negroni", "Negroni", `${x("1")} oz gin`, { method: "stir" }),
];
const CHOICES = DRINKS.map(({ slug, name }) => ({
  slug,
  name,
  menuName: name,
  in: [],
  meta: [],
  zeroProof: false,
}));
const show = () => render(<RoundMaker choices={CHOICES} drinks={DRINKS} />);

afterEach(async () => {
  /* The round is kept in the browser: each test starts with none. */
  const change = screen.queryByRole("button", { name: "New round" });
  if (change) await userEvent.click(change);
  cleanup();
  localStorage.clear();
});

describe("mixing a round", () => {
  it("counts drinks, then pours them stirred first, and keeps the ticks", async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Add Daiquiri" }));
    await user.click(screen.getByRole("button", { name: "One more Daiquiri" }));
    await user.click(screen.getByRole("button", { name: "Add Negroni" }));
    await user.click(screen.getByRole("button", { name: "Make all 3" }));

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Your round",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(screen.getByTestId("round-ready")).toHaveTextContent(
      "Get ready for 3 drinks",
    );
    const cards = screen.getAllByTestId("round-drink");
    expect(
      cards.map((card) => within(card).getByRole("heading").textContent),
    ).toEqual(["1 × Negroni", "2 × Daiquiri"]);
    const rum = within(cards[1]).getByRole("checkbox", {
      name: "4 oz white rum (2 oz each)",
    });
    await user.click(rum);
    expect(rum).toBeChecked();

    /* A locked phone or a reload comes back to it. */
    cleanup();
    show();
    expect(
      screen.getByRole("checkbox", { name: /^4 oz white rum/ }),
    ).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Same again" }));
    expect(
      screen.getByRole("checkbox", { name: /^4 oz white rum/ }),
    ).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Change the round" }));
    await user.click(screen.getByRole("button", { name: "One less Negroni" }));
    expect(
      within(screen.getByRole("list", { name: "The round" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Make all 2" }));
    await user.click(screen.getByRole("button", { name: "New round" }));
    expect(screen.getByText(/Nothing in it yet/)).toBeInTheDocument();
  });

  it("takes what guests sent, and says what it couldn't place", async () => {
    const user = userEvent.setup();
    show();
    await user.click(
      screen.getByRole("button", { name: "Paste what guests sent" }),
    );
    const field = screen.getByLabelText("What guests sent");
    await user.type(field, "hello");
    await user.click(screen.getByRole("button", { name: "Add to the round" }));
    expect(screen.getByRole("status")).toHaveTextContent(/no order in that/);
    await user.clear(field);
    await user.type(field, "Sam would like:\n2 × Negroni\n1 × Mai Tai");
    await user.click(screen.getByRole("button", { name: "Add to the round" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Added 2 drinks. Not among your drinks: Mai Tai.",
    );
    await user.click(screen.getByRole("button", { name: "Make all 2" }));
    expect(screen.getByTestId("round-drink")).toHaveTextContent("2 × Negroni");
  });
});
