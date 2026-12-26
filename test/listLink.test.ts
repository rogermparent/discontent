import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sharedListPage } from "../websites/recipe-website/common/components/SharedList/page";
import { browserListSettings } from "../websites/recipe-website/common/util/browserShoppingLists";
import {
  LIST_LINES_LIMIT,
  listHash,
  listUrl,
  pasteListLink,
  readListHash,
  sharedListOf,
  type SharedList,
} from "../websites/recipe-website/common/util/listLink";
import type { ShoppingItem } from "../websites/recipe-website/common/util/shoppingTypes";
import { buildShoppingView } from "../websites/recipe-website/common/util/shoppingView";

/*
 * A shopping list as a link, and the page it opens (`/list` on the public
 * site), run as a phone runs it: the written-out HTML, then its one script.
 */
const SCRIPT = readFileSync(
  path.resolve(
    __dirname,
    "../websites/recipe-website/export/public/list/list.js",
  ),
  "utf8",
);

const LIST: SharedList = {
  title: "Mom's (big) list & more!",
  sections: [
    { name: "Produce", lines: ["4 lemons", "½ lb jalapeños (or serranos)"] },
    { name: "Baking & spices", lines: ["100% cocoa = 1 tin", "salt + pepper"] },
    { name: "", lines: ["foil, #8 screws."] },
  ],
};

const listeners: [string, EventListenerOrEventListenerObject][] = [];

function open(hash: string) {
  for (const [type, listener] of listeners.splice(0)) {
    window.removeEventListener(type, listener);
  }
  history.replaceState(null, "", `/list#${hash}`);
  const page = new DOMParser().parseFromString(
    sharedListPage(undefined),
    "text/html",
  );
  document.body.innerHTML = page.body.innerHTML;
  new Function(SCRIPT)();
}
const say = (id: string) => document.getElementById(id)!;
const boxes = () => [
  ...document.querySelectorAll<HTMLInputElement>("#list input"),
];
/** The page's list, read back off the page. */
const drawn = () =>
  [...document.querySelectorAll("#list ul")].map((list) => ({
    name: list.getAttribute("aria-label"),
    lines: [...list.querySelectorAll("li")].map((line) => line.textContent),
  }));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn());
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation(
    (type: string, listener: EventListenerOrEventListenerObject) => {
      listeners.push([type, listener]);
      add(type, listener);
    },
  );
});
afterEach(() => {
  for (const [type, listener] of listeners.splice(0)) {
    window.removeEventListener(type, listener);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the link", () => {
  it("brings back what went in, whatever its marks", () => {
    expect(readListHash(`#${listHash(LIST)}`)).toEqual({ ...LIST, missing: 0 });
  });

  it("holds no mark an app would end a link at", () => {
    const hash = listHash(LIST);
    expect(hash).toMatch(/^[\w.~%+=&-]+$/);
    expect(hash).toMatch(/&n=5$/);
  });

  it("knows when its end was cut off", () => {
    const hash = listHash(LIST);
    expect(readListHash(hash.slice(0, hash.indexOf("&n="))).missing).toBe(1);
    expect(readListHash(hash.slice(0, hash.length / 2)).missing).toBe(1);
    expect(readListHash("t=Weekend&i=eggs&n=4").missing).toBe(3);
  });

  it("gives none for an empty list, or one too long to send", () => {
    const address = "https://recipes.example.com/";
    expect(listUrl(address, { title: "x", sections: [] })).toEqual({
      problem: "empty",
    });
    expect(
      listUrl(address, {
        title: "x",
        sections: [
          { name: "", lines: Array(LIST_LINES_LIMIT + 1).fill("egg") },
        ],
      }),
    ).toEqual({ problem: "long" });
    expect(
      listUrl(address, {
        title: "Eggs",
        sections: [{ name: "", lines: ["6"] }],
      }),
    ).toEqual({ url: "https://recipes.example.com/list#t=Eggs&i=6&n=1" });
  });

  it("holds the lines left to buy, and not where they came from", () => {
    const from = {
      recipe: "secret-pancakes",
      recipeName: "Secret Pancakes",
      via: ["birthday-surprise"],
    };
    const items: ShoppingItem[] = [
      { id: "01a", text: "2 large eggs", ...from, line: 0 },
      { id: "01b", text: "4 lemons", manual: true },
      { id: "01c", text: "1 cup milk", ...from, line: 1, checked: true },
    ];
    const view = buildShoppingView(items, browserListSettings({}), []);
    const list = sharedListOf(view, { title: "Saturday" });
    expect(list.sections.flatMap((each) => each.lines).sort()).toEqual([
      "2 eggs",
      "4 lemons",
    ]);
    expect(listHash(list)).not.toMatch(/secret|surprise|milk|01a/i);
  });
});

describe("a link pasted among other words", () => {
  const link = `https://recipes.example.com/list#${listHash(LIST)}`;

  it("becomes its lines, and the words around it stay", () => {
    expect(pasteListLink(`foil\n${link} thanks`)).toEqual({
      text: ["foil", ...LIST.sections.flatMap((s) => s.lines), "thanks"].join(
        "\n",
      ),
      title: LIST.title,
      count: 5,
      missing: 0,
    });
  });

  it("is left alone when it is some other link", () => {
    for (const text of [
      "4 lemons",
      "https://recipes.example.com/list",
      "https://recipes.example.com/recipe/pie#i=4+lemons&n=1",
    ]) {
      expect(pasteListLink(text)).toBeUndefined();
    }
  });
});

describe("the page it opens", () => {
  it("has no way off it, and loads nothing but its own script", () => {
    const html = sharedListPage(undefined);
    expect(html).not.toMatch(/<a\b|href=|<iframe|<form|_next|sw\.js|manifest/);
    expect([...html.matchAll(/<script[^>]*>/g)].map(([tag]) => tag)).toEqual([
      '<script src="/list/list.js" defer>',
    ]);
    expect(html).toContain("default-src 'none'");
  });

  it("reads a link as the app writes it, and asks nobody anything", () => {
    open(listHash(LIST));
    expect(say("title").textContent).toBe(LIST.title);
    expect(drawn()).toEqual(
      LIST.sections.map(({ name, lines }) => ({
        name: name || "To buy",
        lines,
      })),
    );
    expect(say("lead").textContent).toBe("5 things to buy");
    expect(say("short").hidden).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows words as words, whoever wrote the link", () => {
    open(
      listHash({
        title: "<img src=x onerror=alert(1)>",
        sections: [{ name: "<b>A</b>", lines: ["<script>alert(1)</script>"] }],
      }),
    );
    expect(document.querySelector("#list img, #list b, #list script")).toBe(
      null,
    );
    expect(drawn()[0].lines).toEqual(["<script>alert(1)</script>"]);
  });

  it("keeps its ticks for this list alone, over a reload", () => {
    const hash = listHash(LIST);
    open(hash);
    boxes()[1].click();
    boxes()[4].click();
    expect(say("lead").textContent).toBe("3 of 5 left");
    open(hash);
    expect(boxes().map((box) => box.checked)).toEqual([
      false,
      true,
      false,
      false,
      true,
    ]);
    open(listHash({ ...LIST, title: "Another" }));
    expect(boxes().some((box) => box.checked)).toBe(false);

    open(hash);
    say("clear").click();
    expect(say("lead").textContent).toBe("5 things to buy");
    expect(document.activeElement).toBe(boxes()[0]);
    open(hash);
    expect(boxes().some((box) => box.checked)).toBe(false);
  });

  it("lets go of an old list's ticks, and of nothing else", () => {
    const old = Date.now() - 31 * 86_400_000;
    localStorage.setItem("shared-list:old", JSON.stringify({ at: old }));
    localStorage.setItem("shared-list:new", JSON.stringify({ at: Date.now() }));
    localStorage.setItem("something-else", "kept");
    open(listHash(LIST));
    expect(Object.keys(localStorage).sort()).toEqual([
      "shared-list:new",
      "something-else",
    ]);
  });

  it("says when a link was cut off, or holds nothing", () => {
    const hash = listHash(LIST);
    open(hash.slice(0, hash.indexOf("&n=")));
    expect(say("short").hidden).toBe(false);
    expect(boxes()).toHaveLength(5);
    open("");
    expect(say("lead").textContent).toMatch(/nothing on this link/);
    expect(say("short").hidden).toBe(true);
    expect(say("foot").hidden).toBe(true);
  });
});
