import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import StyledMarkdown from "@discontent/component-library/components/Markdown";
import { IngredientLineText } from "recipe-website-common/components/View/Ingredients";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import {
  UnitProvider,
  UnitToggle,
} from "recipe-website-common/components/View/Units";
import { createIngredient } from "recipe-website-common/util/parseIngredients";

/*
 * What the reader sees when a recipe is scaled: the stored line through the
 * page's own markdown, multiplier and units.
 */
const search = { value: "" };
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
}));

afterEach(() => {
  cleanup();
  search.value = "";
  window.localStorage.clear();
});

const tag = (n: string) => `<Multiplyable baseNumber="${n}" />`;

function shown(stored: string, scale = "", drink = false): string {
  search.value = scale ? `scale=${scale}` : "";
  const { container, unmount } = render(
    <MultiplierProvider>
      <UnitProvider lines={[stored]} drink={drink}>
        <IngredientLineText ingredient={stored} />
      </UnitProvider>
    </MultiplierProvider>,
  );
  const text = container.textContent?.replace(/\s+/g, " ").trim() ?? "";
  unmount();
  return text;
}

describe("a scaled ingredient line", () => {
  it("scales 1-1/2 and 1,000 as the one number they are", () => {
    const flour = createIngredient("1-1/2 cups flour")!.ingredient;
    expect(shown(flour, "2")).toBe("3 cups flour");
    expect(shown(flour, "1/2")).toBe("3/4 cups flour");
    const grams = createIngredient("1,000 g flour")!.ingredient;
    expect(shown(grams, "2")).toBe("2000 g flour");
    expect(shown(grams, "1/2")).toBe("500 g flour");
  });

  it("reads a line stored the old way, in two numbers, right too", () => {
    const stored = `${tag("1")}-${tag("1/2")} cups flour`;
    expect(shown(stored)).toBe("1 1/2 cups flour");
    expect(shown(stored, "2")).toBe("3 cups flour");
    expect(shown(`${tag("1")},${tag("200")} ml water`, "2")).toBe(
      "2400 ml water",
    );
    /* A range is two numbers. */
    expect(shown(`${tag("1")}-${tag("2")} cups stock`, "2")).toBe(
      "2-4 cups stock",
    );
  });

  it("scales how many, and leaves the size of each", () => {
    const thighs = createIngredient("4 chicken thighs, 6 oz each")!.ingredient;
    expect(shown(thighs, "2")).toBe("8 chicken thighs, 6 oz each");
  });
});

describe("ml and parts", () => {
  it("are a drink's: a food's ounces are a weight", () => {
    window.localStorage.setItem("recipe-unit-mode", "ml");
    window.dispatchEvent(new Event("storage"));
    const beef = `${tag("12")} oz ground beef`;
    expect(shown(beef)).toBe("12 oz ground beef");
    expect(shown(`${tag("2")} oz gin`, "", true)).toBe("60 ml gin");
  });

  it("offers the switch on a drink only, and keeps the choice", () => {
    const lines = [`${tag("2")} oz gin`];
    const view = (drink: boolean) => (
      <MultiplierProvider>
        <UnitProvider lines={lines} drink={drink}>
          <UnitToggle />
        </UnitProvider>
      </MultiplierProvider>
    );
    const { rerender } = render(view(true));
    fireEvent.click(screen.getByRole("button", { name: "Millilitres" }));
    rerender(view(false));
    expect(screen.queryByRole("group", { name: "Units" })).toBeNull();
    rerender(view(true));
    expect(
      screen
        .getByRole("button", { name: "Millilitres" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});

describe("a link with nowhere to go", () => {
  it("shows its words, and the rest of the text with them", () => {
    for (const [text, words] of [
      ["Bake it. [Print]()", "Bake it. Print"],
      ['Bake it. <a name="top">Top</a>', "Bake it. Top"],
      ["Bake it. [Go](javascript:alert(1))", "Bake it. Go"],
    ]) {
      const { container, unmount } = render(
        <StyledMarkdown>{text}</StyledMarkdown>,
      );
      expect(container.textContent, text).toContain(words);
      expect(container.querySelector("a"), text).toBeNull();
      unmount();
    }
    const { container } = render(
      <StyledMarkdown>{"[Pie](/recipe/pie)"}</StyledMarkdown>,
    );
    expect(container.querySelector("a")?.getAttribute("href")).toBe(
      "/recipe/pie",
    );
  });
});
