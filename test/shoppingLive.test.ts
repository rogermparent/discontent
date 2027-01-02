// The page's end of the shopping list's change stream
// (`docs/shopping-live.md`): when it reads the list again, and that it never
// does so in a way that shows a tick undone.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  REREAD_MS,
  RECONNECT_MS,
  SHOPPING_EVENT,
  SHOPPING_PING_EVENT,
  SILENT_MS,
  ShoppingLive,
  type LiveRead,
} from "../websites/recipe-website/common/util/shoppingLive";

class FakeStream extends EventTarget {
  closed = false;
  close() {
    this.closed = true;
  }
  say(version: string) {
    this.dispatchEvent(new MessageEvent(SHOPPING_EVENT, { data: version }));
  }
  ping() {
    this.dispatchEvent(new MessageEvent(SHOPPING_PING_EVENT, { data: "1" }));
  }
  fail() {
    this.dispatchEvent(new Event("error"));
  }
}

let streams: FakeStream[];
let reads: ((result: LiveRead, version?: string) => Promise<void>)[];
let news: boolean[];
let live: ShoppingLive;
const onHere = vi.fn();
const onOpen = vi.fn();
const last = () => streams[streams.length - 1];
const settled = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  streams = [];
  reads = [];
  news = [];
  onOpen.mockReset();
  onHere.mockReset();
  live = new ShoppingLive({
    url: "/events",
    connect: () => {
      const stream = new FakeStream();
      streams.push(stream);
      return stream;
    },
  });
  live.bind({
    read: (isNews) =>
      new Promise((resolve) => {
        news.push(isNews);
        reads.push(async (result, version) => {
          if (result === "applied") live.holds(version);
          resolve(result);
          await settled();
        });
      }),
    onOpen,
    onHere,
  });
  live.holds("v1");
  live.open();
});

afterEach(() => {
  live.close();
  vi.useRealTimers();
});

describe("reading the list when another device changed it", () => {
  it("reads nothing for the version shown, and once for a new one", async () => {
    last().say("v1");
    expect(reads).toHaveLength(0);
    last().say("v2");
    expect(reads).toHaveLength(1);
    await reads[0]!("applied", "v2");
    last().say("v2");
    expect(reads).toHaveLength(1);
  });

  it("calls a change news only when the list shown was up to date before it", async () => {
    /* Opened on an old list: what differs may be from this morning. */
    last().say("v2");
    await reads[0]!("applied", "v2");
    last().say("v3");
    await reads[1]!("applied", "v3");
    /* A new line, and the list moved on while nobody listened. */
    live.close();
    live.open();
    last().say("v4");
    expect(news).toEqual([false, true, false]);
  });

  it("says how many have the list in view, and nobody once the line is gone", () => {
    last().dispatchEvent(new MessageEvent("here", { data: "2" }));
    expect(onHere).toHaveBeenLastCalledWith(2);
    last().dispatchEvent(new MessageEvent("here", { data: "soon" }));
    expect(onHere).toHaveBeenCalledTimes(1);
    live.close();
    expect(onHere).toHaveBeenLastCalledWith(undefined);
  });

  it("reads again for a change heard during a read", async () => {
    last().say("v2");
    last().say("v3");
    expect(reads).toHaveLength(1);
    await reads[0]!("applied", "v2");
    expect(reads).toHaveLength(2);
    await reads[1]!("applied", "v3");
    expect(reads).toHaveLength(2);
  });

  it("is done when the read was newer than what it was read for", async () => {
    last().say("v2");
    await reads[0]!("applied", "v3");
    last().say("v3");
    expect(reads).toHaveLength(1);
  });

  it("waits while this device's own changes are being sent", async () => {
    live.setSending(true);
    last().say("v2");
    expect(reads).toHaveLength(0);
    live.answered();
    expect(reads).toHaveLength(0);
    live.setSending(false);
    expect(reads).toHaveLength(1);
  });

  it("reads after a send that failed too", () => {
    live.setSending(true);
    last().say("v2");
    live.setSending(false);
    expect(reads).toHaveLength(1);
  });

  it("reads once more when an answer lands over a newer list", async () => {
    last().say("v3");
    await reads[0]!("applied", "v3");
    /* The answer to a write from before v3: it may lack the other's tick. */
    live.answered();
    expect(reads).toHaveLength(2);
    await reads[1]!("applied", "v3");
    expect(reads).toHaveLength(2);
  });

  it("reads again when an answer landed while it read", async () => {
    last().say("v2");
    live.answered();
    await reads[0]!("dropped");
    expect(reads).toHaveLength(2);
    /* Or in the moment between the list being shown and the read's end. */
    const landing = reads[1]!("applied", "v2");
    live.answered();
    await landing;
    expect(reads).toHaveLength(3);
  });

  it("tries a failed read a few times, then waits for the next word", async () => {
    last().say("v2");
    for (let i = 0; i < 4; i += 1) {
      expect(reads).toHaveLength(i + 1);
      await reads[i]!("failed");
      last().ping();
      await vi.advanceTimersByTimeAsync(REREAD_MS);
    }
    expect(reads).toHaveLength(4);
    last().say("v3");
    expect(reads).toHaveLength(5);
  });
});

describe("the line", () => {
  it("opens another when one breaks, waiting longer each time", async () => {
    for (const wait of [...RECONNECT_MS, RECONNECT_MS.at(-1)!]) {
      const before = streams.length;
      last().fail();
      expect(last().closed).toBe(true);
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(streams).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(streams).toHaveLength(before + 1);
    }
    /* Heard from again: back to the short wait. */
    last().say("v1");
    last().fail();
    await vi.advanceTimersByTimeAsync(RECONNECT_MS[0]);
    expect(streams).toHaveLength(RECONNECT_MS.length + 3);
  });

  it("reads what it missed when the next line opens", async () => {
    last().fail();
    await vi.advanceTimersByTimeAsync(RECONNECT_MS[0]);
    last().say("v2");
    expect(reads).toHaveLength(1);
  });

  it("leaves a line that has gone silent, not one that pings", async () => {
    for (let i = 0; i < 4; i += 1) {
      last().ping();
      await vi.advanceTimersByTimeAsync(SILENT_MS - 1);
    }
    expect(streams).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1 + RECONNECT_MS[0]);
    expect(streams).toHaveLength(2);
    expect(streams[0]!.closed).toBe(true);
  });

  it("stops when the page is hidden, and hears nothing late", async () => {
    const first = last();
    live.close();
    expect(first.closed).toBe(true);
    first.say("v2");
    first.fail();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(streams).toHaveLength(1);
    expect(reads).toHaveLength(0);
    live.open();
    live.open();
    expect(streams).toHaveLength(2);
    last().dispatchEvent(new Event("open"));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("is quiet where there is no EventSource", () => {
    const none = new ShoppingLive({ url: "/events" });
    none.bind({ read: vi.fn() });
    expect(() => {
      none.open();
      none.close();
    }).not.toThrow();
  });
});
