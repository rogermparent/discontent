/**
 * `GET /api/agent/waiting` — `/curator`'s "Waiting on you" (65e, Roger's
 * x01 and x04): every held change still waiting across the recent
 * conversations (`WAITING_RUNS_MAX`), grouped by the line of the ask that
 * held it, with each pick's reason, musts met and missed, and — where its
 * slug is taken by a recipe of yours — that recipe beside it; the
 * conversations still working; and what was decided in the last day
 * (`curatorWaiting`). Read scope; nothing is written. A decision goes to
 * the conversation's own `POST /api/agent/<run>/review`.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { errorResponse } from "recipe-editor/controller/curation/http";
import { curatorWaiting } from "recipe-editor/controller/agent/waiting";

export async function GET(request: Request) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    return Response.json(
      await curatorWaiting({ contentDirectory: ctx.contentDirectory }),
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
