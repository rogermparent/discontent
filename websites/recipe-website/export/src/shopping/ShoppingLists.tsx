"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type RefObject,
} from "react";
import Link from "next/link";
import { Download, LinkIcon, Plus, Printer, Share2 } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import {
  ShoppingRowView,
  type RowHandlers,
} from "recipe-website-common/components/ShoppingPage/ShoppingRowView";
import { KeepScreenOnToggle } from "recipe-website-common/components/View/WakeLock";
import { isAisle } from "recipe-website-common/util/aisles";
import {
  addItems,
  browserListSettings,
  browserListView,
  clearChecked,
  removeItems,
  renameList,
  setAisle,
  tickItems,
  typedItem,
  type BrowserShoppingList,
} from "recipe-website-common/util/browserShoppingLists";
import { listUrl, sharedListOf } from "recipe-website-common/util/listLink";
import {
  MAIN_SHOPPING_LIST,
  MAIN_SHOPPING_LIST_NAME,
  readCurrentShoppingList,
  saveCurrentShoppingList,
} from "recipe-website-common/util/shoppingLists";
import {
  formatShoppingText,
  type ShoppingRow,
  type ShoppingView,
} from "recipe-website-common/util/shoppingView";
import type { ShoppingSettings } from "recipe-website-common/util/shoppingTypes";
import { createBrowserList, useBrowserLists } from "./actions";
import { listStore, newItemId } from "./store";

/** A change to the list shown; answers whether it was saved. */
type Change = (
  apply: (current: BrowserShoppingList, now: number) => BrowserShoppingList,
) => Promise<boolean>;

/** For a value that never changes after load (the device's share sheet). */
const noSubscription = () => () => {};

/** The page's controls: 44 px tall, as every target here is. */
const CONTROL = "h-11";

function listFromLocation(): string | undefined {
  return new URLSearchParams(window.location.search).get("list") ?? undefined;
}

/** `?list=` follows the list shown, so a reload (or a bookmark) keeps it. */
function showInLocation(id: string) {
  const url = new URL(window.location.href);
  if (id === MAIN_SHOPPING_LIST) url.searchParams.delete("list");
  else url.searchParams.set("list", id);
  window.history.replaceState(window.history.state, "", url);
}

/**
 * 66d2: the reader site's `/shopping` — this browser's lists, built from the
 * recipes and plans added on their pages, merged and sorted by aisle exactly
 * as the editor's list is (`buildShoppingView`, with the built-in rules:
 * water is left off). Kept on this device only; works offline.
 *
 * On paper it is the list's name, how many to buy and the lines by aisle,
 * each with an empty box to tick: everything to press is `print:hidden`, and
 * `print-paper` (globals.css) makes it dark on white whatever the theme. The
 * browser's own Print gives the same page as the Print button.
 */
export function ShoppingLists() {
  const { ready, lists, backend, error: readFailed } = useBrowserLists();
  /* Read once: `?list=`, else the list last used here — the one the recipe
   * and plan pages' Add to list goes to (the editor's rule). The server's
   * render has no lists, so the choice changes no markup until the store is
   * read (after hydration). */
  const [chosen, setChosen] = useState<string | undefined>(() =>
    typeof window === "undefined"
      ? undefined
      : (listFromLocation() ?? readCurrentShoppingList()),
  );
  const [error, setError] = useState<string>();
  /* The list whose heading takes focus when it shows (after Make or Delete). */
  const focusRequestRef = useRef<string | undefined>(undefined);
  /* Bumped with each request, so it is acted on even when the list shown
   * is already that list (a delete the store has already shown). */
  const [focusAsked, setFocusAsked] = useState(0);

  const list = lists.find((each) => each.id === chosen) ?? lists[0];

  /* Every change goes through the store: one transaction, other tabs told. */
  const change: Change = (apply) => {
    setError(undefined);
    const now = Date.now();
    return listStore()
      .changeList(list.id, (current) => apply(current, now), now)
      .then(
        () => true,
        (caught: unknown) => {
          setError(
            caught instanceof Error
              ? caught.message
              : "Couldn't save to this browser's storage.",
          );
          return false;
        },
      );
  };

  const choose = (id: string, focus = false) => {
    setChosen(id);
    showInLocation(id);
    saveCurrentShoppingList(id);
    if (focus) {
      focusRequestRef.current = id;
      setFocusAsked((n) => n + 1);
    }
  };

  return (
    <div className="flex flex-col gap-5" data-testid="browser-shopping">
      <ListSwitcher
        lists={lists}
        current={list}
        choose={choose}
        onError={setError}
      />
      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive px-3 py-2 text-sm text-destructive print:hidden"
        >
          {error}
        </p>
      )}
      {readFailed && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-md border border-destructive px-3 py-2 text-sm text-destructive print:hidden"
          data-testid="shopping-read-error"
        >
          <span className="flex-1">
            {readFailed}
            {ready ? " The lists below are as last read." : ""}
          </span>
          <Button
            type="button"
            variant="outline"
            className={CONTROL}
            onClick={() => void listStore().reload()}
          >
            Try again
          </Button>
        </div>
      )}
      {!ready ? (
        !readFailed && (
          <p className="py-6 text-muted-foreground" role="status">
            Opening your lists…
          </p>
        )
      ) : (
        <ListBody
          key={list.id}
          list={list}
          change={change}
          backend={backend}
          focusRequestRef={focusRequestRef}
          focusAsked={focusAsked}
          onDeleted={() => choose(MAIN_SHOPPING_LIST, true)}
          onError={setError}
        />
      )}
    </div>
  );
}

function ListSwitcher({
  lists,
  current,
  choose,
  onError,
}: {
  lists: BrowserShoppingList[];
  current: BrowserShoppingList;
  choose(id: string, focus?: boolean): void;
  onError(message: string | undefined): void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const id = useId();
  const create = async (event: FormEvent) => {
    event.preventDefault();
    const answer = await createBrowserList(name);
    if ("error" in answer) {
      onError(answer.error);
      return;
    }
    onError(undefined);
    setNaming(false);
    setName("");
    choose(answer.list.id, true);
  };
  return (
    <nav aria-label="Your lists" className="flex flex-col gap-2 print:hidden">
      <ul className="flex flex-wrap gap-2">
        {lists.map((each) => {
          const left = each.items.filter((item) => !item.checked).length;
          const on = each.id === current.id;
          return (
            <li key={each.id}>
              <Button
                type="button"
                variant={on ? "default" : "outline"}
                className={cn(CONTROL, "gap-2")}
                aria-pressed={on}
                onClick={() => choose(each.id)}
                data-testid="shopping-list-choice"
              >
                <span className="max-w-[16rem] truncate">{each.name}</span>
                <span
                  className={cn(
                    "font-mono text-xs tabular-nums",
                    on ? "opacity-80" : "text-muted-foreground",
                  )}
                >
                  {left}
                  <span className="sr-only"> to buy</span>
                </span>
              </Button>
            </li>
          );
        })}
        {!naming && (
          <li>
            <Button
              type="button"
              variant="ghost"
              className={cn(CONTROL, "gap-1.5")}
              onClick={() => setNaming(true)}
            >
              <Plus aria-hidden className="size-4" />
              New list
            </Button>
          </li>
        )}
      </ul>
      {naming && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={create}>
          <label htmlFor={id} className="text-sm font-medium">
            New list&apos;s name
          </label>
          <Input
            id={id}
            autoFocus
            value={name}
            maxLength={80}
            placeholder="Saturday's market"
            className={cn(CONTROL, "w-64 max-w-full")}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" className={CONTROL} disabled={!name.trim()}>
            Make the list
          </Button>
          <Button
            type="button"
            variant="ghost"
            className={CONTROL}
            onClick={() => {
              setNaming(false);
              setName("");
            }}
          >
            Cancel
          </Button>
        </form>
      )}
    </nav>
  );
}

function ListBody({
  list,
  change,
  backend,
  focusRequestRef,
  focusAsked,
  onDeleted,
  onError,
}: {
  list: BrowserShoppingList;
  change: Change;
  backend?: string;
  focusRequestRef: RefObject<string | undefined>;
  focusAsked: number;
  onDeleted(): void;
  onError(message: string | undefined): void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  /* After Make or Delete, focus lands on the list now shown (WCAG 2.4.3). */
  useEffect(() => {
    if (focusRequestRef.current !== list.id) return;
    focusRequestRef.current = undefined;
    heading.current?.focus();
  }, [focusRequestRef, focusAsked, list.id]);
  const overrides = list.aisleOverrides;
  const settings = useMemo(
    () => browserListSettings({ aisleOverrides: overrides }),
    [overrides],
  );
  const view = useMemo(
    () => browserListView(list.items, settings),
    [list.items, settings],
  );
  const text = useMemo(() => formatShoppingText(view), [view]);

  const handlers: RowHandlers = {
    tick: (ids, checked) =>
      change((current, now) => tickItems(current, ids, checked, now)),
    update: (patch) => {
      const remove = (patch as { remove?: unknown }).remove;
      if (Array.isArray(remove)) {
        change((current, now) => removeItems(current, remove as string[], now));
      }
    },
    saveSettings: (patch) => {
      const overrides = (patch as { aisleOverrides?: Record<string, unknown> })
        .aisleOverrides;
      if (!overrides) return;
      change((current, now) =>
        Object.entries(overrides).reduce(
          (next, [name, aisle]) =>
            isAisle(aisle) ? setAisle(next, name, aisle, now) : next,
          current,
        ),
      );
    },
  };

  const empty = view.counts.items === 0;
  return (
    <>
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2
            ref={heading}
            tabIndex={-1}
            className="font-display text-2xl font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            data-testid="shopping-list-name"
          >
            {list.name}
          </h2>
          <ListMenu
            list={list}
            change={change}
            onRenamed={() => heading.current?.focus()}
            onDeleted={onDeleted}
            onError={onError}
          />
          <KeepScreenOnToggle className="ml-auto self-center" />
        </div>
        <p
          className="text-sm text-muted-foreground"
          data-testid="shopping-counts"
        >
          {view.counts.remaining} to buy
          <span className="print:hidden">
            {" · "}
            {view.counts.checked} checked ·{" "}
            {backend === "memory"
              ? "this browser won't keep it after you close the page"
              : "kept in this browser"}
          </span>
        </p>
      </header>

      <AddLine
        add={(line) =>
          change((current, now) =>
            addItems(current, [typedItem(line, newItemId())], now),
          )
        }
      />

      {view.checked.length > 0 && (
        <details
          className="rounded-md border border-border px-3 py-2 print:hidden"
          data-testid="shopping-checked"
        >
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
            Checked ({view.checked.length})
          </summary>
          <Rows rows={view.checked} settings={settings} handlers={handlers} />
          <div className="py-2">
            <ClearDone
              count={view.checked.length}
              clear={() => change((current, now) => clearChecked(current, now))}
            />
          </div>
        </details>
      )}

      <div data-testid="shopping-list" className="flex flex-col gap-4">
        {view.counts.remaining === 0 && (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-muted-foreground">
            {empty ? (
              <>
                This list is empty. Type a line above, or open a{" "}
                <Link
                  href="/recipes"
                  className="underline underline-offset-4 hover:text-primary"
                >
                  recipe
                </Link>{" "}
                or a{" "}
                <Link
                  href="/groups"
                  className="underline underline-offset-4 hover:text-primary"
                >
                  plan
                </Link>{" "}
                and choose Add to list.
              </>
            ) : (
              "Nothing left to buy."
            )}
          </p>
        )}
        {view.stores.map((store) =>
          store.count === 0 ? null : (
            <section
              key={store.store?.id ?? "all"}
              aria-label="To buy"
              className="rounded-lg border border-border bg-card px-4 py-3 print:border-0 print:p-0"
            >
              <div className="xl:columns-2 xl:gap-8 print:columns-2 print:gap-8">
                {store.sections.map((section) => (
                  <section
                    key={section.aisle ?? "all"}
                    className="break-inside-avoid"
                    data-testid="shopping-aisle"
                    aria-label={section.label}
                  >
                    {section.label && (
                      <h3 className="mt-1.5 flex justify-between border-b border-border py-1.5 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        {section.label}{" "}
                        <span className="font-mono text-xs font-medium">
                          {section.rows.length}
                        </span>
                      </h3>
                    )}
                    <Rows
                      rows={section.rows}
                      settings={settings}
                      handlers={handlers}
                    />
                  </section>
                ))}
              </div>
            </section>
          ),
        )}
      </div>

      {view.leftOff.length > 0 && (
        <p
          className="text-sm text-muted-foreground print:hidden"
          data-testid="shopping-left-off"
        >
          Left off:{" "}
          {view.leftOff
            .map((entry) => `${entry.row.label} (${entry.reason})`)
            .join(" · ")}
        </p>
      )}

      {!empty && (
        <ExportList
          name={list.name}
          text={text}
          view={view}
          canPrint={view.counts.remaining > 0}
        />
      )}

      <p className="text-xs text-muted-foreground print:hidden">
        Your lists stay on this device, in this browser: nothing is sent
        anywhere, and they work offline. Another browser or device has its own
        lists.
      </p>
    </>
  );
}

function Rows({
  rows,
  settings,
  handlers,
}: {
  rows: ShoppingRow[];
  settings: ShoppingSettings;
  handlers: RowHandlers;
}) {
  return (
    <ul className="flex flex-col divide-y divide-border">
      {rows.map((row) => (
        <ShoppingRowView
          key={row.key}
          row={row}
          settings={settings}
          handlers={handlers}
          touch
        />
      ))}
    </ul>
  );
}

function AddLine({ add }: { add(line: string): Promise<boolean> }) {
  const [text, setText] = useState("");
  const id = useId();
  return (
    <form
      className="flex flex-wrap items-end gap-2 print:hidden"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        const line = text;
        /* Refused (a full list, storage): the words stay in the box. */
        void add(line).then((saved) => {
          if (saved) setText((now) => (now === line ? "" : now));
        });
      }}
    >
      <label htmlFor={id} className="sr-only">
        Add a line
      </label>
      <Input
        id={id}
        data-testid="shopping-add"
        value={text}
        maxLength={200}
        placeholder="Add a line — 2 lemons, foil…"
        className={cn(CONTROL, "min-w-0 flex-1")}
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit" className={CONTROL} disabled={!text.trim()}>
        Add
      </Button>
    </form>
  );
}

function ClearDone({ count, clear }: { count: number; clear(): void }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <Button
        type="button"
        variant="outline"
        className={CONTROL}
        onClick={() => setConfirming(true)}
      >
        Clear checked
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2" role="group">
      <span className="text-sm">
        Remove {count} ticked {count === 1 ? "line" : "lines"} from the list?
      </span>
      <Button
        type="button"
        variant="destructive"
        className={CONTROL}
        onClick={() => {
          setConfirming(false);
          clear();
        }}
      >
        Remove
      </Button>
      <Button
        type="button"
        variant="ghost"
        className={CONTROL}
        onClick={() => setConfirming(false)}
      >
        Keep them
      </Button>
    </div>
  );
}

/** Rename and delete a list of its own (the main list is always there). */
function ListMenu({
  list,
  change,
  onRenamed,
  onDeleted,
  onError,
}: {
  list: BrowserShoppingList;
  change: Change;
  onRenamed(): void;
  onDeleted(): void;
  onError(message: string | undefined): void;
}) {
  const [mode, setMode] = useState<"idle" | "rename" | "delete">("idle");
  const [name, setName] = useState(list.name);
  const id = useId();
  if (list.id === MAIN_SHOPPING_LIST) return null;
  if (mode === "rename") {
    return (
      <form
        className="flex basis-full flex-wrap items-center gap-2 print:hidden"
        onSubmit={(event) => {
          event.preventDefault();
          void change((current, now) => renameList(current, name, now)).then(
            (saved) => {
              if (!saved) return;
              setMode("idle");
              onRenamed();
            },
          );
        }}
      >
        <label htmlFor={id} className="sr-only">
          The list&apos;s name
        </label>
        <Input
          id={id}
          autoFocus
          value={name}
          maxLength={80}
          className={cn(CONTROL, "w-64 max-w-full")}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" className={CONTROL} disabled={!name.trim()}>
          Rename
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={CONTROL}
          onClick={() => setMode("idle")}
        >
          Cancel
        </Button>
      </form>
    );
  }
  if (mode === "delete") {
    return (
      <div
        className="flex basis-full flex-wrap items-center gap-2 print:hidden"
        role="group"
      >
        <span className="text-sm">
          Delete {list.name} and its {list.items.length}{" "}
          {list.items.length === 1 ? "line" : "lines"}?
        </span>
        <Button
          type="button"
          variant="destructive"
          className={CONTROL}
          onClick={() => {
            void listStore()
              .change(list.id, () => null)
              .then(onDeleted, (error: unknown) =>
                onError(error instanceof Error ? error.message : String(error)),
              );
          }}
        >
          Delete list
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={CONTROL}
          onClick={() => setMode("idle")}
        >
          Keep it
        </Button>
      </div>
    );
  }
  return (
    <div className="flex gap-1 print:hidden">
      <Button
        type="button"
        variant="ghost"
        className={CONTROL}
        onClick={() => {
          setName(list.name);
          setMode("rename");
        }}
      >
        Rename
      </Button>
      <Button
        type="button"
        variant="ghost"
        className={CONTROL}
        onClick={() => setMode("delete")}
      >
        Delete
      </Button>
    </div>
  );
}

/**
 * "Export list": the list as text — shared where the device can (a phone's
 * share sheet), copied, or saved as a .txt file — or the page printed, while
 * something is left to buy.
 */
function ExportList({
  name,
  text,
  view,
  canPrint,
}: {
  name: string;
  text: string;
  view: ShoppingView;
  canPrint: boolean;
}) {
  const [said, setSaid] = useState<string>();
  const canShare = useSyncExternalStore(
    noSubscription,
    () => typeof navigator.share === "function",
    () => false,
  );
  const say = (message: string) => {
    setSaid(message);
    window.setTimeout(() => setSaid(undefined), 2500);
  };
  const body = `${name}\n\n${text}`;
  /* This page is on the site already, so its `/list` is too. */
  const sendLink = async () => {
    /* "Main list" says nothing to anyone else. */
    const title = name === MAIN_SHOPPING_LIST_NAME ? "Shopping list" : name;
    const link = listUrl(window.location.origin, sharedListOf(view, { title }));
    if ("problem" in link) {
      say("This list is too long for a link. Send it as text.");
      return;
    }
    if (canShare) {
      try {
        await navigator.share({ title, url: link.url });
        return;
      } catch (error) {
        /* Dismissed: nothing to say. */
        if ((error as Error | undefined)?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(link.url);
      say("Link copied.");
    } catch {
      say("This browser wouldn't copy the link. Try Copy as text.");
    }
  };
  return (
    <section
      aria-labelledby="export-list-heading"
      className="flex flex-col gap-2 border-t border-border pt-4 print:hidden"
    >
      <h2 id="export-list-heading" className="text-sm font-semibold">
        Export list
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        {canShare && (
          <Button
            type="button"
            variant="outline"
            className={cn(CONTROL, "gap-1.5")}
            onClick={() => {
              navigator.share({ title: name, text: body }).catch(() => {
                /* Dismissed: nothing to say. */
              });
            }}
          >
            <Share2 aria-hidden className="size-4" />
            Share
          </Button>
        )}
        {canPrint && (
          <Button
            type="button"
            variant="outline"
            className={cn(CONTROL, "gap-1.5")}
            onClick={() => void sendLink()}
          >
            <LinkIcon aria-hidden className="size-4" />
            {canShare ? "Send a link to tick" : "Copy a link to tick"}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          className={CONTROL}
          data-testid="shopping-copy"
          onClick={() => {
            if (!navigator.clipboard?.writeText) {
              say("This browser can't copy here — try Download.");
              return;
            }
            navigator.clipboard.writeText(body).then(
              () => say("Copied."),
              () => say("This browser wouldn't copy — try Download."),
            );
          }}
        >
          Copy as text
        </Button>
        <Button
          type="button"
          variant="outline"
          className={cn(CONTROL, "gap-1.5")}
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([body], { type: "text/plain;charset=utf-8" }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = `${name.replace(/[^\w\- ]+/g, "").trim() || "shopping-list"}.txt`;
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          <Download aria-hidden className="size-4" />
          Download .txt
        </Button>
        {canPrint && (
          <Button
            type="button"
            variant="outline"
            className={cn(CONTROL, "gap-1.5")}
            onClick={() => window.print()}
          >
            <Printer aria-hidden className="size-4" />
            Print
          </Button>
        )}
        <span role="status" className="text-sm text-muted-foreground">
          {said}
        </span>
      </div>
    </section>
  );
}
