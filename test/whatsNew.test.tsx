import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  WhatsNew,
  WhatsNewList,
} from "recipe-website-common/components/WhatsNew";
import {
  KitchenTimers,
  TimersProvider,
  useTimers,
} from "recipe-website-common/components/View/Timers";
import { OwnerProvider } from "recipe-website-common/components/AppLayout/OwnerContext";
import { appState } from "recipe-website-common/state/appState";
import {
  cookingNow,
  dinnerPlan,
  drinkRound,
  newsSeen,
} from "recipe-website-common/state/kinds";
import {
  FIRST_TOLD,
  firstSeen,
  isBrowsing,
  newsHeading,
  told,
  untold,
  type NewsItem,
} from "recipe-website-common/whatsNew/whatsNew";
import {
  lineOfFile,
  lineOfTitle,
  newsFrom,
  parseMerges,
  readNews,
} from "../websites/recipe-website/common/whatsNew/readNews.mjs";

/* What changed, told once after an update (docs/whats-new.md). */

const path = { value: "/" };
vi.mock("next/navigation", () => ({ usePathname: () => path.value }));

const DAY = 24 * 60 * 60_000;
const NOW = new Date(2026, 11, 25, 9).getTime();
const news = (...ids: string[]): NewsItem[] =>
  ids.map((id) => ({ id, text: `Change ${id}.` }));
const ids = (items: readonly NewsItem[]) => items.map(({ id }) => id);

const merge = (
  pr: number,
  title: string,
  added: string[] = [],
  at = pr * 1000,
) => ({ pr, title, added, at });

describe("the lines", () => {
  it("tells a title in its own words, less our phase number", () => {
    expect(lineOfTitle("Shopping list: tap a line to tick it")).toBe(
      "Shopping list: tap a line to tick it.",
    );
    expect(lineOfTitle("71h: Change password on Account & devices")).toBe(
      "Change password on Account & devices.",
    );
    expect(lineOfTitle("71a, 71b: search offline")).toBe("Search offline.");
    expect(lineOfTitle('Plans: "Start this today".')).toBe(
      'Plans: "Start this today".',
    );
    expect(lineOfTitle("40 cookies on one tray")).toBe(
      "40 cookies on one tray.",
    );
  });

  it("leaves out what nobody would see in the app", () => {
    for (const title of [
      "Tests: every check waits",
      "CI: the Checks run goes by its own name",
      "Docs: shorter notes",
      "Dependencies wave 2f: lucide-react 1.x",
      "Ship runner: tested together",
      "Portfolio export: drop netlify-cli",
      "67 close-out: docs",
      "",
    ]) {
      expect(lineOfTitle(title), title).toBeUndefined();
    }
    /* Only the word itself. */
    expect(lineOfTitle("Resumed timers keep their names")).toBeDefined();
  });

  it("reads a file: the line, a page of this app, and the public mark", () => {
    expect(lineOfFile("tap a line to tick it\n/shopping\npublic\n")).toEqual({
      text: "Tap a line to tick it.",
      to: "/shopping",
      everyone: true,
    });
    expect(lineOfFile("One.\r\n\r\npublic")).toEqual({
      text: "One.",
      everyone: true,
    });
    for (const to of [
      "//evil.example",
      "https://evil.example",
      "/a b",
      "/<b",
    ]) {
      expect(lineOfFile(`One.\n${to}`), to).toEqual({ text: "One." });
    }
    for (const none of ["", "-", " - \n", "\n"]) {
      expect(lineOfFile(none)).toBeUndefined();
    }
  });

  it("reads git's merges, squashes and what each added", () => {
    const log = [
      "\x1ea b\x1f20\x1fMerge pull request #9 from me/x\x1fA title\n\nmore\n\x1f\n\nA\twebsites/recipe-website/whats-new/one.txt\nM\twebsites/recipe-website/whats-new/old.txt\nA\twebsites/recipe-website/common/x.ts\n",
      "\x1ea\x1f10\x1fSquashed (#8)\x1f\x1f\nM\twebsites/recipe-website/common/x.ts\n",
      "\x1ea\x1f5\x1fA plain commit\x1f\x1f\n",
      /* The edge of a shallow clone. */
      "\x1e\x1f1\x1fMerge pull request #7 from me/y\x1fOld\x1f\nA\twebsites/recipe-website/whats-new/old.txt\n",
    ].join("");
    expect(parseMerges(log)).toEqual([
      { pr: 9, at: 20_000, title: "A title", added: ["one.txt"] },
      { pr: 8, at: 10_000, title: "Squashed", added: [] },
    ]);
  });

  it("puts a file's line in place of the title, newest first", () => {
    const files = new Map([
      ["better.txt", "Said better.\n/search"],
      ["pr-3.txt", "Said later."],
      ["pr-2.txt", "-"],
      ["quiet.txt", "-"],
      ["today.txt", "Written just now."],
      ["pr-1.txt", "From before what was read."],
    ]);
    const list = newsFrom(files, [
      merge(6, "Its title", ["better.txt", "pr-3.txt"]),
      merge(5, "Not told", ["quiet.txt"]),
      merge(4, "A title"),
      merge(3, "A clumsy title"),
      merge(2, "Nothing to tell"),
    ]);
    expect(list).toEqual([
      { id: "today", text: "Written just now." },
      { id: "better", text: "Said better.", to: "/search", at: 6000 },
      { id: "pr-4", text: "A title.", at: 4000 },
      { id: "pr-3", text: "Said later.", at: 3000 },
      { id: "pr-1", text: "From before what was read." },
    ]);
  });

  it("tells a title whose lines are for older changes", () => {
    expect(
      ids(newsFrom(new Map(), [merge(6, "Its title", ["pr-3.txt"])])),
    ).toEqual(["pr-6"]);
    /* A file since deleted still stands for its title. */
    expect(newsFrom(new Map(), [merge(6, "Its title", ["gone.txt"])])).toEqual(
      [],
    );
  });

  it("never fails: no folder and no history is an empty list", () => {
    expect(readNews({ dir: "/nowhere/at/all" })).toEqual([]);
  });

  const dir = join(__dirname, "../websites/recipe-website/whats-new");
  it.each(readdirSync(dir).filter((name) => name !== "README.md"))(
    "%s is a line a phone can show, with nothing private",
    (name) => {
      expect(name).toMatch(/^[a-z0-9-]+\.txt$/);
      const content = readFileSync(join(dir, name), "utf8");
      const line = lineOfFile(content);
      if (!line) return expect(content.trim()).toBe("-");
      expect(line.text.length).toBeLessThanOrEqual(140);
      expect(line.text).not.toMatch(/https?:|@|\d+\.\d+\.\d+/);
      const written = content.trim().split("\n").length;
      expect(written).toBe(1 + (line.to ? 1 : 0) + (line.everyone ? 1 : 0));
      /* The public site has no Settings. */
      if (line.everyone) expect(line.to ?? "/").not.toMatch(/^\/settings/);
    },
  );

  it("gives the public site only the lines marked for it", () => {
    const everyone = readNews({ everyone: true });
    expect(everyone.length).toBeGreaterThan(0);
    expect(everyone.length).toBeLessThan(readNews().length);
    const marked = readdirSync(dir)
      .filter(
        (name) =>
          name.endsWith(".txt") &&
          /^public$/m.test(readFileSync(join(dir, name), "utf8")),
      )
      .map((name) => name.replace(".txt", ""));
    expect(marked).toEqual(expect.arrayContaining(ids(everyone)));
    expect(everyone[0]).not.toHaveProperty("everyone");
  });
});

describe("what a device was told", () => {
  it("tells a new device nothing, and one that had the app the newest few", () => {
    const all = news(..."abcdefgh");
    expect(untold(all, firstSeen(all, false, NOW))).toEqual([]);
    expect(ids(untold(all, firstSeen(all, true, NOW)))).toEqual(
      [..."abcdefgh"].slice(0, FIRST_TOLD),
    );
    expect(untold(all, undefined)).toEqual([]);
  });

  it("adds up skipped updates, with a change merged late among them", () => {
    const record = told(news("b", "a"), undefined, NOW);
    expect(ids(untold(news("e", "d", "b", "late", "a"), record))).toEqual([
      "e",
      "d",
      "late",
    ]);
  });

  it("tells nothing twice when a version is put back and brought in again", () => {
    const record = told(news("a"), told(news("b", "a"), undefined, NOW), NOW);
    expect(untold(news("b", "a"), record)).toEqual([]);
  });

  it("says since when", () => {
    const heading = (at: number | null) => newsHeading(at, NOW, "en-GB");
    expect(heading(null)).toBe("What’s new");
    expect(heading(NOW - 60_000)).toBe("What’s new");
    expect(heading(NOW + DAY)).toBe("What’s new");
    expect(heading(NOW - 3 * DAY)).toBe("New since Tuesday");
    expect(heading(new Date(2026, 11, 3).getTime())).toBe(
      "New since 3 December",
    );
    expect(heading(new Date(2025, 11, 3).getTime())).toBe(
      "New since 3 December 2025",
    );
  });
});

describe("the notice", () => {
  const all = news("e", "d", "c", "b", "a");
  const notice = () => screen.queryByTestId("whats-new");
  const lines = () =>
    within(notice()!)
      .getAllByTestId("whats-new-line")
      .map((line) => line.textContent);
  const since = (...seen: string[]) =>
    appState().set(newsSeen, "", { seen, at: Date.now() - 3 * DAY });

  function Page({
    guest,
    items = all,
  }: {
    guest?: boolean;
    items?: NewsItem[];
  }) {
    return (
      <KitchenTimers>
        <OwnerProvider value={!guest}>
          <WhatsNew items={items} inEditor />
        </OwnerProvider>
        <TimersProvider>
          <StartTimer />
        </TimersProvider>
      </KitchenTimers>
    );
  }
  function StartTimer() {
    const timers = useTimers()!;
    return (
      <button
        onClick={() =>
          timers.start({ id: "t", label: "Eggs", durationMs: 60_000 })
        }
      >
        start
      </button>
    );
  }

  beforeEach(() => {
    path.value = "/";
  });
  afterEach(() => {
    cleanup();
    for (const kind of [newsSeen, cookingNow, drinkRound]) {
      appState().set(kind as typeof newsSeen, "", undefined);
    }
    appState().set(dinnerPlan, "roast", undefined);
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("starts the count quietly on a new device, and tells the next update", () => {
    const { rerender } = render(<Page />);
    expect(notice()).toBeNull();
    expect(appState().get(newsSeen)?.seen).toEqual(ids(all));
    rerender(<Page items={[...news("f"), ...all]} />);
    expect(lines()).toEqual(["Change f."]);
    expect(within(notice()!).queryByText(/more/)).toBeNull();
  });

  it("says two, keeps the rest behind a tap, and Got it ends it", () => {
    since("a");
    const { unmount } = render(<Page />);
    expect(within(notice()!).getByRole("heading").textContent).toMatch(
      /^New since /,
    );
    expect(lines()).toEqual(["Change e.", "Change d."]);
    const more = screen.getByRole("button", { name: "2 more" });
    fireEvent.click(more);
    expect(lines()).toHaveLength(4);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(more.textContent).toBe("Show less");
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(notice()).toBeNull();
    unmount();
    render(<Page />);
    expect(notice()).toBeNull();
  });

  it("links the page a change is on", () => {
    since();
    render(
      <Page items={[{ id: "x", text: "Tick a line.", to: "/shopping" }]} />,
    );
    const link = screen.getByRole("link", { name: "Show me: Tick a line." });
    expect(link.getAttribute("href")).toBe("/shopping");
  });

  it("tells a guest nothing, and keeps the count", () => {
    const { unmount } = render(<Page guest />);
    expect(appState().get(newsSeen)?.seen).toHaveLength(5);
    act(() => void since());
    expect(notice()).toBeNull();
    unmount();
    /* On the public site everyone is a reader. */
    render(<WhatsNew items={all} inEditor={false} />);
    expect(notice()).not.toBeNull();
  });

  it("comes only with a page for looking around", () => {
    for (const page of ["/", "/recipes", "/recipes/2", "/groups", "/tags"]) {
      expect(isBrowsing(page), page).toBe(true);
    }
    for (const page of [
      ...["/recipe/pie", "/recipe/pie/edit", "/group/xmas", "/shopping"],
      ...["/search", "/new-recipe", "/curator", "/login", "/drinks/round"],
      ...["/settings", "/tags/new", "/make"],
    ]) {
      expect(isBrowsing(page), page).toBe(false);
    }
    since();
    path.value = "/recipe/pie";
    const { rerender } = render(<Page />);
    expect(notice()).toBeNull();
    path.value = "/";
    rerender(<Page />);
    expect(notice()).not.toBeNull();
    path.value = "/shopping";
    rerender(<Page />);
    expect(notice()).toBeNull();
  });

  const dish = {
    ...{ slug: "pie", name: "Pie", about: "pie", query: "" },
    ...{ step: 0, of: 3, started: true },
  };
  it.each([
    [
      "a dish is on the go",
      () => {
        appState().set(cookingNow, "", [{ ...dish, at: Date.now() }]);
      },
    ],
    [
      "a round is being poured",
      () => {
        appState().set(drinkRound, "", { items: [], pouring: true, done: [] });
      },
    ],
    [
      "a dinner was started",
      () => {
        const at = Date.now() - 60_000;
        appState().set(dinnerPlan, "roast", {
          at: 1080,
          started: { x: { at, due: at } },
        });
      },
    ],
    [
      "a new version waits",
      () => {
        const update = document.createElement("div");
        update.dataset.testid = "app-update";
        document.body.append(update);
      },
    ],
  ])("waits, unread, while %s", (_, begin) => {
    since("a");
    begin();
    render(<Page />);
    expect(notice()).toBeNull();
    expect(appState().get(newsSeen)?.seen).toEqual(["a"]);
    document.querySelector('[data-testid="app-update"]')?.remove();
  });

  it("never comes into a page already open", () => {
    since("a");
    appState().set(cookingNow, "", [{ ...dish, at: Date.now() }]);
    const { rerender } = render(<Page />);
    act(() => void appState().set(cookingNow, "", undefined));
    rerender(<Page />);
    expect(notice()).toBeNull();
    path.value = "/recipes";
    rerender(<Page />);
    expect(notice()).not.toBeNull();
  });

  it("goes away for a timer", () => {
    since("a");
    render(<Page />);
    expect(notice()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    expect(notice()).toBeNull();
    expect(appState().get(newsSeen)?.seen).toEqual(["a"]);
  });

  it("tells nothing where storage is full", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    render(<Page />);
    expect(notice()).toBeNull();
  });

  it("lists everything in Settings, which reads it", () => {
    since("a");
    render(<WhatsNewList items={all.map((item) => ({ ...item, at: NOW }))} />);
    const list = screen.getByTestId("whats-new-list");
    expect(within(list).getAllByTestId("whats-new-line")).toHaveLength(5);
    expect(list.querySelectorAll("time")).toHaveLength(5);
    expect(untold(all, appState().get(newsSeen))).toEqual([]);
  });
});
