// Two phones on one shopping list (`docs/shopping-live.md`): the page itself,
// with an editor made of an array, hears another phone's tick and shows it,
// and never shows this phone's own tick undone on the way.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ShoppingPage } from "../websites/recipe-website/common/components/ShoppingPage";
import type {
  ShoppingListState,
  ShoppingPageActions,
} from "../websites/recipe-website/common/components/ShoppingPage/useShoppingList";
import { shoppingStore } from "../websites/recipe-website/common/util/shoppingOfflineDb";
import { DEFAULT_SHOPPING_SETTINGS } from "../websites/recipe-website/common/util/shoppingTypes";
import type { ShoppingItem } from "../websites/recipe-website/common/util/shoppingTypes";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

const OWNER = "0123456789abcdef";

/** The editor: the list, its version, and who listens. */
let server: { items: ShoppingItem[]; version: number };
let streams: FakeStream[];
let reach: boolean;
let load: ReturnType<typeof vi.fn>;
/** PATCHes held until let go. */
let holding: (() => void)[] | undefined;
let patches: Record<string, string[]>[];
let observers: MutationObserver[] = [];

class FakeStream extends EventTarget {
  closed = false;
  constructor(readonly url: string) {
    super();
    streams.push(this);
    queueMicrotask(() => {
      if (!reach) this.dispatchEvent(new Event("error"));
      else this.say();
    });
  }
  say() {
    if (this.closed) return;
    this.dispatchEvent(
      new MessageEvent("version", { data: `v${server.version}` }),
    );
  }
  close() {
    this.closed = true;
  }
}

const stateNow = (): ShoppingListState => ({
  at: Date.now(),
  version: `v${server.version}`,
  items: structuredClone(server.items),
  settings: DEFAULT_SHOPPING_SETTINGS,
  inventory: [],
});

function write(patch: Record<string, string[]>) {
  server.items = server.items.map((item) =>
    patch.check?.includes(item.id)
      ? { ...item, checked: true as const }
      : patch.uncheck?.includes(item.id)
        ? { id: item.id, text: item.text }
        : item,
  );
  server.version += 1;
  for (const stream of streams) stream.say();
}

beforeEach(async () => {
  await shoppingStore().clear({ outbox: true });
  server = {
    version: 1,
    items: ["eggs", "milk", "flour"].map((text, i) => ({ id: `01${i}`, text })),
  };
  streams = [];
  patches = [];
  reach = true;
  holding = undefined;
  load = vi.fn(async () => {
    if (!reach) throw new Error("offline");
    const answer = stateNow();
    /* The way back takes a moment, as it does on a phone. */
    await new Promise((done) => setTimeout(done, 15));
    return answer;
  });
  window.localStorage.setItem("shopping-mode", "plan");
  vi.stubGlobal("EventSource", FakeStream);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (!reach) throw new TypeError("offline");
      if (!init?.body) return new Response("{}");
      const patch = JSON.parse(String(init.body)) as Record<string, string[]>;
      patches.push(patch);
      write(patch);
      const answer = Response.json({ items: structuredClone(server.items) });
      if (holding) await new Promise<void>((go) => holding!.push(go));
      return answer;
    }),
  );
});

afterEach(() => {
  for (const observer of observers) observer.disconnect();
  observers = [];
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function open() {
  render(
    <ShoppingPage
      owner={OWNER}
      initial={stateNow()}
      actions={{ load } as unknown as ShoppingPageActions}
    />,
  );
  await waitFor(() => expect(streams).toHaveLength(1));
  await act(async () => undefined);
}

const box = (name: string) =>
  screen.getByRole("checkbox", { name }) as HTMLInputElement;

/** Every state `name`'s box is drawn in from now on. */
function watchBox(name: string) {
  const seen: boolean[] = [];
  const look = () => {
    const checked = box(name).checked;
    if (seen.at(-1) !== checked) seen.push(checked);
  };
  look();
  const observer = new MutationObserver(look);
  observers.push(observer);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  return { seen, look };
}

it("shows what the other phone ticks, and reads nothing before it does", async () => {
  await open();
  expect(streams[0]!.url).toBe("/api/shopping/events");
  expect(load).not.toHaveBeenCalled();
  act(() => write({ check: ["010"] }));
  await waitFor(() => expect(box("eggs").checked).toBe(true));
  expect(load).toHaveBeenCalledOnce();
  act(() => write({ uncheck: ["010"] }));
  await waitFor(() => expect(box("eggs").checked).toBe(false));
});

it("keeps both ticks when an answer from before the other phone's lands last", async () => {
  await open();
  holding = [];
  fireEvent.click(box("milk"));
  await waitFor(() => expect(holding).toHaveLength(1), { timeout: 4000 });
  /* The editor has taken this tick; its answer is still on its way. */
  act(() => write({ check: ["010"] }));
  const milk = watchBox("milk");
  holding[0]!();
  await waitFor(() => expect(box("eggs").checked).toBe(true));
  milk.look();
  expect(milk.seen).toEqual([true]);
});

it("a tick made offline arrives, and is never drawn undone", async () => {
  await open();
  reach = false;
  act(() => {
    window.dispatchEvent(new Event("offline"));
  });
  expect(streams[0]!.closed).toBe(true);
  fireEvent.click(box("milk"));
  const milk = watchBox("milk");
  expect(milk.seen).toEqual([true]);
  /* Meanwhile the other phone goes on shopping. */
  act(() => write({ check: ["010"] }));
  expect(box("eggs").checked).toBe(false);

  reach = true;
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(box("eggs").checked).toBe(true));
  await waitFor(() => expect(patches).toEqual([{ check: ["011"] }]), {
    timeout: 4000,
  });
  await waitFor(() =>
    expect(server.items.filter((item) => item.checked)).toHaveLength(2),
  );
  await act(async () => new Promise((done) => setTimeout(done, 50)));
  milk.look();
  expect(milk.seen).toEqual([true]);
  expect(box("eggs").checked).toBe(true);
});

it("a tick the worker sent for the page isn't drawn undone before the list is read", async () => {
  await open();
  reach = false;
  act(() => {
    window.dispatchEvent(new Event("offline"));
  });
  fireEvent.click(box("milk"));
  await waitFor(async () =>
    expect((await shoppingStore().readOutbox()).size).toBe(1),
  );
  const milk = watchBox("milk");
  /* Background Sync: sent, settled, and the pages told. */
  reach = true;
  write({ check: ["011"] });
  await shoppingStore().updateOutbox(() => new Map());
  const channel = new BroadcastChannel("recipe-shopping");
  channel.postMessage({ type: "changed", from: "worker" });
  await waitFor(() => expect(load).toHaveBeenCalled());
  await act(async () => new Promise((done) => setTimeout(done, 50)));
  channel.close();
  milk.look();
  expect(milk.seen).toEqual([true]);
  expect(patches).toEqual([]);
});

it("listens only while the page is in view", async () => {
  await open();
  const hidden = vi.spyOn(document, "visibilityState", "get");
  hidden.mockReturnValue("hidden");
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(streams[0]!.closed).toBe(true);
  hidden.mockReturnValue("visible");
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(streams).toHaveLength(2);
  hidden.mockRestore();
});

it("says nothing to a page that has gone, when the look for the editor answers late", async () => {
  let lose: ((why: Error) => void) | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise((_, reject) => (lose = reject))),
  );
  await open();
  await waitFor(() => expect(lose).toBeDefined());
  cleanup();
  /* As when a test file ends: React has no window left to draw in. */
  const failed: unknown[] = [];
  const hear = (why: unknown) => failed.push(why);
  process.on("unhandledRejection", hear);
  vi.stubGlobal("window", undefined);
  lose!(new TypeError("offline"));
  await new Promise((done) => setTimeout(done, 20));
  process.off("unhandledRejection", hear);
  vi.unstubAllGlobals();
  expect(failed).toEqual([]);
});
