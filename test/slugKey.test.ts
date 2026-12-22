// `slugKey` is slugify 3.0.1 frozen in the repo (dependency wave 2e): every
// tag page, term, `tag:` search, alternative pick and fill-in key goes
// through it, so it must make exactly what slugify 3.0.1 made. The fixture
// was recorded once from the npm package — every transliteration-table
// entry, plus ligatures, ®, fractions, CJK, emoji, apostrophes, dashes,
// camelCase and real names — and is never regenerated.

import { describe, expect, it } from "vitest";

import fixture from "./fixtures/slugKeyV3.json";
import { slugKey } from "@discontent/cms/util/slugKey";

describe("slugKey is slugify 3.0.1, frozen", () => {
  it("has the recorded cases", () => {
    expect(fixture.cases.length).toBeGreaterThan(500);
  });

  it.each(fixture.cases as [string, string][])("%j → %j", (input, slug) => {
    expect(slugKey(input)).toBe(slug);
  });

  it("is a fixed point on its own output", () => {
    for (const [, slug] of fixture.cases as [string, string][]) {
      expect(slugKey(slug)).toBe(slug);
    }
  });

  it("refuses a non-string as slugify did", () => {
    expect(() => slugKey(undefined as unknown as string)).toThrow(TypeError);
  });
});
