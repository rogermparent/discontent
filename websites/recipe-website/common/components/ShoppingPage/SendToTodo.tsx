"use client";

import { useId, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { DialogClose } from "@discontent/component-library/components/ui/dialog";
import { Input } from "@discontent/component-library/components/ui/input";
import { todoAddress } from "../../state/kinds";
import { useAppState } from "../../state/useAppState";
import { todoUrl, type SharedList } from "../../util/listLink";
import { lineCount } from "./parts";

/** What was typed as a web address' start: "localhost:3005" is one too. */
function readTodoAddress(text: string): string | undefined {
  const typed = text.trim();
  if (!typed) return undefined;
  try {
    const url = new URL(
      /^https?:\/\//i.test(typed)
        ? typed
        : `${/^(localhost|[\d.]+)(:|\/|$)/i.test(typed) ? "http" : "https"}://${typed}`,
    );
    return url.origin;
  } catch {
    return undefined;
  }
}

/**
 * Export › To my todo app: the list opens there (`websites/todo`), which says
 * what it will add before it does. The way is one way: ticks there stay there.
 */
export function SendToTodo({
  listFor,
  stores,
  count,
}: {
  /** The list as it goes; `perStore`, with each store's lines on their own. */
  listFor: (perStore: boolean) => SharedList;
  /** Whether its lines are for a store, so they can go on that store's list. */
  stores: boolean;
  count: number;
}) {
  const ids = { address: useId(), about: useId() };
  const [kept, keep] = useAppState(todoAddress);
  const [typed, setTyped] = useState<string>();
  const [perStore, setPerStore] = useState(true);
  const address = readTodoAddress(typed ?? kept ?? "");
  const url = address && todoUrl(address, listFor(stores && perStore));
  return (
    <>
      {count === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">
          Nothing left to buy.
        </p>
      ) : (
        <>
          {stores && (
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-primary"
                checked={perStore}
                onChange={(event) => setPerStore(event.target.checked)}
              />
              A list for each store, seen together there
            </label>
          )}
          <div className="space-y-1">
            <label htmlFor={ids.address} className="text-sm font-medium">
              Your todo app’s address
            </label>
            <Input
              id={ids.address}
              className="h-11 text-base"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="http://localhost:3005"
              aria-describedby={ids.about}
              value={typed ?? kept ?? ""}
              onChange={(event) => setTyped(event.target.value)}
            />
            <p id={ids.about} className="text-xs text-muted-foreground">
              Kept on this device. Send the list again to bring the one there up
              to date. What you tick there stays there.
            </p>
          </div>
        </>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <DialogClose asChild>
          <Button type="button" variant="ghost" className="h-11">
            Close
          </Button>
        </DialogClose>
        {url ? (
          <Button asChild className="h-11">
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              onClick={() => keep(address)}
            >
              Send {lineCount(count)}
            </a>
          </Button>
        ) : (
          <Button type="button" className="h-11" disabled>
            Send {lineCount(count)}
          </Button>
        )}
      </div>
    </>
  );
}
