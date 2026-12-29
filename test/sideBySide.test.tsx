import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useSyncExternalStore, type MouseEvent } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

/*
 * Two pages side by side (`docs/side-by-side.md`) in the installed app's window:
 * the real shell, with a stand-in for the router and for the page in front. The
 * page beside is the real one, drawn from the library.
 */

const address = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  go(url: string, how: "pushState" | "replaceState" = "pushState") {
    window.history[how](null, "", url);
    for (const changed of address.listeners) changed();
  },
}));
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
  const router = {
    push: (url: string) => address.go(url),
    replace: (url: string) => address.go(url, "replaceState"),
    refresh() {},
    prefetch() {},
  };
  return {
    usePathname: () => useAddress(() => window.location.pathname),
    useSearchParams: () =>
      new URLSearchParams(useAddress(() => window.location.search)),
    useRouter: () => router,
    notFound: () => null,
    redirect: () => null,
  };
});

import { AppProviders } from "../websites/recipe-website/common/components/AppLayout/AppProviders";
import {
  besideAfter,
  goesBeside,
  NOTHING_YET,
  pairKind,
  readBeside,
} from "../websites/recipe-website/common/shell/beside";
import { appShell } from "../websites/recipe-website/common/shell/appShell";
import {
  moved,
  patchBeside,
  readPages,
  startPages,
  stepOf,
} from "../websites/recipe-website/common/shell/pages";
import {
  AppShell,
  ShellProvider,
  TabStrip,
} from "../websites/recipe-website/editor/src/pwa/shell";

const PLAN = "/group/week";
const PIE = "/recipe/pie";

describe("which pages go together", () => {
  it("a plan and a recipe, each one's own page", () => {
    expect(pairKind("/group/week?mode=cook#x")).toBe("plan");
    expect(pairKind("/recipe/pie/")).toBe("recipe");
    for (const other of [
      "/",
      "/recipes",
      "/recipe/pie/edit",
      "/group/new",
      "/group/week/edit",
      "/shopping",
      "",
    ]) {
      expect(pairKind(other), other).toBeNull();
    }
    expect(goesBeside(PLAN, PIE)).toBe(true);
    expect(goesBeside(PIE, PLAN)).toBe(true);
    expect(goesBeside(PLAN, "/group/party")).toBe(false);
    expect(goesBeside("/search", PIE)).toBe(false);
  });

  it("stay a pair as the page in front moves", () => {
    expect(besideAfter(undefined, PLAN, "/group/party")).toBeUndefined();
    expect(besideAfter(PIE, PLAN, "/group/party")).toBe(PIE);
    /* The recipe in front now: the plan it was opened from is beside it. */
    expect(besideAfter(PIE, PLAN, "/recipe/stew")).toBe(PLAN);
    expect(besideAfter(PIE, PLAN, "/shopping")).toBeUndefined();
    expect(besideAfter(NOTHING_YET, PLAN, "/group/party")).toBe(NOTHING_YET);
  });

  it("are found again by Back, and after a restart", () => {
    let state = patchBeside(startPages("t", PLAN, "Week", "k1"), PIE);
    state = moved(
      state,
      { type: "push", key: "k2", url: "/shopping" },
      null,
      null,
    );
    expect(state.pages[0].beside).toBeUndefined();
    expect(stepOf(state.pages[0], -1)?.beside).toBe(PIE);
    state = moved(state, { type: "traverse", key: "k1", url: PLAN }, null, [
      "k1",
      "k2",
    ]);
    expect(state.pages[0].beside).toBe(PIE);
    const read = readPages(JSON.parse(JSON.stringify(state)));
    expect(read?.pages[0].beside).toBe(PIE);
  });

  it("are only ever addresses of this app", () => {
    expect(readBeside("//evil.example/recipe/pie", PLAN)).toBeUndefined();
    expect(readBeside("https://evil.example/recipe/pie", PLAN)).toBeUndefined();
    expect(readBeside("/group/party", PLAN)).toBeUndefined();
    expect(readBeside(PIE, "/shopping")).toBeUndefined();
    expect(readBeside(7, PLAN)).toBeUndefined();
    expect(readBeside(NOTHING_YET, PLAN)).toBe(NOTHING_YET);
  });
});

const recipe = (name: string, more = {}) => ({
  name,
  date: 1,
  ingredients: [{ ingredient: '<Multiplyable baseNumber="2" /> eggs' }],
  instructions: [
    { name: "", text: "Bake it." },
    { name: "", text: "Eat." },
  ],
  ...more,
});
const LIBRARY = {
  format: 1,
  asOf: 1,
  recipes: {
    pie: recipe("Pie", { notes: [{ text: "With [stew](/recipe/stew)." }] }),
    stew: recipe("Stew"),
    broken: recipe("Broken", { ingredients: 7 }),
  },
  versions: {},
  groups: {
    week: {
      name: "Our week",
      date: 1,
      kind: "meal-plan",
      items: [{ recipe: "pie", scale: "2" }, { recipe: "stew" }],
    },
  },
  tree: {},
  terms: {},
  features: [],
  grams: [],
  nutrition: { entries: [] },
};

const LINKS = [
  "/recipe/pie?scale=2",
  "/recipe/stew",
  "/recipe/broken",
  "/group/week",
  "/shopping",
];

/** The page in front, as a page of links: the router's are like these. */
function Front() {
  const at = useSyncExternalStore(
    (changed) => {
      address.listeners.add(changed);
      return () => address.listeners.delete(changed);
    },
    () => window.location.pathname,
  );
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    address.go(event.currentTarget.getAttribute("href")!);
  };
  return (
    <main data-testid="front">
      <h1>{at}</h1>
      <input aria-label="Notes" />
      {LINKS.map((href) => (
        /* eslint-disable-next-line @next/next/no-html-link-for-pages */
        <a key={href} href={href} onClick={follow}>
          {href}
        </a>
      ))}
    </main>
  );
}

describe("in the app's window", () => {
  let wide = true;
  const asked: string[] = [];

  /* Loaded on its first use, which a cold test run takes seconds over. */
  beforeAll(async () => {
    await import("../websites/recipe-website/editor/src/pwa/EditorBesidePage");
  }, 60_000);

  beforeEach(() => {
    wide = true;
    asked.length = 0;
    sessionStorage.clear();
    localStorage.clear();
    vi.stubGlobal("matchMedia", (query: string) =>
      Object.assign(new EventTarget(), {
        media: query,
        addListener() {},
        removeListener() {},
        matches:
          query.includes("standalone") || (wide && /min-width/.test(query)),
      }),
    );
    vi.stubGlobal("fetch", async (input: unknown) => {
      asked.push(String(input));
      return String(input) === "/library/all"
        ? Response.json(LIBRARY)
        : new Response(null, { status: 404 });
    });
    window.scrollTo = () => undefined;
    Element.prototype.scrollTo = () => undefined;
  });
  afterEach(() => {
    /* One shell a document: the next test's finds its tab with nothing. */
    act(() => appShell()?.setBeside(null));
    cleanup();
    vi.unstubAllGlobals();
  });

  async function open(path: string) {
    window.history.replaceState(null, "", path);
    render(
      <AppProviders>
        <TabStrip />
        <ShellProvider>
          <Front />
        </ShellProvider>
        <AppShell session="me" />
      </AppProviders>,
    );
    act(() => address.go(path));
    await screen.findAllByTestId("tab");
  }
  const toggle = () => screen.queryByRole("button", { name: "Side by side" });
  const beside = () => screen.getByTestId("beside");
  const front = () => screen.getByTestId("front");
  const pick = (name: string) =>
    fireEvent.click(within(front()).getByRole("link", { name }));

  it("a plan's recipes open beside it, and it stays as it was", async () => {
    await open(PLAN);
    fireEvent.change(screen.getByLabelText("Notes"), {
      target: { value: "typed" },
    });
    /* With one page a recipe opens as ever: nothing is read for it. */
    expect(asked).not.toContain("/library/all");
    fireEvent.click(toggle()!);
    expect(
      await within(beside()).findByText("Pick a recipe on the left"),
    ).toBeVisible();

    pick("/recipe/pie?scale=2");
    expect(
      await within(beside()).findByRole("heading", { name: "Pie" }),
    ).toBeVisible();
    expect(window.location.pathname).toBe(PLAN);
    expect(screen.getByLabelText("Notes")).toHaveValue("typed");
    expect(front().closest("[data-pane]")).not.toBeNull();
    expect(screen.getByTestId("beside-title")).toHaveTextContent("Pie");
    /* Its own address, its scale included; the tab's title is the plan's. */
    expect(beside()).toHaveTextContent("4 eggs");
    expect(document.title).not.toBe("Pie");
    /* One `<main>` in a document. */
    expect(screen.getAllByRole("main")).toHaveLength(1);

    pick("/recipe/stew");
    expect(
      await within(beside()).findByRole("heading", { name: "Stew" }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /^Back to the one/ }));
    expect(
      await within(beside()).findByRole("heading", { name: "Pie" }),
    ).toBeVisible();
    expect(beside()).toHaveTextContent("4 eggs");

    fireEvent.click(screen.getByRole("button", { name: /^Close the page/ }));
    expect(screen.queryByTestId("beside")).toBeNull();
    expect(front().closest("[data-pane]")).toBeNull();
    expect(screen.getByLabelText("Notes")).toHaveValue("typed");
    expect(toggle()).toHaveFocus();
    /* And a recipe opens in front again. */
    pick("/recipe/stew");
    expect(window.location.pathname).toBe("/recipe/stew");
  });

  it("cooks from the page beside, which covers its own side alone", async () => {
    await open(PLAN);
    fireEvent.click(toggle()!);
    pick("/recipe/stew");
    fireEvent.click(
      await within(beside()).findByRole("button", { name: "Cook view" }),
    );
    const cook = await within(beside()).findByTestId("focus-view");
    expect(cook).not.toHaveAttribute("aria-modal");
    expect(cook.closest("[data-beside-over]")).not.toBeNull();
    expect(document.body.style.overflow).toBe("");
    /* Escape over there is that page's. */
    fireEvent.keyDown(screen.getByLabelText("Notes"), { key: "Escape" });
    expect(within(beside()).getByTestId("focus-view")).toBeVisible();
    fireEvent.keyDown(cook, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("focus-view")).toBeNull());
  });

  it("swaps the two, and a recipe has its plans beside it", async () => {
    await open(PLAN);
    fireEvent.click(toggle()!);
    pick("/recipe/stew");
    await within(beside()).findByRole("heading", { name: "Stew" });
    fireEvent.click(screen.getByRole("button", { name: "Swap sides" }));
    await waitFor(() => expect(window.location.pathname).toBe("/recipe/stew"));
    expect(
      await within(beside()).findByRole("heading", { name: "Our week" }),
    ).toBeVisible();
    /* A page that is neither has nothing beside it. */
    pick("/shopping");
    await waitFor(() => expect(screen.queryByTestId("beside")).toBeNull());
    expect(toggle()).toBeNull();
  });

  it("offers a recipe's plans when none is picked", async () => {
    await open("/recipe/stew");
    fireEvent.click(toggle()!);
    expect(
      await within(beside()).findByRole("link", { name: "Our week" }),
    ).toHaveAttribute("href", PLAN);
  });

  it("moves the line between them by key, and remembers it", async () => {
    await open(PLAN);
    fireEvent.click(toggle()!);
    const line = screen.getByRole("separator");
    expect(line).toHaveAttribute("aria-valuenow", "50");
    fireEvent.keyDown(line, { key: "ArrowLeft" });
    expect(line).toHaveAttribute("aria-valuenow", "55");
    expect(
      document.documentElement.style.getPropertyValue("--beside-width"),
    ).toBe("55%");
    fireEvent.keyDown(line, { key: "End" });
    expect(line).toHaveAttribute("aria-valuenow", "25");
  });

  it("says so when the recipes don't come, and tries again", async () => {
    let there = false;
    const real = fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo) =>
      there ? real(input) : new Response(null, { status: 500 }),
    );
    const { getQueryClient } =
      await import("../websites/recipe-website/common/context/QueryClientContext");
    getQueryClient().removeQueries({ queryKey: ["library"] });
    await open(PLAN);
    fireEvent.click(toggle()!);
    pick("/recipe/stew");
    const again = await within(beside()).findByRole("button", {
      name: "Try again",
    });
    there = true;
    fireEvent.click(again);
    expect(
      await within(beside()).findByRole("heading", { name: "Stew" }),
    ).toBeVisible();
  });

  it("breaks alone: the page in front stays", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await open(PLAN);
    fireEvent.click(toggle()!);
    pick("/recipe/broken");
    expect(
      await within(beside()).findByText("Something went wrong"),
    ).toBeVisible();
    expect(screen.getByLabelText("Notes")).toBeVisible();
    pick("/recipe/stew");
    expect(
      await within(beside()).findByRole("heading", { name: "Stew" }),
    ).toBeVisible();
    vi.mocked(console.error).mockRestore();
  });

  it("prints the half it was asked from", async () => {
    await open(PLAN);
    fireEvent.click(toggle()!);
    pick("/recipe/stew");
    const stew = await within(beside()).findByRole("heading", { name: "Stew" });
    const printsBeside = () => {
      window.dispatchEvent(new Event("beforeprint"));
      const said = document.documentElement.hasAttribute("data-print-beside");
      window.dispatchEvent(new Event("afterprint"));
      expect(document.documentElement).not.toHaveAttribute("data-print-beside");
      return said;
    };
    expect(printsBeside()).toBe(false);
    fireEvent.pointerDown(stew);
    fireEvent.keyDown(document.body, { key: "p", ctrlKey: true });
    expect(printsBeside()).toBe(true);
    fireEvent.pointerDown(screen.getByLabelText("Notes"));
    expect(printsBeside()).toBe(false);
    /* The cook view is on the frame, not in the page: still this half. */
    fireEvent.click(
      within(beside()).getByRole("button", { name: "Cook view" }),
    );
    fireEvent.pointerDown(await within(beside()).findByTestId("focus-view"));
    expect(printsBeside()).toBe(true);
  });

  it("prints the recipe beside from its own Print, which is in a sheet", async () => {
    await open(PLAN);
    fireEvent.click(toggle()!);
    pick("/recipe/stew");
    await within(beside()).findByRole("heading", { name: "Stew" });
    let printed: boolean | undefined;
    window.print = () => {
      window.dispatchEvent(new Event("beforeprint"));
      printed = document.documentElement.hasAttribute("data-print-beside");
      window.dispatchEvent(new Event("afterprint"));
    };
    /* As a browser does: the press comes before the click. */
    const press = (button: HTMLElement) => {
      fireEvent.pointerDown(button);
      fireEvent.click(button);
    };
    press(screen.getByRole("button", { name: "Send or print this recipe" }));
    const sheet = await screen.findByTestId("send-recipe");
    expect(beside().contains(sheet)).toBe(false);
    press(within(sheet).getByRole("button", { name: /^Print/ }));
    await waitFor(() => expect(printed).toBe(true));
  });

  it("isn't offered in a narrow window", async () => {
    wide = false;
    await open(PLAN);
    expect(toggle()).toBeNull();
  });
});
