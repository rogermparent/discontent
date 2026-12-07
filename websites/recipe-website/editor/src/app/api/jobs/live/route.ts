/**
 * `GET /api/jobs/live` — `{running, queued, needsYou}`: how many jobs run
 * and wait now, for the masthead's live chip (48c), and (62m) how many
 * pasted links wait for the person. Reads the last day's records only.
 * Curation auth, read scope.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { errorResponse } from "recipe-editor/controller/curation/http";
import { liveJobCounts } from "recipe-editor/controller/jobs/views";
import { linksNeedingYou } from "recipe-editor/controller/linkBatch";

export async function GET(request: Request) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    /* 62m: and the pasted links held for the person (the chip says so). */
    const [counts, needYou] = await Promise.all([
      liveJobCounts(),
      linksNeedingYou(ctx.contentDirectory).catch(() => undefined),
    ]);
    return Response.json(
      { ...counts, needsYou: needYou?.count ?? 0 },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
