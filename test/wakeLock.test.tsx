// 65h review: the screen wake lock hook asks once at a time. A show while
// the first request is still on its way must not send a second — the first
// lock would be lost and never let go. A stand-in Screen Wake Lock whose
// requests answer when the test says so.

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useScreenWakeLock } from "../websites/recipe-website/common/components/View/WakeLock";

interface Sentinel {
  released: boolean;
  addEventListener: (type: string, fn: () => void) => void;
  release: () => Promise<void>;
}

function stubWakeLock() {
  const answers: ((sentinel: Sentinel) => void)[] = [];
  const released: Sentinel[] = [];
  const request = vi.fn(
    () => new Promise<Sentinel>((resolve) => answers.push(resolve)),
  );
  Object.defineProperty(navigator, "wakeLock", {
    configurable: true,
    value: { request },
  });
  const sentinel = (): Sentinel => {
    const one: Sentinel = {
      released: false,
      addEventListener: () => {},
      release: async () => {
        one.released = true;
        released.push(one);
      },
    };
    return one;
  };
  return { request, answers, released, sentinel };
}

const show = () => document.dispatchEvent(new Event("visibilitychange"));

afterEach(() => {
  delete (navigator as { wakeLock?: unknown }).wakeLock;
  vi.restoreAllMocks();
});

describe("useScreenWakeLock (65h)", () => {
  it("sends no second request while the first is on its way", async () => {
    const lock = stubWakeLock();
    const { result, unmount } = renderHook(() => useScreenWakeLock(true));
    expect(lock.request).toHaveBeenCalledTimes(1);

    /* Shown again before the browser answered: nothing more is asked. */
    act(() => show());
    act(() => show());
    expect(lock.request).toHaveBeenCalledTimes(1);

    const first = lock.sentinel();
    await act(async () => lock.answers[0](first));
    expect(result.current).toBe(true);

    /* Still held: a show asks nothing either. */
    act(() => show());
    expect(lock.request).toHaveBeenCalledTimes(1);

    /* The browser let it go (the page hid): the next show asks again. */
    first.released = true;
    act(() => show());
    expect(lock.request).toHaveBeenCalledTimes(2);
    const second = lock.sentinel();
    await act(async () => lock.answers[1](second));

    unmount();
    expect(lock.released).toContain(second);
  });

  it("lets go of a lock that answers after the page was left", async () => {
    const lock = stubWakeLock();
    const { unmount } = renderHook(() => useScreenWakeLock(true));
    unmount();
    const late = lock.sentinel();
    await act(async () => lock.answers[0](late));
    expect(lock.released).toEqual([late]);
  });

  it("asks nothing while off", () => {
    const lock = stubWakeLock();
    renderHook(() => useScreenWakeLock(false));
    act(() => show());
    expect(lock.request).not.toHaveBeenCalled();
  });
});
