/**
 * 69n: `POST /api/push/test {endpoint}` — Settings › Notifications' "Send a
 * test": one notification to this device, now, whatever its switches.
 * Answers `{sent: true}`, or 502 with what went wrong (the push service
 * unreachable, the subscription gone — then it is dropped, and the page
 * forgets it too and says to turn notifications on again).
 */
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import {
  NotFoundError,
  ValidationError,
} from "recipe-editor/controller/curation/errors";
import { requirePushUser } from "recipe-editor/controller/push/request";
import { sendPush } from "recipe-editor/controller/push/send";
import { deviceByEndpoint } from "recipe-editor/controller/push/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user, config } = await requirePushUser(request);
    const body = (await readJsonBody(request)) as { endpoint?: unknown };
    if (typeof body?.endpoint !== "string") {
      throw new ValidationError("endpoint is required");
    }
    const device = await deviceByEndpoint(user, body.endpoint);
    if (!device) {
      throw new NotFoundError("This device does not get notifications.");
    }
    const result = await sendPush(
      [device],
      {
        kind: "test",
        title: "Test notification",
        body: "Notifications from the recipe editor reach this device.",
        url: "/settings/notifications",
        tag: "test",
      },
      { config },
    );
    if (result.sent === 1) {
      return Response.json(
        { sent: true },
        { headers: { "cache-control": "no-store" } },
      );
    }
    return Response.json(
      {
        sent: false,
        gone: result.gone > 0,
        error:
          result.gone > 0
            ? "The push service says this device's subscription is gone, so this device is off. Turn notifications on again."
            : `Not sent: ${result.error ?? "the push service did not take it"}.`,
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
