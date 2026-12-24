"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AppWindowIcon, LayersIcon, XIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@discontent/component-library/components/ui/popover";
import {
  useRegisterPaletteAction,
  type PaletteAction,
} from "recipe-website-common/components/CommandPalette/actionSlot";
import { appShell } from "./shellInstance";
import { mayHoldWork } from "./heldPages";

const subscribe = (listener: () => void) =>
  appShell()?.subscribe(listener) ?? (() => undefined);
const read = () => appShell()?.getSnapshot() ?? null;
const readOnServer = () => null;

/** A second window is a desktop thing: a phone would open a browser. */
const DESKTOP = "(hover: hover) and (pointer: fine)";
function subscribeDesktop(listener: () => void) {
  const query = window.matchMedia(DESKTOP);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/**
 * 70b: the installed app's window. It mounts the shell (`shell/shell.ts`)
 * with Next's router, offers "Open in new window" in ⌘K, and shows **Open
 * pages**: a plain list of the window's pages, here until 70e's tab strip
 * and Tabs sheet. In a browser tab it renders and does nothing.
 */
export function AppShell({ session }: { session: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const shell = useSyncExternalStore(subscribe, read, readOnServer);
  const desktop = useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP).matches,
    () => false,
  );
  const [listOpen, setListOpen] = useState(false);
  /* The list goes with its last other page; it must not come back open. */
  if (listOpen && (shell?.pages.length ?? 0) < 2) setListOpen(false);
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
  const { pages, active, notice } = shell;
  const named = (page: { title: string; url: string }) =>
    page.title || page.url;

  return (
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
                ? `Opened behind this page: ${named(notice.page)}`
                : `${named(notice.page)} is waiting in Open pages. Save first: going there drops unsaved changes on this page.`}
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
      {pages.length > 1 ? (
        <Popover open={listOpen} onOpenChange={setListOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="pointer-events-auto min-h-11 bg-card shadow-lg"
              data-testid="open-pages"
            >
              <LayersIcon aria-hidden="true" />
              Open pages ({pages.length})
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            side="top"
            aria-label="Open pages"
            className="max-h-[60vh] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto p-2"
          >
            <ul data-testid="open-pages-list" className="flex flex-col">
              {pages.map((page) => {
                const current = page.id === active;
                return (
                  <li key={page.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-current={current ? "page" : undefined}
                      className="min-h-11 min-w-0 flex-1 rounded-sm px-2 py-1 text-left text-sm hover:bg-accent aria-[current=page]:font-medium"
                      onClick={() => {
                        setListOpen(false);
                        appShell()?.go(page.id);
                      }}
                    >
                      <span className="block truncate">{named(page)}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {current ? "This page" : page.url}
                      </span>
                    </button>
                    {windows ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-11 min-w-11"
                        aria-label={`Open ${named(page)} in new window`}
                        title="Open in new window"
                        onClick={() => {
                          setListOpen(false);
                          appShell()?.openWindow(page.url);
                          /* It moves there; this page stays here too. */
                          appShell()?.close(page.id);
                        }}
                      >
                        <AppWindowIcon aria-hidden="true" />
                      </Button>
                    ) : null}
                    {current ? null : (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-11 min-w-11"
                        aria-label={`Close ${named(page)}`}
                        onClick={(event) => {
                          /* Its button goes with it: focus the live page's
                           * row, or the corner when the list goes too. */
                          const row = event.currentTarget
                            .closest("ul")
                            ?.querySelector<HTMLElement>("[aria-current]");
                          (pages.length > 2 ? row : corner.current)?.focus();
                          appShell()?.close(page.id);
                        }}
                      >
                        <XIcon aria-hidden="true" />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            {mayHoldWork(pathname) ? (
              <p className="px-2 pt-2 text-xs text-muted-foreground">
                Save first: going to another page drops unsaved changes here.
              </p>
            ) : null}
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  );
}
