// What the export's `<script type="application/ld+json">` carries (26d): the
// lists it always had, plus the description, yield, ISO-8601 times, video and
// — for a drink — its category and method.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  RecipeJsonLD,
  buildRecipeJsonLD,
  serializeJsonLD,
} from "recipe-website-common/components/View/JsonLD";
import type { Recipe } from "recipe-website-common/controller/types";
import {
  minutesToDuration,
  parseDurationToMinutes,
} from "recipe-website-common/util/isoDuration";

const ROOT = "https://recipes.example.com";
beforeEach(() => vi.stubEnv("ROOT_URL", ROOT));
afterEach(() => vi.unstubAllEnvs());

describe("minutesToDuration", () => {
  it("writes hours and minutes, dropping a zero part", () => {
    expect(minutesToDuration(90)).toBe("PT1H30M");
    expect(minutesToDuration(45)).toBe("PT45M");
    expect(minutesToDuration(120)).toBe("PT2H");
  });

  it("is undefined for nothing, zero and nonsense", () => {
    expect(minutesToDuration(undefined)).toBeUndefined();
    expect(minutesToDuration(0)).toBeUndefined();
    expect(minutesToDuration(Number.NaN)).toBeUndefined();
  });

  it("round-trips through the importer's parser", () => {
    for (const minutes of [5, 60, 95, 600]) {
      expect(parseDurationToMinutes(minutesToDuration(minutes))).toBe(minutes);
    }
  });
});

describe("buildRecipeJsonLD", () => {
  const stew: Recipe = {
    name: "Stew",
    date: 0,
    description: "A **slow** stew.\n\nServe it hot.",
    recipeYield: "4 bowls",
    prepTime: 20,
    cookTime: 90,
    ingredients: [{ ingredient: "1 onion" }],
    instructions: [{ text: "Simmer." }],
  };

  it("never guesses an address: without one, paths stay the page's own", () => {
    vi.stubEnv("ROOT_URL", "");
    expect(buildRecipeJsonLD(stew, "/img/stew.jpg").image).toBe(
      "/img/stew.jpg",
    );
  });

  it("carries the day, the source's author and the page's own label", () => {
    const jsonLD = buildRecipeJsonLD(
      {
        ...stew,
        date: Date.UTC(2026, 9, 14, 12),
        source: { url: "https://example.com/stew", author: "A. Cook" },
        nutrition: {
          source: "page",
          servingSize: "1 bowl",
          perServing: { kcal: 320, fat: 12.5, sodium: 640, fiber: 0.5 },
          lessThan: { fiber: true },
          readAt: 0,
        },
      },
      undefined,
    );
    expect(jsonLD).toMatchObject({
      datePublished: "2026-10-14",
      author: { "@type": "Person", name: "A. Cook" },
      nutrition: {
        "@type": "NutritionInformation",
        servingSize: "1 bowl",
        calories: "320 calories",
        fatContent: "12.5 g",
        sodiumContent: "640 mg",
        fiberContent: "<1 g",
      },
    });
  });

  it("leaves out a label from before 58c, which has no `perServing`", () => {
    const old = { calories: "410 kcal" } as unknown as Recipe["nutrition"];
    const jsonLD = buildRecipeJsonLD({ ...stew, nutrition: old }, undefined);
    expect(jsonLD).toMatchObject({ name: "Stew" });
    expect(jsonLD).not.toHaveProperty("nutrition");
  });

  it("carries the description, yield and ISO-8601 times", () => {
    const jsonLD = buildRecipeJsonLD(stew, "/img/stew.jpg");
    expect(jsonLD).toMatchObject({
      "@type": "Recipe",
      name: "Stew",
      image: `${ROOT}/img/stew.jpg`,
      description: "A slow stew. Serve it hot.",
      recipeYield: "4 bowls",
      prepTime: "PT20M",
      cookTime: "PT1H30M",
      /* No stored total: prep + cook, as the page shows it. */
      totalTime: "PT1H50M",
    });
    expect("recipeCategory" in jsonLD).toBe(false);
    expect("cookingMethod" in jsonLD).toBe(false);
    expect("video" in jsonLD).toBe(false);
  });

  it("omits what the recipe does not have, the image included", () => {
    const jsonLD = buildRecipeJsonLD({ name: "Toast", date: 0 }, undefined);
    for (const key of [
      "image",
      "description",
      "recipeYield",
      "prepTime",
      "cookTime",
      "totalTime",
    ]) {
      expect(key in jsonLD).toBe(false);
    }
  });

  it("makes a drink a Drink, with its method", () => {
    const jsonLD = buildRecipeJsonLD(
      {
        name: "Daiquiri",
        date: 0,
        totalTime: 5,
        drink: { method: "shake", glass: "coupe" },
      },
      undefined,
    );
    expect(jsonLD).toMatchObject({
      recipeCategory: "Drink",
      cookingMethod: "shake",
      totalTime: "PT5M",
    });
  });

  it("names a drink with no method only by category", () => {
    const jsonLD = buildRecipeJsonLD(
      { name: "Highball", date: 0, drink: { glass: "highball" } },
      undefined,
    );
    expect(jsonLD).toMatchObject({ recipeCategory: "Drink" });
    expect("cookingMethod" in jsonLD).toBe(false);
  });

  it("carries a video, made absolute when it is an upload", () => {
    expect(
      buildRecipeJsonLD(stew, undefined, "https://www.youtube.com/watch?v=x")
        .video,
    ).toEqual({
      "@type": "VideoObject",
      name: "Stew",
      contentUrl: "https://www.youtube.com/watch?v=x",
    });
    expect(
      buildRecipeJsonLD(stew, undefined, "/uploads/recipe/stew/uploads/s.mp4")
        .video,
    ).toMatchObject({
      contentUrl: `${ROOT}/uploads/recipe/stew/uploads/s.mp4`,
    });
  });
});

/* The inline script must never close early (stored XSS via a recipe name). */
describe("serializeJsonLD", () => {
  const hostile: Recipe = {
    name: 'Pie</script><script>alert("x")</script>',
    date: 0,
    description: "A & B <b>bold</b>",
    ingredients: [{ ingredient: "1 </SCRIPT> crust" }],
  };

  it("escapes <, > and & and still parses to the same object", () => {
    const jsonLD = buildRecipeJsonLD(hostile, undefined);
    const text = serializeJsonLD(jsonLD);
    expect(text).not.toMatch(/[<>&]/);
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(jsonLD)));
  });

  it("renders one script element whose body cannot end the tag", () => {
    const html = renderToStaticMarkup(
      createElement(RecipeJsonLD, { recipe: hostile }),
    );
    expect(html.match(/<\/script>/gi)).toHaveLength(1);
    expect(html.match(/<script/gi)).toHaveLength(1);
    const body = html.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "");
    expect(JSON.parse(body).name).toBe(hostile.name);
  });
});
