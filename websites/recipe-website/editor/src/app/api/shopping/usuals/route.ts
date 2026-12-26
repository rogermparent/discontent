/**
 * `GET /api/shopping/usuals` — `/shopping`'s usuals, what else is typed most
 * weeks, and what was just bought (`docs/shopping-usuals.md`). Signed-in or
 * token-scoped like `/api/shopping`.
 *
 * A route rather than a server action: the browser runs those one at a time,
 * so a person's first change to the list would wait behind six weeks of
 * history, and each one holds the page's own transitions until it answers.
 */
import { usualOffers } from "recipe-website-common/util/shoppingUsuals";
import { requireShoppingContext } from "recipe-editor/controller/apiContext";
import { errorResponse } from "recipe-editor/controller/curation/http";
import {
  readShoppingUsuals,
  readUsualsHistory,
} from "recipe-editor/controller/curation/shoppingUsuals";

export async function GET(request: Request) {
  try {
    const ctx = await requireShoppingContext(request, { need: "read" });
    const [usuals, { typed, bought }] = await Promise.all([
      readShoppingUsuals(ctx),
      readUsualsHistory(ctx),
    ]);
    return Response.json({
      usuals,
      offers: usualOffers(typed, usuals, Date.now()),
      bought,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
