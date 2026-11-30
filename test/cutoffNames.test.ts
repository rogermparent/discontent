// 53c: a cut-off ingredient name ("butterm") settled from the recipe's own
// words — the helper on its own (Dc1–Dc5 in agent-epic-53.md).

import { describe, expect, it } from "vitest";
import {
  builtInVocabulary,
  completeCutoffName,
  cutoffSuggestions,
  cutoffVocabulary,
  type CutoffRecipe,
} from "recipe-website-common/util/cutoffNames";

const doughnuts: CutoffRecipe = {
  ingredients: [
    "3 1/2 cups flour",
    "1/4 cup butterm, at room temperature",
    "2 eggs",
    "1 cup mashed potatoes",
  ],
  instructions: [
    { text: "Whisk the flour with the sugar." },
    { text: "Beat the eggs, then add the buttermilk and the potatoes." },
  ],
};

describe("completeCutoffName", () => {
  it("completes butterm from the steps, keeping the rest of the line", () => {
    expect(completeCutoffName(doughnuts.ingredients![1], doughnuts)).toEqual({
      status: "complete",
      word: "butterm",
      completion: "buttermilk",
      name: "buttermilk",
      text: "1/4 cup buttermilk, at room temperature",
      where: "steps",
      reason: "The recipe’s steps say buttermilk.",
    });
  });

  it("refuses a prefix that fits two words, and says which", () => {
    const recipe: CutoffRecipe = {
      ingredients: ["1/4 cup butte"],
      instructions: [
        { text: "Melt the butter." },
        { text: "Stir in the buttermilk." },
      ],
    };
    expect(completeCutoffName("1/4 cup butte", recipe)).toMatchObject({
      status: "none",
      why: "ambiguous",
      candidates: ["butter", "buttermilk"],
      reason:
        "“butte” fits both butter and buttermilk in the recipe: not one word.",
    });
  });

  it("an inflected form counts as its base, so it still makes two", () => {
    const recipe: CutoffRecipe = {
      ingredients: ["1/4 cup butte"],
      instructions: [
        { text: "Pour into a buttered pan." },
        { text: "Stir in the buttermilk." },
      ],
    };
    expect(completeCutoffName("1/4 cup butte", recipe)).toMatchObject({
      why: "ambiguous",
      candidates: ["butter", "buttermilk"],
    });
  });

  it("never completes a known name", () => {
    const recipe: CutoffRecipe = {
      ingredients: ["1/2 cup butter", "1 cup milk"],
      instructions: [{ text: "Add the buttermilk." }],
    };
    expect(completeCutoffName("1/2 cup butter", recipe)).toMatchObject({
      status: "none",
      why: "known",
    });
    expect(completeCutoffName("1 cup milk", recipe)).toMatchObject({
      why: "known",
    });
    /* The bank's names are known too, when the caller adds them. */
    const gochu: CutoffRecipe = {
      ingredients: ["2 tbsp gochu"],
      instructions: [{ text: "Whisk the gochujang into the oil." }],
    };
    expect(completeCutoffName("2 tbsp gochu", gochu)).toMatchObject({
      status: "complete",
      completion: "gochujang",
    });
    expect(
      completeCutoffName("2 tbsp gochu", gochu, {
        known: cutoffVocabulary(["gochu"]),
      }),
    ).toMatchObject({ why: "known" });
    /* Measured on the corpus: a real word the lists lacked (CUTOFF_KNOWN_EXTRA). */
    expect(
      completeCutoffName("3 lb pork butt / shoulder", {
        ingredients: ["3 lb pork butt / shoulder", "2 tbsp butter"],
        instructions: [{ text: "Rub the pork with the salt." }],
      }),
    ).toMatchObject({ why: "known" });
    expect(
      completeCutoffName("300 g pork mince", {
        ingredients: ["300 g pork mince", "2 cloves garlic, minced"],
      }),
    ).toMatchObject({ why: "known" });
  });

  it("a plural is the same word; a completion prefers the singular", () => {
    expect(
      completeCutoffName("2 egg", {
        ingredients: ["2 egg"],
        instructions: [{ text: "Beat the eggs." }],
      }),
    ).toMatchObject({ status: "none", why: "known" });
    /* An unknown word's plural is no completion either. */
    expect(
      completeCutoffName("1 cup quenepa", {
        ingredients: ["1 cup quenepa"],
        instructions: [{ text: "Peel the quenepas." }],
      }),
    ).toMatchObject({ why: "in-recipe" });
    /* "pota" → "potato": the singular, which the steps write too, wins over
     * the plural they write more (the 53c review). */
    expect(
      completeCutoffName("2 lb pota, peeled", {
        ingredients: ["2 lb pota, peeled"],
        instructions: [
          { text: "Boil the potatoes." },
          { text: "Mash the potatoes with a potato masher." },
        ],
      }),
    ).toMatchObject({
      status: "complete",
      completion: "potato",
      text: "2 lb potato, peeled",
    });
    /* Only the plural written: its singular, when that is the plural cut
     * short ("creams" → "cream"), else the plural as written. */
    expect(
      completeCutoffName("1 cup crea", {
        ingredients: ["1 cup crea"],
        instructions: [{ text: "Whisk the two creams together." }],
      }),
    ).toMatchObject({ completion: "cream", text: "1 cup cream" });
    expect(
      completeCutoffName("1 cup blueber", {
        ingredients: ["1 cup blueber"],
        instructions: [{ text: "Fold in the blueberries." }],
      }),
    ).toMatchObject({ completion: "blueberries" });
  });

  it("a word only in the title or description is not counted (Dc2)", () => {
    const recipe = {
      name: "Buttermilk Doughnuts",
      description: "Soft buttermilk doughnuts.",
      ingredients: ["1/4 cup butterm"],
      instructions: [{ text: "Fry the doughnuts." }],
    };
    expect(completeCutoffName("1/4 cup butterm", recipe)).toMatchObject({
      status: "none",
      why: "no-match",
    });
  });

  it("reads the notes and the other lines too, steps first", () => {
    expect(
      completeCutoffName("1/4 cup butterm", {
        ingredients: ["1/4 cup butterm"],
        notes: ["No buttermilk? Use milk with a spoon of lemon juice."],
      }),
    ).toMatchObject({
      completion: "buttermilk",
      where: "notes",
      reason: "The recipe’s notes say buttermilk.",
    });
    expect(
      completeCutoffName("1/4 cup butterm", {
        ingredients: ["1/4 cup butterm", "2 tbsp buttermilk powder"],
      }),
    ).toMatchObject({ completion: "buttermilk", where: "ingredients" });
  });

  it("the completion must name an ingredient (Dc4)", () => {
    /* "creamy" is a description, and "cream" was never written. */
    expect(
      completeCutoffName("1 cup crea", {
        ingredients: ["1 cup crea"],
        instructions: [{ text: "Beat until creamy." }],
      }),
    ).toMatchObject({
      status: "none",
      why: "not-an-ingredient",
      candidates: ["creamy"],
    });
    /* A word that is no ingredient anywhere. */
    expect(
      completeCutoffName("1 tsp bak", {
        ingredients: ["1 tsp bak"],
        instructions: [{ text: "Bake for 20 minutes." }],
      }),
    ).toMatchObject({ why: "not-an-ingredient" });
    /* The other lines' names count as ingredients. */
    expect(
      completeCutoffName("1 cup quen", {
        ingredients: ["1 cup quen", "2 quenepas, peeled"],
      }),
    ).toMatchObject({ status: "complete", completion: "quenepa" });
  });

  it("the recipe's own word, too short a word, and a heading propose nothing", () => {
    expect(
      completeCutoffName("1 cup masarep", {
        ingredients: ["1 cup masarep"],
        instructions: [{ text: "Mix the masarep; masarepa works too." }],
      }),
    ).toMatchObject({ why: "in-recipe" });
    expect(
      completeCutoffName("1 cup chocolate ch", {
        ingredients: ["1 cup chocolate ch"],
        instructions: [{ text: "Fold in the chocolate chips." }],
      }),
    ).toMatchObject({ why: "short" });
    expect(
      completeCutoffName(
        { ingredient: "For the buttermilk glaze", type: "heading" },
        doughnuts,
      ),
    ).toMatchObject({ why: "heading" });
  });

  it("is case-insensitive and keeps the line's case and markup", () => {
    expect(
      completeCutoffName("1/4 cup Butterm", {
        ingredients: ["1/4 cup Butterm"],
        instructions: [{ text: "Add the BUTTERMILK." }],
      }),
    ).toMatchObject({
      completion: "buttermilk",
      text: "1/4 cup Buttermilk",
    });
    const stored = '<Multiplyable baseNumber="1/4" /> cup butterm';
    expect(
      completeCutoffName(stored, {
        ingredients: [stored],
        instructions: [{ text: "Add the buttermilk." }],
      }),
    ).toMatchObject({
      text: '<Multiplyable baseNumber="1/4" /> cup buttermilk',
    });
  });

  it("completes the last word of a longer name (the corpus's one: white vin)", () => {
    const line = '<Multiplyable baseNumber="1" />Tbsp white vin';
    expect(
      completeCutoffName(line, {
        ingredients: ["1 cup white distilled vinegar", line],
        instructions: [{ text: "Heat sugar & vinegar in a saucepan." }],
      }),
    ).toMatchObject({
      status: "complete",
      name: "white vinegar",
      text: '<Multiplyable baseNumber="1" />Tbsp white vinegar',
      where: "steps",
    });
  });

  it("reads group steps and their names", () => {
    expect(
      completeCutoffName("1/4 cup butterm", {
        ingredients: ["1/4 cup butterm"],
        instructions: [
          {
            name: "Buttermilk glaze",
            instructions: [{ text: "Whisk until smooth." }],
          },
        ],
      }),
    ).toMatchObject({ completion: "buttermilk", where: "steps" });
  });
});

describe("the 53c review", () => {
  it("knows the bar's names: gin, rum and port are no cut-offs (finding 1)", () => {
    const buck: CutoffRecipe = {
      ingredients: ["2 oz gin", "4 oz ginger beer", "1 lime wedge"],
      instructions: [{ text: "Top with the ginger beer." }],
    };
    expect(completeCutoffName("2 oz gin", buck, { index: 0 })).toMatchObject({
      status: "none",
      why: "known",
    });
    expect(
      completeCutoffName("2 oz rum", {
        ingredients: ["2 oz rum", "1 oz RumChata"],
        instructions: [{ text: "Shake the rum and RumChata with ice." }],
      }),
    ).toMatchObject({ why: "known" });
    expect(
      completeCutoffName("1/2 cup port", {
        ingredients: ["1/2 cup port", "4 portobello mushrooms"],
        instructions: [{ text: "Deglaze the portobellos with the wine." }],
      }),
    ).toMatchObject({ why: "known" });
    const known = builtInVocabulary();
    for (const word of ["gin", "rum", "vodka", "tequila", "mezcal", "port"]) {
      expect(known.heads.has(word), word).toBe(true);
    }
  });

  it("writes the recipe's spelling: accents and inner capitals kept (finding 2)", () => {
    expect(
      completeCutoffName("4 oz gruy, grated", {
        ingredients: ["4 oz gruy, grated", "1 cup Gruyère cheese"],
        instructions: [{ text: "Sprinkle the Gruyère over the top." }],
      }),
    ).toMatchObject({
      status: "complete",
      completion: "Gruyère",
      text: "4 oz Gruyère, grated",
    });
    expect(
      completeCutoffName("2 jalap, seeded", {
        ingredients: ["2 jalap, seeded", "2 jalapeños"],
      }),
    ).toMatchObject({ completion: "jalapeño", text: "2 jalapeño, seeded" });
    /* A capital that only opens a sentence is no spelling. */
    expect(
      completeCutoffName("1/4 cup butterm", {
        ingredients: ["1/4 cup butterm"],
        instructions: [{ text: "Buttermilk: stir it well first." }],
      }),
    ).toMatchObject({ completion: "buttermilk", text: "1/4 cup buttermilk" });
  });

  it("completes every place the line writes the cut-off (finding 3)", () => {
    expect(
      completeCutoffName("1 cup butterm (or butterm substitute)", {
        ingredients: ["1 cup butterm (or butterm substitute)"],
        instructions: [{ text: "Add the buttermilk." }],
      }),
    ).toMatchObject({
      status: "complete",
      text: "1 cup buttermilk (or buttermilk substitute)",
    });
  });

  it("never completes past a known name (Dc9)", () => {
    expect(
      completeCutoffName("3 lb brisket flat", {
        ingredients: ["3 lb brisket flat"],
        instructions: [{ text: "Slice thin and serve on flatbread." }],
      }),
    ).toMatchObject({
      status: "none",
      why: "extends-name",
      reason:
        "“brisket” is already a name, and “brisket flatbread” is not one.",
    });
    /* Into another known name is fine: green onions are a name. */
    expect(
      completeCutoffName("4 green oni, sliced", {
        ingredients: ["4 green oni, sliced"],
        instructions: [{ text: "Scatter the onions on top." }],
      }),
    ).toMatchObject({ status: "complete", name: "green onion" });
  });
});

describe("cutoffSuggestions", () => {
  it("lists each line that has one, by place, with the line it is for", () => {
    expect(cutoffSuggestions(doughnuts)).toEqual([
      expect.objectContaining({
        index: 1,
        before: "1/4 cup butterm, at room temperature",
        text: "1/4 cup buttermilk, at room temperature",
      }),
    ]);
  });

  it("the vocabulary knows the words the site's lists know", () => {
    const known = builtInVocabulary();
    for (const word of ["butter", "buttermilk", "cream", "potato", "egg"]) {
      expect(known.heads.has(word), word).toBe(true);
    }
    expect(known.words.has("butterm")).toBe(false);
  });
});
