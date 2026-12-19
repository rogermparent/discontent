/*
 * 68b (r02): Saved follows the current recipes. A bookmark is a snapshot in
 * this browser; `refreshBookmarks` reads each against the corpus — current
 * by slug, a rename followed by its date, a deleted one marked, and nothing
 * touched without a corpus (offline). `BookmarksProvider` stores what moved.
 */
import { act, render } from "@testing-library/react";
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

const naan = { slug: "naan", date: 1_000, name: "Naan", image: "naan.jpg" };
const soup = { slug: "soup", date: 2_000, name: "Soup" };
const stew = { slug: "stew", date: 3_000, name: "Stew" };

describe("refreshBookmarks", () => {
  it("shows a current recipe as the corpus has it now, and stores that", () => {
    const saved = [{ ...naan, name: "Old Naan", image: "old.jpg" }];
    const corpus = [
      { ...naan, tags: ["bread"], ingredients: ["flour"], description: "x" },
    ];
    const { rows, next } = refreshBookmarks(saved, corpus);
    expect(rows).toEqual([{ recipe: naan, state: "current" }]);
    /* Only the card's fields: never tags, ingredients or the description. */
    expect(next).toEqual([naan]);
  });

  it("writes nothing when the snapshot is already current", () => {
    const { rows, next } = refreshBookmarks([naan, soup], [stew, soup, naan]);
    expect(rows.map((row) => row.state)).toEqual(["current", "current"]);
    expect(next).toBeUndefined();
  });

  it("follows a rename by the recipe's date, and stores the new slug", () => {
    const renamed = { ...naan, slug: "garlic-naan", name: "Garlic Naan" };
    const { rows, next } = refreshBookmarks([naan, soup], [renamed, soup]);
    expect(rows[0]).toEqual({
      recipe: renamed,
      state: "current",
      renamedFrom: "naan",
    });
    expect(rows[1].state).toBe("current");
    expect(next).toEqual([renamed, soup]);
  });

  it("marks a deleted recipe and keeps its snapshot", () => {
    const { rows, next } = refreshBookmarks([naan, soup], [soup, stew]);
    expect(rows[0]).toEqual({ recipe: naan, state: "missing" });
    expect(rows[1].state).toBe("current");
    expect(next).toBeUndefined();
  });

  it("follows no rename it cannot be sure of", () => {
    /* Two recipes now share the date: which one is it? */
    const twins = [
      { slug: "naan-a", date: 1_000, name: "A" },
      { slug: "naan-b", date: 1_000, name: "B" },
    ];
    expect(refreshBookmarks([naan], twins).rows[0].state).toBe("missing");
    /* Two gone bookmarks ask for the one date. */
    const other = { slug: "naan-2", date: 1_000, name: "Naan 2" };
    const one = [{ slug: "naan-c", date: 1_000, name: "C" }];
    expect(
      refreshBookmarks([naan, other], one).rows.map((row) => row.state),
    ).toEqual(["missing", "missing"]);
    /* The recipe with that date is saved already, under its own slug. */
    const saved = { slug: "naan-c", date: 1_000, name: "C" };
    expect(refreshBookmarks([naan, saved], one).rows[0].state).toBe("missing");
    /* A bookmark without a date has nothing to follow. */
    const undated = { slug: "naan", name: "Naan" } as BookmarkSnapshot;
    expect(refreshBookmarks([undated], one).rows[0].state).toBe("missing");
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
    const first = refreshBookmarks(stored, [naan]);
    expect(first.next).toEqual([naan]);
    expect(refreshBookmarks(first.next!, [naan]).next).toBeUndefined();
    /* A missing one too: its extra fields go, and the write is once. */
    const gone = refreshBookmarks(stored, [soup]);
    expect(gone.next).toEqual([naan]);
    expect(refreshBookmarks(gone.next!, [soup]).next).toBeUndefined();
  });

  it("keeps only the card's fields, and no empty photo", () => {
    expect(bookmarkSnapshot({ ...naan, image: "" })).toEqual({
      slug: "naan",
      date: 1_000,
      name: "Naan",
    });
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

describe("BookmarksProvider", () => {
  let seen: ReturnType<typeof useBookmarks> | undefined;
  function Probe() {
    seen = useBookmarks();
    return null;
  }
  const stored = () =>
    JSON.parse(localStorage.getItem(BOOKMARKS_STORAGE_KEY) ?? "null");

  function mount(corpus: BookmarkSnapshot[] | undefined) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    if (corpus) client.setQueryData(["recipes"], corpus);
    return render(
      <QueryClientProvider client={client}>
        <BookmarksProvider>
          <Probe />
        </BookmarksProvider>
      </QueryClientProvider>,
    );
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
    seen = undefined;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("stores a followed rename, and the bookmark button follows it", async () => {
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify([naan, soup]));
    const renamed = { ...naan, slug: "garlic-naan", name: "Garlic Naan" };
    const events = vi.fn();
    window.addEventListener(BOOKMARKS_EVENT, events);
    mount([renamed, soup]);
    await act(async () => {});
    window.removeEventListener(BOOKMARKS_EVENT, events);
    expect(stored()).toEqual([renamed, soup]);
    /* One write (the export's worker hears it), and it settles there. */
    expect(events).toHaveBeenCalledTimes(1);
    const [state, actions] = seen!;
    expect(actions.isBookmarked("garlic-naan")).toBe(true);
    expect(actions.isBookmarked("naan")).toBe(false);
    expect(state.rows.map((row) => row.state)).toEqual(["current", "current"]);
  });

  it("marks a deleted recipe without dropping it; Remove drops it", async () => {
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify([naan, soup]));
    mount([soup]);
    await act(async () => {});
    expect(stored()).toEqual([naan, soup]);
    expect(seen![0].rows[0]).toEqual({ recipe: naan, state: "missing" });
    act(() => seen![1].removeBookmark("naan"));
    expect(stored()).toEqual([soup]);
    expect(seen![0].rows).toEqual([{ recipe: soup, state: "current" }]);
  });

  it("offline, keeps the snapshot as it is and marks nothing", async () => {
    online = false;
    const old = [{ ...naan, name: "Old Naan" }];
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(old));
    mount([soup]);
    await act(async () => {});
    expect(stored()).toEqual(old);
    expect(seen![0].rows).toEqual([{ recipe: old[0], state: "saved" }]);
    /* Back online: read against the corpus. */
    online = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(seen![0].rows[0].state).toBe("missing");
  });

  it("with no corpus (its fetch failed), shows the bookmarks as saved", async () => {
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify([naan]));
    mount(undefined);
    await act(async () => {});
    expect(seen![0].rows).toEqual([{ recipe: naan, state: "saved" }]);
    expect(stored()).toEqual([naan]);
  });

  it("saves only the card's fields", async () => {
    mount([naan]);
    await act(async () => {});
    act(() =>
      seen![1].toggleBookmark({ ...naan, tags: ["bread"], ingredients: [] }),
    );
    expect(stored()).toEqual([naan]);
  });
});
