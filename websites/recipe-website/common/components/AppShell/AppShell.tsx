"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useTransition,
} from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AppWindowIcon, Columns2Icon, LinkIcon, XIcon } from "lucide-react";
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
  useRegisterPaletteActions,
  type PaletteAction,
} from "../CommandPalette/actionSlot";
import { appShell } from "../../shell/appShell";
import { NOTHING_YET } from "../../shell/beside";
import { copyLink, LinkMenu } from "./LinkMenu";
import { closeBeside, openBeside, useSideBySide } from "./useBeside";
import { tabName, useDesktop, useShell } from "./useShell";

/**
 * 70b: the installed app's window. It mounts the shell (`common/shell/shell.ts`)
 * with Next's router, offers "Open in new window" and "Copy link to this
 * page" in ⌘K, says when a page opened behind this one, asks before a switch
 * would drop typing (70e) and has the menu of a held link (`LinkMenu.tsx`).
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
  /* Before paint, and after Next has scrolled: this is rendered below the
   * page. A page come back to is where it was from its first frame. */
  useLayoutEffect(() => {
    appShell()?.located();
  }, [pathname, search]);

  const here = shell !== null;
  const pair = useSideBySide();
  const canSplit = pair !== null;
  const split = canSplit && pair.beside !== null;
  const actions = useMemo<PaletteAction[]>(() => {
    if (!here) return [];
    /* An app's window has no address bar to copy it from. */
    const copy: PaletteAction = {
      value: "action:copy-link",
      name: "Copy link to this page",
      keywords: ["copy", "link", "address", "url"],
      icon: LinkIcon,
      run: () => void copyLink(window.location.href),
    };
    const openWindow: PaletteAction = {
      value: "action:new-window",
      name: "Open in new window",
      keywords: ["window", "second", "beside"],
      icon: AppWindowIcon,
      run: () => appShell()?.openWindow(),
    };
    const sideBySide: PaletteAction = {
      value: "action:side-by-side",
      name: split ? "Close the page beside" : "Side by side",
      keywords: ["side by side", "split", "two pages", "beside", "half"],
      icon: Columns2Icon,
      run: () => (split ? closeBeside() : openBeside(NOTHING_YET)),
    };
    return [
      ...(canSplit ? [sideBySide] : []),
      ...(desktop ? [openWindow] : []),
      copy,
    ];
  }, [here, desktop, canSplit, split]);
  useRegisterPaletteActions(actions);

  if (!shell) return null;
  const { notice, asking } = shell;

  return (
    <>
      <div
        ref={corner}
        tabIndex={-1}
        className="pointer-events-none fixed bottom-[calc(4.5rem+var(--timer-tray,0px)+env(safe-area-inset-bottom))] left-3 z-40 flex max-w-[calc(100vw-1.5rem)] flex-col items-start gap-2 outline-none sm:bottom-4 sm:left-4 print:hidden"
      >
        {/* Always there, so a screen reader hears it filled. A dialog that is
            closing hides everything but `aria-live`. */}
        <div role="status" aria-live="polite" data-testid="shell-notice">
          {notice ? (
            <div className="pointer-events-auto flex max-w-sm flex-wrap items-center gap-2 rounded-lg border border-border bg-card py-1 pr-1 pl-4 text-sm shadow-lg">
              <span className="min-w-0 flex-1 py-1 break-words">
                {notice.kind === "said"
                  ? notice.text
                  : notice.kind === "behind"
                    ? `Opened behind this page: ${tabName(notice.page)}`
                    : `${tabName(notice.page)} is waiting in a tab behind this page.`}
              </span>
              {notice.kind !== "said" ? (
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
              ) : notice.to ? (
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="min-h-11 min-w-11"
                >
                  <Link
                    href={notice.to.url}
                    onClick={() => {
                      corner.current?.focus();
                      appShell()?.dismiss();
                    }}
                  >
                    {notice.to.label}
                  </Link>
                </Button>
              ) : null}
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
      <LinkMenu shell={shell} />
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
