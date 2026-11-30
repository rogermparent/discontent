/**
 * `/api/shopping/refresh` — "Refresh from the recipes" (52d): each
 * recipe-sourced line on the list read again from its recipe as it is now,
 * under the same item id and at the same scale. Signed-in or token-scoped
 * like `/api/shopping`; `?list=<id|name>` names the list (the main list
 * without one).
 *
 * - `GET` → what a refresh would change, written nowhere (a dry run):
 *   `{updated, removed, missing, rewritten, sourced, summary, items,
 *   changed: false, dryRun: true}`.
 * - `POST` (`{list?}`, or no body) refreshes — one commit, none when nothing changed —
 *   and answers the same shape with `changed` and the list's `items`.
 *
 * Thin, per T17: authenticate, parse, call `controller/curation/shopping`,
 * answer through `errorResponse`.
 */
import { requireShoppingContext } from "recipe-editor/controller/apiContext";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { refreshShopping } from "recipe-editor/controller/curation/shopping";

export async function GET(request: Request) {
  try {
    const ctx = await requireShoppingContext(request, { need: "read" });
    return Response.json(await refreshShopping(ctx, { dryRun: true }));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShoppingContext(request);
    const body = await readJsonBody(request, { optional: true });
    return Response.json(await refreshShopping(ctx, body ?? {}));
  } catch (error) {
    return errorResponse(error);
  }
}
