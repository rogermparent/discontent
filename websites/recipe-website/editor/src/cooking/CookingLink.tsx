"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  CookingElsewhereContext,
  type CookingElsewhere,
} from "recipe-website-common/components/CookingNow/Elsewhere";
import {
  TimerShareContext,
  type TimerShare,
} from "recipe-website-common/components/View/Timers";
import { keepsRinging } from "recipe-website-common/components/View/Timers/ringPreference";
import { appState } from "recipe-website-common/state/appState";
import { forgetStoredPicks } from "recipe-website-common/util/alternatives";
import type {
  CookingAnswer,
  CookingVisit,
} from "recipe-website-common/util/cookingShare";
import {
  KitchenLink,
  type KitchenLinkView,
  type TimerShareHost,
} from "recipe-website-common/util/kitchenLink";
import { ShoppingLive } from "recipe-website-common/util/shoppingLive";
import { currentSubscription } from "@/pwa/pushClient";
import { screenKind } from "./screenKind";

/** After a load, once the page is drawn. */
const START_MS = 1_500;
/** How often a page in view asks what is cooking elsewhere. Screens that cook
 * together hear of it at once instead. */
export const LOOK_MS = 30_000;
/** Held by the device's window that takes in another screen's timers. */
const COOK_LOCK = "recipe-cooking";

const ALONE: KitchenLinkView = { with: [] };

async function send(
  visit: Omit<CookingVisit, "screen">,
  screen: CookingVisit["screen"],
  { leaving }: { leaving: boolean },
): Promise<CookingAnswer | undefined> {
  const endpoint = leaving
    ? undefined
    : (await currentSubscription())?.endpoint;
  const response = await fetch("/api/cooking", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...visit,
      screen: {
        ...screen,
        keepRinging: keepsRinging(),
        ...(endpoint ? { endpoint } : {}),
      },
    } satisfies CookingVisit),
    /* Sent though the page goes: the phone is put down after a tick. */
    keepalive: leaving,
    cache: "no-store",
  });
  return response.ok ? ((await response.json()) as CookingAnswer) : undefined;
}

/**
 * One of the device's windows rings for another screen's timers: the one last
 * used. Without the browser's locks (an address without HTTPS), any in view.
 */
function cookWindow(onTaken: () => void) {
  let mine = false;
  let release: (() => void) | undefined;
  let stopped = false;
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  const claim = (options: LockOptions) => {
    if (mine || stopped || !locks) return;
    void locks
      .request(COOK_LOCK, options, (lock) => {
        if (!lock || stopped) return;
        mine = true;
        onTaken();
        return new Promise<void>((done) => (release = done));
      })
      .catch(() => undefined) /* Taken by another window. */
      .finally(() => (mine = false));
  };
  return {
    /** Taken if no other window has it. */
    look: () => claim({ ifAvailable: true }),
    /** Taken whoever has it: the cook is at this one. */
    take: () => {
      claim({ steal: true });
      /* The lock comes in a moment; the tap is now. */
      if (locks && !stopped) mine = true;
    },
    has: () => (locks ? mine : document.visibilityState === "visible"),
    stop: () => {
      stopped = true;
      release?.();
    },
  };
}

/**
 * Carry on cooking on another screen (`docs/cook-another-screen.md`), for a
 * signed-in editor: around every page, so what is on the go here can be
 * carried on elsewhere and what is going elsewhere is offered here. The rules
 * are `KitchenLink`'s; this is its editor, its clock and its windows.
 */
export function CookingLink({
  owner,
  children,
}: {
  /** `sessionKeyOf` the person signed in. */
  owner: string;
  children: ReactNode;
}) {
  const [link, setLink] = useState<{
    kitchen: KitchenLink;
    windows: ReturnType<typeof cookWindow>;
  }>();
  /* The timers' host is there before the link is. */
  const [host, setHost] = useState<TimerShareHost>();

  useEffect(() => {
    const state = appState();
    let made: typeof link;
    let timer: number | undefined;
    const start = () => {
      window.clearTimeout(timer);
      if (made || state.person() !== owner) return;
      timer = window.setTimeout(() => {
        const windows = cookWindow(() => void made?.kitchen.visit());
        made = {
          windows,
          kitchen: new KitchenLink({
            state,
            owner,
            kind: screenKind(navigator),
            send,
            takesTimers: () => windows.has(),
            openedAt: performance.timeOrigin,
            carriesOn: (slug) => forgetStoredPicks(localStorage, slug),
          }),
        };
        windows.look();
        setLink(made);
      }, START_MS);
    };
    const stop = state.onPerson(start);
    start();
    return () => {
      stop();
      window.clearTimeout(timer);
      made?.kitchen.stop();
      made?.windows.stop();
      setLink(undefined);
    };
  }, [owner]);

  useEffect(
    () => (link && host ? link.kitchen.attach(host) : undefined),
    [link, host],
  );

  const view = useSyncExternalStore(
    useCallback(
      (listener) => link?.kitchen.subscribe(listener) ?? (() => undefined),
      [link],
    ),
    () => link?.kitchen.view() ?? ALONE,
    () => ALONE,
  );

  /* Asked when the page opens or is looked at again, now and then while it is,
     and once more as it goes. */
  useEffect(() => {
    if (!link) return;
    const { kitchen, windows } = link;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      windows.look();
      void kitchen.visit();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") look();
      else void kitchen.visit({ leaving: true });
    };
    look();
    const every = window.setInterval(look, LOOK_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", look);
    return () => {
      window.clearInterval(every);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", look);
    };
  }, [link]);

  /* Cooking with another screen: hear it at once, in the background too, where
     a timer stopped there may be ringing. */
  const together = view.with.length > 0;
  useEffect(() => {
    if (!link || !together) return;
    const { kitchen } = link;
    const live = new ShoppingLive({ url: "/api/cooking/events" });
    live.bind({
      read: async () => ((await kitchen.visit()) ? "applied" : "failed"),
    });
    kitchen.onVersion = (version) => live.holds(version);
    kitchen.onSending = (sending) => live.setSending(sending);
    live.open();
    return () => {
      kitchen.onVersion = undefined;
      kitchen.onSending = undefined;
      live.close();
    };
  }, [link, together]);

  const share = useMemo<TimerShare>(
    () => ({
      attach(given) {
        setHost(given);
        return () => setHost((now) => (now === given ? undefined : now));
      },
      timersChanged: () => link?.kitchen.timersChanged(),
      restored: (ids) => link?.kitchen.restored(ids),
    }),
    [link],
  );

  const elsewhere = useMemo<CookingElsewhere>(
    () => ({
      ...view,
      here:
        typeof navigator === "undefined" ? "computer" : screenKind(navigator),
      carryOn() {
        link?.windows.take();
        link?.kitchen.carryOn();
      },
      notNow: () => link?.kitchen.notNow(),
      apart: () => link?.kitchen.apart(),
    }),
    [link, view],
  );

  return (
    <TimerShareContext.Provider value={share}>
      <CookingElsewhereContext.Provider value={elsewhere}>
        {children}
      </CookingElsewhereContext.Provider>
    </TimerShareContext.Provider>
  );
}
