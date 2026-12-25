import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PhoneTabBar } from "recipe-website-common/components/AppLayout/nav";
import { OwnerProvider } from "recipe-website-common/components/AppLayout/OwnerContext";
import { PhoneBarPicker } from "recipe-website-common/components/AppLayout/PhoneBarPicker";
import {
  PHONE_BAR_ATTRIBUTE,
  PHONE_BAR_STORAGE_KEY,
  phoneBarPrePaintScript,
} from "recipe-website-common/components/AppLayout/phoneBarPrePaint";
import {
  phoneBarChoices,
  phoneBarItems,
} from "recipe-website-common/components/AppLayout/siteNav";
import { TabCount } from "recipe-website-common/components/AppLayout/TabCount";
import { appState } from "recipe-website-common/state/appState";
import { phoneBar } from "recipe-website-common/state/kinds";

/*
 * The phone's bottom bar holds four pages the reader picks
 * (docs/bottom-bar.md). It starts as it always was, so a phone nobody set up
 * and every guest see no change.
 */

const path = { value: "/" };
vi.mock("next/navigation", () => ({ usePathname: () => path.value }));

const USUAL = ["/recipes", "/drinks", "/make", "/bookmarks"];
const DRAWN = ["/recipes", "/groups", "/shopping", "/make"];
const hrefs = (items: { href: string }[]) => items.map((item) => item.href);

beforeEach(() => {
  path.value = "/";
});
afterEach(() => {
  cleanup();
  appState().set(phoneBar, "", undefined);
  localStorage.clear();
  document.documentElement.removeAttribute(PHONE_BAR_ATTRIBUTE);
});

describe("phoneBarItems", () => {
  it("is Recipes, Drinks, Make, Saved until something is picked", () => {
    for (const owner of [true, false]) {
      expect(hrefs(phoneBarItems(undefined, owner, false))).toEqual(USUAL);
      expect(hrefs(phoneBarItems([], owner, true))).toEqual(USUAL);
    }
  });

  it("keeps one order, however they were ticked", () => {
    const ticked = ["/make", "/shopping", "/recipes", "/groups"];
    expect(hrefs(phoneBarItems(ticked, true, false))).toEqual(DRAWN);
  });

  it("never gives a guest a page they can't open", () => {
    expect(hrefs(phoneBarChoices(false, false))).not.toContain("/shopping");
    /* Shopping's place goes to one of the usual four. */
    expect(hrefs(phoneBarItems(DRAWN, false, false))).toEqual([
      "/recipes",
      "/drinks",
      "/groups",
      "/make",
    ]);
    expect(hrefs(phoneBarItems(["/shopping"], false, false))).toEqual([
      "/recipes",
    ]);
  });

  it("offers Shopping to everyone on the public site, whose lists are theirs", () => {
    expect(hrefs(phoneBarItems(DRAWN, false, true))).toEqual(DRAWN);
  });

  it("holds four at most, and only pages there are", () => {
    expect(
      phoneBarItems([...DRAWN, "/drinks", "/bookmarks"], true, false),
    ).toHaveLength(4);
    expect(hrefs(phoneBarItems(["/gone", "/groups"], true, false))).toEqual([
      "/recipes",
      "/groups",
    ]);
  });
});

function Bar({ count = 0 }: { count?: number }) {
  return (
    <OwnerProvider value={true}>
      <PhoneTabBar
        shoppingCount={<TabCount count={count} what="left to buy" />}
      />
      <PhoneBarPicker />
    </OwnerProvider>
  );
}
const bar = () => within(screen.getByTestId("phone-tab-bar"));
const names = () =>
  bar()
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"));
const box = (name: string) => screen.getByRole("checkbox", { name });

describe("picking the four", () => {
  it("swaps a page for another, in the bar at once and next time", () => {
    render(<Bar />);
    expect(names()).toEqual(USUAL);
    /* Full: nothing more can be ticked until one is unticked. */
    expect(box("Plans")).toBeDisabled();
    fireEvent.click(box("Drinks"));
    expect(screen.getByText("Room for 1 more.")).toBeInTheDocument();
    fireEvent.click(box("Plans"));
    fireEvent.click(box("Saved"));
    fireEvent.click(box("Shopping"));
    expect(names()).toEqual(DRAWN);
    expect(box("Drinks")).toBeDisabled();

    cleanup();
    render(<Bar />);
    expect(names()).toEqual(DRAWN);
  });

  it("keeps one at least", () => {
    appState().set(phoneBar, "", ["/groups"]);
    render(<Bar />);
    expect(box("Plans")).toBeChecked();
    expect(box("Plans")).toBeDisabled();
    expect(names()).toEqual(["/groups"]);
  });

  it("is this device's: signing out leaves it", () => {
    appState().set(phoneBar, "", DRAWN);
    appState().signedOut();
    expect(appState().get(phoneBar)).toEqual(DRAWN);
  });

  it("marks Plans on a plan's own page", () => {
    appState().set(phoneBar, "", DRAWN);
    path.value = "/group/week-of-oct-19";
    render(<Bar />);
    expect(bar().getByRole("link", { name: "Plans" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });
});

describe("the count on Shopping", () => {
  it("shows with the tab, reads out, and is nothing at zero", () => {
    appState().set(phoneBar, "", DRAWN);
    const { rerender } = render(<Bar count={8} />);
    expect(bar().getByTestId("tab-count")).toHaveTextContent("8");
    expect(
      bar().getByRole("link", { name: /^Shopping ?, 8 left to buy$/ }),
    ).toBeInTheDocument();
    rerender(<Bar count={120} />);
    expect(bar().getByTestId("tab-count")).toHaveTextContent("99+");
    rerender(<Bar count={0} />);
    expect(bar().queryByTestId("tab-count")).toBeNull();
  });

  it("isn't there while Shopping isn't in the bar", () => {
    render(<Bar count={8} />);
    expect(bar().queryByTestId("tab-count")).toBeNull();
  });
});

describe("before React knows the pick", () => {
  const run = () => new Function(phoneBarPrePaintScript())();
  const marked = () =>
    document.documentElement.hasAttribute(PHONE_BAR_ATTRIBUTE);

  it("marks the page only on a device with one", () => {
    run();
    expect(marked()).toBe(false);
    appState().set(phoneBar, "", DRAWN);
    expect(localStorage.getItem(PHONE_BAR_STORAGE_KEY)).not.toBeNull();
    run();
    expect(marked()).toBe(true);
  });

  it("swallows a storage that throws", () => {
    const getItem = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("SecurityError");
      });
    try {
      expect(run).not.toThrow();
    } finally {
      getItem.mockRestore();
    }
  });

  it("hides the server's four until then, so none is tapped by mistake", async () => {
    appState().set(phoneBar, "", DRAWN);
    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML = renderToString(<Bar />);
    const row = () =>
      host.querySelector('[data-testid="phone-tab-bar"]')!.firstElementChild!;
    expect(row()).toHaveClass("in-data-phone-bar:invisible");
    expect(row().querySelectorAll("a")).toHaveLength(4);
    const complaint = vi.spyOn(console, "error");
    let root: ReturnType<typeof hydrateRoot>;
    await act(async () => {
      root = hydrateRoot(host, <Bar />);
    });
    expect(complaint).not.toHaveBeenCalled();
    expect(row()).not.toHaveClass("in-data-phone-bar:invisible");
    expect([...row().querySelectorAll("a")].map((a) => a.pathname)).toEqual(
      DRAWN,
    );
    act(() => root.unmount());
    host.remove();
  });
});
