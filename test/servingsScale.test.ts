import { describe, expect, it } from "vitest";
import type { Recipe } from "recipe-website-common/controller/types";
import {
  SMALL_SCALES,
  servingsScale,
} from "recipe-website-common/util/servingsScale";
import {
  countedPieces,
  yieldReading,
} from "recipe-website-common/util/servings";
import { suggestExtra } from "recipe-website-common/util/suggestExtra";
import { parseScale } from "recipe-website-common/util/scale";

/*
 * 68s (Roger's f03): one "servings → a plan item's scale" rule, shared by
 * the curator's plans and the export's Suggestions. The curator's steps
 * (51b) plus Suggestions' piece floor (67b), narrowed in 68s's review: a
 * yield of counted pieces ("36 cookies") is never scaled under 1×; a whole
 * item (a pie, a pan, a loaf, a batch) cuts, so it scales down.
 */

describe("68s: servingsScale, the one scale rule", () => {
  /* [people (servings wanted), the yield's servings, pieces?, the scale]. */
  const TABLE: [number, number, boolean, string | undefined][] = [
    /* About one (within 10%): as written. */
    [4, 4, false, undefined],
    [9, 10, false, undefined],
    [11, 10, false, undefined],
    [4, 4, true, undefined],
    /* Under one: the nearest of 1/8 … 3/4. */
    [2, 4, false, "1/2"],
    [2, 8, false, "1/4"],
    [6, 8, false, "3/4"],
    [2, 6, false, "1/3"],
    [2, 3, false, "2/3"],
    [1, 8, false, "1/8"],
    [1, 6, false, "1/6"],
    [2, 5, false, "1/3"],
    [1, 48, false, "1/8"],
    /* … and never for counted pieces: made whole. */
    [2, 4, true, undefined],
    [6, 48, true, undefined],
    [2, 36, true, undefined],
    [1, 8, true, undefined],
    /* From one: the nearest quarter, at most 10. */
    [6, 4, false, "1.5"],
    [8, 4, false, "2"],
    [5, 4, false, "1.25"],
    [12, 8, false, "1.5"],
    [7, 4, false, "1.75"],
    [500, 1, false, "10"],
    /* Pieces scale up as anything does. */
    [80, 36, true, "2.25"],
    [72, 36, true, "2"],
    [12, 8, true, "1.5"],
  ];

  it.each(TABLE)(
    "%i servings of a yield of %i (pieces: %s) is %s",
    (people, yields, pieces, scale) => {
      expect(servingsScale(people, yields, { pieces })).toBe(scale);
    },
  );

  it("is as written with a number missing or not sane", () => {
    expect(servingsScale(2, undefined)).toBeUndefined();
    expect(servingsScale(undefined, 4)).toBeUndefined();
    expect(servingsScale(0, 4)).toBeUndefined();
    expect(servingsScale(2, 0)).toBeUndefined();
    expect(servingsScale(-2, 4)).toBeUndefined();
    expect(servingsScale(Number.NaN, 4)).toBeUndefined();
    expect(servingsScale(2, Number.POSITIVE_INFINITY)).toBeUndefined();
  });

  it("writes only scales a plan item and a recipe's ?scale= read", () => {
    for (let yields = 1; yields <= 48; yields++) {
      for (let people = 1; people <= 12; people++) {
        const scale = servingsScale(people, yields);
        if (scale === undefined) continue;
        expect(parseScale(scale), `${people} of ${yields}`).not.toBeNull();
        const value = parseScale(scale)!.valueOf();
        if (value < 1) {
          expect(SMALL_SCALES.map(([, text]) => text)).toContain(scale);
        } else {
          expect(value * 4).toBe(Math.round(value * 4));
          expect(value).toBeLessThanOrEqual(10);
        }
      }
    }
  });
});

describe("68s: one reading of counted pieces (yieldReading)", () => {
  /* [the yield as written, its count, read as counted pieces?]. "8 slices"
   * and "24 pieces" read as servings; a whole item is an estimate. */
  const YIELDS: [string, number | undefined, boolean][] = [
    ["8 servings", 8, false],
    ["Serves 4", 4, false],
    ["1 (9-inch) tart, 8 slices", 8, false],
    ["6", 6, false],
    ["36 cookies", 36, true],
    ["4 dozen cookies", 48, true],
    ["24 bars", 24, true],
    ["24 egg rolls", 24, true],
    ["12 cakes", 12, true],
    ["8 slices", 8, false],
    ["24 pieces", 24, false],
    ["One 9-inch pie", 8, false],
    ["2 loaves", 20, false],
    ["1 9x13-inch pan", 12, false],
    ["1 casserole", 8, false],
    ["Makes 1 batch", 8, false],
    ["1 quiche", 6, false],
    /* Not read at all (68s review: no noun added for it). */
    ["24 dumplings", undefined, false],
    ["1 big pot", undefined, false],
  ];

  it.each(YIELDS)("%s reads as %s (pieces: %s)", (text, count, pieces) => {
    const reading = yieldReading(text);
    expect(reading?.count).toBe(count);
    expect(countedPieces(reading)).toBe(pieces);
  });

  it("the export's baked pieces (67b) is the curator's reading", () => {
    for (const [text, count, pieces] of YIELDS) {
      const recipe: Recipe = {
        name: "A",
        date: 1,
        recipeYield: text,
        ingredients: [{ ingredient: "flour" }],
      };
      const extra = suggestExtra(recipe);
      expect(extra?.servings, text).toBe(count);
      expect(extra?.pieces === true, text).toBe(pieces);
    }
  });

  it("a batch of cookies: as written up to one batch, then by quarters", () => {
    const reading = yieldReading("36 cookies");
    const scale = (people: number) =>
      servingsScale(people, reading?.count, {
        pieces: countedPieces(reading),
      });
    expect(scale(2)).toBeUndefined();
    expect(scale(36)).toBeUndefined();
    expect(scale(72)).toBe("2");
    expect(scale(80)).toBe("2.25");
  });

  it("a whole item cuts: a 9x13 lasagna for 4 is a third, a pie for 2 a quarter", () => {
    const scale = (people: number, text: string) => {
      const reading = yieldReading(text);
      return servingsScale(people, reading?.count, {
        pieces: countedPieces(reading),
      });
    };
    expect(scale(4, "1 9x13-inch pan")).toBe("1/3");
    expect(scale(2, "One 9-inch pie")).toBe("1/4");
    expect(scale(4, "Makes 1 batch")).toBe("1/2");
    expect(scale(12, "1 9x13-inch pan")).toBeUndefined();
  });
});
