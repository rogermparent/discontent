// @vitest-environment node
//
// One change taken back out of a record that has moved on since.

import { describe, expect, it } from "vitest";
import { takeBack } from "../websites/recipe-website/editor/controller/curation/takeBack";

const before = {
  name: "Taco night",
  tags: ["dinner"],
  items: [{ recipe: "b", label: "Tue" }, { recipe: "a" }, { recipe: "b" }],
};
const after = {
  name: "Taco night",
  tags: ["dinner", "beans"],
  items: [{ recipe: "a", label: "Tue" }, { recipe: "a" }, { recipe: "a" }],
  former: ["b"],
};
const of = (now: object) => takeBack<object>(now, after, before);

describe("takeBack", () => {
  it("puts an untouched record back, and leaves one already back", () => {
    expect(of(after)).toEqual({ value: before, whole: true });
    expect(of(before)).toEqual({ value: before, whole: true });
  });

  it("keeps later edits beside it, neighbours included", () => {
    expect(
      of({
        ...after,
        name: "Taco Tuesday",
        tags: ["beans", "dinner", "quick"],
        note: "Double the beans.",
      }),
    ).toEqual({
      value: {
        name: "Taco Tuesday",
        tags: ["dinner", "quick"],
        items: before.items,
        note: "Double the beans.",
      },
      whole: true,
    });
  });

  it("finds a row again after others were added or moved", () => {
    const { value, whole } = of({
      ...after,
      items: [{ recipe: "c" }, { recipe: "a", label: "Tue" }, { recipe: "a" }],
    });
    expect(value).toMatchObject({
      items: [{ recipe: "c" }, { recipe: "b", label: "Tue" }, { recipe: "b" }],
    });
    expect(whole).toBe(true);
  });

  it("tells rows that read alike by where they stood", () => {
    const { value, whole } = of({
      ...after,
      items: [...after.items, { recipe: "c" }],
    });
    expect(value).toMatchObject({ items: [...before.items, { recipe: "c" }] });
    expect(whole).toBe(true);
  });

  it("looks into a row edited where it stood", () => {
    const { value, whole } = of({
      ...after,
      items: [{ recipe: "a", label: "Wed" }, { recipe: "a" }, { recipe: "a" }],
    });
    expect(value).toMatchObject({
      items: [{ recipe: "b", label: "Wed" }, { recipe: "a" }, { recipe: "b" }],
    });
    expect(whole).toBe(true);
  });

  it("leaves what both changed, and says so", () => {
    const items = [{ recipe: "a", label: "Fri" }];
    expect(of({ ...after, items })).toEqual({
      value: { name: "Taco night", tags: ["dinner"], items },
      whole: false,
    });
    expect(takeBack("now", "after", "before")).toEqual({
      value: "now",
      whole: false,
    });
  });
});
