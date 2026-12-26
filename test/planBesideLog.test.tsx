// 72a with side by side: a plan drawn from the library, beside a recipe, ticks
// into the Made it log as its own page does. The actions are stood in for;
// `cooked.test.ts` runs the real ones.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const actions = vi.hoisted(() => ({
  readPlanLog: vi.fn(),
  tickPlanRow: vi.fn(),
  untickPlanRow: vi.fn(),
  logCooked: vi.fn(),
  changeCooked: vi.fn(),
  forgetCooked: vi.fn(),
}));
vi.mock("recipe-editor/controller/actions/cooked", () => actions);
vi.mock("recipe-editor/controller/actions/cookedOnce", () => ({
  logCookedOnce: vi.fn(),
}));
vi.mock("recipe-editor/controller/actions/groups", () => ({
  addRecipeToGroup: vi.fn(),
}));
vi.mock("recipe-editor/controller/actions/shopping", () => ({
  addToShoppingList: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/recipe/pie",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
}));

import { PlanAway } from "recipe-website-common/components/LibraryPages/recipeAndPlan";
import {
  AwayAddsContext,
  type AwayAdds,
} from "recipe-website-common/context/AwayAddsContext";
import { parseLibrary } from "recipe-website-common/library/library";
import { AwayExtras } from "../websites/recipe-website/editor/src/away/AwayExtras";

const recipe = (name: string) => ({
  name,
  date: 1,
  ingredients: [{ ingredient: "2 eggs" }],
  instructions: [{ name: "", text: "Bake it." }],
});
const library = parseLibrary({
  format: 1,
  asOf: 1,
  recipes: { pie: recipe("Pie"), stew: recipe("Stew") },
  versions: {},
  groups: {
    week: {
      name: "Our week",
      date: 1,
      kind: "meal-plan",
      items: [{ recipe: "pie" }, { recipe: "stew" }],
    },
  },
  tree: {},
  terms: {},
  features: [],
  grams: [],
  nutrition: { entries: [] },
})!;

const STEW = { recipe: "stew", row: "recipe:stew" };
let ticks: Array<typeof STEW> = [];

function open(owner = true) {
  localStorage.setItem("plan-mode", "cook");
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AwayAddsContext.Provider value={owner ? ({} as AwayAdds) : undefined}>
        <AwayExtras library={library}>
          <PlanAway library={library} slug="week" />
        </AwayExtras>
      </AwayAddsContext.Provider>
    </QueryClientProvider>,
  );
}
const count = () => screen.findByTestId("plan-made-count");
const kept = () => localStorage.getItem("plan-made:week");

beforeEach(() => {
  localStorage.clear();
  ticks = [];
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
  actions.readPlanLog.mockReset().mockImplementation(async () => ({
    before: {
      pie: { last: "2026-12-20", times: 1, note: "Less sugar" },
    },
    ticks: { week: [...ticks] },
    formerSlugs: ["old-week"],
  }));
  actions.tickPlanRow.mockReset().mockImplementation(async (_plan, tick) => {
    ticks.push(tick);
    return { ok: true };
  });
  actions.untickPlanRow.mockReset().mockImplementation(async () => {
    ticks = [];
    return { ok: true };
  });
});

describe("a plan drawn beside a recipe", () => {
  it("ticks into the log, and shows what is ticked there", async () => {
    open();
    expect(await screen.findByText(/Less sugar/)).toBeVisible();
    expect(screen.getByText("ticks go in your Made it log")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Mark Stew made" }));
    await waitFor(() =>
      expect(actions.tickPlanRow).toHaveBeenCalledWith(
        "week",
        STEW,
        expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      ),
    );
    await waitFor(async () =>
      expect(await count()).toHaveTextContent("1 of 2"),
    );
    expect(kept()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    await waitFor(async () =>
      expect(await count()).toHaveTextContent("0 of 2"),
    );
    expect(actions.untickPlanRow).toHaveBeenCalledWith(
      "week",
      ["old-week"],
      undefined,
    );
  });

  it("opens with what another device ticked", async () => {
    ticks = [STEW];
    open();
    await waitFor(async () =>
      expect(await count()).toHaveTextContent("1 of 2"),
    );
  });

  it("keeps ticks on the device with the editor out of reach", async () => {
    actions.readPlanLog.mockRejectedValue(new Error("Failed to fetch"));
    open();
    expect(await screen.findByText("ticks stay on this phone")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Mark Stew made" }));
    await waitFor(() => expect(kept()).toContain("recipe:stew"));
    expect(actions.tickPlanRow).not.toHaveBeenCalled();
  });

  it("asks for no log for a guest", async () => {
    open(false);
    expect(await screen.findByText("ticks stay on this phone")).toBeVisible();
    expect(actions.readPlanLog).not.toHaveBeenCalled();
  });
});
