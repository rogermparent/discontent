import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guestMenuPage } from "../websites/recipe-website/common/components/GuestMenu/page";

/*
 * The guests' menu at the bar, run as a phone runs it: the page and its
 * script, over a made-up bar. `bar.test.ts` has the real one.
 */
const SCRIPT = readFileSync(
  path.resolve(
    __dirname,
    "../websites/recipe-website/common/components/GuestMenu/menu.js",
  ),
  "utf8",
);
const BAR = "/abcdefghjk";

interface Sent {
  id: string;
  who: string;
  items: { slug: string; count: number }[];
}
let drinks: { slug: string; name: string; in: string[]; zeroProof?: true }[];
let line: Map<string, { state: string; ahead?: number }>;
let sent: Sent[];
/** What the bar does with the next requests. */
let bar: "open" | "closed" | "out of reach" | "answer lost";
let stops: (() => void)[] = [];

const byId = (id: string) => document.getElementById(id)!;
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) =>
      !each.closest("[hidden]") &&
      (each.getAttribute("aria-label") ?? each.textContent) === name,
  )!;
const mine = () =>
  [...document.querySelectorAll("#mine li")].map((row) => row.textContent);

async function open() {
  history.replaceState(null, "", BAR);
  const page = new DOMParser().parseFromString(
    guestMenuPage(undefined, { bar: true }),
    "text/html",
  );
  document.body.innerHTML = page.body.innerHTML;
  new Function(SCRIPT)();
  await vi.waitFor(() =>
    expect(byId("lead").textContent).not.toBe("One moment…"),
  );
}

async function orderPaloma() {
  button("I’d like this: Paloma").click();
  button("Order my drink").click();
  button("Send it to the bar").click();
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  drinks = [
    { slug: "paloma", name: "Paloma", in: ["tequila"] },
    { slug: "mule", name: "Mule", in: ["vodka"] },
  ];
  line = new Map();
  sent = [];
  bar = "open";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options: RequestInit = {}) => {
      if (bar === "out of reach") throw new TypeError("Failed to fetch");
      if (bar === "closed") return new Response("", { status: 404 });
      if (url === `${BAR}/menu`) {
        return Response.json({ title: "Friday", also: "", drinks });
      }
      if (options.method === "POST") {
        const order = JSON.parse(options.body as string) as Sent;
        if (order.items.some((i) => !drinks.some((d) => d.slug === i.slug))) {
          return Response.json({ error: "Run out." }, { status: 409 });
        }
        if (!line.has(order.id)) {
          line.set(order.id, { state: "waiting", ahead: line.size });
          sent.push(order);
        }
        if (bar === "answer lost") {
          bar = "open";
          throw new TypeError("Failed to fetch");
        }
        return Response.json({}, { status: 201 });
      }
      const ids = url.split("ids=")[1].split(",");
      return Response.json({
        orders: ids.map((id) => ({
          id,
          ...(line.get(id) ?? { state: "gone" }),
        })),
      });
    }),
  );
  window.scrollTo = vi.fn() as never;
  Object.defineProperty(navigator, "vibrate", {
    value: vi.fn(),
    configurable: true,
  });
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject) => {
        stops.push(() => target.removeEventListener(type, listener));
        add(type, listener);
      },
    );
  }
});

afterEach(() => {
  bar = "closed";
  for (const stop of stops) stop();
  stops = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The page shown again: it asks at once, not in four seconds. */
const lookAgain = () => document.dispatchEvent(new Event("visibilitychange"));

describe("ordering at the bar", () => {
  it("sends the picks with a name, shows the place in line, then that it's ready", async () => {
    line.set("someone-else", { state: "waiting", ahead: 0 });
    await open();
    expect(byId("title").textContent).toBe("Friday");
    expect(byId("lead").textContent).toBe(
      "Pick what you’d like and send it to the bar.",
    );
    button("I’d like this: Paloma").click();
    button("One more Paloma").click();
    button("I’d like this: Mule").click();
    button("Order my 3 drinks").click();
    (byId("who") as HTMLInputElement).value = " Ana ";
    button("Send it to the bar").click();
    await vi.waitFor(() =>
      expect(mine()).toEqual(["1 order ahead of you2 × Paloma, 1 × Mule"]),
    );
    expect(sent).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f]{32}$/),
        who: "Ana",
        items: [
          { slug: "paloma", count: 2 },
          { slug: "mule", count: 1 },
        ],
      },
    ]);
    /* Back on the menu, with nothing picked. */
    await vi.waitFor(() => expect(byId("order").hidden).toBe(true));
    expect(byId("bar").hidden).toBe(true);

    line.set(sent[0].id, { state: "ready" });
    lookAgain();
    await vi.waitFor(() =>
      expect(mine()).toEqual(["Ready! Come and get it2 × Paloma, 1 × MuleOK"]),
    );
    expect(document.title).toBe("Ready! Friday");
    expect(navigator.vibrate).toHaveBeenCalled();
    button("OK, clear 2 × Paloma, 1 × Mule").click();
    expect(mine()).toEqual([]);
    expect(document.title).toBe("Friday");
  });

  it("keeps the order and the name when the code is scanned again", async () => {
    await open();
    (byId("who") as HTMLInputElement).value = "Ana";
    await orderPaloma();
    await vi.waitFor(() => expect(mine()).toEqual(["You’re next1 × Paloma"]));
    sessionStorage.clear();
    await open();
    await vi.waitFor(() => expect(mine()).toEqual(["You’re next1 × Paloma"]));
    expect((byId("who") as HTMLInputElement).value).toBe("Ana");
  });

  it("a lost answer, tried again, is one order", async () => {
    await open();
    bar = "answer lost";
    await orderPaloma();
    await vi.waitFor(() =>
      expect(byId("said").textContent).toContain("didn’t reach the bar"),
    );
    button("Send it to the bar").click();
    await vi.waitFor(() => expect(mine()).toEqual(["You’re next1 × Paloma"]));
    expect(sent).toHaveLength(1);
  });

  it("an order that never arrived isn't said to be taken off", async () => {
    await open();
    bar = "out of reach";
    await orderPaloma();
    await vi.waitFor(() =>
      expect(byId("said").textContent).toContain("Try again"),
    );
    bar = "open";
    lookAgain();
    await new Promise((done) => setTimeout(done, 20));
    expect(mine()).toEqual([]);
  });

  it("says what the host took off, and what ran out", async () => {
    await open();
    await orderPaloma();
    await vi.waitFor(() => expect(mine()).toHaveLength(1));
    line.delete(sent[0].id);
    lookAgain();
    await vi.waitFor(() =>
      expect(mine()).toEqual(["Taken off the list. Ask your host1 × PalomaOK"]),
    );

    await vi.waitFor(() => expect(byId("order").hidden).toBe(true));
    button("I’d like this: Paloma").click();
    button("Order my drink").click();
    drinks = drinks.slice(1);
    button("Send it to the bar").click();
    await vi.waitFor(() =>
      expect(byId("news").textContent).toBe(
        "Sorry, that’s just run out. Here’s what’s left.",
      ),
    );
    expect(
      [...document.querySelectorAll("#drinks h2")].map((h) => h.textContent),
    ).toEqual(["Mule"]);
    expect(sent).toHaveLength(1);
  });

  it("says so when the bar has closed or can't be reached", async () => {
    bar = "out of reach";
    await open();
    expect(byId("lead").textContent).toContain("Join the house Wi-Fi");
    bar = "closed";
    await open();
    expect(byId("lead").textContent).toContain("The bar has closed");
    expect(document.querySelectorAll("#drinks li")).toHaveLength(0);
  });
});
