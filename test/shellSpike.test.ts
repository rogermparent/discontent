import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifyClick,
  type CaptureOptions,
} from "../websites/recipe-website/editor/src/pwa/shellSpike/capture";
import {
  applyEntryChange,
  emptyStack,
  patchCurrent,
} from "../websites/recipe-website/editor/src/pwa/shellSpike/stack";
import {
  readSession,
  saveWhenHidden,
  writeSession,
  type SessionRecord,
} from "../websites/recipe-website/editor/src/pwa/shellSpike/session";

/*
 * 70a: the app shell spike's pure rules (`editor/src/pwa/shellSpike/`).
 * The browser behaviour they rest on is in `shell-spike.spec.ts` and the
 * doc's 70a results.
 */

const EDITOR = path.resolve(__dirname, "../websites/recipe-website/editor");
const OPTIONS: CaptureOptions = {
  origin: "https://recipes.example",
  scope: "/",
  skipPrefixes: ["/api/", "/uploads/"],
};

const click = (over: Partial<MouseEvent> = {}) => ({
  type: "click",
  button: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  defaultPrevented: false,
  ...over,
});

const anchor = (href: string, target = "", attrs: string[] = []) => ({
  href,
  target,
  hasAttribute: (name: string) => attrs.includes(name),
});

describe("classifyClick (70a item a)", () => {
  const link = anchor("https://recipes.example/recipe/naan");

  it("middle-click and ctrl/⌘-click open behind; shift opens in front", () => {
    expect(
      classifyClick(click({ type: "auxclick", button: 1 }), link, OPTIONS),
    ).toEqual({
      url: "https://recipes.example/recipe/naan",
      background: true,
      how: "middle",
    });
    expect(
      classifyClick(click({ ctrlKey: true }), link, OPTIONS),
    ).toMatchObject({ background: true, how: "ctrl" });
    expect(
      classifyClick(click({ metaKey: true }), link, OPTIONS),
    ).toMatchObject({ background: true, how: "ctrl" });
    expect(
      classifyClick(click({ shiftKey: true }), link, OPTIONS),
    ).toMatchObject({ background: false, how: "shift" });
    /* Chrome's ctrl+shift: a tab in front. */
    expect(
      classifyClick(click({ shiftKey: true, ctrlKey: true }), link, OPTIONS),
    ).toMatchObject({ background: false });
  });

  it("a plain click is Next's; a `_blank` in-app link opens in front", () => {
    expect(classifyClick(click(), link, OPTIONS)).toBeNull();
    expect(
      classifyClick(
        click(),
        anchor("https://recipes.example/shopping", "_blank"),
        OPTIONS,
      ),
    ).toMatchObject({ background: false, how: "blank" });
  });

  it("leaves other origins, API paths, downloads, alt-clicks and named targets to the browser", () => {
    const ctrl = click({ ctrlKey: true });
    expect(
      classifyClick(ctrl, anchor("https://other.example/x"), OPTIONS),
    ).toBeNull();
    expect(
      classifyClick(ctrl, anchor("https://recipes.example/api/x"), OPTIONS),
    ).toBeNull();
    expect(
      classifyClick(
        ctrl,
        anchor("https://recipes.example/uploads/a.jpg"),
        OPTIONS,
      ),
    ).toBeNull();
    expect(
      classifyClick(ctrl, anchor(link.href, "", ["download"]), OPTIONS),
    ).toBeNull();
    expect(
      classifyClick(ctrl, anchor(link.href, "", ["data-shell-skip"]), OPTIONS),
    ).toBeNull();
    expect(classifyClick(click({ altKey: true }), link, OPTIONS)).toBeNull();
    expect(
      classifyClick(ctrl, anchor(link.href, "preview"), OPTIONS),
    ).toBeNull();
    expect(
      classifyClick(
        click({ ctrlKey: true, defaultPrevented: true }),
        link,
        OPTIONS,
      ),
    ).toBeNull();
    expect(classifyClick(ctrl, null, OPTIONS)).toBeNull();
    /* A right button's auxclick is the context menu's business. */
    expect(
      classifyClick(click({ type: "auxclick", button: 2 }), link, OPTIONS),
    ).toBeNull();
  });
});

describe("the tab's own stack (70a item c)", () => {
  it("follows push, replace and traverse by entry key", () => {
    let stack = emptyStack("ka", "/a");
    stack = applyEntryChange(stack, { type: "push", key: "kb", url: "/b" });
    stack = patchCurrent(stack, { state: { note: "on b" } });
    stack = applyEntryChange(stack, {
      type: "replace",
      key: "kb",
      url: "/b?q=1",
    });
    stack = applyEntryChange(stack, { type: "push", key: "kc", url: "/c" });
    expect(stack.index).toBe(2);
    stack = applyEntryChange(stack, {
      type: "traverse",
      key: "kb",
      url: "/b?q=1",
    });
    expect(stack.index).toBe(1);
    expect(stack.entries[1]).toEqual({
      key: "kb",
      url: "/b?q=1",
      state: { note: "on b" },
    });
    /* A push from the middle drops the forward entries, as the browser does. */
    stack = applyEntryChange(stack, { type: "push", key: "kd", url: "/d" });
    expect(stack.entries.map((entry) => entry.key)).toEqual(["ka", "kb", "kd"]);
    expect(
      applyEntryChange(stack, { type: "reload", key: "kd", url: "/d" }),
    ).toBe(stack);
  });

  it("starts over at a traversed entry it never saw", () => {
    const stack = applyEntryChange(emptyStack("ka", "/a"), {
      type: "traverse",
      key: "old",
      url: "/x",
    });
    expect(stack).toEqual(emptyStack("old", "/x"));
  });
});

describe("the session record (70a item d)", () => {
  const record: SessionRecord = {
    v: 1,
    savedAt: 1_000,
    why: "pagehide",
    active: "t0",
    tabs: [{ id: "t0", stack: emptyStack("k", "/b") }],
  };

  function memoryStore() {
    const map = new Map<string, string>();
    return {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    };
  }

  it("reads back what it wrote, unless too old, unreadable or pointing nowhere", () => {
    const store = memoryStore();
    writeSession(store, "s", record);
    expect(readSession(store, "s", 2_000, 5_000)).toEqual(record);
    expect(readSession(store, "s", 10_000, 5_000)).toBeNull();
    store.setItem("s", "{not json");
    expect(readSession(store, "s", 2_000, 5_000)).toBeNull();
    writeSession(store, "s", { ...record, active: "gone" });
    expect(readSession(store, "s", 2_000, 5_000)).toBeNull();
    expect(readSession(memoryStore(), "s", 2_000, 5_000)).toBeNull();
  });

  it("saves on hidden and on pagehide, not on visible", () => {
    const saves: string[] = [];
    const stop = saveWhenHidden(window, (why) => saves.push(why));
    let state: DocumentVisibilityState = "visible";
    const spy = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "visibilityState",
    );
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state,
    });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      state = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("pagehide"));
      stop();
      window.dispatchEvent(new Event("pagehide"));
    } finally {
      delete (document as unknown as Record<string, unknown>).visibilityState;
      if (spy)
        Object.defineProperty(Document.prototype, "visibilityState", spy);
    }
    expect(saves).toEqual(["hidden", "pagehide"]);
  });
});

describe("the spike stays test-only", () => {
  it("the views route's layout is a 404 without TEST_MODE, checked per request", () => {
    const source = readFileSync(
      path.join(EDITOR, "src/app/test-views/layout.tsx"),
      "utf8",
    );
    const gate = source.indexOf("if (!process.env.TEST_MODE) notFound();");
    expect(gate).toBeGreaterThan(source.indexOf("await connection();"));
    expect(source.indexOf("{children}")).toBeGreaterThan(gate);
  });

  it("the view server functions refuse without TEST_MODE", () => {
    const source = readFileSync(
      path.join(EDITOR, "src/pwa/shellSpike/viewActions.tsx"),
      "utf8",
    );
    expect(source.match(/export async function/g)).toHaveLength(3);
    expect(
      source.match(/if \(!process\.env\.TEST_MODE\) throw new Error/g),
    ).toHaveLength(3);
  });

  it("its route is a 404 without TEST_MODE, checked per request", () => {
    const source = readFileSync(
      path.join(EDITOR, "src/app/test-shell/[[...page]]/page.tsx"),
      "utf8",
    );
    const gate = source.indexOf("if (!process.env.TEST_MODE) notFound();");
    expect(gate).toBeGreaterThan(source.indexOf("await connection();"));
    expect(source.indexOf("<ShellSpike")).toBeGreaterThan(gate);
  });

  it("the held shell's layout is a 404 without TEST_MODE too", () => {
    const source = readFileSync(
      path.join(EDITOR, "src/app/test-held/layout.tsx"),
      "utf8",
    );
    const gate = source.indexOf("if (!process.env.TEST_MODE) notFound();");
    expect(gate).toBeGreaterThan(source.indexOf("await connection();"));
    expect(source.indexOf("<ViewsSpike")).toBeGreaterThan(gate);
  });

  it("only the gated routes import the spike", () => {
    const importers: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (["node_modules", ".next", "content", "shellSpike"].includes(name)) {
          continue;
        }
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) walk(file);
        else if (/\.(ts|tsx)$/.test(name)) {
          if (readFileSync(file, "utf8").includes("shellSpike")) {
            importers.push(path.relative(EDITOR, file));
          }
        }
      }
    };
    walk(path.join(EDITOR, "src"));
    walk(path.join(EDITOR, "controller"));
    expect(importers.sort()).toEqual([
      "src/app/test-held/layout.tsx",
      "src/app/test-shell/[[...page]]/page.tsx",
      "src/app/test-views/@side/s/[name]/page.tsx",
      "src/app/test-views/m/[name]/page.tsx",
    ]);
  });
});
