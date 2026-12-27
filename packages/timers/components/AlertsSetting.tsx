"use client";

import { Button } from "@discontent/component-library/components/ui/button";
import { useAlerts } from "../client/alerts";
import { startTimer, useTimers } from "../client/store";

const SAYS = {
  on: "Timers ring on this device, also when it is locked or the app is closed.",
  off: "Timers ring on this device only while the app is open.",
  blocked:
    "This device doesn’t let the app notify you. Allow it in the browser’s settings for this site.",
  none: "Here timers ring only while the app is open. To ring on a locked phone, open the app at its https address and install it.",
};
const TRY_SECONDS = 15;

/** Whether timers ring here with the app closed, and a way to hear it. */
export function AlertsSetting() {
  const { key } = useTimers();
  const { alerts, pending, problem, turnOn, turnOff } = useAlerts(key);
  if (!alerts) return null;
  return (
    <section aria-labelledby="alerts" className="space-y-3">
      <h2 id="alerts" className="text-lg font-bold">
        Timer alerts
      </h2>
      <p>{SAYS[alerts]}</p>
      {problem && (
        <p role="alert" className="text-destructive font-semibold">
          {problem}
        </p>
      )}
      {alerts === "off" && (
        <Button
          type="button"
          className="h-11 w-full text-base"
          disabled={pending}
          onClick={turnOn}
        >
          Turn on alerts
        </Button>
      )}
      {alerts === "on" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() =>
                startTimer(
                  { id: "try-it", label: "Trying it out", url: "/" },
                  TRY_SECONDS,
                )
              }
            >
              Try it
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={pending}
              onClick={turnOff}
            >
              Turn off here
            </Button>
          </div>
          <p className="text-muted-foreground text-sm">
            Try it, then lock the phone: it rings in {TRY_SECONDS} seconds. How
            loud, and whether it pops up, is in the phone’s notification
            settings for this app.
          </p>
        </>
      )}
    </section>
  );
}
