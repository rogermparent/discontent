import { describe, expect, it } from "vitest";
import {
  addPage,
  closePage,
  livePlace,
  moved,
  NO_PLACE,
  patchPlace,
  readPages,
  retitle,
  startPages,
  withPlaces,
} from "../websites/recipe-website/editor/src/pwa/shell/pages";
import {
  readSession,
  writeSession,
  type SessionRecord,
} from "../websites/recipe-website/editor/src/pwa/shell/session";
import { isOwnLaunch } from "../websites/recipe-website/editor/src/pwa/shell/launch";
import { mayHoldWork } from "../websites/recipe-website/editor/src/pwa/heldPages";
import { shellAddress } from "../websites/recipe-website/editor/src/pwa/shellInstance";

/*
 * 70b: the app shell's pure rules (`editor/src/pwa/shell/`). The click rules
 * are in `shellSpike.test.ts`; the browser behaviour is in
 * `app-window.spec.ts`.
 */

const start = () => ({
  ...startPages("a", "/recipe/naan", "Naan"),
  owners: { k1: "a" },
});
const naan = { id: "a", url: "/recipe/naan", title: "Naan" };
const list = { id: "b", url: "/shopping", title: "Shopping list" };

describe("the window's open pages", () => {
  it("adds a page behind the live one, once per address", () => {
    const one = addPage(start(), list);
    expect(one).toMatchObject({ added: true, state: { active: "a" } });
    expect(one.state.pages).toEqual([naan, list]);
    const again = addPage(one.state, { ...list, id: "c" });
    expect(again).toEqual({ state: one.state, page: list, added: false });
  });

  it("a switch's push is the new page's; back returns to the page that was there", () => {
    const keys = ["k1", "k2"];
    const open = addPage(start(), list).state;
    const at = moved(
      open,
      { type: "push", key: "k2", url: "/shopping" },
      "b",
      keys,
    );
    expect(at).toMatchObject({ active: "b", owners: { k1: "a", k2: "b" } });
    /* The page left behind keeps its place. */
    expect(at.pages).toEqual([{ ...naan, place: NO_PLACE }, list]);
    const back = moved(
      at,
      { type: "traverse", key: "k1", url: "/recipe/naan" },
      null,
      keys,
    );
    expect(back.active).toBe("a");
    expect(back.pages).toEqual([naan, { ...list, place: NO_PLACE }]);
  });

  it("a plain link moves the live page and forgets its old title", () => {
    const next = moved(
      start(),
      { type: "push", key: "k2", url: "/recipe/dal" },
      null,
      ["k1", "k2"],
    );
    expect(next.pages).toEqual([{ id: "a", url: "/recipe/dal", title: "" }]);
    expect(retitle(next, "Dal").pages[0].title).toBe("Dal");
    /* Its own search changing is the same page. */
    const same = moved(
      start(),
      { type: "replace", key: "k1", url: "/recipe/naan?scale=2" },
      null,
      null,
    );
    expect(same.pages[0].title).toBe("Naan");
  });

  it("back to a closed page's entry stays in the live page, and gone entries are forgotten", () => {
    const at = moved(
      addPage(start(), list).state,
      { type: "push", key: "k2", url: "/shopping" },
      "b",
      ["k1", "k2"],
    );
    const back = moved(
      closePage(at, "a"),
      { type: "traverse", key: "k1", url: "/recipe/naan" },
      null,
      ["k1"],
    );
    expect(back).toMatchObject({ active: "b", owners: { k1: "b" } });
    expect(back.pages.map((page) => page.url)).toEqual(["/recipe/naan"]);
  });

  it("closes any page but the live one", () => {
    const open = addPage(start(), list).state;
    expect(closePage(open, "b").pages).toEqual([naan]);
    expect(closePage(open, "a")).toBe(open);
  });

  it("reads back only a sound record", () => {
    const state = start();
    expect(readPages(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(readPages(null)).toBeNull();
    expect(readPages({ ...state, v: 2 })).toBeNull();
    expect(readPages({ ...state, active: "gone" })).toBeNull();
    for (const url of ["https://other.example/", "//other.example/"]) {
      expect(readPages({ ...state, pages: [{ ...naan, url }] })).toBeNull();
    }
  });
});

describe("a page's place (70c)", () => {
  const keys = ["k1", "k2", "k3"];
  const kept = { ask: { value: "dal", until: null } };
  const at = (y: number) =>
    patchPlace(startPages("a", "/curator", "Curator", "k1"), { y, kept });

  it("is its history entry's: a link starts fresh, back is where it was", () => {
    const next = moved(
      at(300),
      { type: "push", key: "k2", url: "/recipe/dal" },
      null,
      keys,
    );
    expect(livePlace(next)).toEqual(NO_PLACE);
    const back = moved(
      patchPlace(next, { y: 50 }),
      { type: "traverse", key: "k1", url: "/curator" },
      null,
      keys,
    );
    expect(livePlace(back)).toEqual({ y: 300, kept });
  });

  it("goes with the page across its own addresses, all but the scroll", () => {
    const run = moved(
      at(300),
      { type: "push", key: "k2", url: "/curator?run=1" },
      null,
      keys,
    );
    expect(livePlace(run)).toEqual({ y: 0, kept });
    /* What it kept since is what is still on screen after going back. */
    const typed = { ask: { value: "naan", until: null } };
    const back = moved(
      patchPlace(run, { kept: typed }),
      { type: "traverse", key: "k1", url: "/curator" },
      null,
      keys,
    );
    expect(livePlace(back)).toEqual({ y: 300, kept: typed });
    /* Next's own replace changes nothing. */
    expect(
      livePlace(
        moved(
          back,
          { type: "replace", key: "k1", url: "/curator" },
          null,
          keys,
        ),
      ),
    ).toEqual({ y: 300, kept: typed });
  });

  it("is not carried into a new document, but for a reload", () => {
    const load = (type: "push" | "replace", url: string) =>
      livePlace(
        moved(at(300), { type, key: "k1", url, loaded: true }, null, keys),
      );
    expect(load("push", "/curator?prompt=new")).toEqual(NO_PLACE);
    expect(load("replace", "/curator")).toEqual({ y: 300, kept });
  });

  it("follows a switch: left behind with it, and back with it at a new entry", () => {
    const open = addPage(at(300), { ...list, id: "b" }).state;
    const away = moved(
      open,
      { type: "push", key: "k2", url: "/shopping" },
      "b",
      keys,
    );
    expect(withPlaces(away)[0].place).toEqual({ y: 300, kept });
    const back = moved(
      away,
      { type: "push", key: "k3", url: "/curator" },
      "a",
      keys,
    );
    expect(livePlace(back)).toEqual({ y: 300, kept });
    /* A resume arrives by a replace of the start page's entry. */
    const resumed = moved(
      away,
      { type: "replace", key: "k2", url: "/curator" },
      "a",
      keys,
    );
    expect(livePlace(resumed)).toEqual({ y: 300, kept });
  });
});

describe("the saved session (70c)", () => {
  const store = () => {
    const held = new Map<string, string>();
    return {
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => void held.set(key, value),
    };
  };
  const record: SessionRecord = {
    v: 1,
    owner: "o",
    by: "w",
    savedAt: 5,
    active: "a",
    pages: [
      {
        ...naan,
        place: {
          y: 40,
          kept: {
            old: { value: 1, until: 90 },
            cook: { value: 2, until: 200 },
            ask: { value: 3, until: null },
          },
        },
      },
    ],
    wide: { timers: { value: [], until: null } },
  };

  it("reads back what was written, less what is out of date", () => {
    const local = store();
    writeSession(local, "app", record);
    const back = readSession(local, "app", 100);
    expect(back).toMatchObject({ owner: "o", by: "w", active: "a" });
    expect(back?.pages[0].place).toEqual({
      y: 40,
      kept: {
        cook: { value: 2, until: 200 },
        ask: { value: 3, until: null },
      },
    });
    expect(back?.wide).toEqual(record.wide);
  });

  it("is none when unsound: another version, a page elsewhere, no active one", () => {
    for (const bad of [
      { ...record, v: 2 },
      { ...record, active: "gone" },
      { ...record, pages: [{ ...naan, url: "//evil.example" }] },
    ]) {
      const local = store();
      writeSession(local, "app", bad as SessionRecord);
      expect(readSession(local, "app", 0)).toBeNull();
    }
    const local = store();
    local.setItem("app:session:v1", "{");
    expect(readSession(local, "app", 0)).toBeNull();
  });
});

describe("isOwnLaunch", () => {
  const launch = {
    first: true,
    sinceLoad: 400,
    fresh: true,
    url: "/shopping",
    lastUrl: null,
  };
  it("is the launch that opened the window, or a reload's repeat of it", () => {
    expect(isOwnLaunch(launch)).toBe(true);
    expect(isOwnLaunch({ ...launch, fresh: false, lastUrl: "/shopping" })).toBe(
      true,
    );
  });
  it("is no later launch, nor another address in a window in use", () => {
    expect(isOwnLaunch({ ...launch, first: false })).toBe(false);
    expect(isOwnLaunch({ ...launch, sinceLoad: 60_000 })).toBe(false);
    expect(isOwnLaunch({ ...launch, fresh: false, lastUrl: "/curator" })).toBe(
      false,
    );
  });
});

describe("mayHoldWork", () => {
  it("is the forms, the imports, Settings and the curator", () => {
    for (const path of [
      "/new-recipe",
      "/recipe/naan/edit",
      "/recipe/naan/copy",
      "/group/new",
      "/import/batch",
      "/settings/theme",
      "/curator",
      "/pages/new",
      "/menus/edit/header",
    ]) {
      expect(mayHoldWork(path), path).toBe(true);
    }
    for (const path of [
      "/",
      "/recipe/naan",
      "/recipe/new-recipe-ideas",
      "/shopping",
      "/search",
    ]) {
      expect(mayHoldWork(path), path).toBe(false);
    }
  });
});

describe("shellAddress", () => {
  it("takes a share to the import it redirects to; anything else as it is", () => {
    const link = encodeURIComponent("https://site.example/dal");
    expect(shellAddress(new URL(`https://r.example/share?text=${link}`))).toBe(
      `/new-recipe?import=${link}`,
    );
    expect(shellAddress(new URL("https://r.example/search?q=dal#top"))).toBe(
      "/search?q=dal#top",
    );
  });
});
