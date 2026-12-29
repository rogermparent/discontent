// @vitest-environment jsdom
//
// The changes this device keeps while the editor is out of reach
// (`docs/away-changes.md`): the page's store and sender, and the worker's in
// plain JavaScript, each against a real IndexedDB (fake-indexeddb) and held to
// the same answers.

import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AwayChange } from "recipe-website-common/util/awayChanges";

import { askBeforeLeaving } from "../websites/recipe-website/editor/src/outbox/leave";
import { sendOutbox } from "../websites/recipe-website/editor/src/outbox/send";
import {
  SENT_MAX_AGE_MS,
  claimOutbox,
  clearOutbox,
  keepChange,
  outboxExists,
  readOutbox,
  updateOutbox,
} from "../websites/recipe-website/editor/src/outbox/store";

const WORKER_JS = readFileSync(
  path.resolve(
    __dirname,
    "../websites/recipe-website/editor/public/sw-outbox.js",
  ),
  "utf8",
);

const fetchStub =
  vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

/** The worker's side, on the page's database. */
function worker() {
  const self = { crypto } as Record<string, unknown>;
  vm.runInNewContext(WORKER_JS, {
    self,
    URL,
    AbortSignal,
    console,
  });
  const { send } = self.swOutbox as {
    send(options: object): Promise<string>;
  };
  return () =>
    send({ factory: indexedDB, fetch: fetchStub }).catch(() => "later");
}

const SENDERS = {
  page: () => () => sendOutbox("me") as Promise<string>,
  worker,
};

const pie: AwayChange = {
  kind: "plan",
  group: "week",
  groupName: "Week",
  recipe: "pie",
  name: "Pie",
};
const made = (note: string): AwayChange => ({
  kind: "made",
  recipe: "pie",
  name: "Pie",
  date: "2026-12-24",
  note,
});

type Sent = { changes: { id: string; change: AwayChange }[] };
const bodyOf = (call: number): Sent =>
  JSON.parse(fetchStub.mock.calls[call][1].body as string);

/** The editor: `answer` for each change it is sent. */
function editor(answer: (id: string, change: AwayChange) => object) {
  fetchStub.mockImplementation(async (_url, init) =>
    Response.json({
      results: (JSON.parse(init.body as string) as Sent).changes.map(
        ({ id, change }) => ({ id, ...answer(id, change) }),
      ),
    }),
  );
}

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("fetch", fetchStub);
  fetchStub.mockReset();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe.each(Object.entries(SENDERS))("sent by the %s", (_name, sender) => {
  it("goes oldest first, as its owner, and is remembered as sent", async () => {
    await keepChange("me", pie, "01kzz00000000000000000000a");
    await keepChange("me", made("Less sugar"), "01kzz00000000000000000000b");
    editor((id) => ({ state: "done", said: `Did ${id.at(-1)}`, href: "/x" }));
    expect(await sender()()).toMatch(/sent|ok/);

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub.mock.calls[0][0]).toBe("/api/outbox");
    expect(fetchStub.mock.calls[0][1].headers).toMatchObject({
      "x-shopping-owner": "me",
    });
    expect(bodyOf(0).changes).toEqual([
      { id: "01kzz00000000000000000000a", change: pie },
      { id: "01kzz00000000000000000000b", change: made("Less sugar") },
    ]);
    const { waiting, sent } = await readOutbox();
    expect(waiting).toEqual([]);
    expect(sent.map(({ said, href }) => [said, href]).sort()).toEqual([
      ["Did a", "/x"],
      ["Did b", "/x"],
    ]);
  });

  it("keeps all of it when the editor isn't there, under the same ids", async () => {
    await keepChange("me", pie);
    const [before] = (await readOutbox()).waiting;
    for (const failure of [
      () => Promise.reject(new TypeError("Failed to fetch")),
      async () => Response.json({ error: {} }, { status: 503 }),
      async () => new Response("<html>", { status: 200 }),
    ]) {
      fetchStub.mockImplementation(failure);
      expect(await sender()()).toBe("later");
      expect((await readOutbox()).waiting).toEqual([before]);
    }
    expect(new Set([0, 1, 2].map((n) => bodyOf(n).changes[0].id)).size).toBe(1);
  });

  it.each([
    [401, "signin"],
    [409, "owner"],
  ])("keeps it on a %i, and stops asking", async (status, outcome) => {
    await keepChange("me", pie);
    fetchStub.mockImplementation(async () =>
      Response.json({ error: {} }, { status }),
    );
    expect(await sender()()).toBe(outcome);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect((await readOutbox()).waiting).toHaveLength(1);
  });

  it("keeps what the editor can't make, with why, and doesn't send it again", async () => {
    await keepChange("me", made("Grandma's way: bake it longer"));
    await keepChange("me", pie);
    editor((_id, change) =>
      change.kind === "made"
        ? {
            state: "refused",
            why: "The recipe has been deleted.",
            open: "/recipe/tart",
          }
        : { state: "done", said: "Pie is in Week." },
    );
    await sender()();
    expect((await readOutbox()).waiting).toMatchObject([
      {
        change: { note: "Grandma's way: bake it longer" },
        why: "The recipe has been deleted.",
        open: "/recipe/tart",
      },
    ]);
    fetchStub.mockClear();
    await sender()();
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("asks again later for what the editor was too busy for", async () => {
    await keepChange("me", pie);
    await keepChange("me", made(""));
    editor((_id, change) =>
      change.kind === "made"
        ? { state: "later" }
        : { state: "done", said: "Pie is in Week." },
    );
    expect(await sender()()).toBe("later");
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect((await readOutbox()).waiting).toMatchObject([
      { change: { kind: "made" } },
    ]);
  });

  it("goes on past the most one request carries", async () => {
    await updateOutbox(() => ({
      keep: Array.from({ length: 51 }, (_, i) => ({
        id: `01kzz000000000000000000${String(i).padStart(3, "0")}`,
        at: 1,
        owner: "me",
        change: pie,
      })),
    }));
    editor(() => ({ state: "done", said: "Done" }));
    await sender()();
    expect(bodyOf(0).changes).toHaveLength(50);
    expect(bodyOf(1).changes).toHaveLength(1);
    const { waiting, sent } = await readOutbox();
    expect([waiting.length, sent.length]).toEqual([0, 20]);
  });

  it("forgets what was sent over a week ago", async () => {
    await updateOutbox(() => ({
      tell: [
        { id: "old", at: Date.now() - SENT_MAX_AGE_MS - 1, said: "Old" },
        { id: "new", at: Date.now() - 1000, said: "New" },
      ],
    }));
    await keepChange("me", pie);
    editor(() => ({ state: "done", said: "Now" }));
    await sender()();
    expect((await readOutbox()).sent.map(({ said }) => said)).toEqual([
      "Now",
      "New",
    ]);
  });
});

describe("whose it is", () => {
  it("makes no database until something is kept", async () => {
    expect(await readOutbox()).toEqual({ waiting: [], sent: [] });
    await claimOutbox("me");
    await clearOutbox();
    expect(await outboxExists()).toBe(false);
  });

  it("is the next to sign in's when nobody was, and never another account's", async () => {
    const share: AwayChange = { kind: "share", url: "https://cook.example/a" };
    await updateOutbox(() => ({
      keep: [
        { id: "a", at: 1, change: share },
        { id: "b", at: 2, owner: "them", change: pie },
      ],
      tell: [{ id: "c", at: 3, owner: "them", said: "Theirs" }],
    }));
    await claimOutbox("me");
    expect(await readOutbox()).toEqual({
      waiting: [{ id: "a", at: 1, owner: "me", change: share }],
      sent: [],
    });
  });

  it("is asked about before signing out deletes it", async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    expect(await askBeforeLeaving()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    await keepChange("me", pie);
    expect(await askBeforeLeaving()).toBe(false);
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining("Pie in Week"),
    );
    await clearOutbox();
    expect(await readOutbox()).toEqual({ waiting: [], sent: [] });
  });
});
