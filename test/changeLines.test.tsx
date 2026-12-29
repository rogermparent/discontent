// "Change a line" where the cook stands: the pencils on the recipe page and in
// the cook view, and what a saved change leaves behind. Also the USDA's
// temperature under the step that cooks the meat, on both. The save is stood in
// for; `changeLine.test.ts` runs the real one.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const actions = vi.hoisted(() => ({ saveLine: vi.fn() }));
vi.mock("recipe-editor/controller/actions/changeLine", () => actions);
vi.mock("next/navigation", () => ({
  usePathname: () => "/recipe/chicken",
  useSearchParams: () => new URLSearchParams(),
}));

import { ChoicesProvider } from "recipe-website-common/components/View/Choices";
import { FocusViewButton } from "recipe-website-common/components/View/FocusView";
import { Ingredients } from "recipe-website-common/components/View/Ingredients";
import { Instructions } from "recipe-website-common/components/View/Instructions";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import { TimersProvider } from "recipe-website-common/components/View/Timers";
import { UnitProvider } from "recipe-website-common/components/View/Units";
import type { Recipe } from "recipe-website-common/controller/types";
import {
  changeLine,
  type LineChange,
} from "recipe-website-common/util/changeLine";
import { doneWhen } from "recipe-website-common/util/doneTemps";
import { readVariations } from "recipe-website-common/util/readChoices";
import { stepUses } from "recipe-website-common/util/stepIngredients";
import { LineChanges } from "../websites/recipe-website/editor/src/changeLine/LineChanges";
import { markKeptCopy } from "../websites/recipe-website/editor/src/pwa/offlineState";

const n = (base: string) => `<Multiplyable baseNumber="${base}" />`;

const CHICKEN: Recipe = {
  name: "Chicken",
  date: 0,
  ingredients: [
    { ingredient: "For the chicken:", type: "heading" },
    { ingredient: `${n("2")} tsp salt` },
    { ingredient: `${n("6")} chicken thighs` },
  ],
  instructions: [
    { text: "Rub the chicken thighs with the salt." },
    {
      name: "Roast",
      instructions: [{ text: "Roast the chicken thighs for 40 minutes." }],
    },
  ],
};

let recipe: Recipe;
const page = () => {
  const { ingredients = [], instructions = [] } = recipe;
  const uses = stepUses(ingredients, instructions);
  const done = doneWhen(ingredients, instructions);
  return (
    <MultiplierProvider slug="chicken">
      <UnitProvider lines={[]} drink={false}>
        <TimersProvider recipe="Chicken">
          <ChoicesProvider slug="chicken" choices={readVariations(recipe)}>
            <FocusViewButton
              name="Chicken"
              slug="chicken"
              ingredients={ingredients}
              instructions={instructions}
              uses={uses}
              doneWhen={done}
            />
            <Ingredients slug="chicken" ingredients={ingredients} />
            <Instructions
              slug="chicken"
              ingredients={ingredients}
              instructions={instructions}
              uses={uses}
              done={done}
            />
          </ChoicesProvider>
        </TimersProvider>
      </UnitProvider>
    </MultiplierProvider>
  );
};
const owned = (children: ReactNode) => (
  <LineChanges slug="chicken">{children}</LineChanges>
);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  recipe = structuredClone(CHICKEN);
  actions.saveLine.mockReset().mockImplementation(async (_, change) => {
    const answer = changeLine(recipe, change as LineChange);
    if (!answer.ok) throw new Error(answer.problem);
    recipe = answer.recipe;
    return { ok: true, written: { slug: "chicken", ...answer } };
  });
});
afterEach(() => {
  markKeptCopy(false);
  cleanup();
});

const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const checked = (name: RegExp) =>
  screen.getByRole("checkbox", { name }).getAttribute("aria-checked");
/** The sheet over a line: its words replaced, and saved. */
async function change(label: string, words: string) {
  fireEvent.change(await screen.findByLabelText(label), {
    target: { value: words },
  });
  press("Save");
  await screen.findByText("Saved, changed by you.");
}

describe("changing a line on the page", () => {
  it("is not there for a reader, nor on a kept copy", () => {
    const { unmount } = render(page());
    expect(screen.queryByText("Change a line")).toBeNull();
    unmount();
    markKeptCopy(true);
    render(owned(page()));
    expect(screen.queryByText("Change a line")).toBeNull();
  });

  it("puts a pencil on every ingredient and step, not on a heading", () => {
    render(owned(page()));
    expect(screen.queryAllByTestId("change-line-button")).toHaveLength(0);
    fireEvent.click(screen.getAllByText("Change a line")[0]);
    expect(
      screen
        .getAllByTestId("change-line-button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual([
      "Change 2 tsp salt",
      "Change 6 chicken thighs",
      "Change step 1",
      "Change step 2",
    ]);
    fireEvent.click(screen.getAllByText("Done changing")[0]);
    expect(screen.queryAllByTestId("change-line-button")).toHaveLength(0);
  });

  it("saves the ingredient where it is, keeps its tick, and says whose it is", async () => {
    const { rerender } = render(owned(page()));
    fireEvent.click(screen.getByRole("checkbox", { name: /tsp salt/ }));
    fireEvent.click(screen.getAllByText("Change a line")[0]);
    press("Change 2 tsp salt");
    await change("The ingredient", "1 tsp salt");
    expect(actions.saveLine).toHaveBeenCalledWith("chicken", {
      place: { part: "ingredient", index: 1 },
      was: `${n("2")} tsp salt`,
      text: "1 tsp salt",
    });
    press("Done");
    rerender(owned(page()));
    expect(checked(/1 tsp salt/)).toBe("true");
    const note = screen.getByTestId("line-changed");
    expect(note).toHaveTextContent("Changed by you · History");
    expect(within(note).getByRole("link")).toHaveAttribute(
      "href",
      "/recipe/chicken/history",
    );
  });

  it("takes the note off again with Undo", async () => {
    const { rerender } = render(owned(page()));
    fireEvent.click(screen.getAllByText("Change a line")[0]);
    fireEvent.click(screen.getByRole("checkbox", { name: /^Roast the/ }));
    press("Change step 2");
    await change("The step", "Roast the chicken thighs for 45 minutes.");
    expect(actions.saveLine.mock.calls[0][1].place).toEqual({
      part: "step",
      entry: 1,
      step: 0,
    });
    rerender(owned(page()));
    expect(screen.getByTestId("line-changed")).toBeTruthy();
    press("Undo");
    await waitFor(() =>
      expect(screen.getByLabelText("The step")).toHaveValue(
        "Roast the chicken thighs for 40 minutes.",
      ),
    );
    rerender(owned(page()));
    expect(recipe).toEqual(CHICKEN);
    expect(screen.queryByTestId("line-changed")).toBeNull();
    press("Cancel");
    expect(checked(/^Roast the/)).toBe("true");
  });
});

describe("changing a line in the cook view", () => {
  it("changes the step on screen, and an ingredient it uses", async () => {
    const { rerender } = render(owned(page()));
    press("Cook view");
    const view = within(screen.getByRole("dialog", { name: /Cook view/ }));
    expect(view.queryByTestId("change-line-button")).toBeNull();
    fireEvent.click(view.getByText("Change a line"));
    fireEvent.click(view.getByRole("button", { name: "Change this step" }));
    await change("The step", "Rub the chicken thighs well with the salt.");
    press("Done");
    rerender(owned(page()));
    expect(view.getByTestId("cook-step")).toHaveTextContent(
      "Rub the chicken thighs well with the salt.",
    );
    /* No way out of the cook view on the note. */
    expect(view.getByTestId("line-changed")).toHaveTextContent(
      /^Changed by you$/,
    );
    const uses = within(view.getByTestId("cook-step-uses"));
    fireEvent.click(uses.getByRole("button", { name: "Change 2 tsp salt" }));
    await change("The ingredient", "1 tsp salt");
    expect(actions.saveLine).toHaveBeenLastCalledWith(
      "chicken",
      expect.objectContaining({ place: { part: "ingredient", index: 1 } }),
    );
  });

  it("has a pencil on each line of the whole list too", () => {
    render(owned(page()));
    press("Cook view");
    const view = within(screen.getByRole("dialog", { name: /Cook view/ }));
    fireEvent.click(view.getByRole("button", { name: "All steps" }));
    fireEvent.click(view.getByText("Change a line"));
    expect(view.getAllByTestId("change-line-button")).toHaveLength(4);
  });
});

describe("the inside temperature", () => {
  const SAYS = "USDA says 165°F inside for chicken thighs.";

  it("is under the step that finishes the meat, and no other", () => {
    render(page());
    const note = screen.getByTestId("done-when");
    expect(note).toHaveTextContent(SAYS);
    expect(note.closest("li")).toHaveTextContent("Roast the chicken thighs");
  });

  it("comes up with that step in the cook view, and in its whole list", () => {
    render(page());
    press("Cook view");
    const view = within(screen.getByRole("dialog"));
    expect(view.queryByTestId("done-when")).toBeNull();
    fireEvent.click(view.getByTestId("cook-done"));
    expect(view.getByTestId("done-when")).toHaveTextContent(SAYS);
    fireEvent.click(view.getByRole("button", { name: "All steps" }));
    expect(view.getAllByTestId("done-when")).toHaveLength(1);
  });
});
