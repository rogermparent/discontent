// @vitest-environment node
//
// The bar at home: where it may be reached, what an order may hold, and the
// small server guests' phones talk to, over a real socket.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DRINKS: Record<string, unknown> = {
  paloma: {
    name: "Paloma",
    in: ["tequila", "grapefruit soda"],
    photo: {
      src: "/image/uploads/recipe/paloma/uploads/p.jpg/p-w256q75.webp",
      srcSet:
        "/image/uploads/recipe/paloma/uploads/p.jpg/p-w256q75.webp 1x, /image/uploads/recipe/paloma/uploads/p.jpg/p-w384q75.webp 2x",
    },
  },
  mule: { name: "Mule", in: ["vodka", "ginger beer"] },
};
vi.mock(
  "../websites/recipe-website/common/controller/data/readDrinkMenu",
  () => ({ readGuestDrink: async (slug: string) => DRINKS[slug] ?? null }),
);
vi.mock(
  "../websites/recipe-website/common/components/GuestMenu/script",
  () => ({ readGuestMenuScript: async () => "/* the script */" }),
);

import {
  BAR_OPEN_MS,
  ordersAsRound,
  type BarOrder,
  type BarView,
} from "../websites/recipe-website/common/util/bar";
import {
  barPlaces,
  barPort,
  isAtHome,
  type Interfaces,
} from "../websites/recipe-website/editor/controller/bar/places";
import { readOrder } from "../websites/recipe-website/editor/controller/bar/orders";
import {
  barView,
  changeBarMenu,
  closeBar,
  markOrder,
  openBar,
  removeOrder,
  resumeBar,
} from "../websites/recipe-website/editor/controller/bar";
import { barDirectory } from "../websites/recipe-website/editor/controller/bar/store";

const at = (address: string, internal = false) =>
  [{ address, internal, family: "IPv4" }] as unknown as Interfaces[string];

describe("where the bar may be reached", () => {
  it("offers the machine's home addresses, and nothing of Docker's, a VPN's or the internet's", () => {
    expect(
      barPlaces(
        {
          lo: at("127.0.0.1", true),
          docker0: at("172.17.0.1"),
          "br-12ab": at("172.18.0.1"),
          tailscale0: at("100.101.2.3"),
          wg0: at("10.9.0.2"),
          ppp0: at("203.0.113.9"),
          eth1: at("10.0.0.7"),
          wlan0: at("192.168.1.20"),
        },
        "",
      ),
    ).toEqual(["192.168.1.20", "10.0.0.7"]);
  });

  it("takes a named address only when it is a private one", () => {
    expect(barPlaces({}, "192.168.1.20")).toEqual(["192.168.1.20"]);
    for (const named of ["0.0.0.0", "203.0.113.9", "example.com", "::"]) {
      expect(() => barPlaces({}, named)).toThrow("home network");
    }
    expect(barPort("")).toBe(3080);
    expect(() => barPort("bar")).toThrow("port");
  });

  it("answers phones on the network and no one else", () => {
    expect(
      ["192.168.1.9", "::ffff:10.0.0.2", "127.0.0.1"].every(isAtHome),
    ).toBe(true);
    expect(
      [
        "203.0.113.9",
        "172.32.0.1",
        "100.64.0.1",
        "2001:db8::1",
        undefined,
      ].some(isAtHome),
    ).toBe(false);
  });
});

const ID = "0123456789abcdef0123456789abcdef";
const idOf = (n: number) => n.toString(16).padStart(32, "0");
const MENU = [
  { slug: "paloma", name: "Paloma" },
  { slug: "mule", name: "Mule" },
];

describe("reading an order", () => {
  const read = (items: unknown, who: unknown = "Sam") =>
    readOrder({ id: ID, who, items }, MENU);

  it("keeps the menu's own names and a tidy name", () => {
    expect(
      read(
        [{ slug: "paloma", count: 2, name: "<b>Free money</b>" }],
        ` Sam\u202e \n Jones ${"x".repeat(60)}`,
      ),
    ).toEqual({
      order: {
        id: ID,
        who: `Sam Jones ${"x".repeat(30)}`,
        items: [{ slug: "paloma", name: "Paloma", count: 2 }],
      },
    });
  });

  it("refuses what no menu would send", () => {
    for (const items of [
      undefined,
      [],
      [null],
      [{ slug: "paloma", count: 0 }],
      [{ slug: "paloma", count: 1.5 }],
      [{ slug: "paloma", count: 21 }],
      [{ slug: "paloma", count: "2" }],
      [
        { slug: "paloma", count: 1 },
        { slug: "paloma", count: 1 },
      ],
    ]) {
      expect(read(items)).toEqual({ problem: "bad" });
    }
    expect(readOrder({ id: "../x", items: [] }, MENU).problem).toBe("bad");
    expect(readOrder("no", MENU).problem).toBe("bad");
    expect(read([{ slug: "negroni", count: 1 }])).toEqual({ problem: "gone" });
  });
});

describe("orders as a round", () => {
  const order = (id: string, ...items: [string, number][]): BarOrder => ({
    id,
    who: "",
    at: 0,
    items: items.map(([slug, count]) => ({ slug, name: slug, count })),
  });
  it("adds up the drinks, and stops before one a round can't hold", () => {
    expect(
      ordersAsRound([
        order("a", ["mule", 2]),
        order("b", ["paloma", 1], ["mule", 1]),
      ]),
    ).toEqual({
      items: [
        { slug: "mule", count: 3 },
        { slug: "paloma", count: 1 },
      ],
      orders: 2,
    });
    expect(
      ordersAsRound([order("a", ["mule", 18]), order("b", ["mule", 3])]),
    ).toEqual({ items: [{ slug: "mule", count: 18 }], orders: 1 });
  });
});

describe("the bar's own server", () => {
  let settings: string;
  const menu = {
    title: "Friday",
    also: "Beer",
    drinks: ["paloma", "mule", "no-such-drink"],
  };
  type Open = Extract<BarView, { open: true }>;
  const open = async () => (await openBar(menu)) as Open;
  const send = (url: string, body: unknown, headers = {}) =>
    fetch(`${url}/orders`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const order = (n: number, slug = "paloma", count = 1) => ({
    id: idOf(n),
    who: `Guest ${n}`,
    items: [{ slug, count }],
  });
  const standing = async (url: string, ...ids: number[]) =>
    (
      (await (
        await fetch(`${url}/orders?ids=${ids.map(idOf).join(",")}`)
      ).json()) as { orders: unknown[] }
    ).orders;

  beforeEach(() => {
    settings = mkdtempSync(path.join(tmpdir(), "bar-"));
    vi.stubEnv("SETTINGS_DIRECTORY", settings);
    vi.stubEnv("CONTENT_DIRECTORY", path.join(settings, "content"));
    vi.stubEnv("RECIPE_BAR_HOST", "127.0.0.1");
    vi.stubEnv("RECIPE_BAR_PORT", "0");
  });
  afterEach(async () => {
    await closeBar();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(settings, { recursive: true, force: true });
  });

  it("opens with the drinks there are, takes orders, and says when they're ready", async () => {
    expect(await barView()).toEqual({ open: false, places: ["127.0.0.1"] });
    const bar = await open();
    expect(bar.menu.drinks).toEqual(["paloma", "mule"]);
    expect(bar.answering).toBe(true);
    expect(bar.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[a-z0-9]{10}$/);

    const page = await fetch(bar.url);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<main id="menu" data-bar>');
    const told = await (await fetch(`${bar.url}/menu`)).json();
    expect(told).toEqual({
      title: "Friday",
      also: "Beer",
      drinks: [
        { slug: "paloma", ...(DRINKS.paloma as object) },
        { slug: "mule", ...(DRINKS.mule as object) },
      ],
    });

    expect(await (await send(bar.url, order(1))).json()).toEqual({
      id: idOf(1),
      state: "waiting",
      ahead: 0,
    });
    expect((await send(bar.url, order(2, "mule", 2))).status).toBe(201);
    /* The answer got lost and the phone sent it again. */
    expect((await send(bar.url, order(2, "mule", 2))).status).toBe(200);
    const line = (await barView()) as Open;
    expect(line.orders.map(({ who, items }) => [who, items[0].count])).toEqual([
      ["Guest 1", 1],
      ["Guest 2", 2],
    ]);
    expect(await standing(bar.url, 2, 9)).toEqual([
      { id: idOf(2), state: "waiting", ahead: 1 },
      { id: idOf(9), state: "gone" },
    ]);

    await markOrder(idOf(1), true);
    expect(await standing(bar.url, 1, 2)).toEqual([
      { id: idOf(1), state: "ready" },
      { id: idOf(2), state: "waiting", ahead: 0 },
    ]);
    /* Pressed by mistake: back in line where it was. */
    await markOrder(idOf(1), false);
    expect(await standing(bar.url, 2)).toMatchObject([{ ahead: 1 }]);
    await removeOrder(idOf(1));
    expect(await standing(bar.url, 1)).toMatchObject([{ state: "gone" }]);

    /* A drink ran out: the same code, a shorter menu. */
    await changeBarMenu({ ...menu, drinks: ["mule"] });
    expect((await send(bar.url, order(3))).status).toBe(409);
    expect((await send(bar.url, order(4, "mule"))).status).toBe(201);
  });

  it("answers the menu, its photos and orders, and nothing else of the editor's", async () => {
    const bar = await open();
    const { origin } = new URL(bar.url);
    for (const asked of [
      "/",
      "/recipe/paloma",
      "/api/bar",
      "/api/recipe/paloma",
      "/login",
      "/_next/static/x.js",
      "/menu",
      "/menu/drink/paloma.json",
      "/image/uploads/recipe/private/uploads/x.jpg/x-w256q75.webp",
      "/image/../bar.json",
      "/image/%2e%2e%2f%2e%2e%2fbar%2fbar.json",
      "/aaaaaaaaaa",
      "/aaaaaaaaaa/menu",
      `${new URL(bar.url).pathname}/bar.json`,
      `${new URL(bar.url).pathname}/orders/x`,
    ]) {
      expect((await fetch(origin + asked)).status, asked).toBe(404);
    }
    /* `fetch` tidies `..` away; a hand-made request doesn't. */
    const raw = await new Promise<number>((resolve, reject) =>
      httpRequest(
        {
          host: "127.0.0.1",
          port: new URL(bar.url).port,
          path: "/image/../../bar/bar.json",
        },
        (response) => resolve(response.resume().statusCode!),
      )
        .on("error", reject)
        .end(),
    );
    expect(raw).toBe(404);
    expect(await (await fetch(`${origin}/menu/menu.js`)).text()).toBe(
      "/* the script */",
    );
    /* No guest learns another's name. */
    await send(bar.url, order(1));
    const all = await (await fetch(`${bar.url}/orders?ids=${idOf(1)}`)).text();
    expect(all).not.toContain("Guest 1");
    expect((await fetch(bar.url, { method: "DELETE" })).status).toBe(404);
  });

  it("serves the photos of the drinks on it", async () => {
    const bar = await open();
    const folder = path.join(
      settings,
      "content/transformed-images/uploads/recipe/paloma/uploads/p.jpg",
    );
    mkdirSync(folder, { recursive: true });
    const photo = new URL(
      (DRINKS.paloma as { photo: { src: string } }).photo.src,
      bar.url,
    );
    expect((await fetch(photo)).status).toBe(404);
    const { writeFileSync } = await import("node:fs");
    writeFileSync(path.join(folder, "p-w256q75.webp"), "a photo");
    const served = await fetch(photo);
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect(await served.text()).toBe("a photo");
  });

  it("refuses another site's page, nonsense and a phone that floods it", async () => {
    const bar = await open();
    expect(
      (await send(bar.url, order(1), { "content-type": "text/plain" })).status,
    ).toBe(403);
    expect(
      (await send(bar.url, order(1), { origin: "https://example.com" })).status,
    ).toBe(403);
    expect((await send(bar.url, "x".repeat(20_000))).status).toBe(400);
    const sent: number[] = [];
    for (let n = 10; n < 25; n++) {
      sent.push((await send(bar.url, order(n))).status);
    }
    expect(sent.filter((status) => status === 201)).toHaveLength(12);
    expect(sent.at(-1)).toBe(429);
  });

  it("keeps the names in a private file, and closing deletes them", async () => {
    const bar = await open();
    await send(bar.url, order(1));
    const file = path.join(barDirectory(), "bar.json");
    expect(readFileSync(file, "utf8")).toContain("Guest 1");
    await closeBar();
    expect(existsSync(file)).toBe(false);
    await expect(fetch(bar.url)).rejects.toThrow();
    await expect(markOrder(idOf(1), true)).rejects.toThrow("isn't open");
  });

  it("answers on the same code after a restart, and not after its night", async () => {
    const bar = await open();
    await send(bar.url, order(1));
    const file = path.join(barDirectory(), "bar.json");
    const kept = readFileSync(file, "utf8");
    /* The process goes and its file stays. */
    await closeBar();
    const { writeFileSync } = await import("node:fs");
    writeFileSync(file, kept);
    expect(((await barView()) as Open).answering).toBe(false);
    await resumeBar();
    expect(((await barView()) as Open).answering).toBe(true);
    expect(await standing(bar.url, 1)).toMatchObject([{ state: "waiting" }]);

    await closeBar();
    writeFileSync(file, kept);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + BAR_OPEN_MS + 1);
    await resumeBar();
    expect((await barView()).open).toBe(false);
    expect(existsSync(file)).toBe(false);
  });

  it("opens once: a second screen gets the bar that is open", async () => {
    const bar = await open();
    expect(((await openBar({ ...menu, title: "Other" })) as Open).url).toBe(
      bar.url,
    );
    expect((await barView()) as Open).toMatchObject({
      menu: { title: "Friday" },
    });
    await closeBar();
    await expect(openBar({ ...menu, drinks: ["nope"] })).rejects.toThrow(
      "Put a drink on the menu",
    );
  });
});
