/*
 * ⌘K's palette is fetched the first time it is opened (`CommandPalette/`).
 * Between the press and the dialog, `PaletteOpening` takes the keys; these
 * hold that nothing typed there is lost, that the caret ends up after it,
 * and what is said when the fetch fails.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette } from "../websites/recipe-website/common/components/CommandPalette";
import PaletteDialog from "../websites/recipe-website/common/components/CommandPalette/PaletteDialog";
import { PaletteTrigger } from "../websites/recipe-website/common/components/CommandPalette/PaletteTrigger";
import { getQueryClient } from "../websites/recipe-website/common/context/QueryClientContext";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/",
}));

/** The dialog's file: held until it arrives or fails, for each test anew. */
const file = vi.hoisted(() => {
  let settle: PromiseWithResolvers<void>;
  let here = false;
  return {
    hold: () => {
      settle = Promise.withResolvers<void>();
      settle.promise.catch(() => undefined);
      here = false;
    },
    wait: () => settle.promise,
    here: () => here,
    arrive: () => {
      here = true;
      settle.resolve();
    },
    fail: () => settle.reject(new Error("no connection")),
  };
});
vi.mock(
  "../websites/recipe-website/common/components/CommandPalette/loadPalette",
  () => ({
    loadedPalette: () => (file.here() ? PaletteDialog : undefined),
    loadPalette: () => file.wait().then(() => PaletteDialog),
  }),
);

const DOCUMENTS: Record<string, unknown> = {
  "/search/all": [
    { slug: "ginger-cookies", date: 1, name: "Ginger Cookies", tags: [] },
    { slug: "lentil-soup", date: 2, name: "Lentil Soup", tags: [] },
  ],
  "/search/groups": [],
  "/search/terms": [],
  "/search/ingredients": { "lentil-soup": ["1 cup lentils"] },
};
let asked: string[];

function openerPage() {
  render(
    <QueryClientProvider client={getQueryClient()}>
      <CommandPalette>
        <PaletteTrigger />
      </CommandPalette>
    </QueryClientProvider>,
  );
}
const pressK = () => fireEvent.keyDown(window, { key: "k", ctrlKey: true });
const opening = () => screen.queryByTestId("palette-opening");
const waitingField = () =>
  opening()!.querySelector<HTMLInputElement>("input") as HTMLInputElement;
const field = () =>
  screen.findByPlaceholderText<HTMLInputElement>(/jump to/, undefined, {
    timeout: 5_000,
  });

beforeEach(() => {
  getQueryClient().clear();
  file.hold();
  push.mockClear();
  asked = [];
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      return new Response(JSON.stringify(DOCUMENTS[url]));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("opening the palette the first time", () => {
  it("fetches nothing until it is opened", () => {
    openerPage();
    expect(asked).toEqual([]);
    expect(opening()).toBeNull();
    act(() => void pressK());
    expect(asked.sort()).toEqual(Object.keys(DOCUMENTS).sort());
  });

  it("keeps what is typed before it is there, the caret after it", async () => {
    openerPage();
    act(() => void pressK());
    expect(waitingField()).toHaveFocus();
    fireEvent.change(waitingField(), { target: { value: "gin" } });
    await act(async () => file.arrive());

    const input = await field();
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue("gin");
    /* Not selected: the next key goes on with the word. */
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3]);
    await waitFor(() => expect(opening()).toBeNull());
    /* Searched for with no further key. */
    expect(
      await screen.findByRole(
        "option",
        { name: /Ginger Cookies/ },
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();
  });

  it("the second opening waits for nothing, and builds no second index", async () => {
    openerPage();
    file.arrive();
    act(() => void pressK());
    expect(opening()).toBeNull();
    fireEvent.change(await field(), { target: { value: "lentils" } });
    const row = { name: /Lentil Soup/ };
    await screen.findByRole("option", row, { timeout: 5_000 });
    const built = () =>
      getQueryClient()
        .getQueryCache()
        .findAll({ queryKey: ["search-index-build"] })
        .map(({ state }) => [state.status, state.dataUpdatedAt]);
    const first = built();
    expect(first).toEqual([["success", expect.any(Number)]]);
    act(() => void pressK());
    /* Closed for a moment, it is gone, and its search with it. */
    await waitFor(
      () => {
        const [index] = getQueryClient()
          .getQueryCache()
          .findAll({ queryKey: ["search-index-build"] });
        expect(index.getObserversCount()).toBe(0);
      },
      { timeout: 3_000 },
    );
    act(() => void pressK());
    /* Seeded from the last search, whose rows are there at once. */
    expect(await field()).toHaveValue("lentils");
    await screen.findByRole("option", row);
    expect(built()).toEqual(first);
    expect(asked).toHaveLength(4);
  });

  it("opens on this tab's last search, a typo's closest word shown", async () => {
    sessionStorage.setItem("search-query", "lentl");
    openerPage();
    act(() => void pressK());
    await act(async () => file.arrive());
    const input = await field();
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue("lentl");
    /* Selected, as it always was: typing replaces it. */
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 5]);
    await screen.findByRole(
      "option",
      { name: /Lentil Soup/ },
      { timeout: 5_000 },
    );
  });

  it("opens empty when nothing was typed, and closes with the shortcut", async () => {
    openerPage();
    act(() => void pressK());
    await act(async () => file.arrive());
    const input = await field();
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue("");
    expect(opening()).toBeNull();
    act(() => void pressK());
    await waitFor(() =>
      expect(screen.queryByPlaceholderText(/jump to/)).toBeNull(),
    );
  });

  it("waits for a composed character to be finished", async () => {
    openerPage();
    act(() => void pressK());
    fireEvent.compositionStart(waitingField());
    fireEvent.change(waitingField(), { target: { value: "に" } });
    await act(async () => file.arrive());
    expect(waitingField()).toHaveFocus();
    expect(screen.queryByPlaceholderText(/jump to/)).toBeNull();
    fireEvent.compositionEnd(waitingField());
    expect(await field()).toHaveValue("に");
  });

  it("Enter before it is there searches on the search page; Escape closes", async () => {
    openerPage();
    act(() => void pressK());
    fireEvent.keyDown(waitingField(), { key: "Escape" });
    expect(opening()).toBeNull();

    act(() => void pressK());
    /* Opened again: the words of the last time are gone. */
    expect(waitingField()).toHaveValue("");
    fireEvent.change(waitingField(), { target: { value: "lentil soup" } });
    fireEvent.keyDown(waitingField(), { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/search?q=lentil%20soup");
    expect(sessionStorage.getItem("search-query")).toBe("lentil soup");
    expect(opening()).toBeNull();
  });

  it("says so when it can't be fetched, with the search page to go to", async () => {
    openerPage();
    fireEvent.click(screen.getByRole("button", { name: "Search recipes" }));
    fireEvent.change(waitingField(), { target: { value: "soup" } });
    await act(async () => file.fail());
    await waitFor(() =>
      expect(opening()).toHaveTextContent("Search didn’t load."),
    );
    expect(
      screen.getByRole("link", { name: "Open the search page" }),
    ).toHaveAttribute("href", "/search?q=soup");
    /* Still the person's field. */
    expect(waitingField()).toHaveFocus();
  });
});
