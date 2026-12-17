/**
 * `GET /api/recipe/<slug>/variations` — what a plan row can pick of this
 * recipe (65k): its `choice` sets, then its "X or Y" ingredient lines, as
 * `{variations: VariationView[]}`. The group form's Variation selects read
 * it when a row's recipe is chosen; the read goes through `ingredientNames`,
 * which stays on the server.
 *
 * Read like `GET /api/recipe/<slug>` (the cached item read) — the same
 * reason that route cannot be unit-tested applies here (T17); the model it
 * answers with is `variationsOf(readVariations(recipe))`, tested on its own.
 */
import { NextResponse } from "next/server";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { readVariations } from "recipe-website-common/util/readChoices";
import {
  fillsOf,
  variationsOf,
} from "recipe-website-common/util/itemVariation";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  try {
    const recipe = await recipeItems.read(slug);
    if (!recipe) {
      return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
    }
    const choices = readVariations(recipe);
    /* 65k2: and its fill-ins, for the row's "Fill in" fields. */
    return NextResponse.json({
      variations: variationsOf(choices),
      fills: fillsOf(choices),
    });
  } catch (error) {
    console.error("Error reading a recipe's variations:", error);
    return NextResponse.json(
      { error: "Failed to read the recipe" },
      { status: 500 },
    );
  }
}
