import Fraction from "fraction.js";
import { describe, expect, it } from "vitest";
import {
  pickVoice,
  speakable,
  stepAloud,
} from "recipe-website-common/util/cookAloud";

/* What the cook view says for a step (`docs/cook-aloud.md`). */

describe("speakable", () => {
  it.each([
    [
      "Bake at 350°F (175°C) for 25-30 minutes.",
      "Bake at 350 degrees for 25 to 30 minutes.",
    ],
    ["Bake at 350 °F/180 °C for 1 hr.", "Bake at 350 degrees for 1 hour."],
    ["Heat to 63°C.", "Heat to 63 degrees Celsius."],
    ["1 1/2 cups flour", "1 and a half cups flour"],
    ["1½ cups flour", "1 and a half cups flour"],
    ["1/2 cup sugar", "a half cup sugar"],
    ["¾ tsp. salt", "three quarters teaspoon salt"],
    ["1-1/2 tsp salt", "1 and a half teaspoons salt"],
    [
      "Heat to 350°F. Add 2 tbsp. Stir.",
      "Heat to 350 degrees. Add 2 tablespoons. Stir.",
    ],
    ["Cut 4 in half", "Cut 4 in half"],
    ['An 8" pan, or 9-in. round', "An 8 inch pan, or 9 inch round"],
    ["2 tbsp butter", "2 tablespoons butter"],
    ["1 Tbsp butter", "1 tablespoon butter"],
    ["2 tbsp. butter", "2 tablespoons butter"],
    ["1 lb ground beef", "1 pound ground beef"],
    ["12 oz beef", "12 ounces beef"],
    ["200g flour", "200 grams flour"],
    ["Pour into a 9x13-inch pan.", "Pour into a 9 by 13-inch pan."],
    ["1/4-1/2 cup milk", "a quarter to a half cup milk"],
    ["2 eggs (large), beaten", "2 eggs, large, beaten"],
    ["Salt & pepper", "Salt and pepper"],
    ["Add in 2 batches", "Add in 2 batches"],
    ["1 can tomatoes", "1 can tomatoes"],
    ["Chill 2 hours", "Chill 2 hours"],
    ["About 10 to taste", "About 10 to taste"],
  ])("%s", (written, said) => {
    expect(speakable(written)).toBe(said);
  });
});

describe("stepAloud", () => {
  const step = {
    number: 2,
    of: 3,
    name: "The filling",
    text: 'Whisk in <Multiplyable baseNumber="1/2" /> cup of the sugar. Cook for **10 minutes**, stirring.',
    lines: ['<Multiplyable baseNumber="3/4" /> cup sugar', "1 pinch salt"],
  };

  it("says where it is, the step a sentence at a time, and what it uses", () => {
    expect(stepAloud(step, {})).toEqual([
      "Step 2 of 3.",
      "The filling.",
      "Whisk in a half cup of the sugar.",
      "Cook for 10 minutes, stirring.",
      "For this step:",
      "three quarters cup sugar.",
      "1 pinch salt.",
    ]);
  });

  it("says the amounts at the scale on the screen", () => {
    const said = stepAloud(step, { multiplier: new Fraction(2) });
    expect(said).toContain("Whisk in 1 cup of the sugar.");
    expect(said).toContain("1 and a half cup sugar.");
  });

  it("says so at the last", () => {
    expect(
      stepAloud({ number: 3, of: 3, text: "Serve.", lines: [] }, {}),
    ).toEqual(["Last step.", "Serve."]);
  });

  it("keeps a decimal whole", () => {
    expect(
      stepAloud(
        { number: 1, of: 2, text: "Add 1.5 cups. Stir.", lines: [] },
        {},
      ),
    ).toEqual(["Step 1 of 2.", "Add 1.5 cups.", "Stir."]);
  });
});

describe("pickVoice", () => {
  const voice = (lang: string, localService: boolean, isDefault = false) => ({
    lang,
    localService,
    default: isDefault,
    voiceURI: `${lang} ${localService}`,
  });

  it("is only ever one on the device, in the page's language", () => {
    const online = voice("en-US", false, true);
    expect(pickVoice([online], "en")).toBeUndefined();
    expect(pickVoice([voice("de-DE", true, true)], "en")).toBeUndefined();
    const first = voice("en_GB", true);
    const own = voice("en_US", true, true);
    expect(pickVoice([online, first, own], "en")).toBe(own);
    expect(pickVoice([online, first], "")).toBe(first);
  });
});
