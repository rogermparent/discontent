// What the installed app's menu offers on a recipe's link, for anyone: cook it
// and save it.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { menuItem } from "../websites/recipe-website/common/components/AppShell/itemActions";
import { LinkMenu } from "../websites/recipe-website/common/components/AppShell/LinkMenu";
import {
  RecipeItemActions,
  cookFromLink,
} from "../websites/recipe-website/common/components/AppShell/RecipeItemActions";
import {
  BOOKMARKS_STORAGE_KEY,
  BookmarksProvider,
} from "../websites/recipe-website/common/context/BookmarksContext";
import type { ShellSnapshot } from "../websites/recipe-website/common/shell/shell";
import { appState } from "../websites/recipe-website/common/state/appState";
import { cookingNow } from "../websites/recipe-website/common/state/kinds";

const push = vi.hoisted(() => vi.fn());
const say = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));
vi.mock("../websites/recipe-website/common/shell/appShell", () => ({
  appShell: () => ({
    say,
    closeMenu: vi.fn(),
    subscribe: () => () => undefined,
    getSnapshot: () => null,
  }),
}));

const RECIPES = [
  { slug: "naan", name: "Garlic naan", date: 1, tags: ["bread"] },
  { slug: "negroni", name: "Negroni", date: 2, tags: ["drink"] },
];
const at = (path: string) => `https://recipes.example${path}`;
const item = (path: string) => menuItem(at(path), "Garlic naan");

function cooking(slug: string, query = "") {
  act(() =>
    appState().set(cookingNow, "", [
      {
        slug,
        name: slug,
        about: slug,
        query,
        step: 0,
        of: 3,
        started: false,
        at: Date.now(),
      },
    ]),
  );
}

beforeEach(() => {
  push.mockReset();
  say.mockReset();
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  act(() => appState().set(cookingNow, "", undefined));
  vi.unstubAllGlobals();
});

describe("cookFromLink", () => {
  it("opens the cook view, with the scale and picks the link has", () => {
    expect(cookFromLink(item("/recipe/naan"))).toBe("/recipe/naan?cook=1");
    expect(
      cookFromLink(item("/recipe/naan?scale=2&pick=dough:quick&x=1#steps")),
    ).toBe("/recipe/naan?scale=2&pick=dough%3Aquick&cook=1");
  });

  it("goes back to a dish on the go as it was opened", () => {
    cooking("naan", "scale=3");
    expect(cookFromLink(item("/recipe/naan"))).toBe(
      "/recipe/naan?scale=3&cook=1",
    );
  });
});

describe("the menu on a recipe", () => {
  function open(
    path: string,
    name: string,
    recipes: object[] | null = RECIPES,
  ) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 503 })),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    if (recipes) client.setQueryData(["recipes"], recipes);
    const anchor = document.createElement("a");
    const shell = {
      menu: { url: at(path), name, x: 0, y: 0, anchor },
    } as unknown as ShellSnapshot;
    render(
      <QueryClientProvider client={client}>
        <BookmarksProvider>
          <RecipeItemActions />
          <LinkMenu shell={shell} />
        </BookmarksProvider>
      </QueryClientProvider>,
    );
  }
  const rows = () =>
    screen.getAllByRole("button").map((row) => row.textContent);
  const press = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const saved = () =>
    JSON.parse(window.localStorage.getItem(BOOKMARKS_STORAGE_KEY) ?? "[]").map(
      (one: { slug: string }) => one.slug,
    );

  it("cooks a dish, and mixes a drink", () => {
    open("/recipe/naan", "Garlic naan");
    expect(rows()).toEqual([
      "Open in new tab",
      "Open in new window",
      "Start cooking",
      "Save",
      "Copy link",
    ]);
    press("Start cooking");
    expect(push).toHaveBeenCalledWith("/recipe/naan?cook=1");
    cleanup();
    open("/recipe/negroni", "Negroni");
    expect(rows()).toContain("Open bar view");
  });

  it("says a dish is on the go", () => {
    cooking("naan");
    open("/recipe/naan", "Garlic naan");
    expect(rows()).toContain("Carry on cooking");
  });

  it("saves it, and takes it off", async () => {
    open("/recipe/naan", "Garlic naan");
    press("Save");
    await waitFor(() => expect(saved()).toEqual(["naan"]));
    expect(say).toHaveBeenCalledWith("Saved Garlic naan", {
      url: "/bookmarks",
      label: "Open",
    });
    cleanup();
    open("/recipe/naan", "Garlic naan");
    press("Take off Saved");
    expect(saved()).toEqual([]);
  });

  it("says so when there is nothing to save it from", async () => {
    open("/recipe/naan", "Garlic naan", null);
    expect(rows()).toContain("Start cooking");
    press("Save");
    await waitFor(() =>
      expect(say).toHaveBeenCalledWith(
        "Couldn’t save Garlic naan. Open it and save it there.",
      ),
    );
    expect(saved()).toEqual([]);
  });

  it("offers none of it on a plan", () => {
    open("/group/week-of-may-4", "Week of May 4");
    expect(rows()).toEqual([
      "Open in new tab",
      "Open in new window",
      "Copy link",
    ]);
  });
});
