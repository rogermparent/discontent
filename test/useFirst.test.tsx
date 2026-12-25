// "Use first" on /make: the saved list's things that have been there longest,
// the recipes that use them, and its two taps with their Undo.

import { useCallback, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  UseFirst,
  recipesUsing,
} from "recipe-website-common/components/MakePage/UseFirst";
import { useShelfDays } from "recipe-website-common/components/MakePage/useShelfDays";
import { prepareCorpus } from "recipe-website-common/util/makeable";

const RECIPES = [
  {
    slug: "dal",
    name: "Spinach Dal",
    ingredients: ["2 cups spinach", "1 cup lentils"],
  },
  {
    slug: "soup",
    name: "Green Soup",
    ingredients: ["4 cups spinach", "1 cup buttermilk", "1 leek"],
  },
  { slug: "toast", name: "Toast", ingredients: ["2 slices bread"] },
];
const PREPARED = prepareCorpus(RECIPES);
const TODAY = "2026-12-25";
const SINCE = {
  spinach: "2026-12-16",
  buttermilk: "2026-12-14",
  berries: "2026-12-18",
};

describe("the recipes", () => {
  it("use most of them first, then the nearest to makeable", () => {
    const picks = recipesUsing({
      items: ["buttermilk", "spinach"],
      scoped: RECIPES,
      prepared: PREPARED,
      counted: ["lentils"],
      staples: [],
    });
    expect(
      picks.map(({ recipe, uses, missing }) => [recipe.slug, uses, missing]),
    ).toEqual([
      ["soup", ["buttermilk", "spinach"], 1],
      ["dal", ["spinach"], 0],
    ]);
  });
});

const write = vi.fn(async () => true);
const setDay = vi.fn(async (item: string, day = TODAY) => ({
  since: { ...SINCE, [item]: day },
}));
const feature = vi.fn();

function Page({ since = SINCE }: { since?: Record<string, string> }) {
  const [undo, setUndo] = useState<() => void>();
  const [said, setSaid] = useState("");
  const [items, setItems] = useState(["berries", "buttermilk", "spinach"]);
  const save = useCallback(
    async ({ add, remove }: { add: string[]; remove: string[] }) => {
      const ok = await (write as (diff: unknown) => Promise<boolean>)({
        add,
        remove,
      });
      if (ok) {
        setItems((held) => [
          ...held.filter((item) => !remove.includes(item)),
          ...add,
        ]);
      }
      return ok;
    },
    [],
  );
  const toast = useCallback((message: string, back?: () => void) => {
    setUndo(() => back);
    setSaid(message);
  }, []);
  const shelf = useShelfDays({ since, today: TODAY, setDay }, save, toast)!;
  return (
    <>
      <UseFirst
        items={items}
        scoped={RECIPES}
        prepared={PREPARED}
        counted={["lentils"]}
        staples={[]}
        featured={["spinach"]}
        onFeature={feature}
        {...shelf}
      />
      <p role="status">{said}</p>
      {undo && <button onClick={undo}>Undo</button>}
    </>
  );
}
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

it("offers no recipe that only takes a stand-in", () => {
  const recipes = [
    { slug: "rice", name: "Fried Rice", ingredients: ["2 scallions, sliced"] },
    { slug: "roast", name: "Roast", ingredients: ["1 red onion"] },
  ];
  const picks = recipesUsing({
    items: ["scallions"],
    scoped: recipes,
    prepared: prepareCorpus(recipes),
    counted: [],
    staples: [],
  });
  expect(picks.map(({ recipe }) => recipe.slug)).toEqual(["rice"]);
});

describe("the panel", () => {
  it("is not there when nothing is pressing", () => {
    render(<Page since={{ spinach: TODAY }} />);
    expect(screen.queryByTestId("make-use-first")).toBeNull();
  });

  it("says how long each has been there, and which recipes use them", () => {
    render(<Page />);
    const panel = screen.getByRole("region", { name: "Use first" });
    const rows = within(panel).getAllByTestId("use-first-item");
    expect(rows[0]).toHaveTextContent(
      "buttermilk 11 days here. Clemson Extension says 1 to 2 weeks.",
    );
    expect(rows[1]).toHaveTextContent("spinach 9 days here.");
    expect(
      within(panel)
        .getAllByTestId("use-first-recipe")
        .map((row) => row.textContent),
    ).toEqual([
      "Green Soup uses buttermilk and spinach, 1 more to get",
      "Spinach Dal uses spinach, and you have the rest",
    ]);
    /* Over its time: said apart, and offered no recipe. */
    expect(panel).toHaveTextContent("Here longer than usual");
    expect(rows[2]).toHaveTextContent("berries 7 days here.");
    expect(
      within(rows[2]).queryByRole("button", { name: "berries" }),
    ).toBeNull();
    /* Its name asks for its recipes, as the shelf's labels do. */
    expect(screen.getByRole("button", { name: "spinach" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    press("buttermilk");
    expect(feature).toHaveBeenCalledExactlyOnceWith("buttermilk");
  });

  it("takes a used-up thing off the list; Undo brings its day back", async () => {
    write.mockClear();
    setDay.mockClear();
    render(<Page />);
    press("Used up the spinach");
    expect(await screen.findByText("Used up the spinach.")).toBeVisible();
    expect(write).toHaveBeenLastCalledWith({ add: [], remove: ["spinach"] });
    expect(screen.queryByRole("button", { name: "spinach" })).toBeNull();
    press("Undo");
    await waitFor(() =>
      expect(setDay).toHaveBeenCalledExactlyOnceWith("spinach", "2026-12-16"),
    );
    expect(
      await screen.findByRole("button", { name: "spinach" }),
    ).toBeVisible();
  });

  it("counts a new one from today", async () => {
    setDay.mockClear();
    render(<Page />);
    press("Got more berries");
    expect(await screen.findByText("berries: from today.")).toBeVisible();
    expect(setDay).toHaveBeenCalledExactlyOnceWith("berries", undefined);
    expect(screen.queryByText("Here longer than usual")).toBeNull();
    press("Undo");
    expect(await screen.findByText("Here longer than usual")).toBeVisible();
  });

  it("says so when a tap failed, and changes nothing", async () => {
    write.mockResolvedValueOnce(false);
    render(<Page />);
    press("Used up the spinach");
    expect(await screen.findByText(/couldn't be updated/)).toBeVisible();
    expect(screen.getByRole("button", { name: "spinach" })).toBeVisible();
  });
});
