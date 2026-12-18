import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILD_WISH_TEXT_MAX,
  BUILD_WISHES_MAX,
  COUNT_BOUNDS,
  PEOPLE_BOUNDS,
  SUGGEST_KINDS as CURATOR_KINDS,
  wishWords as curatorWishWords,
} from "../websites/recipe-website/editor/controller/agent/askComposer";
import {
  SUGGEST_BOUNDS,
  SUGGEST_KINDS,
  SUGGEST_WISH_TEXT_MAX,
  SUGGEST_WISHES_MAX,
  WISH_JUNK,
  wishWords,
} from "../websites/recipe-website/common/util/suggestPicker";

/*
 * 67b: the export's Suggestions copies the curator builder's kinds, bounds
 * and wish tidy (66b's `askComposer.ts`), since the export can't import the
 * editor's agent folder. This guard fails when either side moves alone. It
 * lives here, not under `editor/controller/agent/`, so it never marks a
 * change as a curator change.
 */

const COMPOSER = path.join(
  __dirname,
  "../websites/recipe-website/editor/controller/agent/askComposer.ts",
);

describe("67b: Suggestions keeps to the curator builder", () => {
  it("offers the same kinds, word for word", () => {
    expect([...SUGGEST_KINDS]).toEqual([...CURATOR_KINDS]);
  });

  it("bounds a week, dishes and people alike", () => {
    expect(SUGGEST_BOUNDS.week).toEqual(COUNT_BOUNDS.week);
    expect(SUGGEST_BOUNDS.dishes).toEqual(COUNT_BOUNDS.dishes);
    expect({
      min: SUGGEST_BOUNDS.people.min,
      max: SUGGEST_BOUNDS.people.max,
    }).toEqual(PEOPLE_BOUNDS);
    expect(SUGGEST_WISHES_MAX).toBe(BUILD_WISHES_MAX);
    expect(SUGGEST_WISH_TEXT_MAX).toBe(BUILD_WISH_TEXT_MAX);
  });

  it("tidies a wish with the same pattern", () => {
    const source = readFileSync(COMPOSER, "utf8");
    const written = /const WISH_JUNK = (\/.*\/[a-z]*);/.exec(source)?.[1];
    expect(written).toBe(String(WISH_JUNK));
    for (const text of [
      "chicken, and rice; no peas!",
      "2,000 kcal",
      "1.5 cups. greens?",
      "fish:\nsalmon",
      "  spaced   out  ",
      "x".repeat(80),
    ]) {
      expect(wishWords(text)).toBe(curatorWishWords(text));
    }
  });
});
