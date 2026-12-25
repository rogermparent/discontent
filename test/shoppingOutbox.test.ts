// @vitest-environment node
//
// 64d: the shopping list's outbox as pure functions (D2–D4) — and the
// service worker's plain-JavaScript copy of its replay (`sw-shopping.js`)
// held to the same answers.
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  applyChange,
  hasSendable,
  overlayShelf,
  settleShelf,
  shelfBody,
  shelfRequests,
  CHANGE_MAX_AGE_MS,
  expireStale,
  outcomeOf,
  sendableNow,
  splitAdds,
  markSent,
  mergeNotes,
  noteText,
  outboxCount,
  outboxKey,
  overlay,
  patchBody,
  pendingTicks,
  refuse,
  release,
  requestsFor,
  settle,
  type OutboxChange,
  type OutboxEntry,
  type OutboxRequest,
} from "recipe-website-common/util/shoppingOutbox";
import { shoppingApiUrl } from "recipe-website-common/util/shoppingOutboxSync";

const LABELS: Record<string, string> = {
  eggs: "10 eggs",
  milk: "1 gallon milk",
  flour: "2 cups flour",
};
const label = (id: string) => LABELS[id] ?? id;

function make(
  changes: [OutboxChange, string?][],
  start: Map<string, OutboxEntry> = new Map(),
  now = 1000,
): Map<string, OutboxEntry> {
  return changes.reduce(
    (entries, [change, list], i) =>
      applyChange(entries, list ?? "main", change, label, now + i),
    start,
  );
}

const ITEMS = [
  { id: "eggs", text: "10 eggs" },
  { id: "milk", text: "1 gallon milk", checked: true as const },
  { id: "flour", text: "2 cups flour" },
];

describe("applyChange: one entry per item, what it should end as", () => {
  it("a tick then an untick is one untick; each change bumps the rev", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"] }],
      [{ kind: "uncheck", ids: ["eggs"] }],
    ]);
    expect(entries.size).toBe(1);
    const entry = entries.get(outboxKey("main", "eggs"))!;
    expect(entry).toMatchObject({
      list: "main",
      id: "eggs",
      label: "10 eggs",
      checked: false,
      rev: 2,
    });
  });

  it("a removal wins over the item's other changes", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"] }],
      [{ kind: "need", ids: ["eggs"] }],
      [{ kind: "remove", ids: ["eggs"] }],
      [{ kind: "check", ids: ["eggs"] }],
    ]);
    const entry = entries.get(outboxKey("main", "eggs"))!;
    expect(entry.remove).toBe(true);
    expect(entry.checked).toBeUndefined();
    expect(entry.need).toBeUndefined();
  });

  it("an add never sent, removed again, is nothing; one sent keeps both", () => {
    const added = make([[{ kind: "add", id: "01new", text: "paper towels" }]]);
    expect(make([[{ kind: "remove", ids: ["01new"] }]], added).size).toBe(0);
    const sent = new Map(
      [...added].map(([key, entry]) => [
        key,
        { ...entry, sent: true as const },
      ]),
    );
    const both = make([[{ kind: "remove", ids: ["01new"] }]], sent);
    expect(both.get(outboxKey("main", "01new"))).toMatchObject({
      add: "paper towels",
      remove: true,
    });
  });

  it("a tick keeps its time until it changes (39-D3), held or not", () => {
    const first = make([[{ kind: "check", ids: ["eggs"], held: true }]]);
    const again = applyChange(
      first,
      "main",
      { kind: "check", ids: ["eggs"], held: true },
      label,
      9000,
    );
    expect(again.get(outboxKey("main", "eggs"))!.tickAt).toBe(1000);
    const flipped = applyChange(
      again,
      "main",
      { kind: "uncheck", ids: ["eggs"], held: true },
      label,
      9500,
    );
    expect(flipped.get(outboxKey("main", "eggs"))!.tickAt).toBe(9500);
    const unheld = make([[{ kind: "check", ids: ["eggs"] }]]);
    expect(unheld.get(outboxKey("main", "eggs"))!.tickAt).toBe(1000);
    const needed = make([[{ kind: "need", ids: ["eggs"] }]]);
    expect(needed.get(outboxKey("main", "eggs"))!.needAt).toBe(1000);
  });

  it("ticks a page before 64d held keep their own times (never later than now)", () => {
    const migrated = applyChange(
      new Map(),
      "main",
      {
        kind: "check",
        ids: ["eggs", "milk", "flour"],
        held: true,
        times: { eggs: 400, milk: 99_999 },
      },
      label,
      5000,
    );
    expect(
      ["eggs", "milk", "flour"].map(
        (id) => migrated.get(outboxKey("main", id))!.tickAt,
      ),
    ).toEqual([400, 5000, 5000]);
  });

  it("keys entries by list: the same id on two lists is two entries", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"] }, "main"],
      [{ kind: "check", ids: ["eggs"] }, "01list"],
    ]);
    expect(entries.size).toBe(2);
    expect(outboxCount(entries, "main")).toBe(1);
  });
});

describe("overlay: the server's items with this device's changes", () => {
  it("applies ticks and needs, hides removals and appends unconfirmed adds", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"] }],
      [{ kind: "uncheck", ids: ["milk"] }],
      [{ kind: "need", ids: ["flour"] }],
      [{ kind: "add", id: "01new", text: "paper towels" }],
      [{ kind: "check", ids: ["01new"] }],
    ]);
    expect(overlay(ITEMS, entries, "main")).toEqual([
      { id: "eggs", text: "10 eggs", checked: true },
      { id: "milk", text: "1 gallon milk" },
      { id: "flour", text: "2 cups flour", need: true },
      { id: "01new", text: "paper towels", manual: true, checked: true },
    ]);
    const removed = make([[{ kind: "remove", ids: ["milk"] }]], entries);
    expect(overlay(ITEMS, removed, "main").map((item) => item.id)).toEqual([
      "eggs",
      "flour",
      "01new",
    ]);
  });

  it("never shows an add twice once the server has it, nor another list's", () => {
    const entries = make([
      [{ kind: "add", id: "01new", text: "paper towels" }],
      [{ kind: "check", ids: ["eggs"] }, "01list"],
    ]);
    const server = [...ITEMS, { id: "01new", text: "paper towels" }];
    expect(overlay(server, entries, "main")).toEqual(server);
  });

  it("pendingTicks names the ticks not yet saved, held or not", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"], held: true }],
      [{ kind: "uncheck", ids: ["milk"] }],
      [{ kind: "need", ids: ["flour"] }],
    ]);
    expect([...pendingTicks(entries, "main")]).toEqual([
      ["eggs", true],
      ["milk", false],
    ]);
  });
});

describe("requestsFor: adds first, then one PATCH per list", () => {
  const entries = make([
    [{ kind: "add", id: "01new", text: "paper towels" }],
    [{ kind: "check", ids: ["eggs"] }],
    [{ kind: "check", ids: ["milk"], held: true }],
    [{ kind: "need", ids: ["milk"] }],
    [{ kind: "remove", ids: ["flour"] }],
    [{ kind: "uncheck", ids: ["eggs"] }, "01list"],
  ]);

  it("leaves held ticks out unless asked", () => {
    const [main, other] = requestsFor(entries);
    expect(main.list).toBe("main");
    expect(main.adds).toEqual([{ id: "01new", text: "paper towels" }]);
    expect(patchBody(main)).toEqual({
      check: ["eggs"],
      need: ["milk"],
      remove: ["flour"],
    });
    expect(main.sent.get(outboxKey("main", "milk"))).toEqual({
      rev: 2,
      tick: false,
      need: true,
    });
    expect(other.list).toBe("01list");
    expect(patchBody(other)).toEqual({ uncheck: ["eggs"] });
    const [withHeld] = requestsFor(entries, { withHeld: true, list: "main" });
    expect(patchBody(withHeld)).toEqual({
      check: ["eggs", "milk"],
      need: ["milk"],
      remove: ["flour"],
    });
  });

  it("sends nothing for a list with only held ticks", () => {
    const held = make([[{ kind: "check", ids: ["eggs"], held: true }]]);
    expect(requestsFor(held)).toEqual([]);
  });

  it("an add alone has no PATCH", () => {
    const [request] = requestsFor(
      make([[{ kind: "add", id: "01new", text: "eggs" }]]),
    );
    expect(patchBody(request)).toBeNull();
  });

  it("splits a long send into requests of 200 at most (the POST's limit)", () => {
    const many = make(
      Array.from({ length: 450 }, (_, i): [OutboxChange] => [
        { kind: "add", id: `01line${i}`, text: `line ${i}` },
      ]),
    );
    expect(requestsFor(many).map((request) => request.adds.length)).toEqual([
      200, 200, 50,
    ]);
    expect(plain(loadWorkerCopy().requestsFor(many, false))).toEqual(
      plain(requestsFor(many)),
    );
  });

  it("names the API per list", () => {
    expect(shoppingApiUrl("main")).toBe("/api/shopping");
    expect(shoppingApiUrl("01 list")).toBe("/api/shopping?list=01%20list");
  });
});

describe("settle: what the answer confirmed leaves; what it couldn't apply is a note (D3)", () => {
  it("drops what was sent, keeps a held tick that did not go", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"] }],
      [{ kind: "check", ids: ["milk"], held: true }],
      [{ kind: "need", ids: ["milk"] }],
    ]);
    const [request] = requestsFor(entries);
    const { entries: after, notes } = settle(entries, request, {}, 5000);
    expect(notes).toEqual([]);
    expect([...after.values()]).toMatchObject([
      { id: "milk", checked: true, held: true },
    ]);
    expect(after.get(outboxKey("main", "milk"))!.need).toBeUndefined();
  });

  it("keeps a change made while the request was on its way", () => {
    const entries = make([[{ kind: "check", ids: ["eggs"] }]]);
    const [request] = requestsFor(entries);
    const later = make([[{ kind: "uncheck", ids: ["eggs"] }]], entries);
    const { entries: after } = settle(later, request, {}, 5000);
    expect(after.get(outboxKey("main", "eggs"))).toMatchObject({
      checked: false,
    });
  });

  it("an add confirmed under a later tick keeps the tick, not the add", () => {
    const entries = make([[{ kind: "add", id: "01new", text: "eggs" }]]);
    const [request] = requestsFor(entries);
    const sent = markSent(entries, request);
    const later = make([[{ kind: "check", ids: ["01new"] }]], sent);
    const { entries: after } = settle(later, request, {}, 5000);
    const entry = after.get(outboxKey("main", "01new"))!;
    expect(entry.add).toBeUndefined();
    expect(entry.checked).toBe(true);
  });

  it("a change for an item removed elsewhere is dropped and named", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"] }],
      [{ kind: "need", ids: ["milk"] }],
      [{ kind: "remove", ids: ["flour"] }],
      [{ kind: "add", id: "01new", text: "paper towels" }],
    ]);
    const [request] = requestsFor(entries);
    const { entries: after, notes } = settle(
      entries,
      request,
      { unknown: ["EGGS", "flour"], gone: ["01new"] },
      5000,
    );
    expect(after.size).toBe(0);
    /* The flour's removal found it gone: as asked, no note. */
    expect(notes.map(noteText)).toEqual([
      "tick “10 eggs” (removed on another device)",
      "add “paper towels” (removed on another device)",
    ]);
  });

  it("refuse drops a whole batch and names each", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"] }],
      [{ kind: "check", ids: ["milk"] }, "01list"],
    ]);
    const request = requestsFor(entries).find((r) => r.list === "01list")!;
    const { entries: after, notes } = refuse(
      entries,
      request,
      "No list 01list",
      5000,
    );
    expect([...after.keys()]).toEqual([outboxKey("main", "eggs")]);
    expect(noteText(notes[0])).toBe("tick “1 gallon milk” (No list 01list)");
  });
});

describe("held ticks (38d, D4) and a week's limit (39-D3)", () => {
  it("release makes them sendable, keeping their times; expireStale drops ticks and needs over a week", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"], held: true }],
      [{ kind: "need", ids: ["eggs"] }],
      [{ kind: "check", ids: ["milk"], held: true }],
      [{ kind: "add", id: "01new", text: "paper towels" }],
    ]);
    const released = release(entries, "main");
    expect(patchBody(requestsFor(released)[0])).toEqual({
      check: ["eggs", "milk"],
      need: ["eggs"],
    });
    expect(released.get(outboxKey("main", "eggs"))!.tickAt).toBe(1000);
    /* A fresh need on the milk (at 5000), an untick on the flour. */
    const fresher = make(
      [
        [{ kind: "need", ids: ["milk"] }],
        [{ kind: "uncheck", ids: ["flour"] }],
      ],
      released,
      5000,
    );
    const later = 1002 + CHANGE_MAX_AGE_MS + 1;
    const { entries: kept, expired } = expireStale(fresher, later);
    expect(expired).toEqual([
      { list: "main", id: "eggs", what: "tick" },
      { list: "main", id: "eggs", what: "need" },
      { list: "main", id: "milk", what: "tick" },
    ]);
    /* The milk's need and the flour's untick are new; an add never ages. */
    expect([...kept.values()]).toMatchObject([
      { id: "milk", need: true },
      { id: "01new", add: "paper towels" },
      { id: "flour", checked: false },
    ]);
  });

  it("Done shopping on one list sends that list's held ticks alone", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"], held: true }],
      [{ kind: "check", ids: ["milk"], held: true }, "01list"],
    ]);
    expect(
      requestsFor(entries, { withHeld: "main" }).map((r) => [
        r.list,
        patchBody(r),
      ]),
    ).toEqual([["main", { check: ["eggs"] }]]);
    expect(requestsFor(entries, { withHeld: true })).toHaveLength(2);
  });
});

describe("a week-old part beside a fresh one", () => {
  it("sendableNow holds back only the stale part; settle keeps it for the page to name", () => {
    /* The eggs: a need at 1000 (stale by `later`), then a tick at 1001. */
    const entries = make([
      [{ kind: "need", ids: ["eggs"] }],
      [{ kind: "add", id: "01new", text: "paper towels" }],
    ]);
    const later = 1000 + CHANGE_MAX_AGE_MS + 500;
    const ticked = make([[{ kind: "check", ids: ["eggs"] }]], entries, later);
    const sendable = sendableNow(ticked, later + 1);
    /* The paper towels' add (1001) is no tick or need: it never ages. */
    const [request] = requestsFor(sendable);
    expect(request.adds).toEqual([{ id: "01new", text: "paper towels" }]);
    expect(patchBody(request)).toEqual({ check: ["eggs"] });
    const { entries: after } = settle(ticked, request, {}, later + 2);
    /* The stale need was never sent: it stays, for expireStale to name. */
    expect([...after.values()]).toMatchObject([{ id: "eggs", need: true }]);
    expect(expireStale(after, later + 3).expired).toEqual([
      { list: "main", id: "eggs", what: "need" },
    ]);
  });

  it("expireStale with a list leaves another list's for its own page", () => {
    const entries = make([
      [{ kind: "check", ids: ["eggs"] }],
      [{ kind: "check", ids: ["milk"] }, "01list"],
    ]);
    const later = 1001 + CHANGE_MAX_AGE_MS + 1;
    const { entries: kept, expired } = expireStale(
      entries,
      later,
      undefined,
      "main",
    );
    expect(expired).toEqual([{ list: "main", id: "eggs", what: "tick" }]);
    expect([...kept.values()]).toMatchObject([{ list: "01list", id: "milk" }]);
  });
});

describe("answers", () => {
  it("outcomeOf: the list is done; signed out; tried again; refused", () => {
    expect(outcomeOf(200, { items: [] })).toBe("ok");
    expect(outcomeOf(200, null)).toBe("retry");
    expect(outcomeOf(200, { ok: true })).toBe("retry");
    expect(outcomeOf(401, null)).toBe("signin");
    expect(outcomeOf(403, null)).toBe("signin");
    for (const status of [408, 409, 425, 429, 500, 503]) {
      expect(outcomeOf(status, null)).toBe("retry");
    }
    for (const status of [400, 404, 413, 422]) {
      expect(outcomeOf(status, null)).toBe("refused");
    }
  });

  it("splitAdds: a refused POST takes the adds alone; the rest still patch", () => {
    const entries = make([
      [{ kind: "add", id: "01new", text: "paper towels" }],
      [{ kind: "check", ids: ["01new"] }],
      [{ kind: "check", ids: ["eggs"] }],
      [{ kind: "remove", ids: ["flour"] }],
    ]);
    const [request] = requestsFor(entries);
    const { adds, rest } = splitAdds(request);
    expect(adds.adds).toEqual(request.adds);
    expect([...adds.sent.keys()]).toEqual([outboxKey("main", "01new")]);
    expect(patchBody(adds)).toBeNull();
    expect(rest.adds).toEqual([]);
    expect(patchBody(rest)).toEqual({ check: ["eggs"], remove: ["flour"] });
    expect([...rest.sent.keys()].sort()).toEqual(
      [outboxKey("main", "eggs"), outboxKey("main", "flour")].sort(),
    );
  });
});

describe("notes", () => {
  it("the same note once, newest last, fifty at most", () => {
    const note = (labelText: string, at: number) => ({
      at,
      list: "main",
      label: labelText,
      change: "tick" as const,
      reason: "removed" as const,
    });
    const merged = mergeNotes(
      [note("eggs", 1)],
      [note("milk", 2), note("eggs", 3)],
    );
    expect(merged.map((n) => [n.label, n.at])).toEqual([
      ["milk", 2],
      ["eggs", 3],
    ]);
    const many = mergeNotes(
      [],
      Array.from({ length: 60 }, (_, i) => note(`line ${i}`, i)),
    );
    expect(many).toHaveLength(50);
    expect(many[0].label).toBe("line 10");
  });
});

describe("the shelf: what was bought, onto what's on hand", () => {
  const put = make([[{ kind: "stock", items: ["Lemons", "heavy cream"] }]]);

  it("goes as one request, apart from every list's", () => {
    expect(requestsFor(put)).toEqual([]);
    expect(hasSendable(put)).toBe(true);
    expect(hasSendable(put, "main")).toBe(false);
    const [request, ...more] = shelfRequests(put);
    expect(more).toEqual([]);
    expect(shelfBody(request)).toEqual({ add: ["Lemons", "heavy cream"] });
    /* No week's limit: food bought is still bought when the phone gets home. */
    const later = 2000 + 2 * CHANGE_MAX_AGE_MS;
    expect(sendableNow(put, later)).toEqual(put);
    expect(expireStale(put, later).expired).toEqual([]);
  });

  it("taken off before it went is nothing; after, it is a removal", () => {
    const off: [OutboxChange] = [{ kind: "unstock", items: ["lemons"] }];
    expect([...make([off], put).values()].map((e) => e.label)).toEqual([
      "heavy cream",
    ]);
    const [request] = shelfRequests(put);
    const sent = make([off], markSent(put, request), 5000);
    expect(shelfBody(shelfRequests(sent)[0])).toEqual({
      add: ["heavy cream"],
      remove: ["Lemons"],
    });
    expect(shelfBody(shelfRequests(make([off]))[0])).toEqual({
      remove: ["lemons"],
    });
  });

  it("an answer settles what it sent, and leaves alone what was there before", () => {
    const [request] = shelfRequests(put);
    expect(settleShelf(put, request, ["Lemons"]).size).toBe(0);
    /* Both taken off while it was on its way. */
    const off = make(
      [[{ kind: "unstock", items: ["Lemons", "heavy cream"] }]],
      markSent(put, request),
      5000,
    );
    /* The editor had cream already: only the lemons come off again. */
    const after = settleShelf(off, request, ["Lemons"]);
    expect(shelfBody(shelfRequests(after)[0])).toEqual({ remove: ["Lemons"] });
  });

  it("shows on the page at once, and a refusal is named", () => {
    expect(overlayShelf(["olive oil", "lemons"], put)).toEqual([
      "olive oil",
      "lemons",
      "heavy cream",
    ]);
    const off = make([[{ kind: "unstock", items: ["olive oil"] }]]);
    expect(overlayShelf(["Olive Oil", "salt"], off)).toEqual(["salt"]);
    const { notes } = refuse(put, shelfRequests(put)[0], "No", 9000);
    expect(notes.map(noteText)).toEqual([
      "put on your shelf “Lemons” (No)",
      "put on your shelf “heavy cream” (No)",
    ]);
  });
});

/* The worker's copy (`sw-shopping.js`), in a sandbox. */
type SwShopping = {
  shelfRequests: typeof shelfRequests;
  settleShelf: typeof settleShelf;
  requestsFor(
    entries: Map<string, OutboxEntry>,
    withHeld?: boolean | string,
  ): OutboxRequest[];
  outcomeOf(status: number, body: unknown): string;
  splitAdds(request: OutboxRequest): {
    adds: OutboxRequest;
    rest: OutboxRequest;
  };
  fresh(
    entries: Map<string, OutboxEntry>,
    now: number,
  ): Map<string, OutboxEntry>;
  patchBody(request: OutboxRequest): unknown;
  markSent: typeof markSent;
  settle(
    entries: Map<string, OutboxEntry>,
    request: OutboxRequest,
    answer: { unknown?: string[]; gone?: string[] },
    now: number,
  ): { entries: Map<string, OutboxEntry>; notes: unknown[] };
  refuse(
    entries: Map<string, OutboxEntry>,
    request: OutboxRequest,
    message: string,
    now: number,
  ): { entries: Map<string, OutboxEntry>; notes: unknown[] };
};

function loadWorkerCopy(): SwShopping {
  const source = readFileSync(
    path.resolve(
      __dirname,
      "../websites/recipe-website/editor/public/sw-shopping.js",
    ),
    "utf8",
  );
  const sandbox = { self: {} as { swShopping?: SwShopping } };
  vm.runInNewContext(source, sandbox);
  return sandbox.self.swShopping!;
}

/* Out of the sandbox's realm, so `toEqual` compares values only. */
const plain = <T>(value: T): T =>
  JSON.parse(
    JSON.stringify(value, (_key, v: unknown) =>
      /* A Map from either realm (the sandbox has its own). */
      Object.prototype.toString.call(v) === "[object Map]"
        ? [...(v as Map<unknown, unknown>)]
        : v,
    ),
  ) as T;

describe("sw-shopping.js gives the page's answers", () => {
  const sw = loadWorkerCopy();
  const entries = make([
    [{ kind: "add", id: "01new", text: "paper towels" }],
    [{ kind: "check", ids: ["eggs"] }],
    [{ kind: "check", ids: ["milk"], held: true }],
    [{ kind: "need", ids: ["milk"] }],
    [{ kind: "remove", ids: ["flour"] }],
    [{ kind: "uncheck", ids: ["eggs"] }, "01list"],
  ]);

  it("requestsFor and patchBody", () => {
    expect(plain(sw.requestsFor(entries, false))).toEqual(
      plain(requestsFor(entries)),
    );
    expect(plain(sw.requestsFor(entries, true))).toEqual(
      plain(requestsFor(entries, { withHeld: true })),
    );
    expect(plain(sw.requestsFor(entries, "01list"))).toEqual(
      plain(requestsFor(entries, { withHeld: "01list" })),
    );
    const [request] = requestsFor(entries);
    expect(plain(sw.patchBody(request))).toEqual(plain(patchBody(request)));
  });

  it("markSent, settle and refuse", () => {
    const [request] = requestsFor(entries);
    expect(plain(sw.markSent(entries, request))).toEqual(
      plain(markSent(entries, request)),
    );
    const later = make([[{ kind: "uncheck", ids: ["eggs"] }]], entries, 7000);
    for (const answer of [
      {},
      { unknown: ["eggs", "flour"] },
      { gone: ["01new"] },
    ]) {
      expect(plain(sw.settle(later, request, answer, 5000))).toEqual(
        plain(settle(later, request, answer, 5000)),
      );
    }
    expect(plain(sw.refuse(entries, request, "No", 5000))).toEqual(
      plain(refuse(entries, request, "No", 5000)),
    );
  });

  it("shelfRequests and settleShelf", () => {
    const shelf = make(
      [[{ kind: "stock", items: ["lemons", "heavy cream"] }]],
      entries,
    );
    expect(plain(sw.requestsFor(shelf, false))).toEqual(
      plain(requestsFor(shelf)),
    );
    const [request] = shelfRequests(shelf);
    expect(plain(sw.shelfRequests(shelf))).toEqual(plain([request]));
    const sent = markSent(shelf, request);
    expect(plain(sw.markSent(shelf, request))).toEqual(plain(sent));
    const off = make(
      [[{ kind: "unstock", items: ["lemons", "heavy cream"] }]],
      sent,
      7000,
    );
    for (const then of [sent, off]) {
      expect(plain(sw.settleShelf(then, request, ["lemons"]))).toEqual(
        plain(settleShelf(then, request, ["lemons"])),
      );
    }
  });

  it("outcomeOf, splitAdds, and fresh leaving the week-old for the page", () => {
    for (const [status, body] of [
      [200, { items: [] }],
      [200, null],
      [401, null],
      [429, null],
      [425, null],
      [404, { error: { message: "No" } }],
    ] as const) {
      expect(sw.outcomeOf(status, body)).toBe(outcomeOf(status, body));
    }
    const [request] = requestsFor(entries);
    expect(plain(sw.splitAdds(request))).toEqual(plain(splitAdds(request)));
    /* A week on from 1001: the eggs' tick (1001) and the milk's (1002) are
     * stale — those parts wait for the page; the rest of each entry goes. */
    const later = 1002 + CHANGE_MAX_AGE_MS + 1;
    expect(plain(sw.fresh(entries, later))).toEqual(
      plain(sendableNow(entries, later)),
    );
    expect(plain(sw.requestsFor(sw.fresh(entries, later), false))).toEqual(
      plain(requestsFor(sendableNow(entries, later))),
    );
    expect(sw.outcomeOf(409, { error: { code: "owner" } })).toBe("owner");
    expect(outcomeOf(409, { error: { code: "owner" } })).toBe("owner");
    expect(outcomeOf(409, { error: { code: "busy" } })).toBe("retry");
  });
});
