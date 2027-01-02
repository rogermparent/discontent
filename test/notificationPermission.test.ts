// The notification permission changed in the browser's own settings while a
// page is open: heard from the browser where it says so, and on coming back to
// the page everywhere.
import { afterEach, expect, it, vi } from "vitest";
import { watchNotificationPermission } from "../websites/recipe-website/editor/src/pwa/pushClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("hears a change once, however it is told, and nothing after the stop", async () => {
  const notification = { permission: "granted" };
  const status = new EventTarget();
  vi.stubGlobal("Notification", notification);
  vi.stubGlobal("navigator", {
    permissions: { query: async () => status },
  });
  const hear = vi.fn();
  const stop = watchNotificationPermission(hear);
  await Promise.resolve();
  await Promise.resolve();

  document.dispatchEvent(new Event("visibilitychange"));
  expect(hear).not.toHaveBeenCalled();

  notification.permission = "denied";
  status.dispatchEvent(new Event("change"));
  document.dispatchEvent(new Event("visibilitychange"));
  expect(hear).toHaveBeenCalledTimes(1);

  notification.permission = "granted";
  document.dispatchEvent(new Event("visibilitychange"));
  expect(hear).toHaveBeenCalledTimes(2);

  stop();
  notification.permission = "denied";
  status.dispatchEvent(new Event("change"));
  document.dispatchEvent(new Event("visibilitychange"));
  expect(hear).toHaveBeenCalledTimes(2);
});
