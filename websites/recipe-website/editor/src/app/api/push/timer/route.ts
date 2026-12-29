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
 *   user's. With `from` (and `was`) it is "+5 min" on the notification, sent
 *   by the service worker: `run` in place of the run `from`, once however
 *   often it is sent; answers `{scheduled, run}`, or `reason: "moved"` when
 *   the timer has gone on since;
 *   With `rings` it is the service worker asking, between two alerts, whether
 *   that run still rings: `{rings}`, false once it was stopped, on another
 *   screen perhaps;
 * - `DELETE {endpoint, timer, url, run?, gone?}` — paused, cancelled, cleared, or
 *   stopped on its notification (the service worker sends that one). With
 *   `run`, only that run: the timer started again since is left alone. With
 *   `gone` it was "Stop" on the notification.
 *
 * "+5 min" and "Stop" on a notification are done on the screens that cook with
 * this one too (`controller/cooking`).
 */
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { ValidationError } from "recipe-editor/controller/curation/errors";
import { moveAlerts } from "recipe-editor/controller/cooking/alerts";
import { timerAnswered } from "recipe-editor/controller/cooking/kitchens";
import { requirePushUser } from "recipe-editor/controller/push/request";
import {
  parseExtendRequest,
  parseTimerRequest,
  timerClock,
  timerDevice,
} from "recipe-editor/controller/push/timers";
import { timerKey } from "recipe-website-common/util/kitchenTimers";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/** The same for the screens that cook with the one it was answered on. */
async function answeredElsewhere(
  user: string,
  device: string,
  { timer, url }: { timer: string; url: string },
  answer: { run: string; endsAt?: number },
): Promise<void> {
  try {
    const id = timerKey(url.split(/[?#]/)[0], timer);
    await moveAlerts(user, await timerAnswered(user, device, id, answer));
  } catch (error) {
    console.warn(
      `[cooking] a timer's answer went no further: ${String(error)}`,
    );
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requirePushUser(request);
    const body = (await readJsonBody(request)) as {
      endpoint?: unknown;
      from?: unknown;
      rings?: unknown;
      timer?: unknown;
      url?: unknown;
      run?: unknown;
    };
    if (body?.rings === true) {
      const { endpoint, timer, url, run } = body;
      const device =
        typeof endpoint === "string"
          ? await timerDevice(user, endpoint)
          : undefined;
      const rings =
        device &&
        typeof timer === "string" &&
        typeof url === "string" &&
        typeof run === "string"
          ? await timerClock().has(device.id, timer, url, run)
          : false;
      return Response.json({ rings }, { headers: NO_STORE });
    }
    const more = body?.from !== undefined;
    const extend = more ? parseExtendRequest(body) : undefined;
    const timer = more ? extend : parseTimerRequest(body);
    if (typeof body?.endpoint !== "string" || !timer) {
      throw new ValidationError(
        "endpoint, timer, url (a path), label and remainingMs (up to 48 hours) are required, and with from a run of its own",
      );
    }
    const device = await timerDevice(user, body.endpoint);
    if (!device) {
      return Response.json(
        { scheduled: false, reason: "unknown-device" },
        { headers: NO_STORE },
      );
    }
    const clock = timerClock();
    if (!extend) {
      return Response.json(await clock.schedule(device, timer), {
        headers: NO_STORE,
      });
    }
    const answer = await clock.extend(device, extend);
    if (answer.scheduled && answer.run) {
      await answeredElsewhere(user, device.id, extend, {
        run: extend.from,
        endsAt: Number(answer.run),
      });
    }
    return Response.json(answer, { headers: NO_STORE });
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
      gone?: unknown;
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
    if (device && body.gone === true && typeof body.run === "string") {
      await answeredElsewhere(
        user,
        device.id,
        { timer: body.timer, url: body.url },
        { run: body.run },
      );
    }
    return Response.json({ cancelled }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
