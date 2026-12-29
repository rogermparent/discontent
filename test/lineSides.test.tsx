import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChoicesProvider } from "recipe-website-common/components/View/Choices";
import { FocusViewButton } from "recipe-website-common/components/View/FocusView";
import { Ingredients } from "recipe-website-common/components/View/Ingredients";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import {
  KitchenTimers,
  TimersProvider,
} from "recipe-website-common/components/View/Timers";
import { UnitProvider } from "recipe-website-common/components/View/Units";
import type { Recipe } from "recipe-website-common/controller/types";
import { readAnyOrLine } from "recipe-website-common/util/orLines";
import { readVariations } from "recipe-website-common/util/readChoices";
import { recipeLines } from "recipe-website-common/util/shoppingLines";

/*
 * Picking a side of an "X or Y" line (`docs/pick-a-side.md`): the buttons under
 * it on the page and in the cook view, and the pick on the shopping list.
 */

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/recipe/punch",
}));

const RECIPE = {
  name: "Punch",
  date: 0,
  ingredients: [
    { ingredient: '<Multiplyable baseNumber="1" /> oz gin (or vodka)' },
    { ingredient: '<Multiplyable baseNumber="1" /> cup lemon juice' },
    {
      ingredient:
        '<Multiplyable baseNumber="1/4" /> cup honey or <Multiplyable baseNumber="1/2" /> cup maple sugar',
    },
    { ingredient: "A splash of gin (or vodka)" },
    { ingredient: "light or dark brown sugar" },
  ],
  instructions: [{ text: "Shake the gin." }],
} as unknown as Recipe;

function open(search = "") {
  window.history.replaceState(null, "", `/recipe/punch${search}`);
  render(
    <KitchenTimers>
      <MultiplierProvider slug="punch">
        <UnitProvider lines={[]} drink={false}>
          <TimersProvider recipe="Punch" page="/recipe/punch">
            <ChoicesProvider
              slug="punch"
              choices={readVariations(RECIPE, readAnyOrLine)}
            >
              <Ingredients slug="punch" ingredients={RECIPE.ingredients} />
              <FocusViewButton
                name="Punch"
                slug="punch"
                ingredients={RECIPE.ingredients}
                instructions={RECIPE.instructions}
                uses={[[[0]]]}
              />
            </ChoicesProvider>
          </TimersProvider>
        </UnitProvider>
      </MultiplierProvider>
    </KitchenTimers>,
  );
}
/** Each line's words, its buttons left out. */
const lines = () =>
  [...document.querySelectorAll('ul[aria-label="Ingredients"] > li')].map(
    (li) => li.querySelector("label")!.textContent!.replace(/\s+/g, " ").trim(),
  );
const button = (name: string, at = 0) =>
  screen.getAllByRole("button", { name })[at];
const params = () => new URLSearchParams(window.location.search);

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("picking a side of a line", () => {
  it("offers each line's own two, and none where one food is named", () => {
    open();
    expect(
      screen
        .getAllByRole("group", { name: /^Which one/ })
        .map((group) => group.textContent),
    ).toEqual(["ginvodka", "honeymaple sugar", "ginvodka"]);
    expect(lines()[0]).toBe("1 oz gin (or vodka)");
  });

  it("says the one picked, on every line that offers it, ticking nothing", () => {
    open();
    fireEvent.click(button("vodka"));
    expect(lines()[0]).toBe("1 oz vodka");
    expect(lines()[3]).toBe("A splash of vodka");
    expect(lines()[2]).toContain("honey or");
    expect(button("vodka").getAttribute("aria-pressed")).toBe("true");
    expect(button("gin").getAttribute("aria-pressed")).toBe("false");
    expect(params().get("pick")).toBe("vodka");
    expect(
      screen
        .getAllByRole("checkbox")
        .every((box) => box.getAttribute("aria-checked") === "false"),
    ).toBe(true);
  });

  it("changes sides in one tap, and goes back to both", () => {
    open();
    fireEvent.click(button("maple sugar"));
    expect(lines()[2]).toBe("1/2 cup maple sugar");
    fireEvent.click(button("honey"));
    expect(lines()[2]).toBe("1/4 cup honey");
    fireEvent.click(button("Show both"));
    expect(lines()[2]).toContain("honey or");
    fireEvent.click(button("honey"));
    fireEvent.click(button("honey"));
    expect(lines()[2]).toContain("honey or");
    expect(params().has("pick")).toBe(false);
  });

  it("opens on the side the address or the device names", () => {
    open("?pick=vodka");
    expect(lines()[0]).toBe("1 oz vodka");
    cleanup();
    open();
    fireEvent.click(button("maple sugar"));
    cleanup();
    open();
    expect(lines()[2]).toBe("1/2 cup maple sugar");
  });

  it("offers them in the cook view too, for the step", () => {
    open("?cook=1");
    const uses = screen.getByTestId("cook-step-uses");
    const side = [...uses.querySelectorAll("button[aria-pressed]")].find(
      (each) => each.textContent === "vodka",
    )!;
    fireEvent.click(side);
    expect(uses.querySelector("label")!.textContent).toContain("vodka");
    expect(uses.querySelector("label")!.textContent).not.toContain("gin");
  });
});

describe("the shopping list", () => {
  const texts = (picks?: Record<string, string>) =>
    recipeLines(RECIPE, picks).map(({ text }) => text);

  it("has the side picked on the page, and the rest as written", () => {
    const picked = texts({ "gin-or-vodka": "vodka" });
    expect(picked[0]).toBe("1 oz vodka");
    expect(picked[2]).toBe(texts()[2]);
    expect(
      recipeLines(RECIPE, { "honey-or-maple-sugar": "maple-sugar" })[2],
    ).toMatchObject({
      text: "1/2 cup maple sugar",
      pick: "honey-or-maple-sugar:maple-sugar",
    });
  });
});
