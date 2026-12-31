import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTimerKeeper } from "recipe-website-common/components/View/Timers/timerKeeper";
import { createAppState } from "recipe-website-common/state/appState";
import type { KitchenTimer } from "recipe-website-common/util/kitchenTimers";

/*
 * The timers a device keeps, with several of its windows open: which one has
 * each, and who takes them over when it closes.
 */

const T0 = Date.UTC(2026, 11, 31, 17, 0, 0);

/** The browser's locks, across windows: one holder each, the rest in turn. */
function browser() {
  type Waiting = { run: () => Promise<unknown>; done: (v: unknown) => void };
  const held = new Set<string>();
  const queues = new Map<string, Waiting[]>();
  const next = (name: string) => {
    const one = held.has(name) ? undefined : queues.get(name)?.shift();
    if (!one) return;
    held.add(name);
    void Promise.resolve()
      .then(one.run)
      .then((value) => {
        held.delete(name);
        one.done(value);
        next(name);
      });
  };
  const request = (
    name: string,
    ...[a, b]: [unknown, unknown?]
  ): Promise<unknown> => {
    const run = (b ?? a) as () => Promise<unknown>;
    const { signal } = (b ? a : {}) as LockOptions;
    return new Promise((done, failed) => {
      const queue = queues.get(name) ?? [];
      queues.set(name, queue);
      const one = { run, done };
      queue.push(one);
      signal?.addEventListener("abort", () => {
        const at = queue.indexOf(one);
        if (at < 0) return;
        queue.splice(at, 1);
        failed(new DOMException("gone", "AbortError"));
      });
      next(name);
    });
  };
  return { request } as unknown as Pick<LockManager, "request">;
}

const timer = (id: string, minutes: number): KitchenTimer => ({
  id,
  label: id,
  text: `${minutes} minutes`,
  seconds: minutes * 60,
  status: "running",
  endsAt: T0 + minutes * 60_000,
});
const rice = timer("/#rice", 20);
const roast = timer("/recipe/roast#step-3-0", 90);

/** A window: its timers, as the host above every page has them. */
function open(locks: Pick<LockManager, "request"> | undefined) {
  let timers: KitchenTimer[] = [];
  const keeper = createTimerKeeper(
    createAppState(localStorage),
    (back) => {
      timers = [...timers, ...(back as KitchenTimer[])];
      keeper.keep(timers);
    },
    locks,
  );
  keeper.look();
  return {
    keeper,
    set(next: KitchenTimer[]) {
      timers = next;
      keeper.keep(timers);
    },
    ids: () => timers.map(({ id }) => id),
    timers: () => timers,
  };
}
const settle = () => vi.advanceTimersByTimeAsync(5_000);

beforeEach(() => void vi.useFakeTimers({ now: T0 }));
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe("the timers a device keeps", () => {
  it.each([
    ["one", [rice]],
    ["two", [rice, roast]],
  ])("brings %s back once their window is gone", async (_, all) => {
    const locks = browser();
    const first = open(locks);
    first.set(all);
    await settle();
    first.keeper.stop();
    const next = open(locks);
    await settle();
    expect(next.timers()).toEqual(all);
    /* …and again from there. */
    next.keeper.stop();
    const last = open(locks);
    await settle();
    expect(last.timers()).toEqual(all);
  });

  it("leaves a timer with the window that has it, till that one closes", async () => {
    const locks = browser();
    const app = open(locks);
    app.set([rice]);
    const tab = open(locks);
    tab.set([roast]);
    await settle();
    expect([app.ids(), tab.ids()]).toEqual([[rice.id], [roast.id]]);
    /* Looked at again, and the tab is closed: the app has both. */
    app.keeper.look();
    tab.keeper.stop();
    await settle();
    expect(app.ids()).toEqual([rice.id, roast.id]);
  });

  it("leaves them with a window that is only reloaded", async () => {
    const locks = browser();
    const app = open(locks);
    const tab = open(locks);
    tab.set([rice]);
    app.keeper.look();
    await settle();
    tab.keeper.stop();
    await vi.advanceTimersByTimeAsync(500);
    const reloaded = open(locks);
    await settle();
    expect([app.ids(), reloaded.ids()]).toEqual([[], [rice.id]]);
  });

  it("gives them to one window, when several wait", async () => {
    const locks = browser();
    const first = open(locks);
    first.set([rice]);
    const others = [open(locks), open(locks)];
    first.keeper.stop();
    await settle();
    expect(others.flatMap((one) => one.ids())).toEqual([rice.id]);
  });

  it("passes over a window out of view", async () => {
    const locks = browser();
    const first = open(locks);
    first.set([rice]);
    const [hidden, seen] = [open(locks), open(locks)];
    hidden.keeper.rest();
    first.keeper.stop();
    await settle();
    expect([hidden.ids(), seen.ids()]).toEqual([[], [rice.id]]);
  });

  it("forgets one stopped, and not one started again elsewhere", async () => {
    const locks = browser();
    const first = open(locks);
    first.set([rice, roast]);
    const second = open(locks);
    second.set([{ ...rice, endsAt: T0 + 5_000_000 }]);
    first.set([]);
    first.keeper.stop();
    second.keeper.stop();
    const next = open(locks);
    await settle();
    expect(next.timers()).toEqual([{ ...rice, endsAt: T0 + 5_000_000 }]);
  });

  it("says which went with a sign-out", () => {
    const state = createAppState(localStorage);
    const keeper = createTimerKeeper(state, () => undefined, browser());
    keeper.keep([rice, roast]);
    expect(keeper.gone()).toEqual([]);
    state.signedOut();
    expect(keeper.gone()).toEqual([rice.id, roast.id]);
  });

  it("without the browser's locks, a page has what it finds as it opens", () => {
    const first = open(undefined);
    first.set([rice]);
    const next = open(undefined);
    expect(next.ids()).toEqual([rice.id]);
    next.set([]);
    first.keeper.look();
    expect(first.ids()).toEqual([rice.id]);
    expect(open(undefined).ids()).toEqual([]);
  });
});
