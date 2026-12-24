import { describe, expect, it } from "vitest";
import {
  addSlugs,
  formatSelectHash,
  groupNameFromQuery,
  hiddenCount,
  keepExisting,
  orderPicks,
  parseSelectHash,
  recipeCount,
  selectHref,
  toggleSlug,
} from "recipe-website-common/components/SearchForm/selection";
import {
  appendSummary,
  recipesToAppend,
} from "recipe-website-common/util/groupChoices";

describe("65j selection in the URL hash", () => {
  it("reads Select on, with and without picks", () => {
    expect(parseSelectHash("")).toEqual({ active: false, slugs: [] });
    expect(parseSelectHash("#top")).toEqual({ active: false, slugs: [] });
    expect(parseSelectHash("#selected")).toEqual({ active: false, slugs: [] });
    expect(parseSelectHash("#select")).toEqual({ active: true, slugs: [] });
    expect(parseSelectHash("#select=")).toEqual({ active: true, slugs: [] });
    expect(
      parseSelectHash("#select=linzer-cookies,apricot-linzer-cookies"),
    ).toEqual({
      active: true,
      slugs: ["linzer-cookies", "apricot-linzer-cookies"],
    });
  });

  it("drops what can't be a slug, and repeats", () => {
    expect(
      parseSelectHash("#select=a,%3Cb%3E,../x,a,%E0%A4%A,,Bad,c-2").slugs,
    ).toEqual(["a", "c-2"]);
  });

  it("reads at most 500 parts and no slug past 200 characters", () => {
    const many = Array.from({ length: 600 }, (_, i) => `r${i}`);
    const read = parseSelectHash(`#select=${many.join(",")}`).slugs;
    expect(read).toHaveLength(500);
    expect(read.at(-1)).toBe("r499");
    const long = "a".repeat(201);
    expect(
      parseSelectHash(`#select=${"a".repeat(200)},${long},b`).slugs,
    ).toEqual(["a".repeat(200), "b"]);
    /* Repeats count once, in first-seen order. */
    expect(parseSelectHash("#select=b,a,b,a").slugs).toEqual(["b", "a"]);
  });

  it("writes nothing when off, and round-trips when on", () => {
    expect(formatSelectHash({ active: false, slugs: ["a"] })).toBe("");
    expect(formatSelectHash({ active: true, slugs: [] })).toBe("#select");
    const state = { active: true, slugs: ["b", "a"] };
    expect(formatSelectHash(state)).toBe("#select=b,a");
    expect(parseSelectHash(formatSelectHash(state))).toEqual(state);
  });
});

describe("65j selection rules", () => {
  it("toggles and adds in the order picked, each once", () => {
    expect(toggleSlug([], "a")).toEqual(["a"]);
    expect(toggleSlug(["a", "b"], "a")).toEqual(["b"]);
    expect(addSlugs(["b"], ["a", "b", "c"])).toEqual(["b", "a", "c"]);
  });

  it("71d: keeps every pick that is still a recipe, and counts those a search doesn't show", () => {
    const picks = ["a", "b", "c"];
    expect(keepExisting(picks, new Set(["a", "b", "c", "d"]))).toBe(picks);
    expect(keepExisting(picks, new Set(["c", "a"]))).toEqual(["a", "c"]);
    expect(hiddenCount(picks, ["c", "x", "a"])).toBe(1);
    expect(hiddenCount(picks, picks)).toBe(0);
    expect(hiddenCount(picks, [])).toBe(3);
  });

  it("71d: a term page's Select is its search with Select on", () => {
    const href = selectHref("/search?q=tag%3Acookies");
    expect(href).toBe("/search?q=tag%3Acookies#select");
    expect(parseSelectHash(new URL(href, "http://x").hash)).toEqual({
      active: true,
      slugs: [],
    });
  });

  it("orders a new group as shown: the page, then the results, then the rest", () => {
    /* Picked c, a, x, z; the page shows b, a, c (bands); x is past the reveal. */
    expect(
      orderPicks(["c", "a", "x", "z"], ["b", "a", "c"], ["a", "b", "c", "x"]),
    ).toEqual(["a", "c", "x", "z"]);
  });

  it("names the group from the query's words, else its term", () => {
    expect(groupNameFromQuery("linzer")).toBe("Linzer");
    expect(groupNameFromQuery("  linzer   cookies ")).toBe("Linzer cookies");
    expect(groupNameFromQuery('"linzer"')).toBe("Linzer");
    expect(groupNameFromQuery("", "Linzer cookies")).toBe("Linzer cookies");
    expect(groupNameFromQuery("", "cookies")).toBe("Cookies");
    expect(groupNameFromQuery("")).toBe("");
    expect(recipeCount(1)).toBe("1 recipe");
    expect(recipeCount(3)).toBe("3 recipes");
  });
});

describe("65j add to a group", () => {
  it("appends in order and skips what the group already names", () => {
    const items = [{ recipe: "first" }, { group: "sub" }, { recipe: "third" }];
    expect(
      recipesToAppend(items, ["second", "first", "sub", "second"]),
    ).toEqual({
      add: ["second", "sub"],
      skipped: ["first"],
    });
    expect(recipesToAppend(undefined, ["a"])).toEqual({
      add: ["a"],
      skipped: [],
    });
  });

  it("says what it did", () => {
    expect(appendSummary("Linzer", 2, 0)).toBe("Added 2 to Linzer");
    expect(appendSummary("Linzer", 2, 1)).toBe(
      "Added 2 to Linzer · 1 already in it",
    );
    expect(appendSummary("Linzer", 0, 1)).toBe("It was already in Linzer");
    expect(appendSummary("Linzer", 0, 3)).toBe("All 3 were already in Linzer");
  });
});
