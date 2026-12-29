import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReadyBy } from "recipe-website-common/components/View/ReadyBy";
import { ChoicesProvider } from "recipe-website-common/components/View/Choices";
import { appState } from "recipe-website-common/state/appState";
import { readyBy } from "recipe-website-common/state/kinds";
import { readReadyBy } from "recipe-website-common/util/readyByRead";
import { readVariations } from "recipe-website-common/util/readChoices";

/* Saturday 26 December 2026. */
const sat = (hours: number, minutes = 0) =>
  new Date(2026, 11, 26, hours, minutes);
const sun = (hours: number, minutes = 0) =>
  new Date(2026, 11, 27, hours, minutes);

const ROLLS = {
  ingredients: [
    { ingredient: "2 pounds chicken thighs" },
    { ingredient: "3 cups flour" },
  ],
  prepTime: 45,
  cookTime: 25,
  instructions: [
    { text: "Mix the dough and knead for 8 minutes." },
    { text: "Cover and let rise for 1 hour, or overnight in the fridge." },
    { text: "Roll out, fill and cut into 12 rolls." },
    { text: "Cover and let rise for 45 minutes." },
    { text: "Preheat the oven to 375°F." },
    { text: "Bake for 25 minutes." },
  ],
};

const show = (recipe: Parameters<typeof readReadyBy>[0] = ROLLS) =>
  render(
    <ChoicesProvider slug="rolls" choices={readVariations(recipe)}>
      <ReadyBy slug="rolls" recipes={readReadyBy(recipe)} />
    </ChoicesProvider>,
  );
const opener = () => screen.getByRole("button", { name: /^Ready by/ });
const time = () => screen.getByLabelText("Ready at");
const day = () => screen.getByLabelText<HTMLSelectElement>("Day");
const pick = (value: string) => fireEvent.change(time(), { target: { value } });
const rows = () =>
  screen.getAllByTestId("ready-row").map((row) => row.textContent);
const plain = (text: string | null) => text?.replace(/\u202f/g, " ");

beforeEach(() => {
  vi.useFakeTimers({ now: sat(20) });
  localStorage.clear();
  appState().set(readyBy, "rolls", undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Ready by, on a recipe", () => {
  it("is a closed button until it is wanted", () => {
    show();
    expect(opener()).toHaveAttribute("aria-expanded", "false");
    expect(time()).not.toBeVisible();
    fireEvent.click(opener());
    expect(time()).toBeVisible();
    expect(screen.queryByTestId("ready-list")).toBeNull();
  });

  it("isn't there for a recipe that is quick to make", () => {
    show({ ...ROLLS, instructions: [{ text: "Fry for 5 minutes." }] });
    expect(screen.queryByTestId("ready-by")).toBeNull();
  });

  it("takes the next such time, and follows it while it is typed", () => {
    show();
    fireEvent.click(opener());
    pick("21:00");
    expect(day().selectedOptions[0].text).toBe("Today");
    pick("09:00");
    expect(day().selectedOptions[0].text).toBe("Tomorrow");
    /* A day somebody chose stays chosen. */
    fireEvent.change(day(), { target: { value: "2026-12-28" } });
    pick("22:00");
    expect(day().value).toBe("2026-12-28");
    expect(appState().get(readyBy, "rolls")?.ready).toBe(
      new Date(2026, 11, 28, 22).getTime(),
    );
  });

  it("says a start at night, and takes the longer rise when asked", () => {
    show();
    fireEvent.click(opener());
    pick("08:00");
    const night = screen.getByTestId("ready-night");
    expect(plain(night.textContent)).toContain(
      "That means being up at about 5:20 AM tomorrow for step 1.",
    );
    expect(plain(night.textContent)).toContain(
      "Step 2 can wait longer: let it rest 1 h, or overnight.",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Use the longer wait" }),
    );
    expect(screen.queryByTestId("ready-night")).toBeNull();
    expect(plain(screen.getByTestId("ready-list").textContent)).toMatch(
      /here, in the fridge as step 2 says, until about 6:\d\d AM/,
    );
    expect(document.activeElement).toBe(
      document.getElementById(opener().getAttribute("aria-controls")!),
    );
    /* And back. */
    fireEvent.click(
      screen.getByRole("button", { name: "Use the shorter wait" }),
    );
    expect(screen.getByTestId("ready-night")).toBeInTheDocument();
  });

  it("says when there isn't time, and moves only the ready time", () => {
    show();
    fireEvent.click(opener());
    pick("20:30");
    expect(plain(screen.getByTestId("ready-late").textContent)).toContain(
      "There isn’t time by 8:30 PM. The earliest is about 10:40 PM, with every wait kept whole.",
    );
    fireEvent.click(
      screen.getByRole("button", { name: /^Ready 10:40.PM instead$/ }),
    );
    expect(screen.queryByTestId("ready-late")).toBeNull();
    expect(rows()[0]).toContain("start now");
  });

  it("keeps the time, and what was started, through a reload", () => {
    show();
    fireEvent.click(opener());
    pick("23:00");
    act(() => {
      vi.setSystemTime(sat(20, 15));
      vi.advanceTimersByTime(15_000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Started: step 1" }));
    cleanup();
    show();
    expect(plain(opener().textContent)).toBe("Ready by 11:00 PM");
    expect(plain(screen.getByTestId("ready-first").textContent)).toMatch(
      /^Next (?:about )?(?:8|9):\d\d PM$/,
    );
    fireEvent.click(opener());
    expect(
      screen.getByRole("button", { name: "Not started after all: step 1" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(appState().get(readyBy, "rolls")).toBeUndefined();
    expect(time()).toHaveValue("");
  });

  it("starts with nothing ticked the next time it is made", () => {
    const step = { at: sat(12).getTime(), due: sat(12).getTime() };
    appState().set(readyBy, "rolls", {
      ready: sat(15).getTime(),
      started: Object.fromEntries(
        [1, 2, 3, 4, 6].map((n) => [`recipe/${n}`, step]),
      ),
    });
    show();
    fireEvent.click(opener());
    expect(screen.getByTestId("ready-first")).toHaveTextContent(
      "Everything is started",
    );
    pick("18:00");
    fireEvent.change(day(), { target: { value: "2026-12-27" } });
    expect(appState().get(readyBy, "rolls")).toEqual({
      ready: sun(18).getTime(),
    });
  });

  it("says what to thaw, and by when", () => {
    show();
    fireEvent.click(opener());
    pick("18:00");
    expect(screen.getByTestId("ready-thaw")).toHaveTextContent(
      "If frozen, move the chicken thighs to the fridge today, about a day before you start.",
    );
  });
});
