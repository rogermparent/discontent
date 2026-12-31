// Rewind's page: the list as it was, what is different now, and Put back.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Timeline } from "@discontent/cms/git/timelineView";
import { normalizeShoppingSettings } from "recipe-website-common/util/shoppingTypes";
import type { ShoppingItem } from "recipe-website-common/util/shoppingTypes";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { ShoppingRewind } =
  await import("../websites/recipe-website/editor/src/shoppingRewind/ShoppingRewind");

const EGGS = "01eggs000000";
const MILK = "01milk000000";
const line = (id: string, text: string, checked?: true): ShoppingItem => ({
  id,
  text,
  manual: true,
  ...(checked ? { checked } : {}),
});
const eggs = line(EGGS, "6 eggs");
const milk = line(MILK, "1 gallon milk");
const save = (n: number, changes: Timeline["saves"][number]["changes"]) => ({
  id: `save${n}`,
  parents: n > 1 ? [`save${n - 1}`] : [],
  at: Date.UTC(2027, 0, n, 12),
  by: "Maya",
  changes,
});
/** Eggs and milk, milk ticked, then everything cleared. */
const timeline: Timeline = {
  saves: [
    save(1, [
      [`item/${EGGS}`, "e1"],
      [`item/${MILK}`, "m1"],
    ]),
    save(2, [[`item/${MILK}`, "m2"]]),
    save(3, [
      [`item/${EGGS}`, null],
      [`item/${MILK}`, null],
    ]),
  ],
  versions: {
    e1: { ...eggs },
    m1: { ...milk },
    m2: { ...line(MILK, "1 gallon milk", true) },
  } as Timeline["versions"],
  starts: {},
  more: false,
};

const putBack = vi.fn();
function open(
  items: ShoppingItem[] = [],
  history = timeline,
  archived = false,
) {
  render(
    <ShoppingRewind
      list={{ id: "main", name: "Main list", archived }}
      main
      timeline={history}
      current={{
        items,
        settings: normalizeShoppingSettings(undefined),
        merges: [],
        layers: [],
        rules: [],
      }}
      putBack={putBack}
    />,
  );
}
const strip = () => screen.getByRole("slider", { name: "Go back in time" });
const goTo = (place: number) =>
  fireEvent.change(strip(), { target: { value: String(place) } });
const list = () => within(screen.getByTestId("rewind-list"));

beforeEach(() => {
  refresh.mockReset();
  putBack.mockReset();
  putBack.mockResolvedValue({ back: [eggs] });
});

describe("Rewind on the shopping list", () => {
  it("opens on now, and shows the list as it was along the strip", () => {
    open();
    expect(strip()).toHaveAttribute("aria-valuetext", "Now");
    expect(list().getByText(/The list is empty now/)).toBeInTheDocument();
    goTo(1);
    expect(list().getByText("6 eggs")).toBeInTheDocument();
    expect(
      within(list().getByRole("region", { name: "Ticked" })).getByText(
        "1 gallon milk",
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId("rewind-moment")).toHaveTextContent(
      "Ticked 1 gallon milk",
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to now" }));
    expect(strip()).toHaveAttribute("aria-valuetext", "Now");
  });

  it("puts one line back, says so and goes to now", async () => {
    open();
    goTo(1);
    fireEvent.click(screen.getByRole("button", { name: "Put back 6 eggs" }));
    expect(
      await screen.findByText("6 eggs is on the list again."),
    ).toBeVisible();
    expect(putBack).toHaveBeenCalledWith({ save: "save2", ids: [EGGS] });
    expect(refresh).toHaveBeenCalled();
    expect(strip()).toHaveAttribute("aria-valuetext", "Now");
  });

  it("puts back every line that was still to buy", async () => {
    open();
    goTo(0);
    fireEvent.click(screen.getByRole("button", { name: "Put back all 2" }));
    expect(
      await screen.findByText("2 lines are on the list again."),
    ).toBeVisible();
    expect(putBack.mock.calls[0][0].save).toBe("save1");
    expect([...putBack.mock.calls[0][0].ids].sort()).toEqual([EGGS, MILK]);
  });

  it("offers nothing for a line that is there to buy, and says what is ticked", () => {
    open([eggs, line(MILK, "1 gallon milk", true)]);
    goTo(0);
    expect(
      screen.queryByRole("button", { name: "Put back 6 eggs" }),
    ).toBeNull();
    expect(list().getByText("Ticked now")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Put back 1 gallon milk" }),
    ).toBeInTheDocument();
  });

  it("says why nothing was put back, and stays where it is", async () => {
    putBack.mockResolvedValue({ error: "Busy: try again.", code: "busy" });
    open();
    goTo(0);
    fireEvent.click(screen.getByRole("button", { name: "Put back 6 eggs" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Busy");
    expect(strip()).not.toHaveAttribute("aria-valuetext", "Now");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("only looks at a deleted list", () => {
    open([], timeline, true);
    goTo(0);
    expect(screen.queryByRole("button", { name: /Put back/ })).toBeNull();
  });

  it("has nothing to go back to with one change or none", () => {
    open([], { saves: [], versions: {}, starts: {}, more: false });
    expect(screen.getByText(/Nothing to go back to yet/)).toBeVisible();
    expect(screen.queryByRole("slider")).toBeNull();
  });
});
