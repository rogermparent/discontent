/**
 * `POST /api/recipe/<slug>/nutrition` — the recipe's nutrition label (58b):
 * `recipes nutrition --remote`. The body is `{model?}`, whether the model
 * is asked about what the nutrition bank lacks; the answer is
 * `NutritionRecipeResult` (the label, its coverage, what is missing, and
 * with `model` the model's checked suggestions).
 *
 * Nothing is ever written here: a model's values reach the bank only
 * through the edit page's Keep and "Save to the bank" (D12). Asking the
 * model needs a write token all the same, since it spends a model's time
 * or Claude's money; the label alone is read-scoped.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { nutritionForRecipe } from "recipe-editor/controller/curation/nutritionRecipe";
import { ForbiddenError } from "recipe-editor/controller/curation/errors";
import { parseInput } from "recipe-editor/controller/curation/schema";
import { MODEL_CHOICES } from "recipe-editor/controller/llm/modelChoice";
import { z } from "zod";

const NutritionBodySchema = z.strictObject({
  /** 61b: `true`, Settings' default; or `auto`, `local`, `claude`. */
  model: z.union([z.boolean(), z.enum(MODEL_CHOICES)]).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    const body = parseInput(
      NutritionBodySchema,
      (await readJsonBody(request, { optional: true })) ?? {},
    );
    if (body.model && ctx.scope !== "write") {
      throw new ForbiddenError(
        "This API token is read-only, and asking the model spends its time or money. Use a write token.",
      );
    }
    const { slug } = await params;
    return Response.json(await nutritionForRecipe(ctx, slug, body));
  } catch (error) {
    return errorResponse(error);
  }
}
