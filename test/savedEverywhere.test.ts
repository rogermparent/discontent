// @vitest-environment node
//
// Saved recipes on every device (`docs/saved-everywhere.md`): the devices, the
// editor's file and the route, with nothing between two devices but the editor.
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "./stub_auth.js";
import type { BookmarkSnapshot } from "recipe-website-common/util/bookmarkRefresh";
import { sessionKeyOf } from "../websites/recipe-website/editor/src/pwa/sessionKey";
import {
  OWNER_KEY,
  putAwaySaved,
  syncKey,
} from "../websites/recipe-website/editor/src/saved/savedKeys";
import {
  newSaved,
  readSaved,
  recordSaved,
  writeSaved,
} from "../websites/recipe-website/editor/src/saved/savedStore";
import {
  SavedSync,
  type SavedAnswer,
  type SavedVisit,
} from "../websites/recipe-website/editor/src/saved/savedSync";

const { POST } =
  await import("../websites/recipe-website/editor/src/app/api/saved/route");

const LIST = "recipe_bookmarks";
const ROGER = "cook@example.com";
const ANA = "ana@example.com";
const ownerOf = (who: string) => sessionKeyOf(`id-${who}`);

const recipe = (
  slug: string,
  more: Partial<BookmarkSnapshot> = {},
): BookmarkSnapshot => ({
  slug,
  date: slug.length * 1000,
  name: slug.replace(/-/g, " "),
  ...more,
});

let settings: string;
beforeEach(() => {
  settings = mkdtempSync(path.join(tmpdir(), "saved-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settings);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(settings, { recursive: true, force: true });
});

const signedInAs = (who: string) =>
  auth.mockResolvedValue({
    user: { id: `id-${who}`, email: who },
    session: { id: "s", expiresAt: new Date(Date.now() + 3600_000) },
  });

const post = (body: unknown, site = "same-origin") =>
  POST(
    new Request("http://editor/api/saved", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": site },
      body: JSON.stringify(body),
    }),
  );

class Memory {
  map = new Map<string, string>();
  getItem = (key: string) => this.map.get(key) ?? null;
  setItem = (key: string, value: string) => void this.map.set(key, value);
  removeItem = (key: string) => void this.map.delete(key);
}

/** One phone or computer. */
class Device {
  storage = new Memory();
  away = false;
  /** The editor hears it, and its answer never comes. */
  deaf = false;
  sent: SavedVisit[] = [];
  shown = 0;
  /** Done while the editor answers. */
  meanwhile?: () => void;
  constructor(
    public who = ROGER,
    private clock = () => Date.now(),
  ) {}

  sync() {
    return new SavedSync({
      owner: ownerOf(this.who),
      storage: this.storage,
      announce: () => void this.shown++,
      now: this.clock,
      send: async (visit) => {
        if (this.away) return undefined;
        this.sent.push(visit);
        signedInAs(this.who);
        const response = await post(visit);
        expect(response.status).toBe(200);
        this.meanwhile?.();
        this.meanwhile = undefined;
        return this.deaf ? undefined : ((await response.json()) as SavedAnswer);
      },
    });
  }
  list(): BookmarkSnapshot[] {
    return JSON.parse(this.storage.getItem(LIST) ?? "[]") as BookmarkSnapshot[];
  }
  slugs() {
    return this.list().map(({ slug }) => slug);
  }
  set(list: BookmarkSnapshot[]) {
    this.storage.setItem(LIST, JSON.stringify(list));
  }
  save(one: BookmarkSnapshot) {
    this.set([...this.list(), one]);
    this.sync().note();
  }
  unsave(slug: string) {
    this.set(this.list().filter((one) => one.slug !== slug));
    this.sync().note();
  }
  async open(who = this.who) {
    this.who = who;
    const sync = this.sync();
    sync.adopt();
    return sync.visit();
  }
}

describe("two devices", () => {
  it("join what each had saved the first time they meet", async () => {
    const phone = new Device();
    const laptop = new Device();
    phone.set([recipe("naan"), recipe("soup", { savedAt: 5 })]);
    laptop.set([recipe("stew", { savedAt: 3 }), recipe("naan")]);

    await phone.open();
    await laptop.open();
    /* Its own order, then what is new to it. */
    expect(laptop.slugs()).toEqual(["stew", "naan", "soup"]);
    await phone.open();
    expect(phone.slugs()).toEqual(["naan", "soup", "stew"]);
    expect(phone.list()[2]).toEqual(recipe("stew", { savedAt: 3 }));
  });

  it("take a recipe out everywhere, and it stays out until saved again", async () => {
    const phone = new Device();
    const laptop = new Device();
    phone.set([recipe("naan"), recipe("soup")]);
    await phone.open();
    await laptop.open();
    laptop.unsave("naan");
    await laptop.open();
    /* The phone learnt something of it meanwhile, not knowing. */
    phone.set([recipe("naan", { dateShared: false }), recipe("soup")]);
    await phone.open();
    expect(phone.slugs()).toEqual(["soup"]);
    await laptop.open();
    expect(laptop.slugs()).toEqual(["soup"]);

    phone.save(recipe("naan"));
    await phone.open();
    await laptop.open();
    expect(laptop.slugs()).toEqual(["soup", "naan"]);
  });

  it("keep both of two changes made out of each other's reach", async () => {
    const phone = new Device();
    const laptop = new Device();
    phone.set([recipe("naan"), recipe("soup")]);
    await phone.open();
    await laptop.open();
    phone.away = true;
    phone.save(recipe("stew"));
    phone.unsave("soup");
    await phone.open();
    laptop.save(recipe("dal"));
    await laptop.open();
    phone.away = false;
    await phone.open();
    await laptop.open();
    expect(phone.slugs().sort()).toEqual(["dal", "naan", "stew"]);
    expect(laptop.slugs().sort()).toEqual(["dal", "naan", "stew"]);
  });

  it("follow a rename", async () => {
    const phone = new Device();
    const laptop = new Device();
    phone.set([recipe("naan")]);
    await phone.open();
    await laptop.open();
    laptop.set([recipe("garlic-naan", { date: 4000 })]);
    await laptop.open();
    await phone.open();
    expect(phone.list()).toEqual([recipe("garlic-naan", { date: 4000 })]);
  });

  it("don't mind a clock that is days out", async () => {
    const day = 86_400_000;
    const fast = new Device(ROGER, () => Date.now() + 40 * day);
    const slow = new Device(ROGER, () => Date.now() - 40 * day);
    fast.set([recipe("naan"), recipe("soup")]);
    await fast.open();
    await slow.open();
    slow.unsave("naan");
    slow.save(recipe("stew"));
    await slow.open();
    await fast.open();
    expect(fast.slugs()).toEqual(["soup", "stew"]);
  });

  it("send a change again when its answer was lost, and it is there once", async () => {
    const phone = new Device();
    const laptop = new Device();
    await phone.open();
    phone.save(recipe("naan"));
    phone.deaf = true;
    expect(await phone.open()).toBe(false);
    await laptop.open();
    laptop.unsave("naan");
    await laptop.open();
    phone.deaf = false;
    await phone.open();
    expect(phone.slugs()).toEqual([]);
    await laptop.open();
    expect(laptop.slugs()).toEqual([]);
  });

  it("keep what is saved while the editor answers", async () => {
    const phone = new Device();
    const laptop = new Device();
    laptop.set([recipe("soup")]);
    await laptop.open();
    phone.set([recipe("naan")]);
    phone.meanwhile = () => phone.set([...phone.list(), recipe("stew")]);
    await phone.open();
    expect(phone.slugs()).toEqual(["naan", "stew", "soup"]);
    await phone.open();
    await laptop.open();
    expect(laptop.slugs().sort()).toEqual(["naan", "soup", "stew"]);
  });

  it("send the list only when it says something new, and settle", async () => {
    const phone = new Device();
    phone.set([recipe("naan")]);
    await phone.open();
    await phone.open();
    await phone.open();
    expect(phone.sent.map(({ content }) => !!content)).toEqual([
      true,
      false,
      false,
    ]);
    expect(phone.shown).toBe(0);
  });
});

describe("a device", () => {
  it("never takes a lost or spoiled list for recipes taken out", async () => {
    const phone = new Device();
    phone.set([recipe("naan"), recipe("soup")]);
    await phone.open();
    for (const spoiled of [undefined, "", "{", '{"a":1}']) {
      if (spoiled === undefined) phone.storage.removeItem(LIST);
      else phone.storage.setItem(LIST, spoiled);
      await phone.open();
      expect(phone.slugs().sort()).toEqual(["naan", "soup"]);
    }
  });

  it("brings its copy back to an editor that lost its own", async () => {
    const phone = new Device();
    phone.set([recipe("naan")]);
    await phone.open();
    rmSync(path.join(settings, "saved"), { recursive: true });
    await phone.open();
    await phone.open();
    const laptop = new Device();
    await laptop.open();
    expect(laptop.slugs()).toEqual(["naan"]);
  });

  it("keeps each person's to their own sign-in", async () => {
    const tablet = new Device();
    tablet.set([recipe("naan")]);
    await tablet.open(ROGER);
    tablet.away = true;
    tablet.save(recipe("soup"));

    /* No sign-out between: the page is another person's now. */
    tablet.away = false;
    await tablet.open(ANA);
    expect(tablet.slugs()).toEqual([]);
    tablet.save(recipe("stew"));
    await tablet.open(ANA);

    await tablet.open(ROGER);
    expect(tablet.slugs().sort()).toEqual(["naan", "soup"]);
    const phone = new Device(ANA);
    await phone.open();
    expect(phone.slugs()).toEqual(["stew"]);
  });

  it("puts the list away at sign-out, and has it back at sign-in", async () => {
    vi.stubGlobal("window", new EventTarget());
    const phone = new Device();
    const storage = phone.storage as unknown as Storage;
    phone.set([recipe("naan")]);
    await phone.open();
    putAwaySaved(storage);
    expect([...phone.storage.map.keys()]).toEqual([]);

    /* Saved signed out: it joins at the sign-in. */
    phone.set([recipe("soup")]);
    await phone.open();
    expect(phone.slugs()).toEqual(["soup", "naan"]);

    /* What the editor never heard waits for the next sign-in. */
    phone.away = true;
    phone.save(recipe("stew"));
    putAwaySaved(storage);
    expect(phone.storage.getItem(LIST)).toBeNull();
    expect(phone.storage.getItem(OWNER_KEY)).toBeNull();
    expect(phone.storage.getItem(syncKey(ownerOf(ROGER)))).not.toBeNull();
    phone.away = false;
    await phone.open();
    expect(phone.slugs().sort()).toEqual(["naan", "soup", "stew"]);
  });

  it("leaves a signed-out device alone when the answer comes late", async () => {
    vi.stubGlobal("window", new EventTarget());
    const phone = new Device();
    phone.set([recipe("naan")]);
    phone.meanwhile = () => putAwaySaved(phone.storage as unknown as Storage);
    expect(await phone.open()).toBe(false);
    expect(phone.storage.getItem(LIST)).toBeNull();
  });
});

describe("POST /api/saved", () => {
  const content = (slug = "naan") => {
    const store = newSaved();
    recordSaved(store, [recipe(slug)]);
    return writeSaved(store);
  };

  it("answers the person signed in, from the editor's own pages", async () => {
    signedInAs(ROGER);
    const mine = { owner: ownerOf(ROGER), content: content() };
    expect((await post(mine, "cross-site")).status).toBe(401);
    expect((await post({ ...mine, owner: ownerOf(ANA) })).status).toBe(409);
    auth.mockResolvedValue(null);
    expect((await post(mine)).status).toBe(401);
    expect(readdirSync(settings)).toEqual([]);

    signedInAs(ROGER);
    expect((await post(mine)).status).toBe(200);
    const file = path.join(settings, "saved", `${ownerOf(ROGER)}.json`);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, "utf8")).not.toContain(ROGER);
  });

  it("refuses what is no list of saved recipes", async () => {
    signedInAs(ROGER);
    const other = newSaved();
    other.setCell("secrets", "a", "b", "c");
    const odd = newSaved();
    odd
      .setCell("saved", "naan", "saved", true)
      .setCell("saved", "naan", "x", 1);
    for (const bad of [
      "",
      "{",
      "[]",
      "[1,2]",
      writeSaved(other),
      writeSaved(odd),
    ]) {
      const response = await post({ owner: ownerOf(ROGER), content: bad });
      expect(response.status, bad).toBe(400);
    }
    expect(readdirSync(settings)).toEqual([]);
  });

  it("reads back what it wrote, deletions included", () => {
    const store = newSaved();
    recordSaved(store, [recipe("naan"), recipe("soup")]);
    recordSaved(store, [recipe("soup", { name: "\uFFFCsoup" })]);
    const back = readSaved(writeSaved(store));
    expect(back && writeSaved(back)).toBe(writeSaved(store));
  });
});
