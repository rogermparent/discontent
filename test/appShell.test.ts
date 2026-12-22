import { describe, expect, it } from "vitest";
import {
  addPage,
  closePage,
  moved,
  readPages,
  retitle,
  startPages,
} from "../websites/recipe-website/editor/src/pwa/shell/pages";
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
    expect(at.pages).toEqual([naan, list]);
    const back = moved(
      at,
      { type: "traverse", key: "k1", url: "/recipe/naan" },
      null,
      keys,
    );
    expect(back.active).toBe("a");
    expect(back.pages).toEqual([naan, list]);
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
