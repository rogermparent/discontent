/**
 * `POST /api/inspect` — read a page the way `import` would, write nothing (26b).
 *
 * The body is `{url, llm?, model?}`; the answer is `InspectResult`: the mapped import,
 * a create-ready `draft`, the raw Recipe node, the page's SEO metadata, its
 * ranked images and, for a video host, yt-dlp's metadata. `llm` is the local
 * model's mode (36b): `auto` (default), `force` or `off`; `model` (61a) which
 * model reads it — `auto`, `local` or `claude` — Settings' default unset.
 *
 * Authenticated although it writes nothing: it makes this server fetch an
 * arbitrary URL (and run yt-dlp on one), which is not a door to leave open to
 * guests the way the public reads are. A read token's page is read by the
 * local model or none, never the Claude API (`claudeScopeRule`). A URL the SSRF guard refuses — a
 * local or private address, or a name that resolves to one — answers 422
 * `url_refused` before a job starts (46a).
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { assertFetchableUrl } from "recipe-editor/controller/guardedFetch";
import { ValidationError } from "recipe-editor/controller/curation/errors";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { runSpec } from "recipe-editor/controller/jobs/kinds";
import { parseInput } from "recipe-editor/controller/curation/schema";
import { LLM_MODES } from "recipe-editor/controller/llm/mode";
import { claudeScopeRule } from "recipe-editor/controller/llm/taskModel";
import { MODEL_CHOICES } from "recipe-editor/controller/llm/modelChoice";
import { z } from "zod";

const InspectBodySchema = z.strictObject({
  url: z.string().min(1, "inspect needs a url"),
  llm: z.enum(LLM_MODES).optional(),
  /* 61a: which model reads it; unset, Settings' default. */
  model: z.enum(MODEL_CHOICES).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    const { url, ...options } = parseInput(
      InspectBodySchema,
      await readJsonBody(request),
    );
    if (!URL.canParse(url)) {
      throw new ValidationError(`"${url}" is not a URL`);
    }
    /* Spending on the Claude API needs a write token (61b Db10). */
    const scoped = claudeScopeRule(ctx.scope, options.model);
    await assertFetchableUrl(url);
    /* A job (epic 37): the answer carries its `job` id. */
    return Response.json(
      await runSpec({
        kind: "inspect",
        url,
        ...(options.llm ? { llm: options.llm } : {}),
        ...(options.model ? { model: options.model } : {}),
        ...scoped,
      }),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
