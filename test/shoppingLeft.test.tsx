import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appState } from "recipe-website-common/state/appState";
import { shoppingLeft } from "recipe-website-common/state/kinds";
import { addAndSay } from "recipe-website-common/util/shoppingAddAndSay";
import { leftWithOutbox } from "recipe-website-common/util/shoppingLeft";
import { saveCurrentShoppingList } from "recipe-website-common/util/shoppingLists";
import {
  applyChange,
  overlay,
  type OutboxChange,
  type OutboxEntry,
} from "recipe-website-common/util/shoppingOutbox";
import {
  DEFAULT_SHOPPING_SETTINGS,
  type ShoppingItem,
} from "recipe-website-common/util/shoppingTypes";
import { buildShoppingView } from "recipe-website-common/util/shoppingView";
import { ShoppingCount } from "../websites/recipe-website/editor/src/shopping/ShoppingCount";

/*
 * How many things are left to buy, on the bottom bar's Shopping
 * (docs/bottom-bar.md): the number `/shopping` shows, wherever the owner is.
 */

const path = { value: "/" };
vi.mock("next/navigation", () => ({ usePathname: () => path.value }));

const item = (id: string, text: string, checked = false): ShoppingItem => ({
  id,
  text,
  ...(checked ? { checked } : {}),
});
/* Flour twice is one row; milk is ticked. */
const ITEMS = [
  item("01a", "2 cups flour"),
  item("01b", "1 cup flour"),
  item("01c", "3 eggs"),
  item("01d", "1 cup milk", true),
];
const viewOf = (items: ShoppingItem[]) =>
  buildShoppingView(items, DEFAULT_SHOPPING_SETTINGS);

function outbox(...changes: OutboxChange[]): Map<string, OutboxEntry> {
  return changes.reduce(
    (entries, change) => applyChange(entries, "main", change, (id) => id, 1),
    new Map<string, OutboxEntry>(),
  );
}

describe("leftWithOutbox", () => {
  const cases: [string, OutboxChange[], number][] = [
    ["nothing waiting", [], 2],
    ["half a row ticked", [{ kind: "check", ids: ["01a"] }], 2],
    ["the whole row ticked", [{ kind: "check", ids: ["01a", "01b"] }], 1],
    ["a held tick", [{ kind: "check", ids: ["01c"], held: true }], 1],
    ["a line removed", [{ kind: "remove", ids: ["01c"] }], 1],
    ["one unticked", [{ kind: "uncheck", ids: ["01d"] }], 3],
    ["a line typed here", [{ kind: "add", id: "01e", text: "tea" }], 3],
    [
      "typed and ticked",
      [
        { kind: "add", id: "01e", text: "tea" },
        { kind: "check", ids: ["01e"] },
      ],
      2,
    ],
    /* The editor has it already: not counted twice. */
    ["an add that landed", [{ kind: "add", id: "01c", text: "3 eggs" }], 2],
  ];
  for (const [what, changes, left] of cases) {
    it(`counts as the page would: ${what}`, () => {
      const entries = outbox(...changes);
      expect(leftWithOutbox(viewOf(ITEMS), ITEMS, entries, "main")).toBe(left);
      expect(viewOf(overlay(ITEMS, entries, "main")).counts.remaining).toBe(
        left,
      );
    });
  }

  it("leaves another list's changes alone", () => {
    const entries = outbox({ kind: "check", ids: ["01c"] });
    expect(leftWithOutbox(viewOf(ITEMS), ITEMS, entries, "other")).toBe(2);
  });
});

describe("the editor's count", () => {
  const answer = vi.fn<(url: string) => Response>();
  const list = (items: ShoppingItem[], extra = {}) =>
    Response.json({ items, view: viewOf(items), ...extra });
  let phone = true;

  beforeEach(() => {
    phone = true;
    path.value = "/";
    vi.stubGlobal("fetch", async (url: string) => answer(url));
    vi.stubGlobal("matchMedia", () => ({ matches: phone }));
    answer.mockReset().mockImplementation(() => list(ITEMS));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    act(() => {
      saveCurrentShoppingList("main");
      appState().signedOut();
    });
    localStorage.clear();
  });
  const shown = (text: string) =>
    waitFor(() =>
      expect(screen.getByTestId("tab-count")).toHaveTextContent(text),
    );

  it("reads the list, and not again for the next page", async () => {
    render(<ShoppingCount />);
    await shown("2");
    cleanup();
    render(<ShoppingCount />);
    await shown("2");
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it("reads again when something is added from a recipe", async () => {
    render(<ShoppingCount />);
    await shown("2");
    answer.mockImplementation(() => list([...ITEMS, item("01e", "tea")]));
    await act(async () => {
      await addAndSay(
        async () => ({ added: [], items: [], changed: true }),
        { recipe: "tea" },
        { list: "main", name: "Main list" },
      );
    });
    await shown("3");
  });

  it("keeps the last number with the editor out of reach", async () => {
    appState().set(shoppingLeft, "", { list: "main", left: 5, at: 1 });
    answer.mockImplementation(() => {
      throw new TypeError("Failed to fetch");
    });
    render(<ShoppingCount />);
    await waitFor(() => expect(answer).toHaveBeenCalled());
    await shown("5");
  });

  it("counts the list used last, and the main one once that is gone", async () => {
    act(() => saveCurrentShoppingList("01gone"));
    answer.mockImplementation((url) =>
      url.endsWith("list=main")
        ? list(ITEMS)
        : list([], { list: { archived: true } }),
    );
    render(<ShoppingCount />);
    await shown("2");
    expect(answer.mock.calls.map(([url]) => url)).toEqual([
      "/api/shopping?list=01gone",
      "/api/shopping?list=main",
    ]);
  });

  it("asks nothing on /shopping, which says its own, or on a wide screen", async () => {
    path.value = "/shopping";
    render(<ShoppingCount />);
    act(() => {
      appState().set(shoppingLeft, "", { list: "main", left: 7, at: 1 });
    });
    await shown("7");
    cleanup();
    path.value = "/";
    phone = false;
    render(<ShoppingCount />);
    await shown("7");
    expect(answer).not.toHaveBeenCalled();
  });

  it("goes with the person who signs out", async () => {
    render(<ShoppingCount />);
    await shown("2");
    act(() => appState().signedOut());
    expect(screen.queryByTestId("tab-count")).toBeNull();
  });
});
