/**
 * `POST /api/recipe/<slug>/groups` — "Add groups from the source" for a
 * stored recipe, written nowhere (62n): `recipes fill <slug> --groups
 * --remote`. The body is `{model?}`; the answer is `FillGroupsResult` — the
 * groups its source page's card gives (else the model's grouping of its own
 * lines), what laying them did, and the patch `PUT /api/recipe/<slug>`
 * takes. The CLI writes that patch itself (a model's only with `--yes`).
 *
 * Authenticated although it writes nothing, as `/fill` is: it makes this
 * server fetch the recipe's source (and maybe run a model). A read token's
 * `model: "claude"` is 403, and its Auto or Settings' default never reaches
 * the Claude API (`claudeScopeRule`, 61b Db10).
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { corpusOf, runSpec } from "recipe-editor/controller/jobs/kinds";
import { parseInput } from "recipe-editor/controller/curation/schema";
import { MODEL_CHOICES } from "recipe-editor/controller/llm/modelChoice";
import { claudeScopeRule } from "recipe-editor/controller/llm/taskModel";
import { z } from "zod";

const GroupsBodySchema = z.strictObject({
  /** 61b: Auto, Local or Claude; unset, Settings' "AI model for other tasks". */
  model: z.enum(MODEL_CHOICES).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    const { slug } = await params;
    const { model } = parseInput(
      GroupsBodySchema,
      (await readJsonBody(request, { optional: true })) ?? {},
    );
    const scoped = claudeScopeRule(ctx.scope, model);
    /* A job (epic 37): the answer carries its `job` id. */
    return Response.json(
      await runSpec(
        {
          kind: "fill-groups",
          ...corpusOf(ctx),
          slug,
          ...(model ? { model } : {}),
          ...scoped,
        },
        { ctx },
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
