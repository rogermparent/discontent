"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from "@discontent/component-library/components/ui/dialog";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { cn } from "@discontent/component-library/lib/utils";
import {
  exportShoppingText,
  shoppingExportCount,
  type ShoppingExportFormat,
} from "../../util/shoppingExport";
import { viewForStore, type ShoppingView } from "../../util/shoppingView";
import { lineCount } from "./parts";
import type { LaterTrip } from "./Trips";

const FORMATS: { id: ShoppingExportFormat; name: string; about: string }[] = [
  {
    id: "lines",
    name: "For another list app",
    about: "One item per line, nothing else.",
  },
  {
    id: "share",
    name: "To share",
    about: "A title, headings and bullets, for a message or a post.",
  },
];

/**
 * "Export": the list as plain text, in the format its reader needs
 * (`shoppingExport.ts`), shown before it goes anywhere. Copy puts it on the
 * clipboard; Share, where the device has one, opens its share sheet. It
 * starts at the store the page shows, and says so, since on a phone Plan
 * narrows to a store without showing it.
 */
export function ExportList({
  view: fullView,
  store,
  title,
  compact = false,
  later,
}: {
  /** Every store's list; the dialog narrows it. */
  view: ShoppingView;
  /** What waits for a second trip, and its day's name. */
  later?: LaterTrip;
  /** The page's chosen store, or "all". */
  store: string;
  /** What the shared text is headed. */
  title: string;
  /** Only the icon (Shop's bar, when its store menu takes the room). */
  compact?: boolean;
}) {
  return (
    <DialogRoot>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "shrink-0 print:hidden",
            compact ? "size-11 p-0" : "h-10",
          )}
          data-testid="shopping-export"
        >
          {compact ? (
            <>
              <Share2 aria-hidden className="size-4" />
              <span className="sr-only">Export</span>
            </>
          ) : (
            "Export"
          )}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        data-testid="shopping-export-dialog"
      >
        {/* Mounted while open: each opening starts at the page's store. */}
        <ExportBody
          fullView={fullView}
          pageStore={store}
          title={title}
          later={later}
        />
      </DialogContent>
    </DialogRoot>
  );
}

function ExportBody({
  fullView,
  pageStore,
  title,
  later,
}: {
  fullView: ShoppingView;
  pageStore: string;
  title: string;
  later?: LaterTrip;
}) {
  const ids = { format: useId(), store: useId(), text: useId() };
  const textRef = useRef<HTMLDivElement>(null);
  const [format, setFormat] = useState<ShoppingExportFormat>("lines");
  const [store, setStore] = useState(pageStore);
  const [onHand, setOnHand] = useState(false);
  const [withLater, setWithLater] = useState(false);
  const [said, setSaid] = useState("");

  const stores = fullView.stores.flatMap((each) =>
    each.store ? [{ ...each.store, count: each.count }] : [],
  );
  const chosen = stores.some((each) => each.id === store) ? store : "all";
  const view = useMemo(
    () => (chosen === "all" ? fullView : viewForStore(fullView, chosen)),
    [fullView, chosen],
  );
  const laterView = useMemo(
    () =>
      later && chosen !== "all"
        ? viewForStore(later.view, chosen)
        : later?.view,
    [later, chosen],
  );
  const added = withLater ? laterView : undefined;
  const text = useMemo(
    () =>
      [
        exportShoppingText(view, { format, title, onHand }),
        added ? exportShoppingText(added, { format, title: later?.name }) : "",
      ]
        .filter(Boolean)
        .join(format === "lines" ? "\n" : "\n\n"),
    [view, added, later, format, title, onHand],
  );
  const count =
    shoppingExportCount(view, { onHand }) +
    (added ? shoppingExportCount(added) : 0);
  const canShare = typeof navigator.share === "function";

  /* Where the browser refuses, the text is selected to copy by hand. */
  const byHand = (why: string) => {
    setSaid(`${why} The text is selected: copy it from there.`);
    const box = textRef.current?.querySelector("textarea");
    box?.focus();
    box?.select();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid(`Copied ${lineCount(count)}.`);
    } catch {
      byHand("This browser would not copy.");
    }
  };
  const share = async () => {
    setSaid("");
    try {
      await navigator.share({ title, text });
    } catch (error) {
      /* Closing the share sheet is not a failure. */
      if ((error as Error | undefined)?.name === "AbortError") return;
      byHand("This browser would not share.");
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Export the list</DialogTitle>
        <DialogDescription>
          What is left to buy, as plain text.
        </DialogDescription>
      </DialogHeader>

      <fieldset className="flex flex-col gap-1">
        <legend className="sr-only">Format</legend>
        {FORMATS.map((each) => (
          <label
            key={each.id}
            className="flex min-h-11 items-start gap-3 py-1 text-sm"
          >
            <input
              type="radio"
              name={ids.format}
              className="mt-0.5 size-5 shrink-0 accent-primary"
              checked={format === each.id}
              onChange={() => {
                setFormat(each.id);
                setSaid("");
              }}
            />
            <span>
              <span className="block font-medium">{each.name}</span>
              <span className="block text-xs text-muted-foreground">
                {each.about}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {stores.length > 1 && (
        <div className="flex items-center gap-3">
          <label htmlFor={ids.store} className="text-sm font-medium">
            Store
          </label>
          <select
            id={ids.store}
            className="h-11 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-base"
            value={chosen}
            onChange={(event) => {
              setStore(event.target.value);
              setSaid("");
            }}
          >
            <option value="all">
              All stores ({fullView.counts.remaining})
            </option>
            {stores.map((each) => (
              <option key={each.id} value={each.id}>
                {each.name} ({each.count})
              </option>
            ))}
          </select>
        </div>
      )}

      {view.onHand.length > 0 && (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-primary"
            checked={onHand}
            onChange={(event) => {
              setOnHand(event.target.checked);
              setSaid("");
            }}
          />
          Add what is probably at home ({view.onHand.length})
        </label>
      )}

      {later && laterView && laterView.counts.remaining > 0 && (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-primary"
            checked={withLater}
            onChange={(event) => {
              setWithLater(event.target.checked);
              setSaid("");
            }}
          />
          Add what waits for {later.name} ({laterView.counts.remaining})
        </label>
      )}

      {text ? (
        <div ref={textRef}>
          <label htmlFor={ids.text} className="sr-only">
            The list as text
          </label>
          <Textarea
            id={ids.text}
            data-testid="shopping-export-text"
            readOnly
            value={text}
            className="max-h-[28dvh] resize-none overflow-y-auto font-mono text-xs"
          />
        </div>
      ) : (
        <p className="py-4 text-center text-sm text-muted-foreground">
          {view.counts.items === 0
            ? "The list is empty."
            : "Nothing left to buy."}
        </p>
      )}

      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {said}
      </p>

      <div className="flex flex-wrap justify-end gap-2">
        <DialogClose asChild>
          <Button type="button" variant="ghost" className="h-11">
            Close
          </Button>
        </DialogClose>
        {canShare && (
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={!text}
            onClick={() => void share()}
          >
            <Share2 aria-hidden className="size-4" />
            Share
          </Button>
        )}
        <Button
          type="button"
          className="h-11"
          disabled={!text}
          onClick={() => void copy()}
        >
          Copy
        </Button>
      </div>
    </>
  );
}
