/*
 * Saved recipes on every device (`docs/saved-everywhere.md`), as a page has it:
 * the button, the list and what another device or window saved.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BookmarksProvider,
  useBookmarks,
} from "../websites/recipe-website/common/context/BookmarksContext";
import type { MassagedRecipeEntry } from "../websites/recipe-website/common/controller/data/read";
import { SavedEverywhere } from "../websites/recipe-website/editor/src/saved/SavedEverywhere";
import {
  mergeSaved,
  newSaved,
  readSaved,
  recordSaved,
  savedRows,
  versionOf,
  writeSaved,
} from "../websites/recipe-website/editor/src/saved/savedStore";
import type { SavedVisit } from "../websites/recipe-website/editor/src/saved/savedSync";

const LIST = "recipe_bookmarks";
const naan = { slug: "naan", date: 1_000, name: "Naan" };
const soup = { slug: "soup", date: 2_000, name: "Soup" };

function Saved() {
  const [{ bookmarks }, { toggleBookmark }] = useBookmarks();
  return (
    <>
      <p>{bookmarks.map(({ name }) => name).join(", ") || "Nothing"}</p>
      <button onClick={() => toggleBookmark(naan as MassagedRecipeEntry)}>
        Naan
      </button>
    </>
  );
}

const page = (owner = "0a") =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BookmarksProvider>
        <Saved />
        <SavedEverywhere owner={owner} />
      </BookmarksProvider>
    </QueryClientProvider>,
  );

let editor = newSaved();
let up = true;
const visits: SavedVisit[] = [];

beforeEach(() => {
  editor = newSaved();
  up = true;
  visits.length = 0;
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url !== "/api/saved") return Response.json([]);
      if (!up) throw new TypeError("Failed to fetch");
      const visit = JSON.parse(String(init?.body)) as SavedVisit;
      visits.push(visit);
      const theirs = readSaved(visit.content);
      if (theirs) mergeSaved(editor, theirs);
      return Response.json({
        version: versionOf(editor),
        content: writeSaved(editor),
      });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const atEditor = () => savedRows(editor).map(({ slug }) => slug);

describe("SavedEverywhere", () => {
  it("shows what another device saved, and tells it what is saved here", async () => {
    recordSaved(editor, [soup]);
    page();
    await screen.findByText("Soup");
    fireEvent.click(screen.getByRole("button", { name: "Naan" }));
    expect(screen.getByText("Soup, Naan")).toBeTruthy();
    await waitFor(() => expect(atEditor()).toEqual(["soup", "naan"]));
    fireEvent.click(screen.getByRole("button", { name: "Naan" }));
    await waitFor(() => expect(atEditor()).toEqual(["soup"]));
  });

  it("saves with the editor out of reach, and tells it once it is back", async () => {
    up = false;
    page();
    await waitFor(() =>
      expect(localStorage.getItem("recipe_bookmarks_owner")).toBe("0a"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Naan" }));
    expect(screen.getByText("Naan", { selector: "p" })).toBeTruthy();
    up = true;
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(atEditor()).toEqual(["naan"]));
  });

  it("doesn't undo what another window saved", async () => {
    page();
    await waitFor(() => expect(visits.length).toBe(1));
    /* This window hasn't heard yet. */
    localStorage.setItem(LIST, JSON.stringify([soup]));
    fireEvent.click(screen.getByRole("button", { name: "Naan" }));
    expect(screen.getByText("Soup, Naan")).toBeTruthy();
    await waitFor(() => expect(atEditor().sort()).toEqual(["naan", "soup"]));

    localStorage.setItem(LIST, JSON.stringify([soup]));
    act(
      () =>
        void window.dispatchEvent(new StorageEvent("storage", { key: LIST })),
    );
    expect(screen.getByText("Soup")).toBeTruthy();
  });
});
