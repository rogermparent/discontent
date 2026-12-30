import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createShell,
  type Shell,
} from "../websites/recipe-website/common/shell/shell";

/*
 * Ctrl+Tab in the installed app's window: which tab it goes to, also when
 * pressed again before the router has shown the last one.
 */

let shell: Shell;
/** What the router was last asked for and has yet to show. */
let wanted: { url: string; replace: boolean } | null = null;

const show = () => {
  if (!wanted) return;
  const { url, replace } = wanted;
  wanted = null;
  if (replace || url === location.pathname) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
  shell.addressed();
  shell.located();
  shell.arrived();
};
const press = (init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", {
    key: "Tab",
    code: "Tab",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
};
const live = () => {
  const { pages, active } = shell.getSnapshot()!;
  return pages.find((page) => page.id === active)!.url;
};

/** "Open in Chromium": the window is an app's no more, and its shell stops. */
let leaveApp: () => void;

beforeEach(() => {
  let app = true;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: app && query === "(display-mode: standalone)",
    addEventListener: (_type: string, changed: () => void) => {
      leaveApp = () => {
        app = false;
        changed();
      };
    },
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("scrollTo", () => undefined);
  sessionStorage.clear();
  localStorage.clear();
  history.replaceState(null, "", "/a");
  shell = createShell(window, {
    name: "keys-test",
    startUrl: "/",
    skipPrefixes: [],
    resolve: (url) => url.pathname,
    title: (title) => title,
    holdsWork: () => false,
    navigate: (url, how) => {
      wanted = { url, replace: how?.replace ?? false };
    },
  });
  shell.setSession(null);
  shell.openBehind("/b", "B");
  shell.openBehind("/c", "C");
});
afterEach(() => {
  leaveApp();
  expect(press().defaultPrevented).toBe(false);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("goes round the tabs, either way", () => {
  const seen = [1, 2, 3].map(() => {
    press();
    show();
    return live();
  });
  expect(seen).toEqual(["/b", "/c", "/a"]);
  press({ shiftKey: true });
  show();
  expect(live()).toBe("/c");
});

it("counts from the tab on its way, and there and back stays", () => {
  press();
  press();
  show();
  expect(live()).toBe("/c");
  press();
  press({ shiftKey: true });
  show();
  expect(live()).toBe("/c");
  expect(location.pathname).toBe("/c");
  expect(shell.getSnapshot()!.pages).toHaveLength(3);
});

it("never reaches the field it was pressed in, which plain Tab does", () => {
  const field = document.createElement("input");
  document.body.append(field);
  field.focus();
  const heard = vi.fn();
  field.addEventListener("keydown", heard);
  expect(press().defaultPrevented).toBe(true);
  expect(heard).not.toHaveBeenCalled();
  expect(press({ ctrlKey: false }).defaultPrevented).toBe(false);
  expect(heard).toHaveBeenCalledOnce();
});

it("a key held down is one press", () => {
  press();
  press({ repeat: true });
  show();
  expect(live()).toBe("/b");
});

it("asks before typing would be lost, and waits for the answer", () => {
  const field = document.createElement("textarea");
  document.body.append(field);
  field.focus();
  field.dispatchEvent(new InputEvent("beforeinput", { bubbles: true }));
  field.value = "Half a note";
  field.dispatchEvent(new InputEvent("input", { bubbles: true }));
  press();
  expect(shell.getSnapshot()!.asking).toBe(true);
  press();
  shell.answer(false);
  expect(wanted).toBeNull();
  expect(live()).toBe("/a");
  press();
  shell.answer(true);
  show();
  expect(live()).toBe("/b");
});
