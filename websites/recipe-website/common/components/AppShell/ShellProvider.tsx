"use client";

import {
  Fragment,
  Suspense,
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { PageKeeperContext } from "../../context/PageKeeper";
import { KitchenTimers } from "../View/Timers";
import { WhatsNew } from "../WhatsNew";
import { installAutoscroll } from "../../autoscroll/autoscroll";
import { appShell } from "../../shell/appShell";
import { APP_WINDOW } from "../../shell/capture";

const subscribe = (listener: () => void) =>
  appShell()?.subscribe(listener) ?? (() => undefined);

/** Rendered before the page, so its effect runs before any of the page's. */
function Address() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useLayoutEffect(() => {
    appShell()?.addressed();
  }, [pathname, search]);
  return null;
}

/**
 * 70c: what the shell (`AppShell.tsx`) gives the pages: somewhere to keep
 * what the reader is in the middle of, and the kitchen timers, which
 * outlive the page they were started on. In a browser tab nothing is kept,
 * and the timers last as long as the tab's document.
 */
export function ShellProvider({ children }: { children: ReactNode }) {
  const keeper = useSyncExternalStore(
    subscribe,
    () => appShell()?.getKeeper() ?? null,
    () => null,
  );
  const turn = useSyncExternalStore(
    subscribe,
    () => appShell()?.getTurn() ?? 0,
    () => 0,
  );
  /* 70j: the middle button scrolls, in the app's own window. */
  useEffect(
    () =>
      installAutoscroll(window, {
        enabled: () => document.documentElement.hasAttribute(APP_WINDOW),
      }),
    [],
  );
  return (
    <PageKeeperContext value={keeper}>
      <Suspense fallback={null}>
        <Address />
      </Suspense>
      <KitchenTimers>
        {/* After an update, what changed: above the page, on every page. */}
        <WhatsNew />
        <Fragment key={turn}>{children}</Fragment>
      </KitchenTimers>
    </PageKeeperContext>
  );
}
