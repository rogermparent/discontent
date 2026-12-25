"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@discontent/component-library/components/ui/sheet";
import { inventoryKey } from "../../util/inventoryText";
import type { ShelfOffer } from "../../util/shoppingShelf";
import { useInventory, useMakeSettings } from "../MakePage/useInventory";
import type { ShoppingList } from "./useShoppingList";

/** "1 thing", "10 things". */
function things(count: number): string {
  return `${count} ${count === 1 ? "thing" : "things"}`;
}

/** Rows shown before "N more": the whole sheet stays in thumb reach. */
const FIRST = 4;

/** What went on the shelf from here, until it is taken off or dismissed. */
interface Shelved {
  names: string[];
  /** Those that went on this device's own list too. */
  device: string[];
  /** Taken off again. */
  off?: true;
}

/**
 * After Done shopping (`docs/shopping-shelf.md`): what was bought, offered
 * for the shelf. It asks every time and adds nothing by itself. What goes on
 * is one change of the shared list of what's on hand; What can I make?
 * counts this device's own list unless told otherwise, so they go on that
 * one too when it is the one it counts.
 */
export function usePutAway(list: ShoppingList) {
  const [offer, setOffer] = useState<ShelfOffer>();
  const [open, setOpen] = useState(false);
  const [shelved, setShelved] = useState<Shelved>();
  const device = useInventory();
  const { source } = useMakeSettings();

  return {
    offer,
    open,
    shelved,
    ask: (next: ShelfOffer) => {
      setShelved(undefined);
      setOffer(next);
      setOpen(true);
    },
    close: () => setOpen(false),
    forget: () => setShelved(undefined),
    add: (names: string[]) => {
      list.shelve(names);
      const have = new Set(device.have.map(inventoryKey));
      const fresh =
        device.ready && source === "browser"
          ? names.filter((name) => !have.has(inventoryKey(name)))
          : [];
      if (fresh.length > 0) device.add(fresh);
      setShelved({ names, device: fresh });
      setOpen(false);
    },
    takeOff: () => {
      if (!shelved) return;
      list.unshelve(shelved.names);
      if (shelved.device.length > 0) {
        const gone = new Set(shelved.device.map(inventoryKey));
        device.setHave(
          device.have.filter((item) => !gone.has(inventoryKey(item))),
        );
      }
      setShelved({ ...shelved, off: true });
    },
  };
}

export type PutAway = ReturnType<typeof usePutAway>;

/** "Put it on your shelf?": what was bought, ticked, and one button. */
export function PutAwaySheet({
  putAway,
  closed,
  focusAfter,
}: {
  putAway: PutAway;
  /** It was answered, either way (or swiped away). */
  closed(): void;
  /** The sheet is gone: where the page's focus goes. */
  focusAfter(): void;
}) {
  const { offer, open } = putAway;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        putAway.close();
        closed();
      }}
    >
      <SheetContent
        side="bottom"
        className="max-h-[85dvh] gap-0 rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        data-testid="shopping-put-away"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          focusAfter();
        }}
      >
        {offer && (
          <PutAwayForm
            offer={offer}
            add={(names) => {
              putAway.add(names);
              closed();
            }}
            skip={() => {
              putAway.close();
              closed();
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function PutAwayForm({
  offer,
  add,
  skip,
}: {
  offer: ShelfOffer;
  add(names: string[]): void;
  skip(): void;
}) {
  const id = useId();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  /* One or two over is no reason for a button that takes as much room. */
  const [all, setAll] = useState(offer.items.length <= FIRST + 2);
  const rows = useRef<HTMLUListElement>(null);
  const chosen = offer.items.filter((item) => !off.has(item.name));
  const shown = all ? offer.items : offer.items.slice(0, FIRST);
  const bought = offer.items.length + offer.already.length;
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-col gap-3 p-4">
      <SheetHeader className="p-0 pr-8">
        <SheetTitle className="font-display text-xl">
          Put it on your shelf?
        </SheetTitle>
        <SheetDescription>
          You bought {things(bought)}. Untick what&apos;s already used up.
        </SheetDescription>
      </SheetHeader>
      <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4">
        <ul ref={rows} className="flex flex-col divide-y divide-border">
          {shown.map((item, index) => (
            <li key={item.name} className="flex min-h-12 items-center gap-3">
              <input
                id={`${id}-${index}`}
                type="checkbox"
                className="size-6 shrink-0 accent-primary"
                checked={!off.has(item.name)}
                onChange={(event) => {
                  const next = new Set(off);
                  if (event.target.checked) next.delete(item.name);
                  else next.add(item.name);
                  setOff(next);
                }}
              />
              <label
                htmlFor={`${id}-${index}`}
                className="flex min-w-0 flex-1 items-baseline gap-3 py-2.5"
              >
                <span className="min-w-0 flex-1 break-words first-letter:uppercase">
                  {item.name}
                </span>{" "}
                {item.quantity && (
                  <span className="max-w-[45%] text-right font-mono text-xs text-muted-foreground">
                    {item.quantity}
                  </span>
                )}
              </label>
            </li>
          ))}
        </ul>
        {!all && (
          <Button
            type="button"
            variant="ghost"
            className="h-11 w-full text-muted-foreground"
            onClick={() => {
              setAll(true);
              /* The button goes: on to the first of what it showed. */
              window.requestAnimationFrame(() =>
                rows.current
                  ?.querySelectorAll<HTMLInputElement>("input")
                  [FIRST]?.focus(),
              );
            }}
          >
            {offer.items.length - FIRST} more
          </Button>
        )}
        {offer.already.length > 0 && (
          <p
            className="pt-2 text-sm text-muted-foreground"
            data-testid="shopping-put-away-already"
          >
            At home already: {offer.already.join(", ")}.
          </p>
        )}
      </div>
      <Button
        type="button"
        className="h-12 w-full text-[0.9375rem]"
        disabled={chosen.length === 0}
        onClick={() => add(chosen.map((item) => item.name))}
      >
        Add {things(chosen.length)}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="h-12 w-full text-[0.9375rem]"
        onClick={skip}
      >
        Not this time
      </Button>
    </div>
  );
}

/** Focus lands here once the sheet has gone (`data-focus`). */
export const SHELVED_FOCUS = '[data-focus="shelved"]';

/** What the sheet did, over the bottom bar: with a way back, and onwards. */
export function ShelvedNotice({
  putAway,
  offline,
}: {
  putAway: PutAway;
  /** The editor is away: the change waits on this device. */
  offline: boolean;
}) {
  const { shelved } = putAway;
  const text = useRef<HTMLParagraphElement>(null);
  if (!shelved) return null;
  const { names, off } = shelved;
  const one = names.length === 1;
  return (
    <div
      className="mb-2.5 flex items-center gap-2 border-b border-border pb-2.5 text-sm"
      data-testid="shopping-shelved"
    >
      <p
        ref={text}
        role="status"
        tabIndex={-1}
        data-focus="shelved"
        className="min-w-0 flex-1 outline-none"
      >
        {off
          ? "Taken off your shelf again."
          : offline
            ? `${things(names.length)} will go on your shelf when the editor is back.`
            : `${things(names.length)} went on your shelf.`}{" "}
        {!off && (
          <Link
            href="/make"
            className="font-medium whitespace-nowrap underline underline-offset-2"
          >
            What can I make?
          </Link>
        )}
      </p>
      {!off && (
        <Button
          type="button"
          variant="outline"
          className="h-11 shrink-0"
          onClick={() => {
            putAway.takeOff();
            text.current?.focus();
          }}
        >
          {one ? "Take it off" : "Take them off"}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        className="size-11 shrink-0 p-0"
        aria-label="Dismiss"
        onClick={putAway.forget}
      >
        <X aria-hidden className="size-4" />
      </Button>
    </div>
  );
}
