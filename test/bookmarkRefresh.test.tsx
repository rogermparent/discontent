/*
 * 68b (r02): Saved follows the current recipes. A bookmark is a snapshot in
 * this browser; `refreshBookmarks` reads each against the corpus — current
 * by slug, a rename followed by its date only when that date is beyond
 * doubt, a deleted one marked, and nothing touched without a corpus
 * (offline) or with one older than the bookmark. `BookmarksProvider`
 * stores what moved; `BookmarksPage` marks only once the corpus is checked.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bookmarkSnapshot,
  parseBookmarks,
  refreshBookmarks,
  type BookmarkSnapshot,
} from "../websites/recipe-website/common/util/bookmarkRefresh";
import {
  BOOKMARKS_EVENT,
  BOOKMARKS_STORAGE_KEY,
  BookmarksProvider,
  useBookmarks,
} from "../websites/recipe-website/common/context/BookmarksContext";
import BookmarksPage from "../websites/recipe-website/common/components/BookmarksPage";
import { contentFreshness } from "../websites/recipe-website/common/context/contentFreshness";

const naan = { slug: "naan", date: 1_000, name: "Naan", image: "naan.jpg" };
const soup = { slug: "soup", date: 2_000, name: "Soup" };
const stew = { slug: "stew", date: 3_000, name: "Stew" };
/* The real content's twins: two recipes with one date. */
const queso = { slug: "queso", date: 5_000, name: "Queso Fundido" };
const beans = { slug: "refried-beans", date: 5_000, name: "Refried Beans" };

/** When the corpus was read, and a bookmark saved before it. */
const AT = 100;
const seen = <T extends BookmarkSnapshot>(recipe: T, dateShared = false) =>
  bookmarkSnapshot({ ...recipe, savedAt: 10, dateShared });

describe("refreshBookmarks", () => {
  it("shows a current recipe as the corpus has it now, and stores that", () => {
    const saved = [seen({ ...naan, name: "Old Naan", image: "old.jpg" })];
    const corpus = [
      { ...naan, tags: ["bread"], ingredients: ["flour"], description: "x" },
    ];
    const { rows, next } = refreshBookmarks(saved, corpus, AT);
    /* Only the card's fields, as of this corpus. */
    const now = { ...naan, savedAt: AT, dateShared: false };
    expect(rows).toEqual([{ recipe: now, state: "current" }]);
    expect(next).toEqual([now]);
  });

  it("follows a recipe by its former slugs, whatever its date", () => {
    /* `soup` and `stew` were folded into `naan`, whose date is its own. */
    const corpus = [{ ...naan, formerSlugs: ["soup", "stew"] }, queso];
    const one = refreshBookmarks([seen(soup)], corpus, AT);
    expect(one.rows).toEqual([
      {
        recipe: { ...naan, savedAt: AT, dateShared: false },
        state: "current",
        renamedFrom: "soup",
      },
    ]);
    /* Saved already, or both saved: one card, and the other marked. */
    const states = (saved: BookmarkSnapshot[]) =>
      refreshBookmarks(saved, corpus, AT).rows.map(({ recipe, state }) => [
        recipe.slug,
        state,
      ]);
    expect(states([seen(soup), seen(naan)])).toEqual([
      ["soup", "missing"],
      ["naan", "current"],
    ]);
    expect(states([seen(soup), seen(stew)])).toEqual([
      ["naan", "current"],
      ["stew", "missing"],
    ]);
  });

  it("writes nothing when the snapshot is already current", () => {
    const saved = [seen(naan), seen(soup)];
    const { rows, next } = refreshBookmarks(saved, [stew, soup, naan], AT);
    expect(rows.map((row) => row.state)).toEqual(["current", "current"]);
    expect(next).toBeUndefined();
  });

  it("learns whether a bookmark's date is its own, once", () => {
    const first = refreshBookmarks([naan, queso], [naan, queso, beans], AT);
    expect(first.next).toEqual([
      { ...naan, dateShared: false },
      { ...queso, dateShared: true },
    ]);
    expect(
      refreshBookmarks(first.next!, [naan, queso, beans], AT).next,
    ).toBeUndefined();
    /* Sticky: the twin gone, it was still shared. */
    const after = refreshBookmarks(first.next!, [naan, queso], AT);
    expect(after.next).toBeUndefined();
    expect(after.rows[1].recipe.dateShared).toBe(true);
  });

  it("follows a rename by the recipe's date, and stores the new slug", () => {
    const renamed = { ...naan, slug: "garlic-naan", name: "Garlic Naan" };
    const { rows, next } = refreshBookmarks(
      [seen(naan), seen(soup)],
      [renamed, soup],
      AT,
    );
    const now = { ...renamed, savedAt: AT, dateShared: false };
    expect(rows[0]).toEqual({
      recipe: now,
      state: "current",
      renamedFrom: "naan",
    });
    expect(rows[1].state).toBe("current");
    expect(next).toEqual([now, seen(soup)]);
  });

  it("marks a deleted recipe and keeps its snapshot", () => {
    const { rows, next } = refreshBookmarks(
      [seen(naan), seen(soup)],
      [soup, stew],
      AT,
    );
    expect(rows[0]).toEqual({
      recipe: seen(naan),
      state: "missing",
      certain: true,
    });
    expect(rows[1].state).toBe("current");
    expect(next).toBeUndefined();
  });

  it("a deleted twin never moves the bookmark to the other twin", () => {
    /* Saved while both were there: shared. Then the queso is deleted, and
     * the beans are the only recipe with its date. */
    const { rows, next } = refreshBookmarks([seen(queso, true)], [beans], AT);
    expect(rows).toEqual([
      { recipe: seen(queso, true), state: "missing", certain: false },
    ]);
    expect(next).toBeUndefined();
  });

  it("a renamed twin is not found under its name, never called deleted", () => {
    const renamed = { ...queso, slug: "queso-2", name: "Queso 2" };
    const { rows } = refreshBookmarks(
      [seen(queso, true)],
      [renamed, beans],
      AT,
    );
    expect(rows[0]).toMatchObject({ state: "missing", certain: false });
    /* Its date was its own when seen, but is shared now: no follow either. */
    const other = { slug: "x", date: 1_000, name: "X" };
    const garlic = { ...naan, slug: "garlic-naan" };
    expect(
      refreshBookmarks([seen(naan)], [garlic, other], AT).rows[0],
    ).toMatchObject({ state: "missing", certain: true });
  });

  it("follows no rename it cannot be sure of", () => {
    const one = [{ slug: "naan-c", date: 1_000, name: "C" }];
    /* Never seen current: whether its date was its own is unknown. */
    expect(refreshBookmarks([naan], one, AT).rows[0]).toMatchObject({
      state: "missing",
      certain: false,
    });
    /* Two gone bookmarks ask for the one date. */
    const other = seen({ slug: "naan-2", date: 1_000, name: "Naan 2" });
    expect(
      refreshBookmarks([seen(naan), other], one, AT).rows.map(
        (row) => row.state,
      ),
    ).toEqual(["missing", "missing"]);
    /* The recipe with that date is saved already, under its own slug. */
    const savedC = seen({ slug: "naan-c", date: 1_000, name: "C" });
    expect(refreshBookmarks([seen(naan), savedC], one, AT).rows[0].state).toBe(
      "missing",
    );
    /* A bookmark without a date has nothing to follow. */
    const undated = { slug: "naan", name: "Naan" } as BookmarkSnapshot;
    expect(refreshBookmarks([undated], one, AT).rows[0].state).toBe("missing");
  });

  it("a reused slug: the date's rename first, the slug only failing that", () => {
    const garlic = { ...naan, slug: "garlic-naan", name: "Garlic Naan" };
    const newNaan = { slug: "naan", date: 9_000, name: "Naan" };
    const followed = refreshBookmarks([seen(naan)], [garlic, newNaan], AT);
    expect(followed.rows[0]).toMatchObject({
      recipe: { slug: "garlic-naan", date: 1_000, name: "Garlic Naan" },
      renamedFrom: "naan",
    });
    /* Its date edited on the form: no recipe has the old one, so the slug. */
    const moved = { ...naan, date: 1_500 };
    const kept = refreshBookmarks([seen(naan)], [moved], AT);
    expect(kept.rows[0]).toEqual({
      recipe: { ...moved, savedAt: AT, dateShared: false },
      state: "current",
    });
  });

  it("a corpus older than the bookmark is not read against it", () => {
    /* Saved (or refreshed) after this corpus was read: a new recipe this
     * corpus lacks is not gone… */
    const fresh = { ...seen(stew), savedAt: 200 };
    expect(refreshBookmarks([fresh], [naan], AT)).toEqual({
      rows: [{ recipe: fresh, state: "saved" }],
      next: undefined,
    });
    /* …and a rename another tab followed is not followed backwards. */
    const garlic = {
      ...naan,
      slug: "garlic-naan",
      name: "Garlic Naan",
      savedAt: 200,
      dateShared: false,
    };
    expect(refreshBookmarks([garlic], [naan], AT)).toEqual({
      rows: [{ recipe: garlic, state: "saved" }],
      next: undefined,
    });
  });

  it("offline (no corpus) shows every bookmark as saved and writes nothing", () => {
    const saved = [naan, { ...soup, tags: ["x"] } as BookmarkSnapshot];
    const { rows, next } = refreshBookmarks(saved, undefined);
    expect(rows).toEqual([
      { recipe: saved[0], state: "saved" },
      { recipe: saved[1], state: "saved" },
    ]);
    expect(next).toBeUndefined();
  });

  it("normalises a stored snapshot once, then leaves it be", () => {
    const stored = [
      {
        name: "Naan",
        slug: "naan",
        date: 1_000,
        image: "naan.jpg",
        tags: ["x"],
      },
    ] as BookmarkSnapshot[];
    const first = refreshBookmarks(stored, [naan], AT);
    expect(first.next).toEqual([{ ...naan, dateShared: false }]);
    expect(refreshBookmarks(first.next!, [naan], AT).next).toBeUndefined();
    /* A missing one too: its extra fields go, and the write is once. */
    const gone = refreshBookmarks(stored, [soup], AT);
    expect(gone.next).toEqual([naan]);
    expect(refreshBookmarks(gone.next!, [soup], AT).next).toBeUndefined();
  });

  it("keeps only the card's fields, and no empty photo", () => {
    expect(
      bookmarkSnapshot({
        ...naan,
        image: "",
        tags: ["x"],
      } as BookmarkSnapshot),
    ).toEqual({ slug: "naan", date: 1_000, name: "Naan" });
  });

  it("parses what is stored, whatever it is", () => {
    expect(parseBookmarks(null)).toEqual([]);
    expect(parseBookmarks("not json")).toEqual([]);
    expect(parseBookmarks('{"slug":"x"}')).toEqual([]);
    expect(parseBookmarks('[{"slug":"x"},null,{"name":"y"}]')).toEqual([
      { slug: "x" },
    ]);
  });
});

const stored = () =>
  JSON.parse(localStorage.getItem(BOOKMARKS_STORAGE_KEY) ?? "null");

function corpusClient(corpus: BookmarkSnapshot[] | undefined) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (corpus) client.setQueryData(["recipes"], corpus, { updatedAt: AT });
  return client;
}

let online = true;
beforeEach(() => {
  online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  /* A corpus the test did not seed is never fetched for real. */
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("offline", { status: 503 })),
  );
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("BookmarksProvider", () => {
  let seenContext: ReturnType<typeof useBookmarks> | undefined;
  function Probe() {
    seenContext = useBookmarks();
    return null;
  }

  function mount(corpus: BookmarkSnapshot[] | undefined) {
    return render(
      <QueryClientProvider client={corpusClient(corpus)}>
        <BookmarksProvider>
          <Probe />
        </BookmarksProvider>
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    seenContext = undefined;
  });

  it("stores a followed rename, and the bookmark button follows it", async () => {
    localStorage.setItem(
      BOOKMARKS_STORAGE_KEY,
      JSON.stringify([seen(naan), seen(soup)]),
    );
    const renamed = { ...naan, slug: "garlic-naan", name: "Garlic Naan" };
    const events = vi.fn();
    window.addEventListener(BOOKMARKS_EVENT, events);
    mount([renamed, soup]);
    await act(async () => {});
    window.removeEventListener(BOOKMARKS_EVENT, events);
    expect(stored()).toEqual([
      { ...renamed, savedAt: AT, dateShared: false },
      seen(soup),
    ]);
    /* One write (the export's worker hears it), and it settles there. */
    expect(events).toHaveBeenCalledTimes(1);
    const [state, actions] = seenContext!;
    expect(actions.isBookmarked("garlic-naan")).toBe(true);
    expect(actions.isBookmarked("naan")).toBe(false);
    expect(state.rows.map((row) => row.state)).toEqual(["current", "current"]);
  });

  it("marks a deleted recipe without dropping it; Remove drops it", async () => {
    const saved = [seen(naan), seen(soup)];
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(saved));
    mount([soup]);
    await act(async () => {});
    expect(stored()).toEqual(saved);
    expect(seenContext![0].rows[0]).toMatchObject({ state: "missing" });
    act(() => seenContext![1].removeBookmark("naan"));
    expect(stored()).toEqual([seen(soup)]);
    expect(seenContext![0].rows).toEqual([
      { recipe: seen(soup), state: "current" },
    ]);
  });

  it("offline, keeps the snapshot as it is and marks nothing", async () => {
    online = false;
    const old = [seen({ ...naan, name: "Old Naan" })];
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(old));
    mount([soup]);
    await act(async () => {});
    expect(stored()).toEqual(old);
    expect(seenContext![0].rows).toEqual([{ recipe: old[0], state: "saved" }]);
    /* Back online: read against the corpus. */
    online = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(seenContext![0].rows[0].state).toBe("missing");
  });

  it("with no corpus (its fetch failed), shows the bookmarks as saved", async () => {
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify([naan]));
    mount(undefined);
    await act(async () => {});
    expect(seenContext![0].rows).toEqual([{ recipe: naan, state: "saved" }]);
    expect(stored()).toEqual([naan]);
  });

  it("saves the card's fields, when, and whether its date is its own", async () => {
    vi.spyOn(Date, "now").mockReturnValue(500);
    mount([naan, queso, beans]);
    await act(async () => {});
    act(() =>
      seenContext![1].toggleBookmark({
        ...naan,
        tags: ["bread"],
        ingredients: [],
      }),
    );
    act(() => seenContext![1].toggleBookmark(queso));
    expect(stored()).toEqual([
      { ...naan, savedAt: 500, dateShared: false },
      { ...queso, savedAt: 500, dateShared: true },
    ]);
    /* Saved after the corpus was read: shown as saved, not judged by it. */
    expect(seenContext![0].rows.map((row) => row.state)).toEqual([
      "saved",
      "saved",
    ]);
  });
});

describe("BookmarksPage", () => {
  const recipes = [
    { slug: "a", date: 3_000, name: "Alpha" },
    { slug: "b", date: 2_000, name: "Bravo" },
    { slug: "c", date: 1_000, name: "Charlie" },
  ];

  function deferredVerify() {
    let settle!: (value: "none" | "read" | "failed") => void;
    const promise = new Promise<"none" | "read" | "failed">((resolve) => {
      settle = resolve;
    });
    vi.spyOn(contentFreshness, "verify").mockReturnValue(promise);
    return settle;
  }

  function mountPage(corpus: BookmarkSnapshot[], saved: BookmarkSnapshot[]) {
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(saved));
    const client = corpusClient(corpus);
    render(
      <QueryClientProvider client={client}>
        <BookmarksProvider>
          <BookmarksPage />
        </BookmarksProvider>
      </QueryClientProvider>,
    );
    return client;
  }

  const missing = () => screen.queryAllByTestId("bookmark-missing");

  it("marks nothing before the check, then marks what is gone", async () => {
    const settle = deferredVerify();
    mountPage(
      recipes.slice(0, 2),
      recipes.map((r) => seen(r)),
    );
    await act(async () => {});
    /* Unchecked: the gone recipe is shown as saved, as a link. */
    expect(missing()).toHaveLength(0);
    expect(screen.getByRole("link", { name: /Charlie/ })).toBeTruthy();
    await act(async () => settle("read"));
    expect(missing()).toHaveLength(1);
    expect(missing()[0].textContent).toContain("No longer in your recipes");
    expect(screen.queryByRole("link", { name: /Charlie/ })).toBeNull();
  });

  it("keeps its marks while the corpus is fetched again", async () => {
    const settle = deferredVerify();
    const client = mountPage(
      recipes.slice(0, 2),
      recipes.map((r) => seen(r)),
    );
    await act(async () => settle("read"));
    expect(missing()).toHaveLength(1);
    /* A refetch that has not answered yet. */
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    await act(async () => {
      void client.invalidateQueries({ queryKey: ["recipes"] });
    });
    expect(client.isFetching({ queryKey: ["recipes"] })).toBe(1);
    expect(missing()).toHaveLength(1);
  });

  it("marks nothing when the stamps could not be read", async () => {
    const settle = deferredVerify();
    mountPage(
      recipes.slice(0, 2),
      recipes.map((r) => seen(r)),
    );
    await act(async () => settle("failed"));
    expect(missing()).toHaveLength(0);
    expect(screen.getByRole("link", { name: /Charlie/ })).toBeTruthy();
  });

  it("says less when the recipe may only have been renamed", async () => {
    const settle = deferredVerify();
    mountPage([beans], [seen(queso, true)]);
    await act(async () => settle("none"));
    expect(missing()[0].textContent).toContain("Not found under this name");
    expect(
      screen.getByRole("button", { name: "Remove Queso Fundido" }),
    ).toBeTruthy();
  });

  it("after Remove, focus goes to the next card, then to the heading", async () => {
    const settle = deferredVerify();
    /* Newest first: Alpha, Bravo, Charlie; Alpha and Charlie are gone. */
    mountPage(
      [recipes[1]],
      recipes.map((r) => seen(r)),
    );
    await act(async () => settle("read"));
    expect(missing()).toHaveLength(2);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove Alpha" }));
    });
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: /Bravo/ }),
    );
    /* The last card: focus goes to the one before it. */
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove Charlie" }));
    });
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: /Bravo/ }),
    );
    expect(stored().map((b: BookmarkSnapshot) => b.slug)).toEqual(["b"]);
  });

  it("focus goes to the heading once nothing is left", async () => {
    const settle = deferredVerify();
    mountPage([], [seen(recipes[0])]);
    await act(async () => settle("read"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove Alpha" }));
    });
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Saved" }),
    );
    expect(screen.getByText("Nothing saved yet")).toBeTruthy();
  });
});
