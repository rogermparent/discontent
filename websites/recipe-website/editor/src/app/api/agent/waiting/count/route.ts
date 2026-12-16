/**
 * `GET /api/agent/waiting/count` — how many held changes wait on you (65h):
 * `{pending, runs}`, the number `/api/agent/waiting` lists as `pending`,
 * counted without building its items (`curatorWaitingCount`: one job list,
 * the run summaries kept per transcript size, and each run's review file
 * kept until it moves), so the installed app's icon badge can ask every few
 * minutes, on a Pi too. Read scope; nothing is written.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { errorResponse } from "recipe-editor/controller/curation/http";
import { curatorWaitingCount } from "recipe-editor/controller/agent/waitingCount";

export async function GET(request: Request) {
  try {
    await requireCurationContext(request, { need: "read" });
    return Response.json(await curatorWaitingCount(), {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
