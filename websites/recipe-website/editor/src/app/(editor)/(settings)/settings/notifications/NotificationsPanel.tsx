"use client";

import { useEffect, useState, useTransition } from "react";
import { BellRing, BellOff, Send, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import {
  PUSH_KINDS,
  PUSH_KIND_LABELS,
  type PushKind,
  type PushKinds,
} from "recipe-editor/controller/push/kinds";
import {
  allowPushTestSeam,
  pushRegistration,
  pushSupport,
  removeOtherDevice,
  refreshSubscription,
  sendTest,
  setKinds,
  turnOff,
  turnOn,
  watchNotificationPermission,
  type PushDeviceInfo,
  forgetPushDevice,
  notificationPermission,
} from "@/pwa/pushClient";
import { When } from "@/curator/time";

/** What this device can do, as the page finds out after it loads. */
type DeviceState =
  | { state: "checking" }
  | { state: "insecure" }
  | { state: "unsupported" }
  | { state: "no-worker" }
  | { state: "denied" }
  | { state: "off" }
  | { state: "on"; endpoint: string; device: PushDeviceInfo };

const NOTE: Partial<Record<DeviceState["state"], string>> = {
  insecure:
    "This page is on plain HTTP. Notifications need the editor's HTTPS address: open it there (the installed app does) to turn them on.",
  unsupported: "This browser can't get notifications from the editor.",
  "no-worker":
    "The app's service worker isn't running on this page yet. Reload, or open the installed app, then come back.",
  denied:
    "Notifications are blocked for this site. Allow them in the browser's site settings to turn them on here.",
};

/** The day a device was turned on, the same on the server and the page. */
function day(epoch: number): string {
  return new Date(epoch).toISOString().slice(0, 10);
}

/**
 * Settings › Notifications' controls (69n): turn notifications on for this
 * device (the browser's permission is asked on that click, never on load),
 * a switch per kind, "Send a test", turn off; and the other devices of this
 * account that get them, each removable.
 */
export function NotificationsPanel({
  publicKey,
  devices: initialDevices,
  testSeam = false,
}: {
  publicKey: string;
  devices: PushDeviceInfo[];
  testSeam?: boolean;
}) {
  allowPushTestSeam(testSeam);
  const [device, setDevice] = useState<DeviceState>({ state: "checking" });
  const [devices, setDevices] = useState(initialDevices);
  const [message, setMessage] = useState<{ text: string; ok: boolean }>();
  const [pending, startTransition] = useTransition();

  /* Blocked or allowed in the browser's settings while this page is open. */
  const [looks, setLooks] = useState(0);
  useEffect(
    () => watchNotificationPermission(() => setLooks((count) => count + 1)),
    [],
  );

  /* What this browser has, and (if it has a subscription) the editor told again. */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const support = pushSupport();
      if (support !== "ok") {
        if (!cancelled) setDevice({ state: support });
        return;
      }
      if (!(await pushRegistration())) {
        if (!cancelled) setDevice({ state: "no-worker" });
        return;
      }
      if (notificationPermission() === "denied") {
        if (!cancelled) setDevice({ state: "denied" });
        return;
      }
      try {
        /* Said again, never made again; replaced if the keys changed. */
        const result = await refreshSubscription(publicKey);
        if (cancelled) return;
        if (result.state !== "on") {
          setDevice({ state: "off" });
          if (result.state === "removed") {
            setMessage({
              ok: true,
              text: "Notifications were turned off for this device elsewhere.",
            });
          }
          return;
        }
        setDevice({
          state: "on",
          endpoint: result.subscription.endpoint,
          device: result.saved.device,
        });
        setDevices(result.saved.devices);
      } catch (error) {
        if (cancelled) return;
        setDevice({ state: "off" });
        setMessage({
          ok: false,
          text: `Couldn't reach the editor: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [publicKey, looks]);

  const on = () =>
    startTransition(async () => {
      setMessage(undefined);
      const result = await turnOn(publicKey);
      if (result.ok) {
        setDevice({
          state: "on",
          endpoint: result.subscription.endpoint,
          device: result.saved.device,
        });
        setDevices(result.saved.devices);
        setMessage({ ok: true, text: "Notifications are on for this device." });
      } else if (result.reason === "denied") {
        setDevice({ state: "denied" });
      } else if (result.reason === "dismissed") {
        setMessage({
          ok: false,
          text: "The browser's permission wasn't given, so nothing changed.",
        });
      } else {
        setMessage({
          ok: false,
          text: `Couldn't turn them on${result.message ? `: ${result.message}` : "."}`,
        });
      }
    });

  const off = () =>
    startTransition(async () => {
      setMessage(undefined);
      try {
        await turnOff();
        if (device.state === "on") {
          setDevices((all) => all.filter(({ id }) => id !== device.device.id));
        }
        setDevice({ state: "off" });
        setMessage({
          ok: true,
          text: "Notifications are off for this device.",
        });
      } catch (error) {
        setMessage({
          ok: false,
          text: `Couldn't turn them off: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    });

  const toggle = (kind: PushKind, value: boolean) => {
    if (device.state !== "on") return;
    const before = device.device.kinds;
    const kinds: PushKinds = { ...before, [kind]: value };
    setDevice({ ...device, device: { ...device.device, kinds } });
    setMessage(undefined);
    startTransition(async () => {
      try {
        const { device: saved } = await setKinds(device.endpoint, {
          [kind]: value,
        });
        setDevice((current) =>
          current.state === "on" ? { ...current, device: saved } : current,
        );
      } catch (error) {
        setDevice((current) =>
          current.state === "on"
            ? { ...current, device: { ...current.device, kinds: before } }
            : current,
        );
        setMessage({
          ok: false,
          text: `Not saved: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    });
  };

  const test = () => {
    if (device.state !== "on") return;
    startTransition(async () => {
      setMessage(undefined);
      const result = await sendTest(device.endpoint);
      if (result.sent) {
        setMessage({
          ok: true,
          text: "Sent. It should show on this device in a few seconds.",
        });
      } else {
        if (result.gone) {
          /* The editor dropped it; the browser's copy is dead too. */
          await forgetPushDevice();
          setDevice({ state: "off" });
        }
        setMessage({ ok: false, text: result.error ?? "Not sent." });
      }
    });
  };

  const remove = (id: string) =>
    startTransition(async () => {
      setMessage(undefined);
      try {
        const { devices: left } = await removeOtherDevice(id);
        setDevices(left);
      } catch (error) {
        setMessage({
          ok: false,
          text: `Couldn't remove it: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    });

  const thisId = device.state === "on" ? device.device.id : undefined;
  const others = devices.filter(({ id }) => id !== thisId);
  const note = NOTE[device.state];

  return (
    <div className="flex flex-col gap-5" data-testid="notifications-panel">
      <div
        className="flex flex-col gap-3"
        data-testid="push-device"
        data-state={device.state}
      >
        {device.state === "checking" && (
          <p className="text-sm text-muted-foreground">Checking this device…</p>
        )}
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
        {device.state === "off" && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={on} disabled={pending}>
              <BellRing aria-hidden="true" />
              Turn on notifications
            </Button>
            <p className="min-w-60 flex-1 text-sm text-muted-foreground">
              The browser asks for permission first. Then each kind below is a
              switch, for this device only.
            </p>
          </div>
        )}
        {device.state === "on" && (
          <>
            <p className="text-sm">
              On for{" "}
              <span className="font-semibold">{device.device.label}</span> (this
              device).
            </p>
            <fieldset className="flex flex-col gap-3">
              <legend className="sr-only">What this device is told</legend>
              {PUSH_KINDS.map((kind) => {
                const id = `push-kind-${kind}`;
                return (
                  <div key={kind} className="flex items-start gap-2">
                    <Checkbox
                      id={id}
                      className="mt-0.5"
                      checked={device.device.kinds[kind]}
                      onCheckedChange={(value) => toggle(kind, value === true)}
                      aria-describedby={`${id}-hint`}
                    />
                    <div className="flex flex-col gap-0.5">
                      <label htmlFor={id} className="text-sm font-medium">
                        {PUSH_KIND_LABELS[kind].label}
                      </label>
                      <p
                        id={`${id}-hint`}
                        className="text-xs text-muted-foreground"
                      >
                        {PUSH_KIND_LABELS[kind].hint}
                      </p>
                    </div>
                  </div>
                );
              })}
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={test}
                disabled={pending}
              >
                <Send aria-hidden="true" />
                Send a test
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={off}
                disabled={pending}
              >
                <BellOff aria-hidden="true" />
                Turn off on this device
              </Button>
            </div>
          </>
        )}
        <p
          role="status"
          data-testid="push-status"
          className={`text-sm ${message && !message.ok ? "text-destructive" : "text-success"}`}
        >
          {message?.text}
        </p>
      </div>

      {others.length > 0 && (
        <section
          aria-labelledby="push-other-devices"
          className="flex flex-col gap-2 border-t pt-4"
        >
          <h3 id="push-other-devices" className="text-sm font-semibold">
            Your other devices that get notifications
          </h3>
          <ul className="flex flex-col" data-testid="push-other-devices">
            {others.map((other) => (
              <li
                key={other.id}
                className="flex items-center justify-between gap-3 border-t py-2 first:border-t-0"
              >
                <span className="text-sm">
                  {other.label}
                  <span className="text-muted-foreground">
                    {" · since "}
                    <When epoch={other.createdAt} />
                    {" · "}
                    {PUSH_KINDS.filter((kind) => other.kinds[kind])
                      .map((kind) => PUSH_KIND_LABELS[kind].label)
                      .join(", ") || "nothing"}
                  </span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => remove(other.id)}
                  disabled={pending}
                  aria-label={`Remove ${other.label}, since ${day(other.createdAt)}`}
                >
                  <X aria-hidden="true" />
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
