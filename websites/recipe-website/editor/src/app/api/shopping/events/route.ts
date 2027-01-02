/**
 * `GET /api/shopping/events` — hear that a shopping list changed, as
 * server-sent events, so a list open on two phones shows on each what the
 * other ticks (`docs/shopping-live.md`). Signed-in or token-scoped like
 * `/api/shopping`; `?list=<id|name>` names the list (the main list without
 * one).
 *
 * - `event: version`, its data the list's version: once when it opens, and
 *   again each time anything `/shopping` reads for the list has changed,
 *   whoever wrote it. The page reads the list itself when the version is not
 *   the one it shows.
 * - `event: here`, its data how many pages have the list in view, this one
 *   counted: as it opens, and when one comes or goes.
 * - `event: ping` every 20 s, so a page can tell a dead line.
 *
 * It ends by itself after ten minutes; the page opens another.
 */
import { requireShoppingContext } from "recipe-editor/controller/apiContext";
import { errorResponse } from "recipe-editor/controller/curation/http";
import { shoppingEventStream } from "recipe-editor/controller/shoppingEvents";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const ctx = await requireShoppingContext(request, { need: "read" });
    return await shoppingEventStream(ctx, request.signal);
  } catch (error) {
    return errorResponse(error);
  }
}
