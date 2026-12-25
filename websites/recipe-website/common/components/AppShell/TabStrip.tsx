"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  Columns2Icon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@discontent/component-library/components/ui/popover";
import type { ShellSnapshot } from "../../shell/shell";
import { appShell } from "../../shell/appShell";
import { NOTHING_YET } from "../../shell/beside";
import { TabList } from "./TabList";
import { closeBeside, openBeside, useSideBySide } from "./useBeside";
import { tabName, useShell } from "./useShell";

const ICON_BUTTON =
  "inline-flex size-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40 pointer-coarse:size-11";

function StripButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      className={ICON_BUTTON}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Strip({ shell }: { shell: ShellSnapshot }) {
  const { pages, active, back, forward } = shell;
  const [listOpen, setListOpen] = useState(false);
  const pair = useSideBySide();
  const row = useRef<HTMLUListElement>(null);

  /* The live tab in view. Not `scrollIntoView`: it would scroll the page to
   * a strip that isn't pinned. */
  useLayoutEffect(() => {
    const list = row.current;
    const tab = list?.querySelector<HTMLElement>("[data-current]");
    if (!list || !tab) return;
    const [outer, inner] = [list, tab].map((el) => el.getBoundingClientRect());
    if (inner.left < outer.left) list.scrollLeft += inner.left - outer.left;
    else if (inner.right > outer.right) {
      list.scrollLeft += inner.right - outer.right;
    }
  }, [active, pages.length]);

  const close = (id: string) => {
    /* Its button goes with it. */
    row.current?.querySelector<HTMLElement>("[aria-current]")?.focus();
    appShell()?.close(id);
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl items-center gap-0.5 px-2">
      <StripButton
        label={back ? `Back to ${back}` : "Back"}
        disabled={!back}
        onClick={() => appShell()?.step(-1)}
      >
        <ArrowLeftIcon aria-hidden="true" className="size-4" />
      </StripButton>
      <StripButton
        label={forward ? `Forward to ${forward}` : "Forward"}
        disabled={!forward}
        onClick={() => appShell()?.step(1)}
      >
        <ArrowRightIcon aria-hidden="true" className="size-4" />
      </StripButton>
      <ul
        ref={row}
        className="ml-1 flex h-full min-w-0 items-stretch overflow-x-auto border-l border-border [scrollbar-width:none]"
      >
        {pages.map((page) => {
          const current = page.id === active;
          const name = tabName(page);
          return (
            <li
              key={page.id}
              data-testid="tab"
              data-current={current ? "" : undefined}
              className={cn(
                "flex min-w-28 shrink basis-48 items-center border-r border-border",
                current
                  ? "bg-background shadow-[inset_0_2px_0_var(--primary)]"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              )}
              /* A middle click closes a tab, as in a browser; its press
               * would start Windows' autoscroll. */
              onMouseDown={(event) => {
                if (event.button === 1) event.preventDefault();
              }}
              onAuxClick={(event) => {
                if (event.button === 1) close(page.id);
              }}
            >
              <button
                type="button"
                aria-current={current ? "page" : undefined}
                title={`${name}\n${page.url}`}
                className="min-w-0 flex-1 self-stretch truncate px-3 text-left text-sm focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset aria-[current=page]:font-medium"
                onClick={() => appShell()?.go(page.id)}
              >
                {name}
              </button>
              {pages.length > 1 ? (
                <button
                  type="button"
                  aria-label={`Close ${name}`}
                  className="mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-sm hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-9"
                  onClick={() => close(page.id)}
                >
                  <XIcon aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <StripButton label="New tab" onClick={() => appShell()?.newTab()}>
        <PlusIcon aria-hidden="true" className="size-4" />
      </StripButton>
      {pair ? (
        <button
          type="button"
          data-beside-toggle
          aria-label="Side by side"
          title={
            pair.front === "plan"
              ? "Side by side with a recipe"
              : "Side by side with a plan"
          }
          aria-pressed={pair.beside !== null}
          className={cn(
            ICON_BUTTON,
            "ml-auto aria-pressed:bg-accent aria-pressed:text-accent-foreground",
          )}
          onClick={() =>
            pair.beside === null ? openBeside(NOTHING_YET) : closeBeside()
          }
        >
          <Columns2Icon aria-hidden="true" className="size-4" />
        </button>
      ) : null}
      <Popover
        open={listOpen}
        onOpenChange={(open) => {
          setListOpen(open);
          if (open) appShell()?.look();
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="All tabs"
            title="All tabs"
            className={cn(ICON_BUTTON, !pair && "ml-auto")}
          >
            <ChevronDownIcon aria-hidden="true" className="size-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          aria-label="All tabs"
          className="max-h-[70vh] w-96 max-w-[calc(100vw-1.5rem)] overflow-y-auto p-2"
        >
          <TabList shell={shell} done={() => setListOpen(false)} />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * 70e: the installed app's tabs, under the masthead from `sm` up (D7 gives
 * the phone a sheet instead). The element is always there and shown by
 * `shell.css` in the app's own window only, so its room is kept from the
 * first paint; the tabs come with the shell. Where the browser has given the
 * app its title bar, that is where it is (`docs/title-bar.md`).
 */
export function TabStrip() {
  const shell = useShell();
  return (
    <nav
      aria-label="Tabs"
      data-tab-strip
      data-testid="tab-strip"
      className="sticky-chrome top-[var(--masthead-height)] z-40 hidden h-[var(--tab-strip-height)] w-full border-b border-border bg-card print:hidden"
    >
      {shell ? <Strip shell={shell} /> : null}
    </nav>
  );
}
