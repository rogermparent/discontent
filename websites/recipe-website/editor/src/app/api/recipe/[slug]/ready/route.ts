/**
 * `POST /api/recipe/<slug>/ready` — "Get ready to cook" for a stored recipe,
 * written nowhere (65i): `recipes ready <slug> --remote`. The body is
 * `{model?}`; the answer is `ReadyProposal` — the groups (the source page's
 * card, else the recipe's own steps), the steps' uses, the empty prep and
 * cook times estimated, what the cook view will show, and the patch
 * `PUT /api/recipe/<slug>` takes. The shape of `/groups` (62n).
 *
 * Authenticated although it writes nothing: it makes this server fetch the
 * recipe's source and run a model. A read token's `model: "claude"` is 403,
 * and its Auto or Settings' default never reaches the Claude API
 * (`claudeScopeRule`, 61b Db10).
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

const ReadyBodySchema = z.strictObject({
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
      ReadyBodySchema,
      (await readJsonBody(request, { optional: true })) ?? {},
    );
    const scoped = claudeScopeRule(ctx.scope, model);
    /* A job (epic 37): the answer carries its `job` id. */
    return Response.json(
      await runSpec(
        {
          kind: "ready",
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
