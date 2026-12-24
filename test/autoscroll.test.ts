import { afterEach, describe, expect, it } from "vitest";
import {
  areaFor,
  areasAround,
  canGo,
} from "../websites/recipe-website/common/autoscroll/areas";
import {
  speedAt,
  STILL_PX,
  withoutDrift,
} from "../websites/recipe-website/common/autoscroll/speed";
import { browserHasIt } from "../websites/recipe-website/common/autoscroll/autoscroll";

/*
 * 70j: what a middle-button scroll moves, and how fast. The gesture itself
 * is `app-autoscroll.spec.ts`'s: jsdom lays nothing out.
 */

type Size = { room?: number; at?: number };

/** An element that scrolls as far as it is told it can. */
function sized(el: Element, { x = {}, y = {} }: { x?: Size; y?: Size }) {
  const set = (name: string, value: number) =>
    Object.defineProperty(el, name, { configurable: true, value });
  set("clientHeight", 100);
  set("scrollHeight", 100 + (y.room ?? 0));
  set("scrollTop", y.at ?? 0);
  set("clientWidth", 100);
  set("scrollWidth", 100 + (x.room ?? 0));
  set("scrollLeft", x.at ?? 0);
  return el;
}

function page(html: string) {
  document.body.innerHTML = html;
  const root = sized(document.documentElement, { y: { room: 1000 } });
  Object.defineProperty(document, "scrollingElement", {
    configurable: true,
    value: root,
  });
  return {
    root,
    $: (id: string) => document.getElementById(id)!,
  };
}

afterEach(() => {
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
});

describe("the areas around a press", () => {
  it("gives each direction its own: a sideways row on a page that goes down", () => {
    const { root, $ } = page(
      `<ul id="row" style="overflow-x:auto;overflow-y:auto"><li id="at"></li></ul>`,
    );
    /* The three pixels a focus ring leaves are no place to scroll. */
    sized($("row"), { x: { room: 400 }, y: { room: 3 } });
    expect(areasAround($("at"))).toEqual({ x: [$("row")], y: [root] });
  });

  it("a panel at its end leaves the next move to the page", () => {
    const { root, $ } = page(
      `<div id="rail" style="overflow-y:auto"><p id="at"></p></div>`,
    );
    sized($("rail"), { y: { room: 200, at: 200 } });
    const areas = areasAround($("at"));
    expect(areas.y).toEqual([$("rail"), root]);
    expect(areaFor(areas, "y", 1)).toBe(root);
    expect(areaFor(areas, "y", -1)).toBe($("rail"));
    expect(areaFor(areas, "x", 1)).toBeNull();
  });

  it("what is hidden, or has nothing more to show, is no area", () => {
    const { root, $ } = page(
      `<div id="cut" style="overflow:hidden"><div id="short" style="overflow-y:auto"><p id="at"></p></div></div>`,
    );
    sized($("cut"), { y: { room: 300 } });
    sized($("short"), {});
    expect(areasAround($("at")).y).toEqual([root]);
  });

  it("a dialog keeps the move: marked modal, or with the page locked", () => {
    const html = (modal: string) =>
      `<div id="view" ${modal} style="position:fixed;overflow-y:auto"><p id="at"></p></div>`;
    const marked = page(html(`aria-modal="true"`));
    sized(marked.$("view"), {});
    expect(areasAround(marked.$("at")).y).toEqual([]);

    const locked = page(html(""));
    sized(locked.$("view"), { y: { room: 50 } });
    document.body.style.overflow = "hidden";
    expect(areasAround(locked.$("at")).y).toEqual([locked.$("view")]);
  });

  it("something fixed hands on to the page, not to what it is written in", () => {
    const { root, $ } = page(
      `<div id="list" style="overflow-y:auto"><div style="position:fixed"><p id="at"></p></div></div>`,
    );
    sized($("list"), { y: { room: 300 } });
    expect(areasAround($("at")).y).toEqual([root]);
  });

  it("knows an end that is a fraction of a pixel away", () => {
    const { $ } = page(`<div id="a"></div>`);
    sized($("a"), { y: { room: 100, at: 99.4 } });
    expect(canGo($("a"), "y", 1)).toBe(false);
    expect(canGo($("a"), "y", -1)).toBe(true);
    expect(canGo($("a"), "y", 0)).toBe(false);
  });
});

describe("the speed", () => {
  it("is still near the press, then grows with the distance, either way", () => {
    expect(speedAt(STILL_PX)).toBe(0);
    expect(speedAt(-STILL_PX)).toBe(0);
    expect(speedAt(100)).toBeCloseTo(0.2, 1);
    expect(speedAt(300)).toBeGreaterThan(speedAt(100) * 9);
    expect(speedAt(-300)).toBe(-speedAt(300));
    expect(speedAt(5000)).toBe(12);
  });

  it("tops out sooner for a reader who asked for less motion", () => {
    expect(speedAt(100, true)).toBe(speedAt(100));
    expect(speedAt(-600, true)).toBe(-0.8);
  });

  it("takes a small drift for the hand's, only where it would move something", () => {
    const both = { x: true, y: true };
    expect(withoutDrift({ x: 40, y: 300 }, both)).toEqual({ x: 0, y: 300 });
    expect(withoutDrift({ x: -300, y: 40 }, both)).toEqual({ x: -300, y: 0 });
    expect(withoutDrift({ x: 200, y: 300 }, both)).toEqual({ x: 200, y: 300 });
    expect(withoutDrift({ x: 300, y: 40 }, { x: false, y: true })).toEqual({
      x: 300,
      y: 40,
    });
  });
});

it("Windows' browsers have it already; the others don't", () => {
  const nav = (platform: string, named?: string) =>
    ({
      platform,
      userAgentData: named ? { platform: named } : undefined,
    }) as unknown as Navigator;
  expect(browserHasIt(nav("Win32"))).toBe(true);
  expect(browserHasIt(nav("", "Windows"))).toBe(true);
  expect(browserHasIt(nav("Linux x86_64", "Linux"))).toBe(false);
  expect(browserHasIt(nav("MacIntel", "macOS"))).toBe(false);
});
