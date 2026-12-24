import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  appState,
  createAppState,
  defineState,
} from "recipe-website-common/state/appState";
import {
  openingScale,
  recipeScale,
  showGrams,
} from "recipe-website-common/state/kinds";
import { MultiplierInput } from "recipe-website-common/components/View/Multiplier";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";

/*
 * The app's stored state (docs/app-state.md), and the recipe page's scale,
 * which is read from it: a recipe opened again is where it was left.
 */

const search = { value: "" };
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
}));

const HOUR = 60 * 60_000;
const text = (value: unknown) =>
  typeof value === "string" ? value : undefined;
const note = defineState<string>({ name: "note", read: text });
const mine = defineState<string>({
  name: "mine",
  forMs: 12 * HOUR,
  personal: true,
  read: text,
});

beforeEach(() => {
  localStorage.clear();
  search.value = "";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the stored state", () => {
  it("keeps a value by what it is about, for the next document too", () => {
    const state = createAppState(localStorage);
    state.set(note, "a", "one");
    state.set(note, "b", "two");
    const next = createAppState(localStorage);
    expect(next.get(note, "a")).toBe("one");
    expect(next.get(note, "b")).toBe("two");
    next.set(note, "a", undefined);
    expect(state.get(note, "a")).toBeUndefined();
  });

  it("lets a value go when its time is up, and clears it away", () => {
    vi.useFakeTimers({ now: 0 });
    const state = createAppState(localStorage);
    state.set(mine, "a", "dinner");
    vi.setSystemTime(11 * HOUR);
    expect(state.get(mine, "a")).toBe("dinner");
    vi.setSystemTime(12 * HOUR);
    expect(state.get(mine, "a")).toBeUndefined();
    createAppState(localStorage);
    expect(localStorage).toHaveLength(0);
  });

  it("tells who is reading, here and from another window", () => {
    const state = createAppState(localStorage);
    const heard = vi.fn();
    const stop = state.subscribe(note, "a", heard);
    state.set(note, "b", "not this");
    expect(heard).toHaveBeenCalledTimes(0);
    state.set(note, "a", "one");
    expect(heard).toHaveBeenCalledTimes(1);
    state.changedElsewhere("app-state:v1:note:a");
    state.changedElsewhere(null);
    expect(heard).toHaveBeenCalledTimes(3);
    stop();
    state.set(note, "a", "two");
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("clears what is somebody's at sign-out, and for another person", () => {
    const state = createAppState(localStorage);
    state.set(note, "", "the device's");
    state.set(mine, "a", "a guest's");
    state.belongTo("ann");
    state.belongTo("ann");
    expect(state.get(mine, "a")).toBe("a guest's");
    state.belongTo("bob");
    expect(state.get(mine, "a")).toBeUndefined();
    state.set(mine, "a", "bob's");
    state.signedOut();
    expect(state.get(mine, "a")).toBeUndefined();
    expect(state.get(note)).toBe("the device's");
  });

  it("lasts as long as the document where storage is blocked", () => {
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    } as unknown as Storage;
    for (const storage of [undefined, blocked]) {
      const state = createAppState(storage);
      state.set(note, "a", "one");
      expect(state.get(note, "a")).toBe("one");
      state.set(note, "a", undefined);
      expect(state.get(note, "a")).toBeUndefined();
    }
  });

  it("reads nothing from what it can't read", () => {
    localStorage.setItem("app-state:v1:note:a", "{not json");
    localStorage.setItem("app-state:v1:note:b", '{"value":4,"until":null}');
    const state = createAppState(localStorage);
    expect(state.get(note, "a")).toBeUndefined();
    expect(state.get(note, "b")).toBeUndefined();
  });

  it("finds Show grams where it was kept before", () => {
    localStorage.setItem("recipe-show-grams", "1");
    const state = createAppState(localStorage);
    expect(state.get(showGrams)).toBe(true);
    state.set(showGrams, "", false);
    expect(state.get(showGrams)).toBe(false);
  });
});

describe("a recipe's scale", () => {
  /** The recipe opened: a page of its own each time. */
  const visit = (slug: string, query = "") => {
    cleanup();
    search.value = query;
    render(
      <MultiplierProvider slug={slug}>
        <MultiplierInput />
      </MultiplierProvider>,
    );
    return screen.getByLabelText<HTMLInputElement>("Multiply");
  };
  const type = (value: string) =>
    fireEvent.change(screen.getByLabelText("Multiply"), { target: { value } });

  it("is there when the recipe is opened again, and is that recipe's", () => {
    expect(visit("pie").value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: /Double batch/ }));
    expect(visit("pie").value).toBe("2");
    expect(visit("soup").value).toBe("");
    visit("pie");
    type("");
    expect(visit("pie").value).toBe("");
  });

  it("is the link's until the reader changes it there", () => {
    visit("pie");
    type("3");
    expect(visit("pie", "scale=2").value).toBe("2");
    expect(visit("pie").value).toBe("3");
    visit("pie", "scale=2");
    type("4");
    expect(visit("pie", "scale=2").value).toBe("4");
    expect(visit("pie", "scale=1/2").value).toBe("1/2");
    expect(visit("pie").value).toBe("4");
    expect(visit("pie", "scale=lots").value).toBe("4");
  });

  it("ignores what is no number", () => {
    visit("pie");
    type("2");
    type("two");
    expect(visit("pie").value).toBe("2");
    expect(appState().get(recipeScale, "pie")).toEqual({
      input: "2",
      over: null,
    });
  });
});

describe("openingScale", () => {
  it("is what was set on the recipe, unless a link's own stands", () => {
    expect(openingScale(undefined, null)).toBeUndefined();
    expect(openingScale({ input: "2", over: null }, null)).toBe("2");
    expect(openingScale({ input: "2", over: "3" }, null)).toBe("2");
    expect(openingScale({ input: "2", over: null }, "3")).toBe("3");
    expect(openingScale({ input: "2", over: "3" }, "3")).toBe("2");
    expect(openingScale(undefined, "3")).toBe("3");
  });
});
