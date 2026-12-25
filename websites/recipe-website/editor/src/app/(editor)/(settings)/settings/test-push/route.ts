import { rm } from "node:fs/promises";
import { generateVAPIDKeys } from "web-push";
import {
  pushTestOverride,
  setPushTestOverride,
} from "recipe-editor/controller/push/config";
import {
  clearRecordedPushes,
  failTestPushes,
  recordedPushes,
} from "recipe-editor/controller/push/send";
import {
  pushDirectory,
  readDevices,
} from "recipe-editor/controller/push/store";
import {
  dinnerPushes,
  resetDinnerPushes,
} from "recipe-editor/controller/push/dinners";
import {
  resetTimerClock,
  timerClock,
} from "recipe-editor/controller/push/timers";

export const dynamic = "force-dynamic";

/**
 * Test-only (69n): push notifications in a spec without a push service.
 *
 * - `?on=1` turns push on in this server process with keys made here (a
 *   local key pair, never sent anywhere) and the recording sender: every
 *   "sent" message is kept in memory instead (`send.ts`);
 * - `?off=1` turns it off again: what was sent, the devices and the timers
 *   (this worker's `push/` settings) are forgotten;
 * - `?fail=<device id>&status=410` makes the next sends to that device
 *   fail with that status (410: the device is dropped);
 * - with no parameter, what was sent, the devices and the timers waiting:
 *   `{on, sent: [{device, message}], devices: [{id, user, kinds}],
 *   timers: [{device, timer, url, label, endsAt}], dinners}`.
 *
 * 404 outside TEST_MODE. One server per Playwright worker (66t2), and a
 * spec file runs on one worker, so no other spec sees it.
 */
export async function GET(request: Request) {
  if (!process.env.TEST_MODE) {
    return Response.json({ error: "Not available" }, { status: 404 });
  }
  const params = new URL(request.url).searchParams;
  if (params.get("on") === "1") {
    const keys = generateVAPIDKeys();
    setPushTestOverride({
      config: {
        publicKey: keys.publicKey,
        privateKey: keys.privateKey,
        subject: "mailto:test@example.com",
      },
    });
    clearRecordedPushes();
  } else if (params.get("off") === "1") {
    setPushTestOverride(undefined);
    clearRecordedPushes();
    resetTimerClock();
    resetDinnerPushes();
    await rm(/*turbopackIgnore: true*/ pushDirectory(), {
      recursive: true,
      force: true,
    });
  }
  const fail = params.get("fail");
  if (fail && /^[0-9a-f]{16}$/.test(fail)) {
    failTestPushes(fail, Number(params.get("status") ?? "410"));
  }
  const on = !!pushTestOverride();
  return Response.json(
    {
      on,
      sent: recordedPushes().map(({ device, message }) => ({
        device,
        message,
      })),
      devices: (await readDevices()).map(({ id, user, kinds }) => ({
        id,
        user,
        kinds,
      })),
      timers: on ? await timerClock().list() : [],
      dinners: on ? await dinnerPushes().list() : [],
    },
    { headers: { "cache-control": "no-store" } },
  );
}
