/**
 * `/api/nutrition-backfill` (59b, Roger's c04): `recipes nutrition-backfill
 * --remote` — the source pages' own nutrition labels for the recipes with
 * none, run by the editor as a `nutrition-backfill` job, so a long apply
 * takes the editor's own write lock and site queue and never fights them
 * (epic 33's trap).
 *
 * - `POST {apply?, limit?, resume?, seed?}` starts the job and answers
 *   `{job, stored}` at once (202). Without `apply` it is 58c's dry run and
 *   writes nothing (a read token will do); with it the labels found are
 *   written, one commit per 25 (a write token).
 * - `GET ?job=<id>` follows one: `{job, status, live, result?, error?}`.
 */
import { z } from "zod";
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import {
  ForbiddenError,
  ValidationError,
} from "recipe-editor/controller/curation/errors";
import { parseInput } from "recipe-editor/controller/curation/schema";
import { corpusOf, startSpec } from "recipe-editor/controller/jobs/kinds";
import { keepUnstored } from "recipe-editor/controller/jobs/unstored";
import { getJobView } from "recipe-editor/controller/jobs/views";

const BackfillBodySchema = z.strictObject({
  apply: z.boolean().optional(),
  limit: z.number().int().min(1).max(10_000).optional(),
  resume: z.boolean().optional(),
  seed: z.number().int().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    const body = parseInput(
      BackfillBodySchema,
      (await readJsonBody(request, { optional: true })) ?? {},
    );
    if (body.apply && ctx.scope !== "write") {
      throw new ForbiddenError(
        "This API token is read-only, and --apply writes the labels. Use a write token.",
      );
    }
    if (body.resume && !body.apply) {
      throw new ValidationError("--resume carries on an apply: add --apply.");
    }
    const { job, stored, done } = await startSpec(
      {
        kind: "nutrition-backfill",
        ...corpusOf(ctx),
        ...(body.apply ? { apply: true } : {}),
        ...(body.limit !== undefined ? { limit: body.limit } : {}),
        ...(body.resume ? { resume: true } : {}),
        ...(body.seed !== undefined ? { seed: body.seed } : {}),
      },
      { ctx },
    );
    keepUnstored(job, done);
    return Response.json({ job, stored }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET(request: Request) {
  try {
    await requireCurationContext(request, { need: "read" });
    const id = new URL(request.url).searchParams.get("job") ?? "";
    if (!id) throw new ValidationError("Say which job: ?job=<id>.");
    const view = await getJobView(id);
    if (view.meta.kind !== "nutrition-backfill") {
      throw new ValidationError(
        `Job ${view.job} is a ${view.meta.kind} job, not a nutrition backfill.`,
      );
    }
    const { meta } = view;
    return Response.json(
      {
        job: view.job,
        status: meta.status,
        live: view.live,
        ...(meta.result !== undefined ? { result: meta.result } : {}),
        ...(meta.error ? { error: meta.error } : {}),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
