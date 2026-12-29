import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChoicesProvider } from "recipe-website-common/components/View/Choices";
import { FocusViewButton } from "recipe-website-common/components/View/FocusView";
import { Ingredients } from "recipe-website-common/components/View/Ingredients";
import { Instructions } from "recipe-website-common/components/View/Instructions";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import {
  firstOpenStep,
  ingredientTicks,
  stepTicks,
} from "recipe-website-common/components/View/Ticks/cookProgress";
import { TimersProvider } from "recipe-website-common/components/View/Timers";
import { UnitProvider } from "recipe-website-common/components/View/Units";
import type { Recipe } from "recipe-website-common/controller/types";
import { appState } from "recipe-website-common/state/appState";
import { cookClock, cookProgress } from "recipe-website-common/state/kinds";
import { readVariations } from "recipe-website-common/util/readChoices";

/*
 * The ticks on a recipe's ingredients and steps: one set for its page and its
 * cook view, kept as its scale is (docs/app-state.md).
 */

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/recipe/rolls",
}));

const HOUR = 60 * 60_000;

const ROLLS = {
  name: "Rolls",
  date: 0,
  ingredients: [
    { ingredient: "3 cups flour" },
    { ingredient: "1 teaspoon salt" },
    { ingredient: "For the top:", type: "heading" },
    { ingredient: "1 teaspoon salt" },
  ],
  instructions: [
    { text: "Mix the dough." },
    {
      name: "Shape",
      instructions: [{ text: "Roll into balls." }, { text: "Let them rest." }],
    },
    { text: "Bake." },
  ],
} as unknown as Recipe;

function open(recipe: Recipe = ROLLS, slug = "rolls") {
  const { ingredients, instructions } = recipe;
  return render(
    <MultiplierProvider slug={slug}>
      <UnitProvider lines={[]} drink={false}>
        <TimersProvider recipe={recipe.name}>
          <ChoicesProvider slug={slug} choices={readVariations(recipe)}>
            <FocusViewButton
              name={recipe.name}
              slug={slug}
              ingredients={ingredients}
              instructions={instructions}
            />
            <Ingredients slug={slug} ingredients={ingredients} />
            <Instructions
              slug={slug}
              ingredients={ingredients}
              instructions={instructions}
            />
          </ChoicesProvider>
        </TimersProvider>
      </UnitProvider>
    </MultiplierProvider>,
  );
}
const box = (name: string | RegExp, at = 0) =>
  screen.getAllByRole("checkbox", { name })[at];
const isTicked = (element: HTMLElement) =>
  element.getAttribute("aria-checked") === "true";
const openCookView = () => {
  fireEvent.click(screen.getByRole("button", { name: "Cook view" }));
  return within(screen.getByRole("dialog"));
};
const progress = () => screen.getByTestId("cook-progress").textContent;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a recipe's ticks", () => {
  it("are there when the recipe is opened again, and only there", () => {
    open();
    fireEvent.click(box("3 cups flour"));
    fireEvent.click(box("Mix the dough."));
    cleanup();

    open();
    expect(isTicked(box("3 cups flour"))).toBe(true);
    expect(isTicked(box("Mix the dough."))).toBe(true);
    expect(isTicked(box("Bake."))).toBe(false);
    cleanup();

    open(ROLLS, "other-rolls");
    expect(isTicked(box("3 cups flour"))).toBe(false);
  });

  it("tells two lines of the same words apart", () => {
    open();
    fireEvent.click(box("1 teaspoon salt", 1));
    expect(isTicked(box("1 teaspoon salt", 0))).toBe(false);
    expect(isTicked(box("1 teaspoon salt", 1))).toBe(true);
  });

  it("are the cook view's, both ways", () => {
    open();
    fireEvent.click(box("3 cups flour"));
    fireEvent.click(box("Mix the dough."));

    const view = openCookView();
    /* It opens on the first step not done. */
    expect(progress()).toBe("Step 2 of 4");
    expect(
      isTicked(
        view.getByRole("checkbox", { name: "3 cups flour", hidden: true }),
      ),
    ).toBe(true);
    fireEvent.click(view.getByTestId("cook-done"));
    expect(progress()).toBe("Step 3 of 4");
    fireEvent.click(view.getByRole("button", { name: "Close cook view" }));

    expect(isTicked(box("Roll into balls."))).toBe(true);
    expect(isTicked(box("Let them rest."))).toBe(false);
  });

  it("move the cook view on when steps are ticked on the page", () => {
    open();
    let view = openCookView();
    fireEvent.click(view.getByTestId("cook-done"));
    fireEvent.click(view.getByRole("button", { name: "Close cook view" }));
    fireEvent.click(box("Roll into balls."));
    fireEvent.click(box("Let them rest."));
    view = openCookView();
    expect(progress()).toBe("Step 4 of 4");
  });

  it("keep the one step on screen when it is ticked by its box", () => {
    open();
    const view = openCookView();
    fireEvent.click(view.getByRole("checkbox", { name: "Mix the dough." }));
    expect(progress()).toBe("Step 1 of 4");
  });

  const clear = (of: string) =>
    screen.queryByRole("button", { name: `Clear ticks, ${of}` });
  const clockOf = () => appState().get(cookClock, "rolls");
  const undo = (of: string) =>
    screen.queryByRole("button", { name: `Undo, ${of}` });

  it("go with Clear ticks, each list its own, once there are any", () => {
    open();
    expect(clear("ingredients")).toBeNull();
    expect(clear("steps")).toBeNull();
    fireEvent.click(box("3 cups flour"));
    fireEvent.click(box("Mix the dough."));
    fireEvent.click(clear("steps")!);
    expect(isTicked(box("Mix the dough."))).toBe(false);
    expect(isTicked(box("3 cups flour"))).toBe(true);
    fireEvent.click(clear("ingredients")!);
    expect(isTicked(box("3 cups flour"))).toBe(false);
    /* Nothing ticked, nothing kept. */
    expect(appState().all(cookProgress)).toEqual([]);
  });

  it("come back with Undo to the time they were made", () => {
    open();
    fireEvent.click(box("3 cups flour"));
    fireEvent.click(box("Mix the dough."));
    const { ticks } = clockOf()!;
    expect(ticks).toHaveLength(2);
    fireEvent.click(clear("steps")!);
    expect(clockOf()).toBeUndefined();
    fireEvent.click(undo("steps")!);
    expect(clockOf()).toEqual({ ticks });
    fireEvent.click(clear("ingredients")!);
    fireEvent.click(undo("ingredients")!);
    expect(clockOf()).toEqual({ ticks });
  });

  it("come back with Undo, the cook view's place too, until the next tick", () => {
    open();
    const view = openCookView();
    fireEvent.click(view.getByTestId("cook-done"));
    fireEvent.click(view.getByTestId("cook-done"));
    fireEvent.click(view.getByRole("button", { name: "Back" }));
    fireEvent.click(view.getByRole("button", { name: "Close cook view" }));

    const button = clear("steps")!;
    button.focus();
    fireEvent.click(button);
    expect(screen.getByText("Ticks cleared.")).toBeTruthy();
    /* The same button, so the focus is still on it. */
    expect(document.activeElement).toBe(undo("steps"));
    fireEvent.click(undo("steps")!);
    expect(isTicked(box("Mix the dough."))).toBe(true);
    expect(isTicked(box("Roll into balls."))).toBe(true);
    openCookView();
    expect(progress()).toBe("Step 2 of 4");
    fireEvent.click(screen.getByRole("button", { name: "Close cook view" }));

    fireEvent.click(clear("steps")!);
    fireEvent.click(box("Bake."));
    fireEvent.click(box("Bake."));
    expect(undo("steps")).toBeNull();
    expect(isTicked(box("Mix the dough."))).toBe(false);
  });

  it("last 12 hours from the last one", () => {
    vi.useFakeTimers({ now: 0 });
    open();
    fireEvent.click(box("3 cups flour"));
    vi.setSystemTime(11 * HOUR);
    fireEvent.click(box("Mix the dough."));
    cleanup();
    vi.setSystemTime(22 * HOUR);
    open();
    expect(isTicked(box("3 cups flour"))).toBe(true);
    cleanup();
    vi.setSystemTime(23 * HOUR);
    open();
    expect(isTicked(box("3 cups flour"))).toBe(false);
  });

  it("stay on their own words when the recipe is edited meanwhile", () => {
    open();
    fireEvent.click(box("1 teaspoon salt"));
    fireEvent.click(box("Roll into balls."));
    cleanup();
    open({
      ...ROLLS,
      ingredients: [{ ingredient: "2 eggs" }, ...ROLLS.ingredients!],
      instructions: [{ text: "Heat the oven." }, ...ROLLS.instructions!],
    } as Recipe);
    expect(isTicked(box("3 cups flour"))).toBe(false);
    expect(isTicked(box("1 teaspoon salt"))).toBe(true);
    expect(isTicked(box("Mix the dough."))).toBe(false);
    expect(isTicked(box("Roll into balls."))).toBe(true);
  });

  it("read what another version wrote, or nothing", () => {
    const key = "app-state:v1:cook-progress:rolls";
    const kept = (value: unknown) => {
      localStorage.setItem(key, JSON.stringify({ value, until: null }));
      return appState().get(cookProgress, "rolls");
    };
    expect(kept("junk")).toBeUndefined();
    expect(kept(null)).toBeUndefined();
    expect(kept({ done: [1, "Bake."], step: -1, layout: "wide" })).toEqual({
      done: ["Bake."],
      gathered: [],
    });
  });
});

describe("the cook view", () => {
  it("leaves a finished step readable", () => {
    open();
    const view = openCookView();
    fireEvent.click(view.getByRole("checkbox", { name: "Mix the dough." }));
    const step = view.getByRole("checkbox", {
      name: "Mix the dough.",
    }).parentElement!;
    expect(step.className).toContain("text-muted-foreground");
    expect(step.className).not.toMatch(/line-through|opacity-/);
  });

  it("takes the focus and gives it back", async () => {
    open();
    const button = screen.getByRole("button", { name: "Cook view" });
    button.focus();
    openCookView();
    const close = screen.getByRole("button", { name: "Close cook view" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("closes on a phone's Back, and stays closed", () => {
    const watchers = new Set<{ onclose?: () => void }>();
    vi.stubGlobal(
      "CloseWatcher",
      class {
        onclose?: () => void;
        constructor() {
          watchers.add(this);
        }
        destroy() {
          watchers.delete(this);
        }
      },
    );
    open();
    expect(watchers.size).toBe(0);
    openCookView();
    expect(watchers.size).toBe(1);
    act(() => watchers.forEach((watcher) => watcher.onclose?.()));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(watchers.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it("leaves an Escape that something over it has taken", () => {
    open();
    openCookView();
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
    });
    escape.preventDefault();
    fireEvent(document, escape);
    expect(screen.queryByRole("dialog")).not.toBeNull();
  });
});

describe("names for ticks", () => {
  it("number repeats across the whole recipe", () => {
    expect(ingredientTicks(ROLLS.ingredients!)).toEqual([
      "3 cups flour",
      "1 teaspoon salt",
      "For the top:",
      "1 teaspoon salt\n2",
    ]);
    expect(
      stepTicks([
        { text: "Rest." },
        { name: "A", instructions: [{ text: "Rest." }, { text: "Bake." }] },
      ]),
    ).toEqual([["Rest."], ["Rest.\n2", "Bake."]]);
    expect(stepTicks(undefined)).toEqual([]);
  });

  it("finds the first step not done, or the last when all are", () => {
    expect(firstOpenStep(new Set(), 4)).toBe(0);
    expect(firstOpenStep(new Set([0, 1, 3]), 4)).toBe(2);
    expect(firstOpenStep(new Set([0, 1, 2, 3]), 4)).toBe(3);
    expect(firstOpenStep(new Set(), 0)).toBe(0);
  });
});
