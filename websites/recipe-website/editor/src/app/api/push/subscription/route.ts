/**
 * 69n: this device's push subscription, for the signed-in user (Settings ›
 * Notifications; `controller/push/store.ts`). Session only, from the
 * editor's own pages; 404 when push is not set up.
 *
 * - `PUT {subscription, kinds?}` — turn it on: answers `{device, devices}`,
 *   the device's switches and every device of this user (no endpoints or
 *   keys); with `refresh: true`, only say it again (the page does on every
 *   visit, recording this sign-in): a device this user no longer has —
 *   removed from another device — answers `{removed: true, devices}` and
 *   is not made again;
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
    const { config: _config, ...owner } = await requirePushUser(request);
    const { user } = owner;
    const body = (await readJsonBody(request)) as {
      subscription?: unknown;
      kinds?: unknown;
      refresh?: unknown;
    };
    const subscription = parseSubscription(body?.subscription);
    if (!subscription) {
      throw new ValidationError(
        "subscription must be a browser push service's subscription (its https endpoint and keys)",
      );
    }
    const device = await saveDevice({
      owner,
      subscription,
      label: deviceName(request.headers.get("user-agent")),
      kinds: parseKinds(body.kinds),
      refresh: body.refresh === true,
    });
    if (!device) {
      return Response.json(
        { removed: true, devices: await userDevices(user) },
        { headers: NO_STORE },
      );
    }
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
