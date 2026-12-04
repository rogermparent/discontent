// 60a (Da3, Roger's 59 c01): Settings › My days' "One cook feeds up to"
// control — 2, 3 or 4 meals, 3 checked by default (59c's cap) and for a My
// days saved before 60a, the choice saved as `mealsPerCook`. The save
// action is mocked: nothing reaches the settings file.

import { describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const saved = vi.hoisted(() => [] as unknown[]);
vi.mock(
  "../websites/recipe-website/editor/src/app/(editor)/(settings)/settings/my-days/myDaysActions",
  async () => {
    const { parseMyDays } =
      await import("../websites/recipe-website/editor/controller/agent/myDaysCheck");
    return {
      saveMyDaysAction: async (value: unknown) => {
        saved.push(value);
        return { ok: true, message: "Saved.", myDays: parseMyDays(value) };
      },
      resetMyDaysAction: async () => ({ ok: true, message: "Reset." }),
    };
  },
);

/* Radix's checkbox measures itself; jsdom has no ResizeObserver. */
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const { MyDaysForm } =
  await import("../websites/recipe-website/editor/src/app/(editor)/(settings)/settings/my-days/MyDaysForm");
const { parseMyDays } =
  await import("../websites/recipe-website/editor/controller/agent/myDaysCheck");

const group = () => screen.getByRole("group", { name: "One cook feeds up to" });
const choice = (name: string) => within(group()).getByRole("radio", { name });

describe("My days: how many meals one cook feeds (60a)", () => {
  it("offers 2, 3 and 4 meals, 3 checked by default and for a My days from before 60a", () => {
    render(<MyDaysForm initial={parseMyDays({})} saved={false} />);
    expect(
      within(group())
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("value")),
    ).toEqual(["2", "3", "4"]);
    expect(choice("3 meals (the default)")).toBeChecked();
    expect(choice("2 meals")).not.toBeChecked();
    expect(group()).toHaveAccessibleDescription(
      /Past two meals, only when its recipe makes enough servings/,
    );
    /* A My days saved before 60a has no cap: it reads as 3. */
    const old = parseMyDays({ slots: ["lunch", "dinner"], people: 2 });
    expect(old.mealsPerCook).toBe(3);
  });

  it("shows a saved cap, and saves a new one", async () => {
    saved.length = 0;
    render(
      <MyDaysForm initial={parseMyDays({ mealsPerCook: 4 })} saved={true} />,
    );
    expect(choice("4 meals")).toBeChecked();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.click(choice("2 meals"));
    expect(choice("2 meals")).toBeChecked();
    expect(choice("4 meals")).not.toBeChecked();
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() =>
      expect(screen.getByTestId("my-days-status")).toHaveTextContent("Saved."),
    );
    expect(saved).toEqual([expect.objectContaining({ mealsPerCook: 2 })]);
    expect(choice("2 meals")).toBeChecked();
    expect(save).toBeDisabled();
  });
});
