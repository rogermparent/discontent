"use client";

import { useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon, PlusIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@discontent/component-library/components/ui/sheet";
import { phoneTabClass } from "recipe-website-common/components/AppLayout/nav";
import { appShell } from "./shellInstance";
import { TabList } from "./TabList";
import { useShell } from "./useShell";

/**
 * 70e (D7): the installed app's tabs on a phone, a fifth button in the
 * bottom bar with how many are open, and a sheet with all of them. Nothing
 * in a browser tab.
 */
export function PhoneTabs() {
  const shell = useShell();
  const [open, setOpen] = useState(false);
  if (!shell) return null;
  const { pages, back, forward } = shell;
  const act = (run: () => void) => () => {
    setOpen(false);
    run();
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) appShell()?.look();
      }}
    >
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label={`Tabs, ${pages.length} open`}
          data-testid="phone-tabs"
          className={phoneTabClass}
        >
          <span
            aria-hidden="true"
            className="flex size-5 items-center justify-center rounded-[0.3rem] border-2 border-current text-[0.65rem] leading-none font-semibold tabular-nums"
          >
            {pages.length}
          </span>
          Tabs
        </button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        aria-describedby={undefined}
        className="max-h-[85dvh] gap-2 overflow-y-auto rounded-t-xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <SheetTitle>Tabs</SheetTitle>
        <div className="grid grid-cols-3 gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            aria-label={back ? `Back to ${back}` : "Back"}
            disabled={!back}
            onClick={act(() => appShell()?.step(-1))}
          >
            <ArrowLeftIcon aria-hidden="true" />
            Back
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            aria-label={forward ? `Forward to ${forward}` : "Forward"}
            disabled={!forward}
            onClick={act(() => appShell()?.step(1))}
          >
            <ArrowRightIcon aria-hidden="true" />
            Forward
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={act(() => appShell()?.newTab())}
          >
            <PlusIcon aria-hidden="true" />
            New tab
          </Button>
        </div>
        <TabList shell={shell} done={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
