"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { isAppWindow } from "recipe-website-common/shell/capture";
import { installHidden } from "recipe-website-common/state/kinds";
import { useAppState } from "recipe-website-common/state/useAppState";
import { INSTALL_READY, isApplePhone } from "./installPrompt";

/** Chrome's and Edge's offer to install, kept until the reader presses. */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
type WithPrompt = Window & { __installPrompt?: InstallPrompt | null };

type Way = "prompt" | "by-hand" | null;

function subscribe(changed: () => void) {
  const gone = () => {
    (window as WithPrompt).__installPrompt = null;
    changed();
  };
  window.addEventListener(INSTALL_READY, changed);
  window.addEventListener("appinstalled", gone);
  return () => {
    window.removeEventListener(INSTALL_READY, changed);
    window.removeEventListener("appinstalled", gone);
  };
}

function wayToInstall(): Way {
  if (isAppWindow(window)) return null;
  if ((window as WithPrompt).__installPrompt) return "prompt";
  return isApplePhone(navigator) ? "by-hand" : null;
}

/**
 * The offer to install the site, at the foot of a page: only in a browser that
 * can, never in the installed app, and gone for three months at "Not now".
 */
export function InstallCard() {
  const way = useSyncExternalStore(subscribe, wayToInstall, () => null);
  const [hidden, setHidden] = useAppState(installHidden);
  const [steps, setSteps] = useState(false);
  if (!way || hidden) return null;

  const install = async () => {
    const offer = (window as WithPrompt).__installPrompt;
    if (way === "by-hand" || !offer) {
      setSteps((shown) => !shown);
      return;
    }
    await offer.prompt();
    await offer.userChoice;
    /* It asks once; the browser may make another offer later. */
    (window as WithPrompt).__installPrompt = null;
    window.dispatchEvent(new Event(INSTALL_READY));
  };

  return (
    <section
      aria-label="Install"
      data-testid="install-card"
      className="mx-auto w-full max-w-4xl px-4 pt-2 pb-8 print:hidden"
    >
      <div className="rounded-lg border border-border bg-card p-4 text-card-foreground">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Button
            type="button"
            className="min-h-11"
            aria-expanded={way === "by-hand" ? steps : undefined}
            onClick={() => void install()}
          >
            Install
          </Button>
          <p className="m-0 min-w-0 flex-1 basis-48 text-sm">
            Opens like an app, with or without signal
          </p>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11"
            onClick={() => setHidden(true)}
          >
            Not now
          </Button>
        </div>
        {steps && (
          <div className="mt-3 text-sm">
            <ol className="m-0 list-decimal pl-5">
              <li>
                Tap Share. In Safari it may be behind the ••• beside the
                address.
              </li>
              <li>Tap Add to Home Screen, then Add.</li>
            </ol>
            <p className="m-0 mt-2 text-muted-foreground">
              The app starts with its own Saved and shopping lists. The ones
              here stay in this browser.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
