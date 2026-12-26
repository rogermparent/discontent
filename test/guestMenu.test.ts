import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WORKING_BENCH } from "@discontent/component-library/theming";
import { guestMenuPage } from "../websites/recipe-website/common/components/GuestMenu/page";
import {
  menuHash,
  type DrinkMenu,
} from "../websites/recipe-website/common/util/menuLink";

/*
 * The page a guest opens (`/menu` on the public site), run as a phone runs
 * it: the written-out HTML, then its one script, over made-up drink files.
 */
const SCRIPT = readFileSync(
  path.resolve(
    __dirname,
    "../websites/recipe-website/common/components/GuestMenu/menu.js",
  ),
  "utf8",
);

const DRINKS: Record<string, unknown> = {
  negroni: {
    name: "Negroni",
    in: ["gin", "Campari", "sweet vermouth"],
    glass: "rocks glass",
    photo: {
      src: "/image/uploads/recipe/negroni/uploads/n.jpg/n-w256q75.webp",
    },
  },
  "virgin-mojito": {
    name: "Virgin Mojito",
    in: ["mint leaves", "lime juice"],
    glass: "highball glass",
    zeroProof: true,
  },
};

const asked: string[] = [];
let listeners: [string, EventListenerOrEventListenerObject][] = [];

async function open(menu: DrinkMenu | string) {
  history.replaceState(
    null,
    "",
    `/menu#${typeof menu === "string" ? menu : menuHash(menu)}`,
  );
  const page = new DOMParser().parseFromString(
    guestMenuPage(undefined),
    "text/html",
  );
  document.body.innerHTML = page.body.innerHTML;
  new Function(SCRIPT)();
  await vi.waitFor(() =>
    expect(document.getElementById("lead")!.textContent).not.toBe(
      "One moment…",
    ),
  );
}

const byText = (text: string) =>
  [...document.querySelectorAll("button")].find(
    (button) =>
      button.textContent === text || button.getAttribute("aria-label") === text,
  )!;
const rows = () =>
  [...document.querySelectorAll<HTMLElement>("#drinks .drink")].filter(
    (row) => !row.hidden,
  );

beforeEach(() => {
  asked.length = 0;
  sessionStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      const slug = /^\/menu\/drink\/(.+)\.json$/.exec(url)?.[1] ?? "";
      return slug in DRINKS
        ? Response.json(DRINKS[slug])
        : new Response("Not found", { status: 404 });
    }),
  );
  window.scrollTo = vi.fn() as never;
  /* The script listens on the window: each test's own goes with it. */
  listeners = [];
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation(
    (type: string, listener: EventListenerOrEventListenerObject) => {
      listeners.push([type, listener]);
      add(type, listener);
    },
  );
});

afterEach(() => {
  for (const [type, listener] of listeners) {
    window.removeEventListener(type, listener);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const MENU: DrinkMenu = {
  title: "New Year's Eve",
  also: "Beer, wine",
  drinks: [
    { slug: "negroni" },
    { slug: "virgin-mojito" },
    { slug: "house-punch", name: "Ana's Punch, hot" },
  ],
};

describe("the page", () => {
  it("has no way off the menu, and loads nothing but its own script", () => {
    const html = guestMenuPage(undefined);
    expect(html).not.toMatch(/<a\b|href=|<iframe|<form|_next|sw\.js|manifest/);
    expect([...html.matchAll(/<script[^>]*>/g)].map(([tag]) => tag)).toEqual([
      '<script src="/menu/menu.js" defer>',
    ]);
    expect(html).toContain("default-src 'none'; script-src 'self'");
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(SCRIPT).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
    expect(SCRIPT).not.toMatch(/https?:|createElement\("a"\)|location\.href/);
  });

  it("wears the site's theme, dark unless it says otherwise", () => {
    expect(guestMenuPage(undefined)).toContain("color-scheme:dark");
    expect(guestMenuPage({ ...WORKING_BENCH, defaultMode: "light" })).toContain(
      "color-scheme:light",
    );
    expect(
      guestMenuPage({ ...WORKING_BENCH, defaultMode: "system" }),
    ).toContain("@media (prefers-color-scheme:dark)");
    /* Hex, for a phone too old for oklch. */
    expect(guestMenuPage(undefined)).not.toContain("oklch");
  });
});

describe("a guest's menu", () => {
  it("asks for the drinks on it and no others, and shows them in order", async () => {
    await open(MENU);
    expect(asked).toEqual([
      "/menu/drink/negroni.json",
      "/menu/drink/virgin-mojito.json",
      "/menu/drink/house-punch.json",
    ]);
    expect(document.title).toBe("New Year's Eve");
    expect(document.querySelector("h1")!.textContent).toBe("New Year's Eve");
    expect(rows().map((row) => row.querySelector("h2")!.textContent)).toEqual([
      "Negroni",
      "Virgin Mojito",
      /* Not on the public site yet: its name, from the link. */
      "Ana's Punch, hot",
    ]);
    expect(rows()[0].textContent).toContain("Gin, Campari, sweet vermouth");
    expect(rows()[0].textContent).toContain("In a rocks glass");
    expect(rows()[0].querySelector("img")!.getAttribute("src")).toMatch(
      /^\/image\//,
    );
    expect(rows()[1].textContent).toContain("Zero-proof");
    expect(rows()[2].textContent).toContain("Ask what’s in it");
    expect(document.getElementById("also")!.textContent).toBe(
      "Also on offerBeer, wine",
    );
    expect(document.querySelectorAll("a")).toHaveLength(0);
  });

  it("narrows to zero-proof, and back", async () => {
    await open(MENU);
    byText("Only zero-proof").click();
    expect(rows().map((row) => row.dataset.slug)).toEqual(["virgin-mojito"]);
    byText("Only zero-proof").click();
    expect(rows()).toHaveLength(3);
  });

  it("counts picks, shows them to the host and keeps them over a reload", async () => {
    await open(MENU);
    expect(document.getElementById("bar")!.hidden).toBe(true);
    byText("I’d like this: Negroni").click();
    byText("One more Negroni").click();
    /* The button pressed is drawn again and keeps the focus. */
    expect(document.activeElement!.getAttribute("aria-label")).toBe(
      "One more Negroni",
    );
    byText("I’d like this: Virgin Mojito").click();
    expect(document.getElementById("show")!.textContent).toBe(
      "Show my 3 drinks",
    );

    await open(MENU);
    byText("Show my 3 drinks").click();
    expect(document.getElementById("menu")!.hidden).toBe(true);
    expect(
      [...document.querySelectorAll("#order-list li")].map(
        (item) => item.textContent,
      ),
    ).toEqual(["2 ×Negroni", "1 ×Virgin Mojito"]);
    /* The phone's Back is back to the menu. */
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    expect(document.getElementById("order")!.hidden).toBe(true);
    expect(document.getElementById("menu")!.hidden).toBe(false);
  });

  it("sends the picks by the phone's own share sheet, or copies them", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share });
    await open(MENU);
    byText("I’d like this: Negroni").click();
    byText("Show my drink").click();
    document.querySelector("input")!.value = "  Sam ";
    byText("Send it to your host").click();
    expect(share).toHaveBeenCalledWith({
      text: "Sam would like:\n1 × Negroni",
    });

    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    sessionStorage.clear();
    await open(MENU);
    byText("I’d like this: Negroni").click();
    byText("Show my drink").click();
    byText("Copy it for your host").click();
    expect(writeText).toHaveBeenCalledWith("I’d like:\n1 × Negroni");
    await vi.waitFor(() =>
      expect(document.getElementById("said")!.textContent).toMatch(/^Copied/),
    );
  });

  it("shows names when there is no signal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await open("d=negroni,french-75");
    expect(rows().map((row) => row.querySelector("h2")!.textContent)).toEqual([
      "Negroni",
      "French 75",
    ]);
  });

  it("says so when the link holds nothing", async () => {
    await open("");
    expect(document.getElementById("lead")!.textContent).toMatch(
      /no drinks on this link/,
    );
    expect(asked).toEqual([]);
  });

  it("shows a link's words as words, and its paths go nowhere", async () => {
    await open(
      "t=%3Cimg+src=x+onerror=alert(1)%3E&d=..%2Frecipes%2Fhead,x:%3Cb%3EHi%3C%2Fb%3E",
    );
    expect(document.querySelector("h1")!.textContent).toBe(
      "<img src=x onerror=alert(1)>",
    );
    expect(document.querySelectorAll("h1 img, #drinks b")).toHaveLength(0);
    expect(asked).toEqual(["/menu/drink/x.json"]);
  });

  /* `menuLink.ts` writes and reads links; the page reads them on its own. */
  it.each([
    menuHash(MENU),
    "d=a,b:Bee%2C+cee,b,../x,-bad&t=100%&a=+x+",
    `d=${Array.from({ length: 40 }, (_, i) => `drink-${i}`).join(",")}`,
    "d=negroni%3AMine&t=" + "long+".repeat(30),
  ])("reads a link as the app does: %s", async (hash) => {
    const { readMenuHash } =
      await import("../websites/recipe-website/common/util/menuLink");
    const menu = readMenuHash(hash);
    await open(hash);
    expect(document.querySelector("h1")!.textContent).toBe(
      menu.title || "Drinks",
    );
    expect(rows().map((row) => row.dataset.slug)).toEqual(
      menu.drinks.map(({ slug }) => slug),
    );
    for (const [i, { name }] of menu.drinks.entries()) {
      if (name && asked[i] !== "/menu/drink/negroni.json") {
        expect(rows()[i].querySelector("h2")!.textContent).toBe(name);
      }
    }
    expect(document.getElementById("also")!.hidden).toBe(!menu.also);
  });
});
