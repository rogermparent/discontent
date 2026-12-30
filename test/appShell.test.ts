import { afterEach, describe, expect, it } from "vitest";
import {
  addPage,
  closePage,
  livePlace,
  moved,
  NO_PLACE,
  patchPlace,
  readPages,
  neighbour,
  readClosed,
  reopenPage,
  retitle,
  shutPage,
  startPages,
  stepOf,
  withoutKeys,
  type OpenPage,
} from "../websites/recipe-website/common/shell/pages";
import {
  readSession,
  writeSession,
  type SessionRecord,
} from "../websites/recipe-website/common/shell/session";
import {
  APP_WINDOW,
  TITLE_BAR,
  appWindowPrePaintScript,
} from "../websites/recipe-website/common/shell/capture";
import { tabKey } from "../websites/recipe-website/common/shell/keys";
import { isOwnLaunch } from "../websites/recipe-website/common/shell/launch";
import { mayHoldWork } from "../websites/recipe-website/editor/src/pwa/heldPages";
import {
  pageTitle,
  tabTitle,
} from "../websites/recipe-website/common/components/AppShell/pageTitle";
import { shellAddress } from "../websites/recipe-website/editor/src/pwa/shellInstance";

/*
 * 70b: the app shell's pure rules (`common/shell/`). The click rules
 * are in `shellSpike.test.ts`; the browser behaviour is in
 * `app-window.spec.ts`.
 */

const start = () => startPages("a", "/recipe/naan", "Naan", "k1");
const naan = { id: "a", url: "/recipe/naan", title: "Naan" };
const list = { id: "b", url: "/shopping", title: "Shopping list" };
/** A tab as a reader sees it: no entries, no places. */
const bare = (pages: readonly OpenPage[]) =>
  pages.map(({ id, url, title }) => ({ id, url, title }));

describe("the window's tabs", () => {
  it("adds a page behind the live one, once per address", () => {
    const one = addPage(start(), list);
    expect(one).toMatchObject({ added: true, state: { active: "a" } });
    expect(bare(one.state.pages)).toEqual([naan, list]);
    const again = addPage(one.state, { ...list, id: "c" });
    expect(again).toEqual({ state: one.state, page: list, added: false });
  });

  it("a switch's push is the new page's; back returns to the page that was there", () => {
    const keys = ["k1", "k2"];
    const open = addPage(start(), list).state;
    const at = moved(
      open,
      { type: "push", key: "k2", url: "/shopping" },
      { id: "b" },
      keys,
    );
    expect(at.active).toBe("b");
    expect(bare(at.pages)).toEqual([naan, list]);
    expect(at.pages.map((page) => page.keys)).toEqual([["k1"], ["k2"]]);
    /* A switch is no step of either tab's own. */
    expect(at.pages.flatMap((page) => [page.back, page.forward])).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    const back = moved(
      at,
      { type: "traverse", key: "k1", url: "/recipe/naan" },
      null,
      keys,
    );
    expect(back.active).toBe("a");
    expect(bare(back.pages)).toEqual([naan, list]);
  });

  it("a plain link moves the live page and forgets its old title", () => {
    const next = moved(
      start(),
      { type: "push", key: "k2", url: "/recipe/dal" },
      null,
      ["k1", "k2"],
    );
    expect(bare(next.pages)).toEqual([
      { id: "a", url: "/recipe/dal", title: "" },
    ]);
    expect(retitle(next, "Dal").pages[0].title).toBe("Dal");
    /* Its own search changing is the same page. */
    const same = moved(
      start(),
      { type: "replace", key: "k1", url: "/recipe/naan?scale=2" },
      null,
      null,
    );
    expect(same.pages[0].title).toBe("Naan");
    expect(same.pages[0].back).toBeUndefined();
  });

  it("back to a closed page's entry stays in the live page, and gone entries are forgotten", () => {
    const at = moved(
      addPage(start(), list).state,
      { type: "push", key: "k2", url: "/shopping" },
      { id: "b" },
      ["k1", "k2"],
    );
    const back = moved(
      closePage(at, "a"),
      { type: "traverse", key: "k1", url: "/recipe/naan" },
      null,
      ["k1"],
    );
    expect(back.active).toBe("b");
    expect(back.pages).toHaveLength(1);
    expect(back.pages[0]).toMatchObject({ url: "/recipe/naan", keys: ["k1"] });
    expect(back.pages[0].back?.[0]).not.toHaveProperty("keys");
  });

  it("closes any page but the live one", () => {
    const open = addPage(start(), list).state;
    expect(bare(closePage(open, "b").pages)).toEqual([naan]);
    expect(closePage(open, "a")).toBe(open);
  });

  it("reads back only a sound record", () => {
    const state = shutPage(addPage(start(), list).state, "b");
    expect(readPages(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(readPages(null)).toBeNull();
    /* 70c's shape: the saved session brings the tabs back instead. */
    expect(readPages({ ...state, v: 1 })).toBeNull();
    expect(readPages({ ...state, active: "gone" })).toBeNull();
    for (const url of ["https://other.example/", "//other.example/"]) {
      expect(readPages({ ...state, pages: [{ ...naan, url }] })).toBeNull();
      const back = [{ url, title: "" }];
      expect(
        readPages({ ...state, pages: [{ ...naan, back }] })?.pages,
      ).toEqual([naan]);
      expect(readClosed([{ page: { ...list, url }, at: 0 }], 0)).toEqual([]);
    }
  });
});

describe("a tab's own back and forward (70e)", () => {
  /** Naan, then Dal in the same tab; then the list, in a tab of its own. */
  const keys = ["k1", "k2", "k3"];
  const dal = moved(
    start(),
    { type: "push", key: "k2", url: "/recipe/dal" },
    null,
    keys,
  );
  const listed = moved(
    addPage(dal, list).state,
    { type: "push", key: "k3", url: "/shopping" },
    { id: "b" },
    keys,
  );

  it("knows the tab's pages, whatever tab the window was on between", () => {
    expect(stepOf(listed.pages[0], -1)).toMatchObject({
      url: "/recipe/naan",
      keys: ["k1"],
    });
    expect(stepOf(listed.pages[1], -1)).toBeUndefined();
    /* Back at the tab, at a new entry: both show this step. */
    const again = moved(
      listed,
      { type: "push", key: "k4", url: "/recipe/dal" },
      { id: "a" },
      [...keys, "k4"],
    );
    expect(again.pages[0].keys).toEqual(["k2", "k4"]);
    const back = moved(
      again,
      { type: "traverse", key: "k1", url: "/recipe/naan" },
      null,
      [...keys, "k4"],
    );
    expect(back.pages[0]).toMatchObject({
      url: "/recipe/naan",
      forward: [{ url: "/recipe/dal", keys: ["k2", "k4"] }],
    });
    /* The browser's own Forward goes to the older of the two. */
    const forward = moved(
      back,
      { type: "traverse", key: "k2", url: "/recipe/dal" },
      null,
      [...keys, "k4"],
    );
    expect(stepOf(forward.pages[0], -1)?.url).toBe("/recipe/naan");
    expect(stepOf(forward.pages[0], 1)).toBeUndefined();
  });

  it("steps by a push where the browser no longer has the entry", () => {
    const gone = moved(
      listed,
      { type: "push", key: "k5", url: "/recipe/dal" },
      { id: "a" },
      ["k5"],
    );
    expect(stepOf(gone.pages[0], -1)).not.toHaveProperty("keys");
    const back = moved(
      gone,
      { type: "push", key: "k6", url: "/recipe/naan" },
      { id: "a", step: -1 },
      ["k5", "k6"],
    );
    expect(back.pages[0]).toMatchObject({
      url: "/recipe/naan",
      keys: ["k6"],
      forward: [{ url: "/recipe/dal", keys: ["k5"] }],
    });
    expect(back.pages[0].back).toBeUndefined();
  });

  it("a link followed after going back drops what was ahead", () => {
    const back = moved(
      dal,
      { type: "traverse", key: "k1", url: "/recipe/naan" },
      null,
      ["k1", "k2"],
    );
    const next = moved(
      back,
      { type: "push", key: "k7", url: "/drinks" },
      null,
      ["k1", "k7"],
    );
    expect(stepOf(next.pages[0], 1)).toBeUndefined();
    expect(stepOf(next.pages[0], -1)?.url).toBe("/recipe/naan");
  });

  it("each step has its own place", () => {
    const kept = { cook: { value: 2, until: null } };
    const from = moved(
      patchPlace(start(), { y: 300, kept }),
      { type: "push", key: "k2", url: "/recipe/dal" },
      null,
      keys,
    );
    expect(livePlace(from)).toEqual(NO_PLACE);
    const back = moved(
      patchPlace(from, { y: 80 }),
      { type: "push", key: "k9", url: "/recipe/naan" },
      { id: "a", step: -1 },
      ["k9"],
    );
    expect(livePlace(back)).toEqual({ y: 300, kept });
    expect(stepOf(back.pages[0], 1)?.place?.y).toBe(80);
  });

  it("forgets the oldest steps past twenty", () => {
    let state = start();
    for (let i = 0; i < 30; i += 1) {
      state = moved(
        state,
        { type: "push", key: `n${i}`, url: `/recipe/${i}` },
        null,
        null,
      );
    }
    expect(state.pages[0].back).toHaveLength(20);
    expect(stepOf(state.pages[0], -1)?.url).toBe("/recipe/28");
  });
});

describe("closing and reopening a tab (70e)", () => {
  const drinks = { id: "c", url: "/drinks", title: "Drinks" };
  const three = addPage(addPage(start(), list).state, drinks).state;
  const newId = () => "new";

  it("shows the tab after the one closed, else the one before", () => {
    expect(neighbour(three.pages, "a")?.id).toBe("b");
    expect(neighbour(three.pages, "c")?.id).toBe("b");
    expect(neighbour([naan], "a")).toBeUndefined();
  });

  it("the live tab's entry becomes the next one's", () => {
    const next = shutPage(
      moved(
        three,
        { type: "replace", key: "k1", url: "/shopping" },
        { id: "b", close: "a" },
        ["k1"],
      ),
      "a",
    );
    expect(next.active).toBe("b");
    expect(bare(next.pages)).toEqual([list, drinks]);
    expect(next.pages[0].keys).toEqual(["k1"]);
  });

  it("comes back where it was, with its place and its own history", () => {
    const kept = { ask: { value: "dal", until: null } };
    const page = {
      ...list,
      keys: ["k8"],
      place: { y: 40, kept },
      back: [{ url: "/", title: "Home" }],
    };
    const shut = shutPage(
      { ...three, pages: [three.pages[0], page, drinks] },
      "b",
    );
    expect(bare(shut.pages)).toEqual([naan, drinks]);
    const back = reopenPage(shut, newId);
    expect(bare(back!.state.pages)).toEqual([naan, list, drinks]);
    expect(back!.page).toEqual(withoutKeys(page));
    expect(back!.state.closed).toEqual([]);
    expect(reopenPage(back!.state, newId)).toBeNull();
  });

  it("never has two tabs of one id", () => {
    const shut = shutPage(three, "b");
    const taken = addPage(shut, { ...drinks, id: "b", url: "/tags" }).state;
    expect(reopenPage(taken, newId)?.page.id).toBe("new");
  });
});

describe("the tabs' keys (70e)", () => {
  const press = (
    code: string,
    key: string,
    more: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey", boolean>> = {},
    graph = false,
  ) => ({
    code,
    key,
    altKey: true,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    getModifierState: () => graph,
    ...more,
  });

  it("are Alt with a number, or W", () => {
    expect(tabKey(press("Digit1", "1"), false)).toEqual({ tab: 0 });
    expect(tabKey(press("Digit8", "8"), false)).toEqual({ tab: 7 });
    expect(tabKey(press("Digit9", "9"), false)).toBe("last");
    expect(tabKey(press("KeyW", "w"), false)).toBe("close");
  });

  it("are nothing that types: AltGr, a Mac's Option, Alt codes", () => {
    expect(tabKey(press("Digit1", "1"), true)).toBeNull();
    expect(tabKey(press("Digit1", "¹", {}, true), false)).toBeNull();
    expect(tabKey(press("Digit1", "1", { ctrlKey: true }), false)).toBeNull();
    expect(tabKey(press("Numpad1", "1"), false)).toBeNull();
    expect(tabKey(press("Digit0", "0"), false)).toBeNull();
    expect(tabKey({ ...press("KeyW", "w"), altKey: false }, false)).toBeNull();
  });

  it("are Ctrl+Tab and Ctrl+Shift+Tab too, on a Mac as well", () => {
    const tab = (more: Parameters<typeof press>[2] = {}) => ({
      ...press("Tab", "Tab", more),
      altKey: false,
    });
    for (const mac of [false, true]) {
      expect(tabKey(tab({ ctrlKey: true }), mac)).toEqual({ by: 1 });
      expect(tabKey(tab({ ctrlKey: true, shiftKey: true }), mac)).toEqual({
        by: -1,
      });
      expect(tabKey(tab(), mac)).toBeNull();
      expect(tabKey(tab({ shiftKey: true }), mac)).toBeNull();
      expect(tabKey(tab({ ctrlKey: true, metaKey: true }), mac)).toBeNull();
      expect(tabKey(press("Tab", "Tab", { ctrlKey: true }), mac)).toBeNull();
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
      { id: "b" },
      keys,
    );
    expect(away.pages[0].place).toEqual({ y: 300, kept });
    const back = moved(
      away,
      { type: "push", key: "k3", url: "/curator" },
      { id: "a" },
      keys,
    );
    expect(livePlace(back)).toEqual({ y: 300, kept });
    /* A resume arrives by a replace of the start page's entry. */
    const resumed = moved(
      away,
      { type: "replace", key: "k2", url: "/curator" },
      { id: "a" },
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
    closed: [{ page: list, at: 1 }],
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
    expect(back?.closed).toEqual(record.closed);
    /* An older app's record has no closed tabs. */
    const { closed: _none, ...older } = record;
    writeSession(local, "app", older);
    expect(readSession(local, "app", 100)?.closed).toEqual([]);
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

describe("before the page paints", () => {
  /** The script as the layout runs it, in a window of these modes. */
  function paint(modes: string[]) {
    const overlay = Object.assign(new EventTarget(), {
      matches: modes.includes("window-controls-overlay"),
    });
    const set = new Set<string>();
    const html = {
      setAttribute: (name: string) => void set.add(name),
      toggleAttribute: (name: string, on: boolean) =>
        void (on ? set.add(name) : set.delete(name)),
    };
    const matchMedia = (query: string) =>
      query === "(display-mode: window-controls-overlay)"
        ? overlay
        : { matches: modes.some((m) => query === `(display-mode: ${m})`) };
    new Function("document", "matchMedia", appWindowPrePaintScript())(
      { documentElement: html },
      matchMedia,
    );
    return { set, overlay };
  }

  it("marks the app's own window, and no browser tab", () => {
    expect([...paint(["standalone"]).set]).toEqual([APP_WINDOW]);
    expect([...paint(["browser"]).set]).toEqual([]);
  });

  it("follows the title bar as it is given and taken back", () => {
    const { set, overlay } = paint(["window-controls-overlay"]);
    expect([...set]).toEqual([APP_WINDOW, TITLE_BAR]);
    overlay.matches = false;
    overlay.dispatchEvent(new Event("change"));
    expect([...set]).toEqual([APP_WINDOW]);
    overlay.matches = true;
    overlay.dispatchEvent(new Event("change"));
    expect(set.has(TITLE_BAR)).toBe(true);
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

describe("pageTitle (70e)", () => {
  const named = (url: string, title = "Recipe Book") =>
    pageTitle(title, url, "Recipe Book");
  it("is the page's own, or a name where it has only the site's", () => {
    expect(named("/recipe/naan", "Naan")).toBe("Naan");
    for (const [url, name] of [
      ["/", "Home"],
      ["/search?q=dal", "Search: dal"],
      ["/new-recipe", "New recipe"],
      ["/new-recipe?import=https%3A%2F%2Fsite.example", "Import a recipe"],
      ["/recipe/onion-soup/edit", "Edit onion soup"],
      ["/group/week-of-oct-19/edit", "Edit week of oct 19"],
      ["/settings", "Settings"],
      ["/settings/my-days", "Settings: my days"],
      ["/recipe/%E0%A4%A/edit", "Edit %E0%A4%A"],
    ]) {
      expect(named(url), url).toBe(name);
    }
  });
});

describe("tabTitle (70f)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    document.title = "";
  });
  it("says nothing for the worker's offline page: the tab keeps its name", () => {
    document.title = "Offline";
    expect(tabTitle("Offline", "/recipe/naan")).toBe("Offline");
    document.body.innerHTML = '<div data-testid="offline-page"></div>';
    expect(tabTitle("Offline", "/recipe/naan")).toBe("");
    /* Another window's page, handed to this one. */
    expect(tabTitle("Naan", "/recipe/naan")).toBe("Naan");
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
