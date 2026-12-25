"use client";

import { useId, useSyncExternalStore } from "react";
import { ChevronDownIcon } from "lucide-react";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { useAppState } from "../../state/useAppState";
import { phoneBar } from "../../state/kinds";
import { useIsOwner } from "./OwnerContext";
import {
  PHONE_BAR_SIZE,
  phoneBarChoices,
  phoneBarItems,
  type SiteNavItem,
} from "./siteNav";

const noSubscription = () => () => {};

/** The bottom bar's pages on this device, and what picks them. */
export function usePhoneBar(isOwner: boolean): {
  items: SiteNavItem[];
  pick: (hrefs: string[]) => void;
  /** False until React has read the pick (`phoneBarPrePaint.ts`). */
  settled: boolean;
} {
  const [picked, setPicked] = useAppState(phoneBar);
  const settled = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  return { items: phoneBarItems(picked, isOwner), pick: setPicked, settled };
}

/**
 * Which pages the phone's bottom bar holds, four at most and one at least,
 * kept on this device: Settings › Bottom bar in the editor, and the phone's
 * menu in both apps. The bar itself changes as they are ticked.
 */
export function PhoneBarPicker() {
  const isOwner = useIsOwner();
  const { items, pick } = usePhoneBar(isOwner);
  const note = useId();
  const inBar = items.map((item) => item.href);
  const full = inBar.length >= PHONE_BAR_SIZE;
  const room = PHONE_BAR_SIZE - inBar.length;
  return (
    <fieldset aria-describedby={note} data-testid="phone-bar-picker">
      <legend className="sr-only">Pages in the bottom bar</legend>
      <p id={note} aria-live="polite" className="text-sm text-muted-foreground">
        {full
          ? "All four places are taken. Untick a page to make room for another."
          : `Room for ${room} more.`}
      </p>
      <div className="mt-3 flex flex-col gap-2">
        {phoneBarChoices(isOwner).map(({ name, href, icon: Icon }) => {
          const on = inBar.includes(href);
          return (
            <label
              key={href}
              className="flex min-h-12 items-center gap-3 rounded-lg border border-border bg-card px-3 text-base font-medium text-card-foreground has-data-[state=checked]:border-primary has-disabled:text-muted-foreground"
            >
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              <span className="min-w-0 flex-1">{name}</span>
              <Checkbox
                className="size-6"
                checked={on}
                disabled={on ? inBar.length === 1 : full}
                onCheckedChange={(next) =>
                  pick(
                    next === true
                      ? [...inBar, href]
                      : inBar.filter((each) => each !== href),
                  )
                }
              />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** "Bottom bar" in the phone's sheet: its picker, folded. */
export function BottomBarField() {
  return (
    <details className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md p-2 [&::-webkit-details-marker]:hidden">
        Bottom bar
        <ChevronDownIcon
          aria-hidden="true"
          className="size-4 shrink-0 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="px-2 pt-1 pb-2">
        <PhoneBarPicker />
      </div>
    </details>
  );
}
