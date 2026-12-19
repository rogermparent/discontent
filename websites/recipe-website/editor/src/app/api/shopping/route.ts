/**
 * `/api/shopping` — the editor's shared shopping list (epic 35, D8).
 *
 * **Every verb authenticates, GET included**, as `/api/inventory` does: the
 * list lives only in the content repository, the static export never reads
 * it, and an anonymous GET here would be the one route that published it.
 *
 * - `GET` → `{items, settings, merges, layers, rules, view, text,
 *   proposals, path}`; `?format=text` answers the copy text alone as
 *   `text/plain`; `?store=<id>` narrows to one store. 49a's `merges` are
 *   the stored decisions, `proposals` the open "same thing, different
 *   names" ones (answered at `/api/shopping/merges`). 50a: the view is
 *   composed — merges, leave-off rules and this list's `layers` (changed at
 *   `/api/shopping/layers`) — with `view.leftOff`; `?as-written=1` answers
 *   the base rows instead.
 * - `POST` adds `{recipe, scale?} | {group, scale?} | {items}`. An `items`
 *   entry may be `{id, text}` with an id the device minted (64d, D2): an id
 *   on the list already is not added again (`existing`), nor one removed
 *   since it was first added (`gone`), so a replayed offline add is safe.
 * - `PATCH` ticks, flags, moves or removes items (`patchShopping`'s body).
 * - 64d (69d review): a device's outbox sends `X-Shopping-Owner`, the hash
 *   of the account it belongs to (`sessionKeyOf`). From another account's
 *   session `POST` and `PATCH` answer 409 `owner` and change nothing, so a
 *   device never sends one account's changes as another. Without the
 *   header (the CLI, MCP, the API) nothing is checked.
 * - `DELETE ?scope=checked|all` clears (checked by default).
 * - 50d: `?list=<id>` (or a body's `list`) names the list — `main`, a
 *   saved list's id or its name (`/api/shopping/lists`); the main list
 *   without one. `GET` answers `list` {id, name, main?, plan?}.
 *
 * Thin, per T17: authenticate, parse, call `controller/curation/shopping`,
 * answer through `errorResponse`. No `onWrite` follows a write — the list is
 * no content type, and the signed-in `/shopping` reads it per request.
 */
import { requireShoppingContext } from "recipe-editor/controller/apiContext";
import { SHOPPING_OWNER_HEADER } from "recipe-website-common/util/shoppingOutbox";
import { auth } from "@/auth";
import { sessionKeyOf } from "@/pwa/sessionKey";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import {
  addToShopping,
  clearShopping,
  patchShopping,
  readShoppingView,
} from "recipe-editor/controller/curation/shopping";

/**
 * A device's outbox for another account than the one signed in here: the
 * 409 to answer, or `undefined` (no header, or the same account).
 */
async function ownerRefusal(request: Request): Promise<Response | undefined> {
  const claimed = request.headers.get(SHOPPING_OWNER_HEADER)?.trim();
  if (claimed === undefined) return undefined;
  const session = await auth();
  if (session && sessionKeyOf(session.user.id) === claimed) return undefined;
  return Response.json(
    {
      error: {
        code: "owner",
        message:
          "These shopping-list changes were made on this device by another account. Nothing was changed.",
      },
    },
    { status: 409 },
  );
}

export async function GET(request: Request) {
  try {
    const ctx = await requireShoppingContext(request, { need: "read" });
    const url = new URL(request.url);
    const store = url.searchParams.get("store") || undefined;
    const asWritten = ["1", "true"].includes(
      url.searchParams.get("as-written") ?? "",
    );
    const result = await readShoppingView(ctx, { store, asWritten });
    if (url.searchParams.get("format") === "text") {
      return new Response(`${result.text}\n`, {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShoppingContext(request);
    const refused = await ownerRefusal(request);
    if (refused) return refused;
    const body = await readJsonBody(request);
    return Response.json(await addToShopping(ctx, body));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireShoppingContext(request);
    const refused = await ownerRefusal(request);
    if (refused) return refused;
    const body = await readJsonBody(request);
    return Response.json(await patchShopping(ctx, body));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireShoppingContext(request);
    const scope = new URL(request.url).searchParams.get("scope") ?? undefined;
    return Response.json(
      await clearShopping(ctx, scope === undefined ? {} : { scope }),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
