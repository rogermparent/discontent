// The leftovers page and a recipe's own leftovers. The actions are stood in
// for; `leftovers.test.ts` runs the real ones.

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const actions = vi.hoisted(() => ({
  putAwayLeftover: vi.fn(),
  changeLeftover: vi.fn(),
  ateLeftover: vi.fn(),
  forgetLeftover: vi.fn(),
  shiftLeftover: vi.fn(),
}));
vi.mock("recipe-editor/controller/actions/leftovers", () => actions);
vi.mock("next/navigation", () => ({
  usePathname: () => "/leftovers",
  useSearchParams: () => new URLSearchParams(),
}));

import { LeftoversPage } from "../websites/recipe-website/editor/src/leftovers/LeftoversPage";
import { RecipeLeftovers } from "../websites/recipe-website/editor/src/leftovers/RecipeLeftovers";
import { localDay } from "recipe-website-common/util/cookedEntry";
import {
  leftoverView,
  type LeftoverEntry,
} from "recipe-website-common/util/leftovers";

const TODAY = "2026-12-22";
const DAL: LeftoverEntry = {
  id: "a",
  recipe: "dal",
  name: "Dal",
  made: "2026-12-20",
  place: "fridge",
  portions: 3,
};
const STEW: LeftoverEntry = {
  id: "b",
  name: "Beef stew",
  made: "2026-08-01",
  place: "freezer",
  portions: 1,
};
const row = (entry: LeftoverEntry, today = TODAY) => ({
  ...leftoverView(
    entry,
    today,
    entry.recipe ? { name: entry.name } : undefined,
  ),
  picture: null,
});
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  for (const action of Object.values(actions)) {
    action.mockReset().mockResolvedValue({ ok: true });
  }
  sessionStorage.clear();
});

describe("the leftovers page", () => {
  it("says so when there is nothing", () => {
    render(<LeftoversPage entries={[]} today={TODAY} />);
    expect(screen.getByText(/^Nothing put away/)).toBeVisible();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });

  it("lists the fridge and the freezer, each with its day and who says so", () => {
    render(<LeftoversPage entries={[row(DAL), row(STEW)]} today={TODAY} />);
    const fridge = screen.getByRole("region", { name: "In the fridge" });
    expect(fridge).toHaveTextContent("Eat by Thu, Dec 24");
    expect(fridge).toHaveTextContent("3 portions · made Sun, Dec 20");
    expect(fridge).toHaveTextContent(
      "The USDA says 3 to 4 days in the fridge.",
    );
    expect(within(fridge).getByRole("link", { name: "Dal" })).toHaveAttribute(
      "href",
      "/recipe/dal",
    );
    const freezer = screen.getByRole("region", { name: "In the freezer" });
    expect(freezer).toHaveTextContent("Was best by Nov 1");
    expect(freezer).toHaveTextContent(
      "FoodSafety.gov says 2 to 3 months in the freezer.",
    );
    expect(within(freezer).queryByRole("link")).toBeNull();
  });

  it("marks today, tomorrow and too late", () => {
    const { rerender } = render(
      <LeftoversPage entries={[row(DAL, "2026-12-24")]} today="2026-12-24" />,
    );
    const until = () => screen.getByTestId("leftover-until");
    expect(until()).toHaveTextContent("Eat by today");
    expect(until()).toHaveAttribute("data-status", "soon");
    rerender(
      <LeftoversPage entries={[row(DAL, "2026-12-25")]} today="2026-12-25" />,
    );
    expect(until()).toHaveTextContent("Its last day was Thu, Dec 24");
    expect(until()).toHaveAttribute("data-status", "late");
  });

  it("eats one, and Undo puts it back as it was", async () => {
    render(<LeftoversPage entries={[row(DAL)]} today={TODAY} />);
    press("Ate one portion of Dal");
    expect(await screen.findByText("Dal: 2 portions left.")).toBeVisible();
    expect(actions.ateLeftover).toHaveBeenCalledExactlyOnceWith("a", false);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Undo" })).toHaveFocus(),
    );
    press("Undo");
    expect(await screen.findByText("Put back.")).toBeVisible();
    expect(actions.putAwayLeftover).toHaveBeenCalledExactlyOnceWith(DAL);
  });

  it("offers one button for the last portion", async () => {
    render(<LeftoversPage entries={[row(STEW)]} today={TODAY} />);
    expect(screen.queryByRole("button", { name: /^Ate one/ })).toBeNull();
    press("Ate all of Beef stew");
    expect(await screen.findByText("Beef stew is eaten.")).toBeVisible();
    expect(actions.ateLeftover).toHaveBeenCalledExactlyOnceWith("b", true);
  });

  it("moves between the two on the cook's own day", async () => {
    render(<LeftoversPage entries={[row(DAL)]} today={TODAY} />);
    press("Move Dal to the freezer");
    expect(await screen.findByText("Dal is in the freezer.")).toBeVisible();
    expect(actions.shiftLeftover).toHaveBeenCalledExactlyOnceWith(
      "a",
      "freezer",
      localDay(),
    );
  });

  it("says why a tap failed, on its row", async () => {
    actions.ateLeftover.mockResolvedValue({ error: "Another change" });
    render(<LeftoversPage entries={[row(DAL)]} today={TODAY} />);
    press("Ate all of Dal");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Another change",
    );
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("edits, clears a day set by hand, and removes", async () => {
    render(
      <LeftoversPage
        entries={[row({ ...DAL, eatBy: "2026-12-30" })]}
        today={TODAY}
      />,
    );
    press("Edit Dal");
    const ownDay = screen.getByLabelText("Your own last day (optional)");
    expect(ownDay).toHaveValue("2026-12-30");
    /* A move is its own button. */
    expect(screen.queryByLabelText("Freezer")).toBeNull();
    fireEvent.change(ownDay, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Portions"), {
      target: { value: "2" },
    });
    press("Save");
    await waitFor(() =>
      expect(actions.changeLeftover).toHaveBeenCalledExactlyOnceWith("a", {
        portions: 2,
        made: "2026-12-20",
        eatBy: null,
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Edit Dal" })).toHaveFocus(),
    );
    press("Edit Dal");
    press("Remove");
    expect(await screen.findByText("Removed Dal.")).toBeVisible();
  });

  it("adds something with no recipe", async () => {
    render(<LeftoversPage entries={[]} today={TODAY} />);
    press("Add leftovers");
    fireEvent.change(screen.getByLabelText("What is it?"), {
      target: { value: "Takeout rice" },
    });
    fireEvent.click(screen.getByLabelText("Freezer"));
    press("Save");
    expect(await screen.findByText("Put away.")).toBeVisible();
    expect(actions.putAwayLeftover).toHaveBeenCalledExactlyOnceWith({
      name: "Takeout rice",
      portions: 2,
      place: "freezer",
      made: localDay(),
    });
  });

  it("names the pages the days come from", () => {
    render(<LeftoversPage entries={[]} today={TODAY} />);
    expect(
      screen.getByRole("link", { name: /Leftovers and Food Safety/ }),
    ).toHaveAttribute("href", expect.stringContaining("fsis.usda.gov"));
  });
});

describe("a recipe's leftovers", () => {
  it("offers only the button when there are none", () => {
    render(<RecipeLeftovers recipe="dal" leftovers={[]} today={TODAY} />);
    expect(screen.getByRole("button", { name: "Add leftovers" })).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says what is left and puts more away", async () => {
    render(
      <RecipeLeftovers recipe="dal" leftovers={[row(DAL)]} today={TODAY} />,
    );
    expect(
      screen.getByRole("link", { name: "3 portions in the fridge" }),
    ).toHaveAttribute("href", "/leftovers");
    press("Add leftovers");
    /* The recipe says what it is. */
    expect(screen.queryByLabelText("What is it?")).toBeNull();
    press("Save");
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(actions.putAwayLeftover).toHaveBeenCalledExactlyOnceWith({
      recipe: "dal",
      portions: 2,
      place: "fridge",
      made: localDay(),
    });
  });
});
