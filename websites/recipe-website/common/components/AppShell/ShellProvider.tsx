"use client";

import {
  Fragment,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { PageKeeperContext } from "../../context/PageKeeper";
import { KitchenTimers } from "../View/Timers";
import { WhatsNew } from "../WhatsNew";
import { installAutoscroll } from "../../autoscroll/autoscroll";
import { appShell } from "../../shell/appShell";
import { APP_WINDOW } from "../../shell/capture";
import { watchPhotoMoves, type PhotoMoves } from "../../photoMove/photoMove";
import { SideBySide, type BesidePageProps } from "./Beside";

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
 * A recipe's photo moves from its card into the page and back
 * (`docs/photo-move.md`), in the app's window and in a browser tab.
 */
function PhotoMove() {
  const pathname = usePathname();
  const moves = useRef<PhotoMoves | null>(null);
  useLayoutEffect(() => {
    moves.current = watchPhotoMoves(window);
    return () => moves.current?.stop();
  }, []);
  /* In the commit that draws the page, whose photo it then looks for. */
  useLayoutEffect(() => {
    moves.current?.arrived();
  }, [pathname]);
  return null;
}

/**
 * 70c: what the shell (`AppShell.tsx`) gives the pages: somewhere to keep
 * what the reader is in the middle of, and the kitchen timers, which
 * outlive the page they were started on. In a browser tab nothing is kept,
 * and the timers last as long as the tab's document.
 */
export function ShellProvider({
  BesidePage,
  children,
}: {
  /** What draws a page beside another; none, and there are never two. */
  BesidePage?: ComponentType<BesidePageProps>;
  children: ReactNode;
}) {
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
      <PhotoMove />
      <KitchenTimers>
        {/* After an update, what changed: above the page, on every page. */}
        <WhatsNew />
        <SideBySide Page={BesidePage}>
          <Fragment key={turn}>{children}</Fragment>
        </SideBySide>
      </KitchenTimers>
    </PageKeeperContext>
  );
}
