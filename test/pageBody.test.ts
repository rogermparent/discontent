// @vitest-environment node
//
// The half of a recipe its page's data leaves out, read off the page
// (`pageBody.ts`), and what "Re-read the page" compares (`sourceCompare.ts`).
// Every page here is made up.
import { describe, expect, it } from "vitest";
import {
  fullerHalves,
  pageHalves,
} from "../websites/recipe-website/common/util/pageBody";
import {
  missingHalf,
  type BodyHalf,
} from "../websites/recipe-website/common/util/recipeHalf";
import {
  mapRecipePage,
  parseRecipePage,
} from "../websites/recipe-website/common/util/importRecipeData";
import { editValuesOfRecipe } from "../websites/recipe-website/common/util/editRequest";
import { sourceDifferences } from "../websites/recipe-website/editor/controller/curation/sourceCompare";

const URL_ = "https://bakes.example/toffee-squares";

const data = (recipe: Record<string, unknown>) =>
  `<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: "Toffee Squares",
    ...recipe,
  })}</script>`;

const LINES = ["200 g flour", "100 g butter", "1 tin caramel"];

/** A page that numbers its steps itself, with menus and share links around. */
const PAGE = `<html><head>${data({ recipeIngredient: LINES })}</head><body>
  <nav><h2>Instructions</h2><ul><li>Not a step of any recipe here</li><li>Nor is this one either</li></ul></nav>
  <main><h1>Toffee Squares</h1>
  <h2>Share</h2><ul><li><a href="/f">Facebook</a></li><li><a href="/p">Pinterest</a></li></ul>
  <h2>Ingredients</h2><h3>For the base</h3>
  <ul><li><input type="checkbox"><label>200 g flour</label></li><li><label>100 g butter</label></li></ul>
  <h3>For the top</h3><ul><li><label>1 tin caramel</label></li></ul>
  <div><h2>Instructions</h2></div>
  <div><ol>
    <li><span>1</span><p>Heat the oven to 180&deg;C and line a tin.</p></li>
    <li><span>2</span><p>Rub the butter into the flour, then press it in.</p></li>
    <li><span>3</span><p>Bake for 20 minutes &amp; pour over the caramel.</p></li>
  </ol></div>
  <h2>Pin us!</h2><ul><li>We share new bakes there every week</li><li>Come and say hello to us there</li></ul>
  </main></body></html>`;

const map = (html: string) => mapRecipePage(URL_, parseRecipePage(html, URL_));

const pageHalf = (html: string, half: BodyHalf) => pageHalves(html)[half];

describe("the half a page's data leaves out", () => {
  it("knows a whole recipe, a half and none", () => {
    const ingredients = [{ ingredient: "1 egg" }];
    const instructions = [{ text: "Boil it." }];
    expect(missingHalf({ ingredients })).toBe("instructions");
    expect(missingHalf({ ingredients: [], instructions })).toBe("ingredients");
    expect(missingHalf({ ingredients, instructions })).toBeUndefined();
    expect(missingHalf({ ingredients, partial: true })).toBeUndefined();
    expect(missingHalf({})).toBeUndefined();
    expect(missingHalf(undefined)).toBeUndefined();
  });

  it("takes the steps under the page's own Instructions heading, without its numbers", () => {
    const mapped = map(PAGE);
    expect(mapped?.instructions).toBeUndefined();
    const read = pageHalf(PAGE, "instructions");
    expect(read).toMatchObject({ half: "instructions", count: 3 });
    expect(read?.instructions).toEqual([
      { text: "Heat the oven to 180°C and line a tin." },
      { text: "Rub the butter into the flour, then press it in." },
      { text: "Bake for 20 minutes & pour over the caramel." },
    ]);
  });

  it("takes the ingredients, groups as headings", () => {
    const recipe = pageHalf(PAGE, "ingredients");
    expect(recipe?.ingredients?.map(({ type }) => type)).toEqual([
      "heading",
      undefined,
      undefined,
      "heading",
      undefined,
    ]);
    expect(recipe?.ingredients?.[0].ingredient).toBe("For the base:");
    expect(recipe?.ingredients?.[1].ingredient).toContain("flour");
  });

  /** Bold names in paragraphs, a label again in bold, times between. */
  const THREE_WAYS = `<h2>Ingredients</h2><div>
      <p><strong>Batter</strong></p><p><strong>Servings:</strong> 4</p><p><strong>Ingredients:</strong></p>
      <ul><li>2 eggs</li><li>250 ml milk</li><li>120 g flour</li></ul>
      <p><strong>Lemon filling:</strong></p>
      <ul><li>3 lemons, juiced</li><li>80 g caster sugar</li></ul>
      <p><strong>Cheese filling:</strong></p>
      <ul><li>150 g gruyere, grated</li><li>4 slices ham</li><li>1 pinch nutmeg</li></ul></div>
    <h2>Directions</h2><div>
      <p><strong>Batter</strong></p><ol><li>Whisk the eggs into the milk.</li><li>Fold in the flour slowly.</li></ol>
      <p><strong>Lemon filling:</strong></p><ol><li>Simmer the lemon juice with the sugar.</li></ol></div>
    <h1>Comments</h1>`;

  it("reads groups named in bold, and no line of what sits between", () => {
    const page = pageHalves(THREE_WAYS);
    expect(page.ingredients?.count).toBe(8);
    expect(
      page.ingredients?.ingredients
        ?.filter(({ type }) => type === "heading")
        .map(({ ingredient }) => ingredient),
    ).toEqual(["Batter:", "Lemon filling:", "Cheese filling:"]);
    expect(page.instructions?.instructions).toMatchObject([
      { name: "Batter", instructions: [{}, {}] },
      { name: "Lemon filling", instructions: [{}] },
    ]);
  });

  it("knows a page's list that goes well past its data's", () => {
    const page = pageHalves(THREE_WAYS);
    const lines = (...texts: string[]) => ({
      ingredients: texts.map((ingredient) => ({ ingredient })),
    });
    expect(
      fullerHalves(lines("2 eggs", "250 ml milk", "120 g flour"), page),
    ).toMatchObject([{ half: "ingredients", count: 8, more: 5 }]);
    /* Another recipe's lines, or a list as long: nothing to offer. */
    expect(fullerHalves(lines("1 kg beef", "2 onions"), page)).toEqual([]);
    expect(
      fullerHalves({ ingredients: page.ingredients?.ingredients }, page),
    ).toEqual([]);
    /* The same list twice, in cups and in grams, is no longer. */
    expect(
      fullerHalves(
        lines("2 cups flour", "1 cup sugar", "3 tbsp butter"),
        pageHalves(`<h2>Ingredients</h2>
          <ul><li>2 cups flour</li><li>1 cup sugar</li><li>3 tbsp butter</li></ul>
          <ul><li>240 g flour</li><li>200 g sugar</li><li>45 g butter</li></ul>`),
      ),
    ).toEqual([]);
  });

  it("keeps step groups, and stops at the notes", () => {
    const html = `<h2>Method</h2>
      <h3>For the base</h3><ol><li>Rub the butter into the flour.</li><li>Press it into the tin.</li></ol>
      <h3>For the top</h3><ol><li>Warm the caramel in a pan.</li><li>Pour it over the base.</li></ol>
      <h3>Notes</h3><ul><li>It keeps for a week in a tin.</li><li>Cut it with a hot knife.</li></ul>`;
    expect(pageHalf(html, "instructions")?.instructions).toEqual([
      {
        name: "For the base",
        instructions: [
          { text: "Rub the butter into the flour." },
          { text: "Press it into the tin." },
        ],
      },
      {
        name: "For the top",
        instructions: [
          { text: "Warm the caramel in a pan." },
          { text: "Pour it over the base." },
        ],
      },
    ]);
  });

  it("reads numbered paragraphs, and a card's list without groups", () => {
    expect(
      pageHalf(
        `<h3>Directions:</h3><p>1. Heat the oven to 180.</p><p>Photo by Sam.</p><p>2. Bake until it is golden.</p>`,
        "instructions",
      )?.instructions,
    ).toEqual([
      { text: "Heat the oven to 180." },
      { text: "Bake until it is golden." },
    ]);
    expect(
      pageHalf(
        `<div class="wprm-recipe-container"><div class="wprm-recipe-instructions-container"><ul>
           <li>Heat the oven to 180.</li><li>Bake until it is golden.</li></ul></div></div>`,
        "instructions",
      )?.count,
    ).toBe(2);
    /* The microdata names the box, not each line. */
    expect(
      pageHalf(
        `<div itemprop="recipeInstructions"><ol><li itemprop="step">Heat the oven to 180.</li><li itemprop="step">Bake until it is golden.</li></ol></div>`,
        "instructions",
      )?.count,
    ).toBe(2);
  });

  it.each([
    [
      "loose paragraphs",
      "<h2>Method</h2><p>Heat the oven.</p><p>We love this one.</p>",
    ],
    [
      "only links",
      `<h2>Steps</h2><ul><li><a href="/a">How to line a baking tin</a></li><li><a href="/b">How to make a caramel</a></li></ul>`,
    ],
    [
      "a list further down",
      `<h2>Method</h2><p>Watch the video.</p><div><h2>More</h2><ul><li>Try our other lovely bakes</li><li>Tell us what you made</li></ul></div>`,
    ],
    [
      "two different lists",
      `<h2>Method</h2><ol><li>Heat the oven to 180.</li><li>Bake until it is golden.</li></ol>
       <h2>Method</h2><ol><li>Whisk the eggs with sugar.</li><li>Fold in the melted chocolate.</li></ol>`,
    ],
    [
      "an ingredient list under the wrong heading",
      `<h2>Preparation</h2><ul><li>200 g plain white flour</li><li>100 g cold salted butter</li></ul>`,
    ],
    [
      "a heading that says more",
      `<h2>Steps to a tidy kitchen</h2><ol><li>Clear the worktop before you begin.</li><li>Wash up as you go.</li></ol>`,
    ],
  ])("takes nothing from %s", (_what, html) => {
    expect(pageHalf(html, "instructions")).toBeUndefined();
  });

  it("maps steps that sit in sections inside one list", () => {
    const step = (text: string) => ({ "@type": "HowToStep", text });
    const mapped = map(
      data({
        recipeIngredient: LINES,
        recipeInstructions: {
          "@type": "ItemList",
          itemListElement: [
            {
              "@type": "HowToSection",
              name: "Base",
              itemListElement: [step("Press it in.")],
            },
            step("Pour over the caramel."),
          ],
        },
      }),
    );
    expect(mapped?.instructions).toEqual([
      { name: "Base", instructions: [{ text: "Press it in." }] },
      { text: "Pour over the caramel." },
    ]);
  });
});

describe("what a re-read compares", () => {
  const recipe = editValuesOfRecipe({
    description: "My own words.",
    recipeYield: "",
    prepTime: 10,
    cookTime: 20,
    ingredients: [{ ingredient: "200 g flour" }],
    instructions: [
      { text: "Rub it in.", uses: ["flour"] },
      { text: "Bake it, but not too long." },
    ],
    notes: ["Mine."],
  });

  it("lists what both say differently, and nothing either leaves empty", () => {
    const differences = sourceDifferences(recipe, {
      name: "Another name",
      recipeYield: "12 squares",
      prepTime: 10,
      cookTime: 25,
      ingredients: [{ ingredient: "200  g flour" }],
      instructions: [{ text: "Rub it in." }, { text: "Bake it." }],
      tags: ["theirs"],
    });
    expect(differences).toEqual([
      {
        field: "instructions",
        /* A step both have keeps what it uses. */
        value: [{ text: "Rub it in.", uses: ["flour"] }, { text: "Bake it." }],
      },
      { field: "cookTime", value: 25 },
    ]);
  });

  it("finds no difference in a step's uses, spacing or quote marks", () => {
    expect(
      sourceDifferences(
        { ...recipe, description: "It’s “good”" },
        {
          description: 'It\'s  "good"',
          instructions: [
            { text: "Rub it in." },
            { text: "Bake it, but not too long." },
          ],
        },
      ),
    ).toEqual([]);
  });
});
