/**
 * 69n: a kitchen timer's push (`controller/push/timers.ts`). The cook
 * view's timers call these on a device that gets notifications
 * (`src/pwa/TimerPush.tsx`):
 *
 * - `POST {endpoint, timer, url, label, recipe?, run?, keepRinging?,
 *   remainingMs}` — started or resumed: `remainingMs` from now by this
 *   server's clock (a phone's clock may be off) this device gets "Timer
 *   done: <label>", and with `keepRinging` again every 30 seconds until it
 *   is stopped, ten minutes at most. Answers
 *   `{scheduled}` — false when the device has Timers off, or is not this
 *   user's;
 * - `DELETE {endpoint, timer, url, run?}` — paused, cancelled, cleared, or
 *   stopped on its notification (the service worker sends that one). With
 *   `run`, only that run: the timer started again since is left alone.
 */
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { ValidationError } from "recipe-editor/controller/curation/errors";
import { requirePushUser } from "recipe-editor/controller/push/request";
import {
  parseTimerRequest,
  timerClock,
  timerDevice,
} from "recipe-editor/controller/push/timers";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function POST(request: Request) {
  try {
    const { user } = await requirePushUser(request);
    const body = (await readJsonBody(request)) as { endpoint?: unknown };
    const timer = parseTimerRequest(body);
    if (typeof body?.endpoint !== "string" || !timer) {
      throw new ValidationError(
        "endpoint, timer, url (a path), label and remainingMs (up to 48 hours) are required",
      );
    }
    const device = await timerDevice(user, body.endpoint);
    if (!device) {
      return Response.json(
        { scheduled: false, reason: "unknown-device" },
        { headers: NO_STORE },
      );
    }
    return Response.json(await timerClock().schedule(device, timer), {
      headers: NO_STORE,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requirePushUser(request);
    const body = (await readJsonBody(request)) as {
      endpoint?: unknown;
      timer?: unknown;
      url?: unknown;
      run?: unknown;
    };
    if (
      typeof body?.endpoint !== "string" ||
      typeof body.timer !== "string" ||
      typeof body.url !== "string"
    ) {
      throw new ValidationError("endpoint, timer and url are required");
    }
    const device = await timerDevice(user, body.endpoint);
    const cancelled = device
      ? await timerClock().cancel(
          device.id,
          body.timer,
          body.url,
          typeof body.run === "string" ? body.run : undefined,
        )
      : false;
    return Response.json({ cancelled }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
