"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useTransition,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AppWindowIcon, XIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@discontent/component-library/components/ui/alert-dialog";
import {
  useRegisterPaletteAction,
  type PaletteAction,
} from "../CommandPalette/actionSlot";
import { appShell } from "../../shell/appShell";
import { APP_WINDOW } from "../../shell/capture";
import { installAutoscroll } from "../../autoscroll/autoscroll";
import { tabName, useDesktop, useShell } from "./useShell";

/**
 * 70b: the installed app's window. It mounts the shell (`common/shell/shell.ts`)
 * with Next's router, offers "Open in new window" in ⌘K, says when a page
 * opened behind this one, and asks before a switch would drop typing (70e).
 * The tabs themselves are `TabStrip.tsx` and `PhoneTabs.tsx`. In a browser
 * tab it renders and does nothing.
 */
export function AppShell({ session }: { session: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const shell = useShell();
  const desktop = useDesktop();
  const corner = useRef<HTMLDivElement>(null);
  const [switching, startSwitch] = useTransition();

  useEffect(() => {
    appShell()?.setNavigate((url, how) =>
      startSwitch(() =>
        how?.replace ? router.replace(url) : router.push(url),
      ),
    );
  }, [router]);
  useEffect(() => {
    if (!switching) appShell()?.arrived();
  }, [switching]);
  useEffect(() => {
    appShell()?.setSession(session);
  }, [session]);
  /* 70j: the middle button scrolls, in the app's own window. */
  useEffect(
    () =>
      installAutoscroll(window, {
        enabled: () => document.documentElement.hasAttribute(APP_WINDOW),
      }),
    [],
  );
  /* Before paint, and after Next has scrolled: this is rendered below the
   * page. A page come back to is where it was from its first frame. */
  useLayoutEffect(() => {
    appShell()?.located();
  }, [pathname, search]);

  const windows = shell !== null && desktop;
  const action = useMemo<PaletteAction | undefined>(
    () =>
      windows
        ? {
            value: "action:new-window",
            name: "Open in new window",
            keywords: ["window", "second", "beside"],
            icon: AppWindowIcon,
            run: () => appShell()?.openWindow(),
          }
        : undefined,
    [windows],
  );
  useRegisterPaletteAction(action);

  if (!shell) return null;
  const { notice, asking } = shell;

  return (
    <>
      <div
        ref={corner}
        tabIndex={-1}
        className="pointer-events-none fixed bottom-[calc(4.5rem+var(--timer-tray,0px)+env(safe-area-inset-bottom))] left-3 z-40 flex max-w-[calc(100vw-1.5rem)] flex-col items-start gap-2 outline-none sm:bottom-4 sm:left-4 print:hidden"
      >
        {/* Always there, so a screen reader hears it filled. */}
        <div role="status" data-testid="shell-notice">
          {notice ? (
            <div className="pointer-events-auto flex max-w-sm flex-wrap items-center gap-2 rounded-lg border border-border bg-card py-1 pr-1 pl-4 text-sm shadow-lg">
              <span className="min-w-0 flex-1 py-1 break-words">
                {notice.kind === "behind"
                  ? `Opened behind this page: ${tabName(notice.page)}`
                  : `${tabName(notice.page)} is waiting in a tab behind this page.`}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11 min-w-11"
                onClick={() => {
                  corner.current?.focus();
                  appShell()?.go(notice.page.id);
                }}
              >
                Go to it
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-11 min-w-11"
                aria-label="Dismiss"
                onClick={() => {
                  corner.current?.focus();
                  appShell()?.dismiss();
                }}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </div>
      </div>
      <AlertDialog
        open={asking}
        onOpenChange={(open) => {
          if (!open) appShell()?.answer(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave this page?</AlertDialogTitle>
            <AlertDialogDescription>
              It may hold changes that aren&apos;t saved. Leaving drops them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay here</AlertDialogCancel>
            <AlertDialogAction onClick={() => appShell()?.answer(true)}>
              Leave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
