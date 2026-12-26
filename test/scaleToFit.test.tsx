import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";

import { MultiplierInput } from "recipe-website-common/components/View/Multiplier";
import {
  MultiplierProvider,
  useMultiplier,
} from "recipe-website-common/components/View/Multiplier/Provider";
import { scaleHelpOf } from "recipe-website-common/util/scaleHelp";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const M = (number: string) => `<Multiplyable baseNumber="${number}" />`;

function Scale() {
  const [{ multiplier }] = useMultiplier();
  return <output>{multiplier?.toFraction() ?? "1"}</output>;
}

let slug = 0;
function show(steps: string[], ingredients = [`${M("2")} lb chicken thighs`]) {
  render(
    <MultiplierProvider
      slug={`scale-to-fit-${slug++}`}
      scaleHelp={scaleHelpOf({
        ingredients: ingredients.map((ingredient) => ({ ingredient })),
        instructions: steps.map((text) => ({ text })),
      })}
    >
      <MultiplierInput />
      <Scale />
    </MultiplierProvider>,
  );
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const scale = () => document.querySelector("output")?.textContent;

describe("My pan", () => {
  it("scales the recipe to the pan picked, and leaves the times alone", () => {
    show(["Pour the batter into a 9-inch round cake pan. Bake 30 minutes."]);
    press("My pan");
    expect(button(/The recipe’s.*9 inch round/)).toBeTruthy();
    expect(screen.queryByTestId("scale-answer")).toBeNull();

    press("9 × 13");
    const answer = screen.getByTestId("scale-answer");
    expect(answer.textContent).toContain("Make 1¾×");
    expect(answer.textContent).toContain("The batter sits about as deep");
    expect(answer.textContent).toContain("Baking time isn’t changed.");
    expect(scale()).toBe("1");

    press("Use 1¾×");
    expect(scale()).toBe("7/4");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("Multiply").value).toBe(
      "1 3/4",
    );
  });

  it("asks which pan the recipe is for when it names two", () => {
    show(["Grease a 9-inch pie dish.", "Pour the rest into an 8x8 pan."]);
    press("My pan");
    expect(screen.getByText(/names more than one pan/)).toBeTruthy();
    press("9 inch pie");
    expect(screen.getByText("Which pan do you have?")).toBeTruthy();
    press("8 × 8");
    expect(button("Use 1×")).toBeTruthy();
  });

  it("takes a size typed in, and lets the recipe's pan be put right", () => {
    show(["Bake in a 9x13-inch pan."]);
    press("My pan");
    press("Another size");
    const field = screen.getByLabelText("Its size, in inches or cm");
    fireEvent.change(field, { target: { value: "11 x" } });
    expect(screen.getByText(/Try it like/)).toBeTruthy();
    fireEvent.change(field, { target: { value: "11 x 7" } });
    expect(button("Use ⅔×")).toBeTruthy();

    press("9 × 13");
    expect(screen.getByTestId("scale-answer").textContent).toBe(
      "Make 1×That’s the recipe’s own pan.",
    );
    press("Another size");
    fireEvent.change(screen.getByLabelText("Its size, in inches or cm"), {
      target: { value: "11 x 7" },
    });

    press(/The recipe’s/);
    press("8 × 8");
    expect(button("Use 1¼×")).toBeTruthy();
  });
});

describe("What I have", () => {
  it("scales from one ingredient, and opens there when no pan is named", () => {
    show(
      ["Fry the chicken."],
      [`${M("1")} tsp salt`, `${M("2")} lb chicken thighs`],
    );
    press("What I have");
    const dialog = within(screen.getByRole("dialog"));
    expect(
      dialog.getByLabelText<HTMLSelectElement>("Ingredient").selectedOptions[0]
        .textContent,
    ).toBe("2 lb chicken thighs");
    const amount = dialog.getByLabelText("How much you have");
    fireEvent.change(amount, { target: { value: "1½" } });
    const answer = dialog.getByTestId("scale-answer");
    expect(answer.textContent).toContain("Make ¾×");
    expect(answer.textContent).toContain("It takes all of it.");
    expect(answer.textContent).toContain("Cooking times aren’t changed.");

    fireEvent.change(dialog.getByLabelText("Unit"), {
      target: { value: "kg" },
    });
    expect(answer.textContent).toContain("Make 1½×");
    press("Use 1½×");
    expect(scale()).toBe("3/2");
  });

  it("says when it isn't enough, or no number", () => {
    show(["Fry the chicken."]);
    press("What I have");
    const amount = screen.getByLabelText("How much you have");
    fireEvent.change(amount, { target: { value: "0.1" } });
    expect(screen.getByRole("status").textContent).toMatch(
      /less than an eighth/,
    );
    fireEvent.change(amount, { target: { value: "some" } });
    expect(screen.getByText(/Try a number/)).toBeTruthy();
  });
});

it("is not there without help to give", () => {
  render(
    <MultiplierProvider slug="plain">
      <MultiplierInput />
    </MultiplierProvider>,
  );
  expect(
    screen.queryByRole("button", { name: /My pan|What I have/ }),
  ).toBeNull();
});
