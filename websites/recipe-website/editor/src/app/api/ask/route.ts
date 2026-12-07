/**
 * `POST /api/ask` `{question}` — Ask (43q): a question about the recipes
 * becomes the page that answers it, as `{url, label, page, …}`; when the
 * model can't say (none set up, a timeout, an answer naming a tag the site
 * lacks) the URL is the plain search for the question's words and
 * `fallback` says why. Always 200 with a URL for an authenticated caller.
 *
 * Signed in, or a token with the read scope (27b) — never a guest: the
 * model's time is the operator's. A read: nothing is written, no job is
 * made, and the export has no such route (D1).
 *
 * 61b: an optional `model` — `auto`, `local` or `claude` — picks who
 * answers; unset, Settings' "AI model for other tasks". Auto is the local
 * model while the GPU is free and Claude when it is busy, decided per
 * request with no job (Db6); the answer's `modelUsed` says who and why.
 * Auto's look at the GPU stops with the request (its `signal`), and its
 * `/api/ps` read is bounded by `PLACEMENT_TIMEOUT_MS`. A read token may not
 * spend the Claude API (Db10): its `model: "claude"` is 403, and its Auto
 * never routes to Claude (`claudeScopeRule`).
 *
 * Thin, per T17: validate, call `controller/ask`, answer through
 * `errorResponse`.
 */
import { z } from "zod";
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { parseInput } from "recipe-editor/controller/curation/schema";
import { ask } from "recipe-editor/controller/ask/ask";
import { ASK_QUESTION_MAX } from "recipe-editor/controller/ask/answer";
import { MODEL_CHOICES } from "recipe-editor/controller/llm/modelChoice";
import { withChosenModel } from "recipe-editor/controller/llm/agentContext";
import { chosenOf, decisionAfter } from "recipe-editor/controller/llm/aiModels";
import {
  claudeScopeRule,
  decideTaskModel,
  modelUsedOf,
} from "recipe-editor/controller/llm/taskModel";

const AskRequestSchema = z
  .object({
    question: z.string().trim().min(1).max(ASK_QUESTION_MAX),
    model: z.enum(MODEL_CHOICES).optional(),
  })
  .strict();

export async function POST(request: Request) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    const { question, model } = parseInput(
      AskRequestSchema,
      await readJsonBody(request),
    );
    const scoped = claudeScopeRule(ctx.scope, model);
    const decision = await decideTaskModel(
      {
        task: "ask",
        ...(model ? { choice: model } : {}),
        ...scoped,
      },
      { signal: request.signal },
    );
    const asking = () =>
      ask({ contentDirectory: ctx.contentDirectory }, question, {
        signal: request.signal,
        /* A decision of no model (a read token on a Claude-only editor)
         * asks none — not `llmConfig()`'s Claude (Db10). */
        ...(decision ? { config: decision.config ?? null } : {}),
      });
    if (!decision) return Response.json(await asking());
    /* 62b: Auto's local model, should the GPU have no room for it at the
     * load, answers with Claude instead (or the plain search says why). */
    const chosen = chosenOf(decision);
    const answer = await withChosenModel(chosen, asking);
    return Response.json({
      ...answer,
      modelUsed: modelUsedOf(decisionAfter(decision, chosen)),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
