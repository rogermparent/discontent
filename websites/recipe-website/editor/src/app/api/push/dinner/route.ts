/**
 * "Eat at" on a meal plan, for a device that gets notifications
 * (`controller/push/dinners.ts`):
 *
 * - `PUT {endpoint, now, meal}`: the plan page hands over a meal whose time was
 *   set on this device, whole, each time it changes. `now` is the device's
 *   clock, which the meal's times are by. Answers `{scheduled}`: false when the
 *   device has Timers off or is not this user's;
 * - `POST {endpoint, about, eat, did, …}`: a button on one of its
 *   notifications, sent by the service worker. Answers `{dinner}`, the meal as
 *   it now stands, or `{dinner: null}` when it is no longer kept;
 * - `DELETE {endpoint, about}`: the time was cleared, or its alerts turned off.
 */
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { ValidationError } from "recipe-editor/controller/curation/errors";
import {
  dinnerPushes,
  parseAnswer,
  parseMeal,
} from "recipe-editor/controller/push/dinners";
import { requirePushUser } from "recipe-editor/controller/push/request";
import { deviceByEndpoint } from "recipe-editor/controller/push/store";

export const dynamic = "force-dynamic";

/** The signed-in user's device the request is from, and what it sent. */
async function read(request: Request) {
  const { user } = await requirePushUser(request);
  const body = (await readJsonBody(request)) as {
    endpoint?: unknown;
    about?: unknown;
  } | null;
  if (typeof body?.endpoint !== "string") {
    throw new ValidationError("endpoint is required");
  }
  return { body, device: await deviceByEndpoint(user, body.endpoint) };
}

async function answer(respond: () => Promise<object>): Promise<Response> {
  try {
    return Response.json(await respond(), {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export function PUT(request: Request) {
  return answer(async () => {
    const { body, device } = await read(request);
    const kept = parseMeal(body);
    if (!kept) {
      throw new ValidationError(
        "now and meal (a time to eat within 60 days, and its dishes) are required",
      );
    }
    return {
      scheduled:
        device !== undefined &&
        (await dinnerPushes().keep(device, kept.meal, kept.now)),
    };
  });
}

export function POST(request: Request) {
  return answer(async () => {
    const { body, device } = await read(request);
    const said = parseAnswer(body);
    if (!said) {
      throw new ValidationError(
        "about, eat and did (started, on-time, late or move) are required",
      );
    }
    return {
      dinner:
        (device && (await dinnerPushes().answer(device.id, said))) ?? null,
    };
  });
}

export function DELETE(request: Request) {
  return answer(async () => {
    const { body, device } = await read(request);
    if (typeof body.about !== "string") {
      throw new ValidationError("about is required");
    }
    return {
      forgotten:
        device !== undefined &&
        (await dinnerPushes().forget(device.id, body.about)),
    };
  });
}
