import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cookHref,
  dishHref,
  dishQuery,
  leadDish,
  MOST_DISHES,
  moveDish,
} from "recipe-website-common/components/CookingNow/cookingNow";
import { ChoicesProvider } from "recipe-website-common/components/View/Choices";
import { FocusViewButton } from "recipe-website-common/components/View/FocusView";
import { Instructions } from "recipe-website-common/components/View/Instructions";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import {
  KitchenTimers,
  TimersProvider,
} from "recipe-website-common/components/View/Timers";
import { UnitProvider } from "recipe-website-common/components/View/Units";
import type { Recipe } from "recipe-website-common/controller/types";
import { appState } from "recipe-website-common/state/appState";
import {
  cookingNow,
  type CookingDish,
} from "recipe-website-common/state/kinds";
import type { KitchenTimer } from "recipe-website-common/util/kitchenTimers";
import { readVariations } from "recipe-website-common/util/readChoices";

/*
 * Several dishes on the go: which recipes are on the list, the cook view's row
 * of them, and the strip on every other page (docs/cooking-now.md).
 */

const at = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => at.path,
}));

const recipe = (name: string, steps: string[]) =>
  ({
    name,
    date: 0,
    ingredients: [{ ingredient: "1 cup stock" }],
    instructions: steps.map((text) => ({ text })),
  }) as unknown as Recipe;

const RECIPES: Record<string, Recipe> = {
  "prime-rib": recipe("Prime Rib", [
    "Salt it.",
    "Roast for 40 minutes.",
    "Rest it.",
  ]),
  "pan-gravy": recipe("Pan Gravy", ["Simmer for 10 minutes.", "Strain it."]),
};

/** The page at `path`: a recipe's, or any other. */
function visit(path: string) {
  cleanup();
  window.history.replaceState(null, "", path);
  at.path = window.location.pathname;
  const slug = /^\/recipe\/(.+)$/.exec(at.path)?.[1] ?? "";
  const found = RECIPES[slug];
  render(
    <KitchenTimers>
      {found && (
        <MultiplierProvider slug={slug}>
          <UnitProvider lines={[]} drink={false}>
            <TimersProvider recipe={found.name} page={at.path}>
              <ChoicesProvider slug={slug} choices={readVariations(found)}>
                <FocusViewButton
                  name={found.name}
                  slug={slug}
                  ingredients={found.ingredients}
                  instructions={found.instructions}
                />
                <Instructions
                  slug={slug}
                  ingredients={found.ingredients}
                  instructions={found.instructions}
                />
              </ChoicesProvider>
            </TimersProvider>
          </UnitProvider>
        </MultiplierProvider>
      )}
    </KitchenTimers>,
  );
}
const strip = () => screen.queryByTestId("cooking-strip");
const row = () => screen.queryByTestId("dish-switch");
const done = () => fireEvent.click(screen.getByTestId("cook-done"));
const list = () =>
  (appState().get(cookingNow) ?? []).map(({ slug, step }) => [slug, step]);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 12) });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("the dishes on the go", () => {
  it("are the recipes opened in the cook view, each at its own step", () => {
    visit("/recipe/prime-rib");
    expect(list()).toEqual([]);
    visit("/recipe/prime-rib?scale=2&cook=1");
    expect(row()).toBeNull();
    done();
    visit("/recipe/pan-gravy?cook=1");
    expect(list()).toEqual([
      ["prime-rib", 1],
      ["pan-gravy", 0],
    ]);
    const chips = within(row()!);
    expect(chips.getByText("Pan Gravy").parentElement).toHaveAttribute(
      "aria-current",
      "true",
    );
    const rib = chips.getByRole("link", { name: /Prime Rib/ });
    expect(rib).toHaveTextContent("step 2 of 3");
    /* The plan's scale goes back with it. */
    expect(rib).toHaveAttribute("href", "/recipe/prime-rib?scale=2&cook=1");

    visit("/recipe/prime-rib?scale=2&cook=1");
    expect(screen.getByTestId("cook-progress")).toHaveTextContent(
      "Step 2 of 3",
    );
    expect(
      within(row()!).getByRole("link", { name: /Pan Gravy/ }),
    ).toHaveTextContent("not started");
  });

  it("come off once the last step is done, and back when it is not", () => {
    visit("/recipe/pan-gravy?cook=1");
    done();
    expect(list()).toEqual([["pan-gravy", 1]]);
    done();
    expect(list()).toEqual([]);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("checkbox", {
        name: "Strain it.",
      }),
    );
    expect(list()).toEqual([["pan-gravy", 1]]);
  });

  it("follow the ticks on the recipe's page, which put none there", () => {
    visit("/recipe/prime-rib");
    fireEvent.click(screen.getByRole("checkbox", { name: "Salt it." }));
    expect(list()).toEqual([]);
    visit("/recipe/prime-rib?cook=1");
    visit("/recipe/prime-rib");
    fireEvent.click(screen.getByRole("checkbox", { name: /^Roast for/ }));
    expect(list()).toEqual([["prime-rib", 2]]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Rest it." }));
    expect(list()).toEqual([]);
  });

  it("keep a plan's scale when the recipe is opened plain meanwhile", () => {
    const plan = "/recipe/prime-rib?scale=2&fill=a%3Db&cook=1";
    visit(plan);
    done();
    const running = JSON.stringify(appState().get(cookingNow));

    /* From a search: neither looking at it nor a tick changes what it is. */
    vi.setSystemTime(Date.now() + 1000);
    visit("/recipe/prime-rib");
    expect(JSON.stringify(appState().get(cookingNow))).toBe(running);
    fireEvent.click(screen.getByRole("checkbox", { name: /^Roast for/ }));
    expect(list()).toEqual([["prime-rib", 2]]);
    visit("/shopping");
    expect(within(strip()!).getByRole("link")).toHaveAttribute("href", plan);
    /* A timer's link and its alert go to the same place. */
    expect(cookHref("/recipe/prime-rib")).toBe(plan);
    expect(cookHref("/recipe/pan-gravy")).toBe("/recipe/pan-gravy?cook=1");
  });

  it("are over after 12 hours, each on its own", () => {
    visit("/recipe/prime-rib?cook=1");
    vi.setSystemTime(Date.now() + 7 * 60 * 60_000);
    visit("/recipe/pan-gravy?cook=1");
    vi.setSystemTime(Date.now() + 6 * 60 * 60_000);
    done();
    expect(list()).toEqual([["pan-gravy", 1]]);
  });
});

describe("the strip", () => {
  it("is on every page but the dish's own, and comes off by hand", () => {
    visit("/recipe/prime-rib?cook=1");
    done();
    visit("/recipe/prime-rib");
    expect(strip()).toBeNull();
    visit("/shopping");
    expect(strip()).toHaveTextContent("Prime Ribstep 2 of 3");
    expect(within(strip()!).getByRole("link")).toHaveAttribute(
      "href",
      "/recipe/prime-rib?cook=1",
    );
    /* No timer, so no tray of them. */
    expect(screen.queryByTestId("timer-tray")).toBeNull();

    vi.setSystemTime(Date.now() + 1000);
    visit("/recipe/pan-gravy?cook=1");
    visit("/drinks");
    expect(strip()).toHaveTextContent("Pan Gravynot started · 1 more dish");
    fireEvent.click(
      screen.getByRole("button", { name: "Done cooking Pan Gravy" }),
    );
    expect(strip()).toHaveTextContent("Prime Ribstep 2 of 3");
    fireEvent.click(
      screen.getByRole("button", { name: "Done cooking Prime Rib" }),
    );
    expect(strip()).toBeNull();
    expect(localStorage.getItem("app-state:v1:cooking-now:")).toBeNull();
  });
});

const dish = (slug: string, more: Partial<CookingDish> = {}): CookingDish => ({
  slug,
  name: slug,
  about: slug,
  query: "",
  step: 0,
  of: 3,
  started: false,
  at: 0,
  ...more,
});
const timer = (
  slug: string,
  endsAt: number,
  status: KitchenTimer["status"] = "running",
): KitchenTimer => ({
  id: `/recipe/${slug}#step-1-${endsAt}`,
  page: `/recipe/${slug}`,
  label: "Step 1",
  text: "",
  seconds: 1,
  status,
  endsAt,
});

describe("leadDish", () => {
  const rib = dish("rib", { at: 1 });
  const rolls = dish("rolls", { at: 2 });

  it("is the one whose timer is up first, else the last worked on", () => {
    expect(leadDish([rib, rolls], [], 0)).toBe(rolls);
    expect(leadDish([rib, rolls], [timer("rib", 50)], 0)).toBe(rib);
    expect(
      leadDish([rib, rolls], [timer("rib", 50), timer("rolls", 40)], 0),
    ).toBe(rolls);
    expect(leadDish([rib, rolls], [timer("rib", 50, "paused")], 0)).toBe(rolls);
    expect(leadDish([], [timer("rib", 50)], 0)).toBeUndefined();
  });
});

describe("moveDish", () => {
  it("keeps no more than anyone cooks, the longest left going first", () => {
    const { at: _, ...first } = dish("d0");
    for (let i = 0; i <= MOST_DISHES; i++) {
      moveDish(
        { ...first, slug: `d${i}` },
        { open: true, now: Date.now() + i },
      );
    }
    expect(list()).toHaveLength(MOST_DISHES);
    expect(list().flat()).not.toContain("d0");
  });
});

describe("a dish's address", () => {
  it("keeps a plan row's scale, pick and fill-ins, and nothing else", () => {
    const query = dishQuery("?cook=1&scale=1%2F2&fill=a%3Db&fill=c%3Dd&x=1");
    expect(query).toBe("scale=1%2F2&fill=a%3Db&fill=c%3Dd");
    expect(dishHref({ slug: "rolls", query })).toBe(
      `/recipe/rolls?${query}&cook=1`,
    );
    expect(dishHref({ slug: "rolls", query: "" })).toBe("/recipe/rolls?cook=1");
  });
});
