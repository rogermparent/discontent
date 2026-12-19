/**
 * 69n: this device's push subscription, for the signed-in user (Settings ›
 * Notifications; `controller/push/store.ts`). Session only, from the
 * editor's own pages; 404 when push is not set up.
 *
 * - `PUT {subscription, kinds?}` — turn it on, or say it again (the page
 *   does on every visit, so a subscription the browser renewed is kept):
 *   answers `{device, devices}`, the device's switches and every device of
 *   this user (no endpoints or keys);
 * - `PATCH {endpoint, kinds}` — its switches;
 * - `DELETE {endpoint}` — turn it off (its sign-out does too), or
 *   `DELETE {id}` — another device of this user's, from the list.
 */
import { deviceName } from "recipe-editor/controller/account/devices";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import {
  NotFoundError,
  ValidationError,
} from "recipe-editor/controller/curation/errors";
import { parseKinds } from "recipe-editor/controller/push/kinds";
import { requirePushUser } from "recipe-editor/controller/push/request";
import {
  deviceId,
  deviceView,
  parseSubscription,
  readDevices,
  removeDevices,
  saveDevice,
  updateDeviceKinds,
} from "recipe-editor/controller/push/store";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

async function userDevices(user: string) {
  return (await readDevices())
    .filter((device) => device.user === user)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(deviceView);
}

export async function PUT(request: Request) {
  try {
    const { user } = await requirePushUser(request);
    const body = (await readJsonBody(request)) as {
      subscription?: unknown;
      kinds?: unknown;
    };
    const subscription = parseSubscription(body?.subscription);
    if (!subscription) {
      throw new ValidationError(
        "subscription must be a push subscription (an https endpoint and its keys)",
      );
    }
    const device = await saveDevice({
      user,
      subscription,
      label: deviceName(request.headers.get("user-agent")),
      kinds: parseKinds(body.kinds),
    });
    return Response.json(
      { device: deviceView(device), devices: await userDevices(user) },
      { headers: NO_STORE },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { user } = await requirePushUser(request);
    const body = (await readJsonBody(request)) as {
      endpoint?: unknown;
      kinds?: unknown;
    };
    const kinds = parseKinds(body?.kinds);
    if (typeof body?.endpoint !== "string" || !kinds) {
      throw new ValidationError("endpoint and kinds are required");
    }
    const device = await updateDeviceKinds(
      user,
      deviceId(body.endpoint),
      kinds,
    );
    if (!device) {
      throw new NotFoundError("This device does not get notifications.");
    }
    return Response.json({ device: deviceView(device) }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requirePushUser(request);
    const body = (await readJsonBody(request)) as {
      endpoint?: unknown;
      id?: unknown;
    };
    const id =
      typeof body?.endpoint === "string"
        ? deviceId(body.endpoint)
        : typeof body?.id === "string" && /^[0-9a-f]{16}$/.test(body.id)
          ? body.id
          : undefined;
    if (!id) throw new ValidationError("endpoint or id is required");
    const removed = await removeDevices({ user, ids: [id] });
    return Response.json(
      { removed, devices: await userDevices(user) },
      { headers: NO_STORE },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
