"use client";

import { AppWindowIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { ShellSnapshot } from "../../shell/shell";
import { appShell } from "../../shell/appShell";
import { tabName, useDesktop } from "./useShell";

const ROW =
  "min-h-11 min-w-0 flex-1 rounded-sm px-2 py-1 text-left text-sm hover:bg-accent aria-[current=page]:font-medium";

function Row({ name, note }: { name: string; note: string }) {
  return (
    <>
      <span className="block truncate">{name}</span>
      <span className="block truncate text-xs text-muted-foreground">
        {note}
      </span>
    </>
  );
}

/**
 * 70e: every tab of the window, the one closed last, and the tabs of the
 * app's other windows (D4a). The phone's Tabs sheet and the desktop strip's
 * list are both this. A page can't bring another window forward, so a tab
 * there is opened here as well.
 */
export function TabList({
  shell,
  done,
}: {
  shell: ShellSnapshot;
  /** A tab was chosen: the list can go. */
  done: () => void;
}) {
  const desktop = useDesktop();
  const { pages, active, closed, others } = shell;
  return (
    <>
      <ul data-testid="tab-list" className="flex flex-col">
        {pages.map((page) => {
          const current = page.id === active;
          const name = tabName(page);
          return (
            <li key={page.id} className="flex items-center gap-1">
              <button
                type="button"
                aria-current={current ? "page" : undefined}
                className={ROW}
                onClick={() => {
                  done();
                  appShell()?.go(page.id);
                }}
              >
                <Row name={name} note={current ? "This page" : page.url} />
              </button>
              {desktop ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="min-h-11 min-w-11"
                  aria-label={`Open ${name} in new window`}
                  title="Open in new window"
                  onClick={() => {
                    done();
                    appShell()?.toWindow(page.id);
                  }}
                >
                  <AppWindowIcon aria-hidden="true" />
                </Button>
              ) : null}
              {pages.length > 1 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="min-h-11 min-w-11"
                  aria-label={`Close ${name}`}
                  onClick={(event) => {
                    if (current) done();
                    /* Its button goes with it: focus the live page's row. */
                    else {
                      event.currentTarget
                        .closest("ul")
                        ?.querySelector<HTMLElement>("[aria-current]")
                        ?.focus();
                    }
                    appShell()?.close(page.id);
                  }}
                >
                  <XIcon aria-hidden="true" />
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {closed ? (
        <Button
          type="button"
          variant="ghost"
          className="mt-1 min-h-11 w-full justify-start gap-2 border-t border-border px-2 font-normal"
          data-testid="tab-reopen"
          onClick={() => {
            done();
            appShell()?.reopen();
          }}
        >
          <RotateCcwIcon aria-hidden="true" />
          <span className="min-w-0 truncate">Reopen {closed}</span>
        </Button>
      ) : null}
      {others.length > 0 ? (
        <div className="mt-1 border-t border-border pt-2">
          <h3 className="px-2 text-xs font-medium text-muted-foreground">
            In other windows
          </h3>
          <ul data-testid="tab-list-others" className="flex flex-col">
            {others.flatMap((other) =>
              other.pages.map((page) => (
                <li key={`${other.id}:${page.id}`} className="flex">
                  <button
                    type="button"
                    className={ROW}
                    onClick={() => {
                      done();
                      appShell()?.openHere(page.url, page.title);
                    }}
                  >
                    <Row name={tabName(page)} note="Open here too" />
                  </button>
                </li>
              )),
            )}
          </ul>
        </div>
      ) : null}
    </>
  );
}
