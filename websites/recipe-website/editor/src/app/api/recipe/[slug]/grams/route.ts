/**
 * `POST /api/recipe/<slug>/grams` — the recipe's lines given grams (51f):
 * `recipes grams --remote`. The body is `{paste?, model?, dryRun?}` — a
 * pasted metric list, whether the model is asked for what the paste and the
 * gram bank leave, and whether to write — and the answer is
 * `GramsRecipeResult` (each line's from → to, where its grams came from,
 * what was left). A write is one commit; a dry run is read-scoped.
 *
 * The model's grams are never written here, only answered as `suggested`
 * (every model-made change is approved by a person before it is saved: on
 * the edit page). Asking the model needs a write token all the same, dry
 * run or not: it spends a model's time, or Claude's money.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { gramsForRecipe } from "recipe-editor/controller/curation/gramsRecipe";
import { ForbiddenError } from "recipe-editor/controller/curation/errors";
import { parseInput } from "recipe-editor/controller/curation/schema";
import { MODEL_CHOICES } from "recipe-editor/controller/llm/modelChoice";
import { z } from "zod";

const GramsBodySchema = z.strictObject({
  paste: z.string().max(20_000).optional(),
  /** 61b: `true`, Settings' default; or `auto`, `local`, `claude`. */
  model: z.union([z.boolean(), z.enum(MODEL_CHOICES)]).optional(),
  dryRun: z.boolean().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    const body = parseInput(
      GramsBodySchema,
      (await readJsonBody(request, { optional: true })) ?? {},
    );
    if (body.model && ctx.scope !== "write") {
      throw new ForbiddenError(
        "This API token is read-only, and asking the model spends its time or money. Use a write token.",
      );
    }
    if (!body.dryRun && ctx.scope !== "write") {
      throw new ForbiddenError(
        "This API token is read-only, and this request writes. Pass dryRun, or use a write token.",
      );
    }
    const { slug } = await params;
    return Response.json(await gramsForRecipe(ctx, slug, body));
  } catch (error) {
    return errorResponse(error);
  }
}
