import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The public site's side of its kept copies: the line that says how old a page
 * is and what became of the newer one, the pages drawn from the book, and the
 * offer to install. What the worker does is `exportKeptCopies.test.ts`.
 */
const where = vi.hoisted(() => ({ pathname: "/recipe/pie" }));
vi.mock("next/navigation", () => ({
  usePathname: () => where.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }),
  notFound: () => null,
  redirect: () => null,
}));
const worker = vi.hoisted(() => ({
  asked: [] as Record<string, unknown>[],
  answer: (_: Record<string, unknown>): unknown => undefined,
}));
vi.mock("../websites/recipe-website/export/src/pwa/worker", () => ({
  hasWorker: () => true,
  savesData: () => false,
  askWorker: async (message: Record<string, unknown>) => {
    worker.asked.push(message);
    return worker.answer(message);
  },
}));

import { AppProviders } from "../websites/recipe-website/common/components/AppLayout/AppProviders";
import { keptFrom } from "../websites/recipe-website/export/src/pwa/keptAge";
import {
  installPromptScript,
  isApplePhone,
} from "../websites/recipe-website/export/src/pwa/installPrompt";
import { InstallCard } from "../websites/recipe-website/export/src/pwa/InstallCard";
import {
  KeptHere,
  sizeOf,
} from "../websites/recipe-website/export/src/pwa/KeptHere";
import { KeptApp } from "../websites/recipe-website/export/src/kept/KeptApp";

const settle = () =>
  act(async () => void (await new Promise((r) => setTimeout(r, 0))));

beforeEach(() => {
  worker.asked.length = 0;
  worker.answer = () => undefined;
  where.pathname = "/recipe/pie";
  window.history.replaceState(null, "", "/recipe/pie?scale=2");
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  for (const name of ["data-kept-at", "data-kept-why"]) {
    document.documentElement.removeAttribute(name);
  }
});

describe("how old a copy is", () => {
  const now = new Date(2026, 11, 24, 9, 0).getTime();
  it("says the day as a person would", () => {
    const at = (...parts: [number, number, number, number?]) =>
      keptFrom(new Date(...parts).getTime(), now);
    expect(at(2026, 11, 24, 7)).toMatch(/^7:00\sAM today$/);
    /* By the calendar, not by 24 hours. */
    expect(at(2026, 11, 23, 23)).toBe("yesterday");
    expect(at(2026, 11, 20, 23)).toBe("4 days ago");
    expect(at(2026, 11, 3, 8)).toBe("Dec 3");
    expect(at(2025, 11, 3, 8)).toBe("Dec 3, 2025");
    expect(keptFrom(0, now)).toBeUndefined();
  });
});

describe("the line over a kept page", () => {
  /** The module reads the document once, as a page does. */
  async function note(why?: "slow" | "away", at = Date.now() - 86_400_000) {
    if (why) {
      document.documentElement.setAttribute("data-kept-at", String(at));
      document.documentElement.setAttribute("data-kept-why", why);
    }
    vi.resetModules();
    const { KeptNote } =
      await import("../websites/recipe-website/export/src/pwa/KeptNote");
    const view = render(<KeptNote />);
    await settle();
    return view;
  }

  it("says from when, that a newer one is loading, and offers it", async () => {
    let arrive: (value: unknown) => void = () => undefined;
    worker.answer = ({ type }) =>
      type === "newer" ? new Promise((resolve) => (arrive = resolve)) : {};
    await note("slow");
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent(
      "Your kept copy, from yesterday. Newer one loading.",
    );
    expect(worker.asked).toEqual([
      { type: "newer", path: "/recipe/pie?scale=2" },
    ]);
    await act(async () => arrive({ state: "changed" }));
    expect(line).toHaveTextContent("A newer one is here.");
    /* It waits for the reader: the page isn't swapped under them. */
    fireEvent.click(screen.getByRole("button", { name: "Show it" }));
    await settle();
    expect(worker.asked.at(-1)).toEqual({
      type: "show",
      path: "/recipe/pie?scale=2",
    });
  });

  it("says when nothing is newer, and when the site can't be reached", async () => {
    worker.answer = () => ({ state: "same" });
    const { unmount } = await note("slow");
    expect(screen.getByRole("status")).toHaveTextContent(
      "from yesterday. It’s still the newest.",
    );
    unmount();
    worker.asked.length = 0;
    worker.answer = () => ({ state: "failed" });
    await note("away", 0);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your kept copy, from an earlier visit. The site can’t be reached right now.",
    );
    /* Asked only once the signal is back. */
    expect(worker.asked).toEqual([]);
    worker.answer = () => ({ state: "changed" });
    await act(async () => void window.dispatchEvent(new Event("online")));
    await settle();
    expect(screen.getByRole("button", { name: "Show it" })).toBeVisible();
  });

  it("asks before it stops a running timer", async () => {
    worker.answer = () => ({ state: "changed" });
    await note("slow");
    const timer = document.createElement("div");
    timer.dataset.timerStatus = "running";
    document.body.append(timer);
    fireEvent.click(screen.getByRole("button", { name: "Show it" }));
    await settle();
    expect(worker.asked.map(({ type }) => type)).toEqual(["newer"]);
    expect(screen.getByRole("status")).toHaveTextContent("Timers are running");
    timer.remove();
  });

  it("goes once a link was followed, and is nothing but its words before", async () => {
    const { rerender, unmount } = await note("away");
    const { KeptNote } =
      await import("../websites/recipe-website/export/src/pwa/KeptNote");
    where.pathname = "/recipe/cake";
    rerender(<KeptNote />);
    expect(screen.queryByRole("status")).toBeNull();
    unmount();
    document.documentElement.removeAttribute("data-kept-at");
    /* A page from the site: `globals.css` hides it. */
    await note();
    expect(worker.asked).toEqual([]);
    expect(screen.getByRole("status")).toHaveTextContent("Your kept copy.");
  });
});

describe("a page drawn from the book", () => {
  const library = {
    format: 1,
    asOf: 1,
    recipes: {
      pie: {
        name: "Pie",
        date: 1_000,
        tags: ["dessert"],
        ingredients: [{ ingredient: "2 apples" }],
        instructions: [{ name: "", text: "Bake 40 minutes." }],
      },
    },
    versions: {},
    groups: {},
    tree: { dessert: { label: "Dessert", children: [] } },
    terms: {},
    features: [],
    grams: [],
    nutrition: { entries: [] },
  };
  async function open(pathname: string, body: unknown = library) {
    where.pathname = pathname;
    window.history.replaceState(null, "", pathname);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/__library__" && body
          ? Response.json(body)
          : new Response("[]", { status: url === "/__library__" ? 404 : 200 }),
      ),
    );
    render(
      <AppProviders>
        <KeptApp />
      </AppProviders>,
    );
    await settle();
    await settle();
  }

  it("is the recipe, with its lines and Add to list", async () => {
    await open("/recipe/pie");
    expect(
      screen.getByRole("heading", { level: 1, name: "Pie" }),
    ).toBeVisible();
    expect(screen.getByText(/apples/)).toBeVisible();
    expect(document.title).toBe("Pie");
    expect(
      screen.getAllByRole("button", { name: /add to .*list/i }).length,
    ).toBeGreaterThan(0);
  });

  it("says so when the book lacks it, or can't be read", async () => {
    await open("/recipe/newer");
    expect(screen.getByTestId("away-not-here")).toHaveTextContent(
      "It opens with a signal.",
    );
    cleanup();
    await open("/recipe/pie", null);
    expect(screen.getByRole("status")).toHaveTextContent(
      "This page isn’t on this device.",
    );
  });
});

describe("every recipe, from Saved", () => {
  it("says what the download is, and what is here after it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ recipes: 1093, bytes: 812_000 })),
    );
    const about = { recipes: 1093, checkedAt: Date.now() - 86_400_000 };
    worker.answer = ({ type }) =>
      type === "book" ? { state: "kept", about } : { about: null };
    render(<KeptHere />);
    await settle();
    fireEvent.click(
      screen.getByRole("button", { name: "Keep all 1,093 (0.8 MB)" }),
    );
    await settle();
    expect(worker.asked.at(-1)).toEqual({
      type: "book",
      start: true,
      now: true,
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "All 1,093 recipes are on this device, from yesterday.",
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(sizeOf(42_100)).toBe("42 KB");
  });

  it("keeps the button when it didn't work", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ recipes: 3 })),
    );
    worker.answer = () => ({ about: null });
    render(<KeptHere />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Keep all 3" }));
    await settle();
    expect(screen.getByRole("status")).toHaveTextContent("That didn’t work.");
    expect(screen.getByRole("button", { name: "Keep all 3" })).toBeEnabled();
  });
});

describe("the offer to install", () => {
  const inApp = (standalone: boolean) =>
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: standalone && query.includes("standalone"),
      addEventListener() {},
      removeEventListener() {},
    }));
  /** The browser's own offer, taken by the page's script. */
  function offered(outcome: "accepted" | "dismissed") {
    const event = Object.assign(
      new Event("beforeinstallprompt", { cancelable: true }),
      {
        prompt: vi.fn(async () => undefined),
        userChoice: Promise.resolve({ outcome }),
      },
    );
    act(() => void window.dispatchEvent(event));
    return event;
  }
  new Function(installPromptScript())();
  afterEach(() => {
    act(() => void window.dispatchEvent(new Event("appinstalled")));
  });

  it("shows only once the browser offers, and presses it through", async () => {
    inApp(false);
    render(<InstallCard />);
    expect(screen.queryByTestId("install-card")).toBeNull();
    const event = offered("dismissed");
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByTestId("install-card")).toHaveTextContent(
      "Opens like an app, with or without signal",
    );
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await settle();
    expect(event.prompt).toHaveBeenCalledOnce();
    /* It can be asked only once. */
    expect(screen.queryByTestId("install-card")).toBeNull();
  });

  it("stays away after Not now, and in the installed app", () => {
    inApp(false);
    const { unmount } = render(<InstallCard />);
    offered("dismissed");
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByTestId("install-card")).toBeNull();
    unmount();
    localStorage.clear();
    inApp(true);
    render(<InstallCard />);
    expect(screen.queryByTestId("install-card")).toBeNull();
  });

  it("tells an iPhone's reader how", () => {
    inApp(false);
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)",
    );
    render(<InstallCard />);
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(screen.getByText(/Add to Home Screen, then Add/)).toBeVisible();
    vi.restoreAllMocks();
    /* An iPad says it is a Mac; a Mac has no touch screen. */
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
    expect(isApplePhone({ userAgent: mac, maxTouchPoints: 5 })).toBe(true);
    expect(isApplePhone({ userAgent: mac, maxTouchPoints: 0 })).toBe(false);
  });
});
