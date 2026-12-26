/**
 * `GET /api/cooking/events`: hear that the cooking changed on another screen,
 * as server-sent events (`event: version`, and `ping` every 20 s). It says
 * nothing of what is cooking: the page reads that itself (`POST /api/cooking`).
 */
import { requireCookingUser } from "recipe-editor/controller/cooking/request";
import { watchCooking } from "recipe-editor/controller/cooking/watch";
import { errorResponse } from "recipe-editor/controller/curation/http";
import { versionStream } from "recipe-editor/controller/versionStream";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireCookingUser(request);
    return await versionStream(request.signal, (hear) =>
      watchCooking(user, hear),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
