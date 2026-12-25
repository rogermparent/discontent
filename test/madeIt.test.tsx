// 71f: "Made it" on the recipe page and at the end of the cook view. The
// actions are stood in for; `cooked.test.ts` runs the real ones.

import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const actions = vi.hoisted(() => ({
  logCooked: vi.fn(),
  changeCooked: vi.fn(),
  forgetCooked: vi.fn(),
}));
vi.mock("recipe-editor/controller/actions/cooked", () => actions);
vi.mock("recipe-editor/controller/actions/cookedOnce", () => ({}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/recipe/pie",
  useSearchParams: () => new URLSearchParams(),
}));

import {
  CookedLog,
  MadeItAfterCooking,
} from "../websites/recipe-website/editor/src/cooked/MadeIt";
import { FocusViewButton } from "recipe-website-common/components/View/FocusView";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import { TimersProvider } from "recipe-website-common/components/View/Timers";
import { UnitProvider } from "recipe-website-common/components/View/Units";
import { localDay } from "recipe-website-common/util/cookedEntry";

const ENTRIES = [
  { id: "b", recipe: "pie", name: "Pie", date: "2026-12-12" },
  {
    id: "a",
    recipe: "pie",
    name: "Pie",
    date: "2026-11-01",
    note: "Less salt",
  },
];

beforeEach(() => {
  for (const action of Object.values(actions)) {
    action.mockReset().mockResolvedValue({ ok: true });
  }
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => vi.restoreAllMocks());

const open = () =>
  fireEvent.click(screen.getByRole("button", { name: "Made it" }));
const note = () => screen.getByLabelText("Note for next time (optional)");

describe("the recipe page", () => {
  it("offers only the button before the first time", () => {
    render(<CookedLog recipe="pie" name="Pie" entries={[]} />);
    expect(screen.getByRole("button", { name: "Made it" })).toBeVisible();
    expect(screen.queryByText(/^Made (once|\d)/)).toBeNull();
    expect(screen.queryByTestId("next-time")).toBeNull();
  });

  it("says when it was last made, with the newest note", () => {
    render(<CookedLog recipe="pie" name="Pie" entries={ENTRIES} />);
    expect(
      screen.getByText("Made 2 times, last on Dec 12, 2026"),
    ).toBeVisible();
    expect(screen.getByTestId("next-time")).toHaveTextContent(
      "Next time: Less salt",
    );
    expect(screen.getAllByTestId("cooked-entry")).toHaveLength(2);
  });

  it("logs today unless another day is picked, then says so", async () => {
    render(<CookedLog recipe="pie" name="Pie" entries={[]} />);
    open();
    expect(screen.getByLabelText("Day you made it")).toHaveValue(localDay());
    fireEvent.change(note(), { target: { value: "Longer rest" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(actions.logCooked).toHaveBeenCalledExactlyOnceWith(
      "pie",
      { date: localDay(), note: "Longer rest" },
      undefined,
    );
    /* The focus moves back in an effect, a moment after the word is shown. */
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Made it" })).toHaveFocus(),
    );
  });

  it("keeps the note when a save fails", async () => {
    actions.logCooked.mockRejectedValueOnce(new Error("offline"));
    render(<CookedLog recipe="pie" name="Pie" entries={[]} />);
    open();
    fireEvent.change(note(), { target: { value: "Longer rest" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't reach the editor.",
    );
    expect(note()).toHaveValue("Longer rest");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(actions.logCooked).toHaveBeenCalledTimes(2));
  });

  it("edits and removes one entry", async () => {
    const { container } = render(
      <CookedLog recipe="pie" name="Pie" entries={ENTRIES} />,
    );
    container.querySelector("details")!.open = true;
    const row = screen.getAllByTestId("cooked-entry")[1];
    fireEvent.click(within(row).getByText("Edit"));
    fireEvent.change(note(), { target: { value: "No salt" } });
    fireEvent.click(within(row).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(actions.changeCooked).toHaveBeenCalledWith(
        "pie",
        "a",
        { date: "2026-11-01", note: "No salt" },
        undefined,
      ),
    );
    fireEvent.click(await within(row).findByText("Edit"));
    fireEvent.click(within(row).getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(actions.forgetCooked).toHaveBeenCalledWith("pie", "a"),
    );
  });

  it("keeps how long it took, as typed", async () => {
    render(<CookedLog recipe="pie" name="Pie" entries={[]} />);
    open();
    fireEvent.change(screen.getByLabelText("Hours"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("Minutes"), {
      target: { value: "20 min" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(actions.logCooked).toHaveBeenCalledExactlyOnceWith(
        "pie",
        { date: localDay(), note: "", minutes: 80 },
        undefined,
      ),
    );
  });

  it("shows the cook's own time beside the recipe's, and changes it", async () => {
    const timed = [{ ...ENTRIES[0], minutes: 80 }];
    const { container } = render(
      <CookedLog
        recipe="pie"
        name="Pie"
        entries={timed}
        pace={{ steps: 2, says: 45 }}
      />,
    );
    expect(screen.getByTestId("took-you")).toHaveTextContent(
      "Took you 1 hr 20 min; the recipe says 45 min.",
    );
    container.querySelector("details")!.open = true;
    const row = screen.getByTestId("cooked-entry");
    expect(row).toHaveTextContent("Dec 12, 2026 · 1 hr 20 min");
    fireEvent.click(within(row).getByText("Edit"));
    expect(screen.getByLabelText("Hours")).toHaveValue("1");
    fireEvent.change(screen.getByLabelText("Hours"), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByLabelText("Minutes"), {
      target: { value: "" },
    });
    fireEvent.click(within(row).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(actions.changeCooked).toHaveBeenCalledWith(
        "pie",
        "b",
        { date: "2026-12-12", note: "", minutes: null },
        undefined,
      ),
    );
  });

  it("reads while the editor is out of reach, and changes no entry", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<CookedLog recipe="pie" name="Pie" entries={ENTRIES} />);
    expect(screen.getByTestId("next-time")).toBeVisible();
    expect(screen.queryByText("Edit")).toBeNull();
  });
});

describe("the cook view", () => {
  const view = (afterCooking?: ReactNode) =>
    render(
      <MultiplierProvider>
        <UnitProvider lines={[]}>
          <TimersProvider recipe="Pie" page="/recipe/pie">
            <FocusViewButton
              name="Pie"
              slug="pie"
              instructions={[{ text: "Roll." }, { text: "Bake." }]}
              afterCooking={afterCooking}
            />
          </TimersProvider>
        </UnitProvider>
      </MultiplierProvider>,
    );

  it("asks once the last step is done, and Escape closes the form alone", async () => {
    view(<MadeItAfterCooking recipe="pie" name="Pie" />);
    fireEvent.click(screen.getByRole("button", { name: "Cook view" }));
    fireEvent.click(screen.getByTestId("cook-done"));
    expect(screen.queryByTestId("made-it-after")).toBeNull();
    fireEvent.click(screen.getByTestId("cook-done"));
    expect(screen.getByTestId("made-it-after")).toBeVisible();

    open();
    fireEvent.keyDown(note(), { key: "Escape" });
    expect(screen.queryByTestId("made-it-form")).toBeNull();
    expect(screen.getByTestId("focus-view")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "All steps" }));
    expect(screen.getByTestId("made-it-after")).toBeVisible();
  });

  it("offers the time by the ticks, and keeps it only when asked", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 17), toFake: ["Date"] });
    try {
      view(
        <MadeItAfterCooking
          recipe="pie"
          name="Pie"
          pace={{ steps: 2, says: 45 }}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Cook view" }));
      vi.setSystemTime(Date.UTC(2026, 11, 25, 17, 30));
      fireEvent.click(screen.getByTestId("cook-done"));
      vi.setSystemTime(Date.UTC(2026, 11, 25, 18, 21));
      fireEvent.click(screen.getByTestId("cook-done"));
      open();
      expect(
        screen.getByText(
          "Your ticks say about 1 hr 20 min; the recipe says 45 min.",
        ),
      ).toBeVisible();
      expect(screen.getByLabelText("Hours")).toHaveValue("");
      fireEvent.click(screen.getByRole("button", { name: "Use 1 hr 20 min" }));
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() =>
        expect(actions.logCooked).toHaveBeenCalledWith(
          "pie",
          expect.objectContaining({ minutes: 80 }),
          undefined,
        ),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("has nothing to add where the page passes nothing", () => {
    view();
    fireEvent.click(screen.getByRole("button", { name: "Cook view" }));
    fireEvent.click(screen.getByRole("button", { name: "All steps" }));
    expect(screen.queryByTestId("made-it-after")).toBeNull();
  });
});
