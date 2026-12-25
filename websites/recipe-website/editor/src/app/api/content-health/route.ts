/**
 * `GET /api/content-health`: what the content points at that is not there,
 * the seat behind `recipes health` over `--remote`. Read-only.
 *
 * Signed in or with a read token, unlike a recipe's own page: it names files
 * nothing on the site shows.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { checkHealth } from "recipe-editor/controller/curation/health";
import { errorResponse } from "recipe-editor/controller/curation/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    return Response.json(
      await checkHealth(
        await requireCurationContext(request, { need: "read" }),
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
