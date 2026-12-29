// "Change this": the sheet over one line. The action is stood in for;
// `changeLine.test.ts` runs the real one.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const actions = vi.hoisted(() => ({ saveLine: vi.fn() }));
vi.mock("recipe-editor/controller/actions/changeLine", () => actions);
vi.mock("next/navigation", () => ({
  usePathname: () => "/recipe/soup",
  useSearchParams: () => new URLSearchParams(),
}));

import { ChangeLineSheet } from "../websites/recipe-website/editor/src/changeLine/ChangeLineSheet";

const n = (base: string) => `<Multiplyable baseNumber="${base}" />`;
const place = { part: "ingredient", index: 1 } as const;
const written = {
  slug: "soup",
  place,
  was: `${n("2")} tsp salt`,
  text: `${n("1")} tsp salt`,
  lostFills: [],
  lostSteps: [],
  same: false,
};

const onClose = vi.fn();
beforeEach(() => {
  onClose.mockReset();
  actions.saveLine.mockReset().mockResolvedValue({ ok: true, written });
});

const open = () =>
  render(
    <ChangeLineSheet
      recipe="soup"
      line={{ place, stored: written.was }}
      onClose={onClose}
    />,
  );
const field = () => screen.getByLabelText("The ingredient");
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

describe("ChangeLineSheet", () => {
  it("shows the line as words, focused, and saves it on Enter", async () => {
    open();
    expect(field()).toHaveValue("2 tsp salt");
    expect(field()).toHaveFocus();
    type("1 tsp salt");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Saved, changed by you.1 tsp saltIt was: 2 tsp salt",
    );
    expect(actions.saveLine).toHaveBeenCalledWith("soup", {
      place,
      was: written.was,
      text: "1 tsp salt",
    });
    press("Done");
    expect(onClose).toHaveBeenCalled();
  });

  it("undoes with the stored line, then can be changed again", async () => {
    open();
    type("1 tsp salt");
    press("Save");
    await screen.findByRole("status");
    actions.saveLine.mockResolvedValue({
      ok: true,
      written: { ...written, was: written.text, text: written.was },
    });
    press("Undo");
    await waitFor(() => expect(field()).toHaveValue("2 tsp salt"));
    expect(actions.saveLine).toHaveBeenLastCalledWith("soup", {
      place,
      was: written.text,
      text: written.was,
      exact: true,
    });
  });

  it("keeps the words when a save fails, and says why", async () => {
    actions.saveLine.mockRejectedValue(new Error("offline"));
    open();
    type("1 tsp salt");
    press("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't reach the editor.",
    );
    expect(field()).toHaveValue("1 tsp salt");
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
  });

  it("offers the reload when the line is another by now", async () => {
    actions.saveLine.mockResolvedValue({ error: "Changed.", stale: true });
    open();
    type("1 tsp salt");
    press("Save");
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
  });

  it("says which steps still use the old name", async () => {
    actions.saveLine.mockResolvedValue({
      ok: true,
      written: { ...written, lostSteps: [2, 4], lostFills: ["jam"] },
    });
    open();
    press("Save");
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Steps 2 and 4 still use the old name. Plans can't fill in jam on this line any more.",
    );
  });

  it("closes without a word when nothing changed", async () => {
    actions.saveLine.mockResolvedValue({
      ok: true,
      written: { ...written, same: true },
    });
    open();
    press("Save");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("lets a step have lines of its own", () => {
    render(
      <ChangeLineSheet
        recipe="soup"
        line={{ place: { part: "step", entry: 0, step: 0 }, stored: "Boil." }}
        onClose={onClose}
      />,
    );
    const step = screen.getByLabelText("The step");
    fireEvent.keyDown(step, { key: "Enter" });
    expect(actions.saveLine).not.toHaveBeenCalled();
  });
});
