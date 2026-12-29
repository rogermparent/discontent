// @vitest-environment jsdom
//
// 72a: a plan's ticks. The signed-in cook's go in the cooked log; everyone
// else's, and what the log can't take, stay in the browser.

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  useMadeCount,
  usePlanTicks,
} from "recipe-website-common/components/GroupDetailPage/planState";
import type { PlanCooked } from "recipe-website-common/components/GroupDetailPage/types";
import type { PlanRowView } from "recipe-website-common/util/planPage";

const recipeRow = (slug: string, item: object = {}) =>
  ({ item: { recipe: slug, ...item }, recipe: { slug } }) as PlanRowView;
const ROWS: PlanRowView[] = [
  recipeRow("pie"),
  recipeRow("soup", { cook: "c1" }),
  recipeRow("soup", { from: "c1" }),
  /* Cooked with some of c1 in it: a cook of its own. */
  recipeRow("mac", { cook: "c2", from: "c1" }),
  { item: { group: "sides" }, group: { slug: "sides" } } as PlanRowView,
];

const log = (over: Partial<PlanCooked> = {}): PlanCooked => ({
  before: {},
  ticks: {},
  tick: vi.fn(async () => ({ ok: true as const })),
  untick: vi.fn(async () => ({ ok: true as const })),
  ...over,
});
const inBrowser = () => window.localStorage.getItem("plan-made:week");

const hook = (cooked?: PlanCooked) =>
  renderHook(({ given }) => usePlanTicks("week", ROWS, given), {
    initialProps: { given: cooked },
  });

beforeEach(() => window.localStorage.clear());

describe("usePlanTicks", () => {
  it("logs a recipe's tick, shown before the answer", async () => {
    let answer: (value: { ok: true }) => void = () => {};
    const cooked = log({
      tick: vi.fn(() => new Promise((done) => (answer = done))),
    });
    const { result, rerender } = hook(cooked);
    act(() => result.current.toggle("recipe:pie"));
    expect(cooked.tick).toHaveBeenCalledWith(
      { recipe: "pie", row: "recipe:pie" },
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    );
    expect(result.current.made.has("recipe:pie")).toBe(true);
    await act(async () => answer({ ok: true }));
    rerender({
      given: log({ ticks: { week: [{ recipe: "pie", row: "recipe:pie" }] } }),
    });
    expect(result.current.made.has("recipe:pie")).toBe(true);
    expect(result.current.notice).toBeUndefined();
    expect(inBrowser()).toBeNull();
  });

  it("keeps a tick the log can't take in the browser, and says so", async () => {
    const { result } = hook(
      log({ tick: async () => Promise.reject(new Error("offline")) }),
    );
    await act(async () => result.current.toggle("recipe:pie"));
    expect(result.current.made.has("recipe:pie")).toBe(true);
    expect(result.current.notice).toMatchObject({
      failed: true,
      text: expect.stringContaining("on this device only"),
    });
    /* Taken back here, where it is. */
    await act(async () => result.current.toggle("recipe:pie"));
    expect(result.current.made.size).toBe(0);
    expect(result.current.notice).toBeUndefined();
  });

  it("keeps the tick an untick couldn't take back", async () => {
    const cooked = log({
      ticks: { week: [{ recipe: "pie", row: "recipe:pie" }] },
      untick: vi.fn(async () => ({ error: "Another change is being saved." })),
    });
    const { result } = hook(cooked);
    await act(async () => result.current.toggle("recipe:pie"));
    expect(cooked.untick).toHaveBeenCalledWith({
      recipe: "pie",
      row: "recipe:pie",
    });
    expect(result.current.made.has("recipe:pie")).toBe(true);
    expect(result.current.notice?.text).toBe(
      "Another change is being saved. It is still ticked.",
    );
  });

  it("logs no leftovers and no sub-plan, and nothing for a guest", async () => {
    const cooked = log();
    const { result } = hook(cooked);
    act(() => result.current.toggle("group:sides"));
    const leftovers = "recipe:soup@c1";
    act(() => result.current.toggle(leftovers));
    expect(cooked.tick).not.toHaveBeenCalled();
    expect(inBrowser()).toContain("group:sides");
    expect(inBrowser()).toContain(leftovers);
    act(() => result.current.toggle("cook:c2"));
    expect(cooked.tick).toHaveBeenCalledTimes(1);

    window.localStorage.clear();
    const guest = hook();
    act(() => guest.result.current.toggle("recipe:pie"));
    expect(guest.result.current.made.has("recipe:pie")).toBe(true);
    expect(inBrowser()).toContain("recipe:pie");
  });

  it("drops a logged tick once the row holds another dish", () => {
    const { result } = hook(
      log({ ticks: { week: [{ recipe: "stew", row: "cook:c1" }] } }),
    );
    expect(result.current.made.size).toBe(0);
  });

  it("starts over, saying the log stays", async () => {
    const cooked = log({
      ticks: { week: [{ recipe: "pie", row: "recipe:pie" }] },
    });
    const { result } = hook(cooked);
    act(() => result.current.toggle("group:sides"));
    expect(result.current.made.size).toBe(2);
    await act(async () => result.current.clear());
    expect(cooked.untick).toHaveBeenCalledWith();
    expect(inBrowser() ?? "").not.toContain("group:sides");
    expect(result.current.notice).toMatchObject({ failed: false });
  });
});

describe("useMadeCount", () => {
  it("counts this browser's ticks and the log's, each row once", () => {
    const { result } = renderHook(() =>
      useMadeCount("week", [
        { recipe: "pie", row: "recipe:pie" },
        { recipe: "soup", row: "cook:c1" },
      ]),
    );
    expect(result.current).toBe(2);
  });
});
