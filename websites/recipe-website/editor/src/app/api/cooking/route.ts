/**
 * Carry on cooking on another screen (`docs/cook-another-screen.md`).
 *
 * `POST {owner, screen: {id, kind, endpoint?, keepRinging?}, changes: [{key,
 * rev, value}], join?, leave?}`: what this screen changed (none is a look),
 * and with `join` ("Carry on here") or `leave` ("Cook apart") which kitchen it
 * is in. Answers `{now, version, kitchen, others}`: what it cooks from now on,
 * and what is going on other screens.
 *
 * Signed in, from this editor's own pages, and as the person whose cooking the
 * page has (409 `owner` otherwise).
 */
import { requireCookingUser } from "recipe-editor/controller/cooking/request";
import { moveAlerts } from "recipe-editor/controller/cooking/alerts";
import {
  parseVisit,
  visitKitchens,
} from "recipe-editor/controller/cooking/kitchens";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { pushEnabled } from "recipe-editor/controller/push/config";
import { deviceByEndpoint } from "recipe-editor/controller/push/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user, owner } = await requireCookingUser(request);
    const visit = parseVisit(await readJsonBody(request));
    if (visit.owner !== owner) {
      return Response.json(
        {
          error: {
            code: "owner",
            message: "This page is for another account. Nothing was changed.",
          },
        },
        { status: 409 },
      );
    }
    const { endpoint, ...screen } = visit.screen;
    const device =
      endpoint && pushEnabled()
        ? await deviceByEndpoint(user, endpoint)
        : undefined;
    const { answer, timers } = await visitKitchens(user, visit, {
      ...screen,
      ...(device ? { push: device.id } : {}),
    });
    /* The timer moved on the screens; an alert that didn't is theirs to retry. */
    await moveAlerts(user, timers).catch((error) =>
      console.warn(`[cooking] could not move the alerts: ${String(error)}`),
    );
    return Response.json(answer, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
