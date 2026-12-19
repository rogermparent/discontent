// The Sort control's hook on TanStack Table (wave 2a moved it from v8's
// `useReactTable` to v9's `useTable` with only the sorting feature): each
// order, and relevance keeping the order it was given.

import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";

import {
  useSortedRecipes,
  type RecipeSort,
} from "recipe-website-common/components/RecipeSort";
import type { MassagedRecipeEntry } from "recipe-website-common/controller/data/read";

const recipes: MassagedRecipeEntry[] = [
  { slug: "b", name: "banana bread", date: 300 },
  { slug: "a", name: "Apple Pie", date: 100 },
  { slug: "c", name: "Cherry Clafoutis", date: 200 },
];

function slugs(sort: RecipeSort, input = recipes) {
  const { result } = renderHook(() => useSortedRecipes(input, sort));
  return result.current?.map((r) => r.slug);
}

describe("useSortedRecipes", () => {
  it("keeps the given order for relevance", () => {
    expect(slugs("relevance")).toEqual(["b", "a", "c"]);
  });

  it("sorts by name, case-insensitively", () => {
    expect(slugs("name")).toEqual(["a", "b", "c"]);
  });

  it("sorts by date, newest or oldest first", () => {
    expect(slugs("newest")).toEqual(["b", "c", "a"]);
    expect(slugs("oldest")).toEqual(["a", "c", "b"]);
  });

  it("answers undefined while there is no list", () => {
    const { result } = renderHook(() => useSortedRecipes(undefined, "name"));
    expect(result.current).toBeUndefined();
  });
});
