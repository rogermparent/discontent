// "Change the recipe" under a Made it note: the before and after, what is
// sent, and Undo. The action is stood in for; `cookedNote.test.ts` runs it.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const { applyNote } = vi.hoisted(() => ({ applyNote: vi.fn() }));
vi.mock("recipe-editor/controller/actions/cookedNote", () => ({ applyNote }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/recipe/pie",
  useSearchParams: () => new URLSearchParams(),
}));

import { NextTime } from "../websites/recipe-website/editor/src/cooked/NextTime";
import { createIngredient } from "recipe-website-common/util/parseIngredients";
import { readNoteChanges } from "recipe-website-common/util/noteChanges";
import { localDay } from "recipe-website-common/util/cookedEntry";

/* Radix measures its checkbox; jsdom has nothing to measure with. */
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const recipe = {
  ingredients: ["1 cup sugar", "1/2 cup brown sugar", "1 tsp salt"].map(
    (text) => createIngredient(text)!,
  ),
  instructions: [{ text: "Bake 20 minutes." }],
};
const entry = (note: string) => ({
  id: "a",
  recipe: "pie",
  name: "Pie",
  date: "2026-12-12",
  note,
});
const show = (note: string) =>
  render(
    <NextTime
      recipe="pie"
      entry={entry(note)}
      wishes={readNoteChanges(note, recipe as never)}
    />,
  );
const open = () =>
  fireEvent.click(screen.getByRole("button", { name: "Change the recipe" }));
const done = () =>
  screen.getByRole("checkbox", { name: /Stop showing this note/ });
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Save to the recipe" }));

const written = {
  slug: "pie",
  place: { part: "ingredient", index: 2 },
  was: recipe.ingredients[2].ingredient,
  text: '<Multiplyable baseNumber="1/2" /> tsp salt',
  lostFills: [],
  lostSteps: [],
  same: false,
};

beforeEach(() => {
  applyNote.mockReset().mockResolvedValue({ ok: true, written: [written] });
});
afterEach(() => vi.restoreAllMocks());

describe("a note for next time", () => {
  it("shows the line as it is and as it would be, and sends what was picked", async () => {
    show("Less salt");
    expect(screen.getByTestId("next-time")).toHaveTextContent(
      "Next time: Less salt",
    );
    open();
    expect(screen.getByText("1 tsp salt")).toBeVisible();
    const after = screen.getByLabelText("It would say");
    expect(after).toHaveValue("3/4 tsp salt");
    fireEvent.click(screen.getByRole("button", { name: "1/2 tsp" }));
    expect(after).toHaveValue("1/2 tsp salt");
    expect(done()).toBeChecked();
    save();
    expect(
      await screen.findByText("Saved to the recipe: 1 line changed."),
    ).toBeVisible();
    expect(applyNote).toHaveBeenCalledExactlyOnceWith({
      recipe: "pie",
      entry: "a",
      note: "Less salt",
      changes: [
        {
          place: { part: "ingredient", index: 2 },
          was: recipe.ingredients[2].ingredient,
          text: "1/2 tsp salt",
        },
      ],
      applied: localDay(),
    });
  });

  it("undoes the save, the note with it", async () => {
    show("Less salt");
    open();
    save();
    const undo = await screen.findByRole("button", { name: "Undo" });
    fireEvent.click(undo);
    await waitFor(() => expect(applyNote).toHaveBeenCalledTimes(2));
    expect(applyNote.mock.calls[1][0]).toEqual({
      recipe: "pie",
      entry: "a",
      note: "Less salt",
      changes: [
        {
          place: written.place,
          was: written.text,
          text: written.was,
          exact: true,
        },
      ],
      applied: null,
    });
    expect(
      await screen.findByRole("button", { name: "Change the recipe" }),
    ).toBeVisible();
  });

  it("leaves a line it isn't sure of unticked", () => {
    show("Less sugar");
    open();
    const [white, brown] = screen.getAllByTestId("note-edit");
    expect(within(white).getByRole("checkbox")).toBeChecked();
    expect(within(brown).getByRole("checkbox")).not.toBeChecked();
    expect(within(brown).queryByLabelText("It would say")).toBeNull();
    fireEvent.click(within(brown).getByRole("checkbox"));
    expect(within(brown).getByLabelText("It would say")).toHaveValue(
      "1/3 cup brown sugar",
    );
  });

  it("keeps the note up while part of it isn't in the recipe", () => {
    show("Less salt. Use the big pan");
    open();
    expect(done()).not.toBeChecked();
    expect(
      screen.getByRole("link", { name: "Open the edit page with this note" }),
    ).toHaveAttribute("href", "/recipe/pie/edit?note=a");
  });

  it("can be put away with nothing changed", async () => {
    applyNote.mockResolvedValue({ ok: true, written: [] });
    show("Perfect!");
    open();
    expect(
      screen.getByRole("button", { name: "Save to the recipe" }),
    ).toBeDisabled();
    fireEvent.click(done());
    fireEvent.click(screen.getByRole("button", { name: "Stop showing it" }));
    expect(
      await screen.findByText("The note won’t show here again."),
    ).toBeVisible();
    expect(applyNote.mock.calls[0][0]).toMatchObject({
      changes: [],
      applied: localDay(),
    });
  });

  it("keeps what was typed when a save fails, and offers a reload when it is behind", async () => {
    applyNote.mockResolvedValueOnce({ error: "It moved.", stale: true });
    show("Less salt");
    open();
    fireEvent.change(screen.getByLabelText("It would say"), {
      target: { value: "a pinch of salt" },
    });
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("It moved.");
    expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
    expect(screen.getByLabelText("It would say")).toHaveValue(
      "a pinch of salt",
    );
  });

  it("says nothing of a note already in the recipe", () => {
    const { container } = render(
      <NextTime
        recipe="pie"
        entry={{ ...entry("Less salt"), applied: "2026-12-20" }}
        wishes={[]}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("closes on Escape, with the focus back on its button", async () => {
    show("Less salt");
    open();
    fireEvent.keyDown(screen.getByTestId("note-changes"), { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Change the recipe" }),
      ).toHaveFocus(),
    );
    expect(applyNote).not.toHaveBeenCalled();
  });
});
