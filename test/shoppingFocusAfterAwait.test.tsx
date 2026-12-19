import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LeftOffPanel } from "../websites/recipe-website/common/components/ShoppingPage/Layers";
import { ShoppingPage } from "../websites/recipe-website/common/components/ShoppingPage";
import type {
  ShoppingList,
  ShoppingPageActions,
  ShoppingListState,
} from "../websites/recipe-website/common/components/ShoppingPage/useShoppingList";
import { DEFAULT_SHOPPING_SETTINGS } from "../websites/recipe-website/common/util/shoppingTypes";
import type { ShoppingLeftOff } from "../websites/recipe-website/common/util/shoppingView";

/*
 * 55d: focus after an action's `await`. "Split takes it back" lost its
 * focus check when the server's clock was two months ahead of the
 * browser's: the page set the merges and the status line after the
 * `await`, then asked for a frame to focus the first row it became. An
 * update after an `await` renders in a later task, so a frame could come
 * first, find no such row, and focus nothing. The tests stub
 * `requestAnimationFrame` so that no frame ever comes: focus must wait for
 * React's commit, not for a frame.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const item = (id: string, text: string) => ({
  id,
  text,
  recipe: "r",
  recipeName: "R",
  line: 0,
});

describe("Split's focus (55d)", () => {
  it("focuses the first row it became, with no animation frame", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    /* 64d: the editor answers (`/api/version`), so Split is on. */
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200 })),
    );
    window.localStorage.setItem("shopping-mode", "plan");
    const initial = {
      items: [
        item("01a", "2 cups all purpose flour"),
        item("01b", "1 cup white flour"),
      ],
      settings: DEFAULT_SHOPPING_SETTINGS,
      inventory: [],
      merges: [
        {
          id: "0123456789abcdef",
          keys: ["all purpose flour", "white flour"],
          status: "merged",
          name: "all purpose flour",
        },
      ],
    } as unknown as ShoppingListState;
    const actions = {
      load: vi.fn(),
      decideMerge: vi.fn(),
      splitMerge: vi.fn(async () => {
        /* The server answers a beat later, as it does on a busy machine. */
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { merges: [] };
      }),
    } as unknown as ShoppingPageActions;
    render(<ShoppingPage initial={initial} actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Split/ }));
    await waitFor(() =>
      expect(screen.getByTestId("shopping-split-status").textContent).toMatch(
        /^Split back/,
      ),
    );
    await waitFor(() => {
      const box = document.querySelector(
        '[data-key="name:all purpose flour"] input[type="checkbox"]',
      );
      expect(box).not.toBeNull();
      expect(document.activeElement).toBe(box);
    });
  });
});

describe("Restore's focus (55d)", () => {
  it("focuses the row back on the list, with no animation frame", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const entry = {
      row: { key: "name:water", name: "water", label: "water" },
      reason: "always left off",
      source: "rule",
      id: "r1",
      key: "water",
    } as unknown as ShoppingLeftOff;
    function Harness() {
      const [entries, setEntries] = useState([entry]);
      const list = {
        leaveOff: async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          setEntries([]);
          return { changed: true };
        },
        setLayer: vi.fn(),
        canLayer: true,
      } as unknown as ShoppingList;
      return (
        <>
          <LeftOffPanel entries={entries} list={list} />
          {entries.length === 0 && (
            <div data-testid="shopping-row" data-key="name:water">
              <input type="checkbox" aria-label="water" />
            </div>
          )}
        </>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByText(/^Left off the list/));
    fireEvent.click(await screen.findByRole("button", { name: /Restore/ }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("water")),
    );
  });
});
