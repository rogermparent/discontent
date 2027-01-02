// What another screen just did, as `/shopping` says it, and on how many
// screens the list is open (`docs/shopping-live.md`). Each mode draws both.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { ShoppingPage } from "../websites/recipe-website/common/components/ShoppingPage";
import type {
  ShoppingListState,
  ShoppingPageActions,
} from "../websites/recipe-website/common/components/ShoppingPage/useShoppingList";
import { shoppingStore } from "../websites/recipe-website/common/util/shoppingOfflineDb";
import { DEFAULT_SHOPPING_SETTINGS } from "../websites/recipe-website/common/util/shoppingTypes";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

class FakeSource extends EventTarget {
  static last: FakeSource | undefined;
  constructor() {
    super();
    FakeSource.last = this;
  }
  close() {}
  say(type: string, data: string) {
    this.dispatchEvent(new MessageEvent(type, { data }));
  }
}

const list = (version: string, ticked: string[] = []) =>
  ({
    items: ["lemons", "cream", "rice"].map((text, i) => ({
      id: `01${i}`,
      text,
      ...(ticked.includes(text) ? { checked: true } : {}),
    })),
    settings: DEFAULT_SHOPPING_SETTINGS,
    inventory: [],
    merges: [],
    version,
  }) as unknown as ShoppingListState;

beforeEach(async () => {
  FakeSource.last = undefined;
  await shoppingStore().clear({ outbox: true });
  vi.stubGlobal("EventSource", FakeSource);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({})),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe.each(["plan", "shop"])("in %s", (mode) => {
  it("says what was ticked elsewhere, and how many screens", async () => {
    window.localStorage.setItem("shopping-mode", mode);
    let now = list("v1");
    const actions = {
      load: vi.fn(async () => now),
    } as unknown as ShoppingPageActions;
    render(<ShoppingPage initial={now} actions={actions} owner="me" />);
    await waitFor(() => expect(FakeSource.last).toBeDefined());
    const say = (type: string, data: string) =>
      act(async () => FakeSource.last!.say(type, data));

    await say("version", "v1");
    await say("here", "1");
    expect(screen.queryByTestId("shopping-screens")).toBeNull();
    await say("here", "2");
    expect(screen.getByTestId("shopping-screens")).toHaveTextContent(
      "Open on 2 screens",
    );

    now = list("v2", ["lemons", "cream"]);
    await say("version", "v2");
    await waitFor(() =>
      expect(screen.getByTestId("shopping-just-now")).toHaveTextContent(
        "Just ticked elsewhere: lemons and cream",
      ),
    );
    /* The count is still there, for a reader and for what reads it out. */
    if (mode === "shop") {
      expect(screen.getByTestId("shopping-progress")).toHaveTextContent(
        "2 of 3 ticked",
      );
    } else {
      expect(screen.getByTestId("shopping-counts")).toHaveTextContent(
        /2 checked$/,
      );
    }
  });
});
