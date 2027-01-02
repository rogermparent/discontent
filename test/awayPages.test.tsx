import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * 72a: `/away`, the page that draws the others with the editor out of reach
 * (`src/away/`): every page from one library, which copy it says it shows, a
 * link followed without a load, and the way back when the editor answers.
 * The pages' data is held to the server's by `library.test.ts`.
 */

const address = vi.hoisted(() => ({ listeners: new Set<() => void>() }));
vi.mock("next/navigation", () => {
  const useAddress = (read: () => string) =>
    useSyncExternalStore(
      (changed) => {
        address.listeners.add(changed);
        return () => address.listeners.delete(changed);
      },
      read,
      read,
    );
  return {
    usePathname: () => useAddress(() => window.location.pathname),
    useSearchParams: () =>
      new URLSearchParams(useAddress(() => window.location.search)),
    useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }),
    notFound: () => null,
    redirect: () => null,
  };
});
const reachable = vi.hoisted(() => ({ answers: false }));
vi.mock("../websites/recipe-website/editor/src/pwa/editorReachable", () => ({
  editorReachable: async () => reachable.answers,
}));

import { AwayApp } from "../websites/recipe-website/editor/src/away/AwayApp";
import { AppProviders } from "../websites/recipe-website/common/components/AppLayout/AppProviders";
import {
  markKeptCopy,
  useOffline,
} from "../websites/recipe-website/editor/src/pwa/offlineState";
import { appState } from "../websites/recipe-website/common/state/appState";
import { awaySettings } from "../websites/recipe-website/common/state/kinds";
import { libraryCorpus } from "../websites/recipe-website/common/library/book";
import {
  MINE_KEPT,
  type Mine,
} from "../websites/recipe-website/editor/src/away/mine";
import { OutboxBar } from "../websites/recipe-website/editor/src/outbox/OutboxBar";
import { OutboxProvider } from "../websites/recipe-website/editor/src/outbox/OutboxProvider";
import { readOutbox } from "../websites/recipe-website/editor/src/outbox/store";
import { localDay } from "../websites/recipe-website/common/util/cookedEntry";
import type { Library } from "../websites/recipe-website/common/library/library";

const library = (asOf: number): Library =>
  ({
    format: 1,
    asOf,
    recipes: {
      "sugar-cookies": {
        name: "Sugar Cookies",
        date: 1_000,
        tags: ["christmas", "dessert"],
        ingredients: [{ ingredient: '<Multiplyable baseNumber="2" /> eggs' }],
        instructions: [{ name: "", text: "Bake 12 minutes." }],
        image: "cookies.jpg",
        formerSlugs: ["plain-cookies"],
      },
      "eggnog-sour": {
        name: "Eggnog Sour",
        date: 2_000,
        tags: ["christmas", "drink", "sour"],
        ingredients: [{ ingredient: "2 oz bourbon" }],
        instructions: [{ name: "", text: "Shake with ice." }],
      },
      "apple-pie": {
        name: "Apple Pie",
        date: Date.UTC(2025, 9, 4, 15),
        ingredients: [{ ingredient: "6 apples" }],
      },
    },
    versions: {},
    groups: {
      "christmas-dinner": {
        name: "Christmas Dinner",
        date: 3_000,
        kind: "meal-plan",
        items: [{ recipe: "sugar-cookies", label: "Dessert" }],
      },
    },
    tree: {
      holidays: { label: "Holidays", children: ["christmas"] },
      christmas: { label: "Christmas", parent: "holidays", aliases: ["xmas"] },
      course: { label: "Course", children: ["dessert"] },
      dessert: { label: "Dessert", parent: "course" },
      drink: { label: "Drink", children: ["sour"] },
      sour: { label: "Sour", parent: "drink" },
    },
    terms: { dessert: { description: "Something sweet." } },
    features: [
      { slug: "f1", date: 1, recipe: "sugar-cookies", note: "Every year" },
    ],
    grams: [],
    nutrition: { entries: [] },
  }) as unknown as Library;

const mine = (): Mine => ({
  format: 1,
  leftovers: [
    {
      id: "01kd0000000000000000000001",
      recipe: "apple-pie",
      name: "Pie",
      made: localDay(),
      place: "fridge",
      portions: 2,
    },
  ],
  cooked: [
    {
      id: "01kd0000000000000000000002",
      recipe: "sugar-cookies",
      name: "Sugar Cookies",
      date: "2026-12-20",
      note: "Chill longer",
      photo: "01kd0000000000000000000009.webp",
    },
    {
      id: "01kd0000000000000000000003",
      recipe: "gone-since",
      name: "Gone Since",
      date: "2026-11-02",
    },
  ],
  books: [
    {
      id: "01kd0000000000000000000004",
      title: "Made Up",
      lines: [
        { text: "Short ribs, braised", pages: "214" },
        { text: "Lemon tart", pages: "98" },
      ],
    },
  ],
  unreadableBooks: 0,
  onHand: { items: ["apples"], since: {}, missing: false },
});
let own: Mine | undefined;

let kept: { library: Library; source: "editor" | "site" } | undefined;
const answers: Record<string, unknown> = {};
const posted: string[] = [];
const messages = new EventTarget();

beforeEach(() => {
  kept = { library: library(Date.UTC(2026, 11, 20)), source: "editor" };
  answers["ask-site"] = { state: "same" };
  answers["newer-pages"] = { slugs: [] };
  own = undefined;
  vi.stubGlobal("indexedDB", new IDBFactory());
  posted.length = 0;
  reachable.answers = false;
  vi.stubGlobal("fetch", async (input: unknown) => {
    const corpus = kept && libraryCorpus(kept.library);
    if (String(input) === "/search/all") return Response.json(corpus);
    if (String(input) === "/search/ingredients") {
      return Response.json(
        Object.fromEntries(
          corpus!.map(({ slug, ingredients }) => [slug, ingredients ?? []]),
        ),
      );
    }
    if (/^\/search\/(?:groups|terms)$/.test(String(input))) {
      return Response.json([]);
    }
    if (String(input) === "/__mine__" && own) return Response.json(own);
    if (String(input) !== "/__library__" || !kept) {
      return new Response(null, { status: 404 });
    }
    return new Response(JSON.stringify(kept.library), {
      headers: {
        "x-library-source": kept.source,
        "x-library-as-of": String(kept.library.asOf),
      },
    });
  });
  const controller = {
    postMessage: (message: { type: string }, ports?: MessagePort[]) => {
      posted.push(message.type);
      ports?.[0]?.postMessage(answers[message.type]);
    },
  };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      controller,
      ready: Promise.resolve({ active: controller }),
      addEventListener: messages.addEventListener.bind(messages),
      removeEventListener: messages.removeEventListener.bind(messages),
    },
  });
  for (const name of ["pushState", "replaceState"] as const) {
    const real = History.prototype[name];
    vi.spyOn(window.history, name).mockImplementation(function (
      this: History,
      ...args: Parameters<History["pushState"]>
    ) {
      real.apply(window.history, args);
      queueMicrotask(() =>
        act(() => address.listeners.forEach((changed) => changed())),
      );
    });
  }
  window.scrollTo = () => undefined;
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});
afterEach(() => {
  cleanup();
  markKeptCopy(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function open(path: string) {
  History.prototype.replaceState.call(window.history, null, "", path);
  return render(
    <AppProviders isOwner>
      <AwayApp />
    </AppProviders>,
  );
}

describe("each page, from the library", () => {
  it.each([
    ["/", "Newest recipes"],
    ["/recipes", "All Recipes"],
    ["/recipe/sugar-cookies", "Sugar Cookies"],
    ["/groups", "Plans"],
    ["/group/christmas-dinner", "Christmas Dinner"],
    ["/tags/dessert", "Dessert"],
    ["/holidays/christmas", /Christmas/],
    ["/featured-recipes", "Featured Recipes"],
    ["/featured-recipe/f1", "Sugar Cookies"],
  ])("%s", async (path, heading) => {
    open(path);
    expect(
      (await screen.findAllByRole("heading", { name: heading })).length,
    ).toBeGreaterThan(0);
  });

  it.each(["/tags", "/holidays", "/drinks"])("%s", async (path) => {
    const { container } = open(path);
    await vi.waitFor(() =>
      expect(container.querySelectorAll("a[href]").length).toBeGreaterThan(1),
    );
    expect(container.textContent).toMatch(/Christmas|Sour/);
  });

  it("follows a renamed recipe and an alias to their addresses", async () => {
    open("/recipe/plain-cookies");
    await screen.findAllByRole("heading", { name: "Sugar Cookies" });
    await vi.waitFor(() =>
      expect(window.location.pathname).toBe("/recipe/sugar-cookies"),
    );
    cleanup();
    open("/holidays/xmas");
    await vi.waitFor(() =>
      expect(window.location.pathname).toBe("/holidays/christmas"),
    );
  });

  it("says so for a recipe the copy doesn't have", async () => {
    open("/recipe/brand-new");
    expect(await screen.findByTestId("away-not-here")).toHaveTextContent(
      "This recipe isn’t in this copy",
    );
  });
});

describe("the pages made from every recipe", () => {
  afterEach(() => localStorage.clear());

  it("what can be made, from this device's list, and says so", async () => {
    localStorage.setItem(
      "make-inventory-v1",
      JSON.stringify({ version: 2, added: ["apples"], removed: [] }),
    );
    open("/make");
    expect(await screen.findByTestId("make-away")).toHaveTextContent(
      "the list on this device",
    );
    expect(
      (await screen.findAllByRole("link", { name: /Apple Pie/ })).length,
    ).toBeGreaterThan(0);
  });

  it("what is in season, for the owner's region", async () => {
    open("/in-season");
    expect(await screen.findByTestId("in-season-region")).toHaveTextContent(
      "New England",
    );
    act(() => {
      appState().set(awaySettings, "", { at: 1, region: "southeast" });
    });
    await vi.waitFor(() =>
      expect(screen.getByTestId("in-season-region")).toHaveTextContent(
        "Southeast",
      ),
    );
    /* A setting, which needs the editor. */
    expect(screen.queryByRole("link", { name: "Change region" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Oct/ }));
    expect(
      (await screen.findAllByRole("link", { name: /Apple Pie/ })).length,
    ).toBeGreaterThan(0);
  });

  it("recipes side by side, changed without a load", async () => {
    open("/compare?r=sugar-cookies,eggnog-sour");
    const picked = await screen.findByRole("list", {
      name: "Recipes compared",
    });
    expect(picked).toHaveTextContent("Sugar Cookies");
    expect(picked).toHaveTextContent("Eggnog Sour");
    fireEvent.click(screen.getByRole("button", { name: /Remove Eggnog Sour/ }));
    await vi.waitFor(() =>
      expect(screen.queryByText("Eggnog Sour")).toBeNull(),
    );
    expect(window.location.search).toBe("?r=sugar-cookies");
  });

  it("the year, at its own address, and the one before it", async () => {
    open("/year/2025");
    expect(await screen.findByTestId("year-lead")).toHaveTextContent(
      "1 recipe joined the book.",
    );
    const earlier = screen.getByRole("link", { name: /1970/ });
    expect(fireEvent.click(earlier)).toBe(false);
    await vi.waitFor(() =>
      expect(screen.getByTestId("year-lead")).toHaveTextContent("2 recipes"),
    );
    cleanup();
    open("/year");
    await vi.waitFor(() => expect(window.location.pathname).toBe("/year/2025"));
    cleanup();
    open("/year/1999");
    expect(await screen.findByTestId("away-not-here")).toBeVisible();
  });

  it("a round of drinks, and what a party needs", async () => {
    open("/drinks/round");
    fireEvent.click(await screen.findByRole("button", { name: /Eggnog Sour/ }));
    expect(
      await screen.findByRole("list", { name: "The round" }),
    ).toHaveTextContent("Eggnog Sour");
    cleanup();
    open("/drinks/party");
    expect(await screen.findByTestId("party-total")).toHaveTextContent(
      /drinks in all/,
    );
    fireEvent.click(screen.getByRole("button", { name: /Add your own/ }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Add Eggnog Sour/ }),
    );
    await vi.waitFor(() =>
      expect(screen.getByTestId("party-buy")).toHaveTextContent(/bourbon/),
    );
  });
});

describe("which copy", () => {
  it("is this device's, and how old", async () => {
    open("/recipe/sugar-cookies");
    const bar = await screen.findByTestId("away-bar");
    await vi.waitFor(() =>
      expect(bar).toHaveAttribute("data-source", "editor"),
    );
    expect(bar).toHaveTextContent("The editor is out of reach.");
    expect(bar).toHaveTextContent("the copy on this device");
    expect(bar.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-12-20T00:00:00.000Z",
    );
    /* What writes through the editor waits (64c). */
    expect(renderHook(() => useOffline()).result.current).toBe(true);
  });

  it("changes to the public site's when that is newer", async () => {
    answers["ask-site"] = { state: "newer" };
    open("/recipe/sugar-cookies");
    const bar = await screen.findByTestId("away-bar");
    kept = { library: library(Date.UTC(2026, 11, 23)), source: "site" };
    await vi.waitFor(() => expect(bar).toHaveAttribute("data-source", "site"));
    expect(bar).toHaveTextContent("your public site’s copy");
  });

  it("says when there is none to be had", async () => {
    kept = undefined;
    answers["ask-site"] = { state: "failed" };
    open("/recipe/sugar-cookies");
    expect(
      await screen.findByText(/your public site isn’t answering either/),
    ).toBeVisible();
  });
});

describe("moving about", () => {
  it("follows a link it can draw without a load, and leaves the rest", async () => {
    answers["newer-pages"] = { slugs: ["eggnog-sour"] };
    open("/recipes");
    const link = await screen.findByRole("link", { name: /Sugar Cookies/ });
    expect(fireEvent.click(link)).toBe(false);
    expect(window.location.pathname).toBe("/recipe/sugar-cookies");
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain("Instructions"),
    );
    cleanup();

    /* Its kept page is newer than the library: loaded in full. */
    open("/recipes");
    const newer = await screen.findByRole("link", { name: /Eggnog Sour/ });
    let prevented: boolean | undefined;
    const look = (event: MouseEvent) => {
      prevented = event.defaultPrevented;
      event.preventDefault(); /* jsdom has no loads. */
    };
    document.addEventListener("click", look, true);
    fireEvent.click(newer);
    document.removeEventListener("click", look, true);
    expect(prevented).toBe(false);
  });
});

describe("the editor back", () => {
  it("offers its page, on the worker's word", async () => {
    open("/recipe/sugar-cookies");
    const bar = await screen.findByTestId("away-bar");
    act(() => {
      messages.dispatchEvent(
        new MessageEvent("message", { data: { type: "editor-back" } }),
      );
    });
    expect(bar).toHaveTextContent("The editor is back.");
    expect(screen.getByRole("button", { name: "Show its page" })).toBeVisible();
  });

  it("asks when it is looked at again, and tells the worker", async () => {
    open("/recipe/sugar-cookies");
    const bar = await screen.findByTestId("away-bar");
    reachable.answers = true;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await vi.waitFor(() =>
      expect(bar).toHaveTextContent("The editor is back."),
    );
    expect(posted).toContain("editor-reached");
  });
});

describe("the owner's own pages", () => {
  const openAs = (path: string, owner = "me") => {
    window.history.replaceState(null, "", path);
    render(
      <AppProviders isOwner>
        <OutboxProvider owner={owner}>
          <AwayApp />
          <OutboxBar />
        </OutboxProvider>
      </AppProviders>,
    );
  };
  const waiting = async () =>
    (await readOutbox()).waiting.map(({ change }) => change);
  beforeEach(() => {
    own = mine();
  });

  it("say so on a device that never kept them", async () => {
    own = undefined;
    openAs("/leftovers");
    expect(await screen.findByTestId("mine-not-here")).toHaveTextContent(
      "This isn’t on this device yet",
    );
  });

  it("leftovers: a portion eaten away is eaten on the page, waits, and can be put back", async () => {
    openAs("/leftovers");
    const pie = await screen.findByTestId("leftover");
    expect(pie).toHaveTextContent("Apple Pie");
    expect(pie).toHaveTextContent("2 portions");
    fireEvent.click(screen.getByRole("button", { name: "Ate one: Apple Pie" }));
    await vi.waitFor(() =>
      expect(screen.getByTestId("leftover")).toHaveTextContent("1 portion ·"),
    );
    expect(screen.getByTestId("leftovers-done")).toHaveTextContent(
      "Apple Pie: 1 portion left. Kept on this device until you’re home.",
    );
    expect(await waiting()).toMatchObject([
      { kind: "leftover", act: { act: "ate", all: false } },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await vi.waitFor(() =>
      expect(screen.getByTestId("leftover")).toHaveTextContent("2 portions"),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Ate it all: Apple Pie" }),
    );
    expect(await screen.findByText(/^Nothing put away/)).toBeVisible();
  });

  it("follow the worker's newer copy once what waited has gone", async () => {
    openAs("/leftovers");
    await screen.findByTestId("leftover");
    own = { ...mine(), leftovers: [] };
    act(() => {
      messages.dispatchEvent(
        new MessageEvent("message", { data: { type: MINE_KEPT } }),
      );
    });
    expect(await screen.findByText(/^Nothing put away/)).toBeVisible();
  });

  it("the diary: a month, a note put right, and where the photos are", async () => {
    openAs("/made");
    const entry = await screen.findByTestId("diary-entry");
    expect(entry).toHaveTextContent("Chill longer");
    expect(screen.getByTestId("diary-photos-away")).toBeVisible();
    expect(screen.queryByTestId("diary-photos")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Edit Sugar Cook/ }));
    fireEvent.change(screen.getByLabelText(/Note for next time/), {
      target: { value: "Chill overnight" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() =>
      expect(screen.getByTestId("diary-entry")).toHaveTextContent(
        "Chill overnight",
      ),
    );
    expect(await waiting()).toMatchObject([
      { kind: "diary", recipe: "sugar-cookies", note: "Chill overnight" },
    ]);
    fireEvent.click(screen.getByRole("link", { name: /November/ }));
    await vi.waitFor(() =>
      expect(screen.getByTestId("diary-entry")).toHaveTextContent("Gone Since"),
    );
    expect(screen.queryByRole("link", { name: "Gone Since" })).toBeNull();
  });

  it("the cookbooks: searched, and a book opened", async () => {
    openAs("/books");
    const box = await screen.findByLabelText("Search your cookbooks");
    fireEvent.change(box, { target: { value: "ribs" } });
    fireEvent.submit(box.closest("form")!);
    const hit = await screen.findByTestId("book-hit");
    expect(hit).toHaveTextContent("214");
    expect(window.location.search).toBe("?q=ribs");
    fireEvent.click(screen.getAllByRole("link", { name: "Made Up" })[0]);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Made Up" }),
    ).toBeVisible();
    expect(await screen.findAllByTestId("book-line")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Fix/ })).toBeNull();
  });

  it("the recipe page has what was made of it, and its leftovers", async () => {
    openAs("/recipe/sugar-cookies");
    expect(await screen.findByTestId("cooked-log")).toHaveTextContent(
      "Made once, on Dec 20, 2026",
    );
    cleanup();
    openAs("/recipe/apple-pie");
    expect(await screen.findByTestId("recipe-leftovers")).toHaveTextContent(
      "2 portions in the fridge",
    );
  });

  it("what can be made counts the saved list, and a change to it waits", async () => {
    openAs("/make");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByTestId("make-away")).toBeNull();
    fireEvent.click(await screen.findByRole("radio", { name: /^Saved/ }));
    expect(
      (await screen.findAllByRole("link", { name: /Apple Pie/ })).length,
    ).toBeGreaterThan(0);
    const add = await screen.findByTestId("make-saved-add");
    fireEvent.change(add.querySelector("input")!, {
      target: { value: "bourbon" },
    });
    fireEvent.submit(add);
    await vi.waitFor(async () =>
      expect(await waiting()).toMatchObject([
        { kind: "shelf", add: ["bourbon"] },
      ]),
    );
    expect(
      (await screen.findAllByRole("link", { name: /Eggnog Sour/ })).length,
    ).toBeGreaterThan(0);
  });
});
