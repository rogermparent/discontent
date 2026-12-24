import type { ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { menuItem } from "../websites/recipe-website/common/components/AppShell/itemActions";
import {
  classifyMenu,
  installLinkCapture,
  type MenuLink,
} from "../websites/recipe-website/common/shell/capture";

/*
 * 70i: which links the installed app's own menu takes from the browser, and
 * what it says they are. The menu itself is `link-menu.spec.ts`'s.
 */

/** Bare anchors: what a page's `<Link>` leaves in the document. */
const A = (props: ComponentProps<"a">) => <a {...props} />;

describe("menuItem", () => {
  const kind = (path: string) => {
    const item = menuItem(`https://recipes.example${path}`, "Naan");
    return `${item.kind}:${item.slug}`;
  };

  it("knows a recipe, a plan and a tag by their own pages", () => {
    expect(kind("/recipe/naan")).toBe("recipe:naan");
    expect(kind("/recipe/naan/?scale=2#steps")).toBe("recipe:naan");
    expect(kind("/recipe/cr%C3%AApes")).toBe("recipe:crêpes");
    expect(kind("/group/week-of-may-4")).toBe("plan:week-of-may-4");
    expect(kind("/tags/bread")).toBe("tag:bread");
  });

  it("calls anything else a page", () => {
    for (const path of [
      "/",
      "/recipes",
      "/recipe",
      "/recipe/naan/edit",
      "/recipe/%E0%A4%A",
      "/group/new?recipe=naan",
      "/tags/new",
      "/constructor/x",
    ]) {
      expect(kind(path), path).toBe("page:");
    }
  });
});

describe("the link menu's capture", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    cleanup();
  });

  const start = (enabled = true) => {
    const onMenu = vi.fn<(link: MenuLink) => void>();
    stop = installLinkCapture(window, {
      origin: window.location.origin,
      scope: "/",
      skipPrefixes: ["/uploads/"],
      enabled: () => enabled,
      onOpen: () => {},
      onMenu,
    });
    return onMenu;
  };
  /** Whether the browser's own menu stays. */
  const ask = (name: string, init: MouseEventInit = {}) =>
    fireEvent.contextMenu(screen.getByText(name), { button: 2, ...init });

  it("takes an in-app link's, and names a card by its heading", () => {
    const onMenu = start();
    render(
      <A href="/recipe/naan">
        <h3>Garlic naan</h3>
        <span>45 min</span>
      </A>,
    );
    expect(ask("45 min", { clientX: 12, clientY: 34 })).toBe(false);
    expect(onMenu).toHaveBeenCalledWith({
      url: `${window.location.origin}/recipe/naan`,
      name: "Garlic naan",
      x: 12,
      y: 34,
      anchor: screen.getByRole("link"),
    });
  });

  it("leaves the rest to the browser", () => {
    const onMenu = start();
    render(
      <>
        <p>Text</p>
        <A href="https://other.example/x">Elsewhere</A>
        <A href="/uploads/naan.jpg">Picture</A>
        <A href="/recipe/naan" download>
          Download
        </A>
        <A href="#steps">Steps</A>
        <A href="/recipe/naan">Naan</A>
        <div data-link-menu="">
          <A href="/group/new">New group…</A>
        </div>
        <A href="/recipe/dal" onContextMenu={(event) => event.preventDefault()}>
          Selects
        </A>
      </>,
    );
    for (const name of [
      "Text",
      "Elsewhere",
      "Picture",
      "Download",
      "Steps",
      "New group…",
    ]) {
      expect(ask(name), name).toBe(true);
    }
    expect(ask("Naan", { shiftKey: true })).toBe(true);
    ask("Selects");
    expect(onMenu).not.toHaveBeenCalled();

    /* Marked text in the link: Copy is in the browser's menu. */
    window.getSelection()!.selectAllChildren(screen.getByText("Naan"));
    expect(ask("Naan")).toBe(true);
    window.getSelection()!.removeAllRanges();
    expect(ask("Naan")).toBe(false);
    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  it("does nothing in a browser tab", () => {
    const onMenu = start(false);
    render(<A href="/recipe/naan">Naan</A>);
    expect(ask("Naan")).toBe(true);
    expect(onMenu).not.toHaveBeenCalled();
  });

  it("Shift+F10 is a key, not the wish for the browser's menu", () => {
    const options = { origin: "https://recipes.example", scope: "/" };
    const naan = {
      href: "https://recipes.example/recipe/naan",
      target: "",
      hasAttribute: () => false,
    };
    const press = { shiftKey: true, button: 0, defaultPrevented: false };
    const here = "https://recipes.example/recipes";
    expect(classifyMenu(press, naan, options, here)).toBe(naan.href);
    expect(classifyMenu(press, naan, options, `${naan.href}#steps`)).toBeNull();
  });

  it("a held link isn't dragged; a mouse still drags one", () => {
    start();
    render(<A href="/recipe/naan">Naan</A>);
    const link = screen.getByText("Naan");
    const press = (pointerType: string) => {
      const event = new Event("pointerdown", { bubbles: true });
      link.dispatchEvent(Object.assign(event, { pointerType }));
    };
    press("touch");
    expect(fireEvent.dragStart(link)).toBe(false);
    press("mouse");
    expect(fireEvent.dragStart(link)).toBe(true);
  });
});
