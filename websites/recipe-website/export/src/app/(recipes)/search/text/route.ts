import { getSearchCorpus } from "recipe-website-common/controller/data/read";
import {
  readRecipeTexts,
  recipeTextDocument,
} from "recipe-website-common/controller/data/readRecipeTexts";

// Baked at build time under `output: "export"`, as `search/all` is.
export const dynamic = "force-static";

/**
 * Each recipe's steps and notes (71a), matching the editor's route — the
 * reasoning is in that file.
 */
export async function GET() {
  const { recipes } = await getSearchCorpus();
  return Response.json(
    recipeTextDocument(await readRecipeTexts(recipes.map(({ slug }) => slug))),
  );
}
