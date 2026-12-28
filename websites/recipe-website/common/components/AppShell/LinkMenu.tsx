"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import {
  AppWindowIcon,
  Columns2Icon,
  LinkIcon,
  Share2Icon,
  SquarePlusIcon,
} from "lucide-react";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@discontent/component-library/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@discontent/component-library/components/ui/sheet";
import type { ShellSnapshot } from "../../shell/shell";
import { appShell } from "../../shell/appShell";
import { goesBeside } from "../../shell/beside";
import {
  MENU_ROW,
  menuItem,
  useItemActions,
  type ItemAction,
  type ItemPanel,
  type ItemRun,
  type MenuItem,
} from "./itemActions";
import { openBeside, useSideBySide } from "./useBeside";
import { useDesktop } from "./useShell";

/** Copies an address, and says so where the shell's notices are. */
export async function copyLink(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    appShell()?.say("Link copied");
  } catch {
    appShell()?.say("This browser would not copy the link.");
  }
}

const openTab: ItemRun = {
  id: "open-tab",
  label: "Open in new tab",
  icon: SquarePlusIcon,
  run: ({ url, name }) => appShell()?.openBehind(url, name),
};
const beside: ItemRun = {
  id: "open-beside",
  label: "Open side by side",
  icon: Columns2Icon,
  run: ({ url }) => openBeside(url),
};
const openWindow: ItemRun = {
  id: "open-window",
  label: "Open in new window",
  icon: AppWindowIcon,
  run: ({ url }) => appShell()?.openWindow(url),
};
const copy: ItemRun = {
  id: "copy-link",
  label: "Copy link",
  icon: LinkIcon,
  run: ({ url }) => void copyLink(url),
};
const share: ItemRun = {
  id: "share",
  label: "Share…",
  icon: Share2Icon,
  /* Closing the system's sheet rejects too. */
  run: ({ url, name }) =>
    void navigator.share({ title: name, url }).catch(() => undefined),
};

/** One function: a panel may do its work in an effect. */
const done = () => appShell()?.closeMenu();

/** Up and Down walk the rows, as in the app's other lists. */
function walk(event: KeyboardEvent<HTMLUListElement>) {
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const to = (
    {
      ArrowDown: at + 1,
      ArrowUp: at < 0 ? rows.length - 1 : at - 1,
      Home: 0,
      End: rows.length - 1,
    } as Record<string, number | undefined>
  )[event.key];
  if (to === undefined) return;
  event.preventDefault();
  rows.at(to % rows.length)?.focus();
}

/**
 * 70i: the installed app's own menu on an in-app link: held down on a phone
 * (a sheet from the bottom), right-clicked or by the Menu key on a desktop
 * (at the pointer). `common/shell/capture.ts` says which links; the rest,
 * and every link in a browser tab, keep the browser's menu.
 */
export function LinkMenu({ shell }: { shell: ShellSnapshot }) {
  const desktop = useDesktop();
  const front = useSideBySide()?.front;
  const registered = useItemActions();
  const { menu } = shell;
  /* What it was open on last stays in it as it slides away. Each opening is
   * a menu of its own, which takes the focus: `times` is its key. */
  const [{ shown, times }, setShown] = useState({ shown: menu, times: 0 });
  const [panel, setPanel] = useState<ItemPanel | null>(null);
  if (menu && menu !== shown) {
    setShown({ shown: menu, times: times + 1 });
    setPanel(null);
  }
  const item = useMemo<MenuItem | null>(
    () => shown && menuItem(shown.url, shown.name),
    [shown],
  );
  if (!shown || !item) return null;
  const { pathname, search } = new URL(item.url);
  const address = pathname + search;

  const offered = registered.filter(
    (one) => !one.kinds || one.kinds.includes(item.kind),
  );
  const sends = offered.filter((one) => one.sends);
  const actions: ItemAction[] = [
    openTab,
    ...(front && goesBeside(window.location.pathname, address) ? [beside] : []),
    ...(desktop ? [openWindow] : []),
    ...offered.filter((one) => !one.sends),
    ...(sends.length > 0
      ? sends
      : [copy, ...(typeof navigator.share === "function" ? [share] : [])]),
  ];

  const Panel = panel?.panel;
  const body = Panel ? (
    <Panel item={item} done={done} />
  ) : (
    /* A recipe has ten rows: they scroll on a screen that is short. */
    <ul
      className="flex min-h-0 flex-col overflow-y-auto overscroll-contain"
      onKeyDown={walk}
    >
      {actions.map((action) => (
        <li key={action.id}>
          <button
            type="button"
            className={MENU_ROW}
            data-testid={`link-menu-${action.id}`}
            onClick={() => {
              if ("panel" in action) {
                setPanel(action);
                return;
              }
              done();
              action.run(item);
            }}
          >
            <action.icon
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground"
            />
            {typeof action.label === "string"
              ? action.label
              : action.label(item)}
          </button>
        </li>
      ))}
    </ul>
  );
  const root = {
    "data-testid": "link-menu",
    /* A link of its own keeps the browser's menu. */
    "data-link-menu": "",
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      /* Unless a click elsewhere, or the next menu, has it. */
      const free = document.activeElement === document.body;
      if (free && shown.anchor.isConnected) {
        shown.anchor.focus({ preventScroll: true });
      }
    },
  };
  const onOpenChange = (open: boolean) => {
    if (!open) done();
  };

  if (desktop) {
    return (
      <Popover key={times} open={menu !== null} onOpenChange={onOpenChange}>
        <PopoverAnchor
          className="pointer-events-none fixed"
          style={{ left: shown.x, top: shown.y }}
        />
        <PopoverContent
          {...root}
          align="start"
          sideOffset={0}
          aria-label={item.name || address}
          collisionPadding={8}
          /* As tall as the room it has above or below the pointer: its last
             rows were off the screen, where nothing scrolls to them. */
          className="flex max-h-[min(34rem,var(--radix-popover-content-available-height))] w-72 max-w-[calc(100vw-2rem)] flex-col gap-1 p-2"
        >
          <p
            aria-hidden="true"
            className="truncate px-2 pt-1 text-xs font-medium text-muted-foreground"
          >
            {item.name || address}
          </p>
          {body}
        </PopoverContent>
      </Popover>
    );
  }
  return (
    <Sheet key={times} open={menu !== null} onOpenChange={onOpenChange}>
      <SheetContent
        {...root}
        side="bottom"
        panelClassName="rounded-t-xl"
        className="gap-2 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <div className="min-w-0 pr-8">
          <SheetTitle className="line-clamp-2 break-words">
            {item.name || address}
          </SheetTitle>
          <SheetDescription className="truncate">{address}</SheetDescription>
        </div>
        {body}
      </SheetContent>
    </Sheet>
  );
}
