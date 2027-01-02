"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import {
  aisleIsDone,
  allRows,
  markAisle,
  rowsHolding,
  shopAisles,
  splitTicked,
  type AisleRows,
  type ShopAisle,
} from "../../util/shoppingPage";
import { shelfOffer } from "../../util/shoppingShelf";
import type { ShoppingRow, ShoppingView } from "../../util/shoppingView";
import {
  AddBox,
  ErrorBanner,
  NotApplied,
  ScreensHere,
  SyncChip,
  ExpiredTicks,
  ModeSwitch,
  RowList,
  lineCount,
  syncLabel,
} from "./parts";
import { EmptyList, type EmptyListNext } from "./EmptyList";
import { ExportList } from "./ExportList";
import { ProposalsLine } from "./MergeProposals";
import {
  PutAwaySheet,
  SHELVED_FOCUS,
  ShelvedNotice,
  usePutAway,
} from "./PutAway";
import { ScreenPill } from "./ScreenPill";
import type { RowHandlers } from "./ShoppingRowView";
import { WaitingRows, type LaterTrip } from "./Trips";
import { useDoneAisles, type ShoppingMode } from "./shopState";
import type { ShoppingList } from "./useShoppingList";

/** The bar's Undo of what Done shopping cleared. */
const UNDO_CLEAR = '[data-focus="undo-clear"]';

/** An aisle section's element id: the rail's jump target. */
function aisleAnchor(aisle: ShopAisle): string {
  return `shop-aisle-${aisle.id}`;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * How far down the pinned chrome reaches — the masthead and the store bar —
 * so a jump lands below it. Nothing when the reader's sticky-chrome setting
 * (or a short viewport) has released them.
 */
function pinnedBottom(bar: HTMLElement | null): number {
  if (!bar) return 0;
  const style = window.getComputedStyle(bar);
  if (style.position !== "sticky") return 0;
  return (Number.parseFloat(style.top) || 0) + bar.offsetHeight;
}

/**
 * The aisle rail (42g): a chip per aisle, jumping to it; the aisle in view
 * marked current; a done aisle with a tick and no count.
 */
function AisleRail({
  aisles,
  done,
  current,
  jump,
}: {
  aisles: ShopAisle[];
  done: Set<string>;
  current: string | undefined;
  jump(aisle: ShopAisle): void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  /* Keep the current chip in sight, scrolling the rail only (not the page). */
  useEffect(() => {
    const box = rail.current;
    const chip = box?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!box || !chip) return;
    const left = chip.offsetLeft;
    if (
      left < box.scrollLeft ||
      left + chip.offsetWidth > box.scrollLeft + box.clientWidth
    ) {
      box.scrollLeft = Math.max(0, left - 16);
    }
  }, [current]);
  return (
    <nav aria-label="Aisles" className="-mx-4" data-testid="shopping-rail">
      {/* `relative`, so the chips' sr-only words (absolutely placed) scroll
          and clip with the rail instead of widening the page past it. */}
      <div
        ref={rail}
        className="relative flex gap-1.5 overflow-x-auto px-4 pt-0.5 pb-2.5 [scrollbar-width:none]"
      >
        {aisles.map((aisle) => {
          const isDone = done.has(aisle.id);
          const isCurrent = current === aisle.id;
          return (
            <a
              key={aisle.id}
              href={`#${aisleAnchor(aisle)}`}
              aria-current={isCurrent ? "location" : undefined}
              onClick={(event) => {
                event.preventDefault();
                jump(aisle);
              }}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium whitespace-nowrap",
                isCurrent
                  ? "border-primary bg-primary text-primary-foreground"
                  : isDone
                    ? "border-border text-muted-foreground"
                    : "border-border text-foreground hover:border-primary",
              )}
            >
              {isDone && <Check aria-hidden className="size-4" />}
              {aisle.label}
              {/* Named by its content (axe's label-in-name): "Pantry 4 left",
                  "Dairy & eggs done" — the words only a screen reader needs
                  are sr-only, never an aria-label over the visible text. */}
              {isDone ? (
                <span className="sr-only">done</span>
              ) : (
                <span className="font-mono text-xs tabular-nums opacity-85">
                  {aisle.left}
                  <span className="sr-only"> left</span>
                </span>
              )}
            </a>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * One aisle's "probably on hand" rows as one quiet line — "salt · olive
 * oil" — that opens to each row with Buy anyway (the per-item `need` flag).
 */
function OnHandLine({
  rows,
  label,
  list,
}: {
  rows: ShoppingRow[];
  label: string | undefined;
  list: ShoppingList;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <div
      className="mt-2 rounded-lg bg-muted px-3 py-2"
      data-testid="shopping-onhand-line"
    >
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-sm">
          <span className="block text-xs text-muted-foreground">
            Probably at home already
          </span>
          {rows.map((row) => row.name).join(" · ")}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-10"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Hide" : "Show"}
          <span className="sr-only">
            {" "}
            what is probably on hand{label ? ` in ${label}` : ""}
          </span>
        </Button>
      </div>
      <ul id={listId} hidden={!open} className="mt-1 flex flex-col">
        {rows.map((row) => (
          <li
            key={row.key}
            className="flex min-h-11 items-center gap-2 border-t border-border/70 text-sm"
          >
            <span className="min-w-0 flex-1 break-words">{row.label}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              disabled={list.working}
              onClick={() => void list.update({ need: row.ids })}
              aria-label={`Buy anyway: ${row.label}`}
            >
              Buy anyway
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "1 of 2 ticked", or the count left when nothing is. */
function aisleCount(aisle: ShopAisle): string {
  const total = aisle.rows.length;
  return total === 0 ? "" : `${aisle.ticked} of ${total} ticked`;
}

/**
 * What is ticked, as its own list before the aisles: one line until opened,
 * then the same aisles in the same order, each row ready to untick.
 */
function TickedList({
  groups,
  count,
  open,
  setOpen,
  list,
  handlers,
}: {
  groups: AisleRows[];
  count: number;
  open: boolean;
  setOpen(open: boolean): void;
  list: ShoppingList;
  handlers: RowHandlers;
}) {
  const rowsId = useId();
  return (
    <section
      aria-label="Ticked"
      className="mt-3 rounded-lg border border-border"
      data-testid="shopping-ticked"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={rowsId}
        data-focus="ticked"
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <Check aria-hidden className="size-4 shrink-0" />
        <span className="flex-1">Ticked</span>
        <span className="font-mono text-xs tabular-nums">{count}</span>
        <ChevronDown
          aria-hidden
          className={cn("size-4 shrink-0", open && "rotate-180")}
        />
      </button>
      <div id={rowsId} hidden={!open} className="px-3 pb-1">
        {groups.map(({ aisle, rows }) => (
          <div key={aisle.id} data-testid="shopping-ticked-aisle">
            {aisle.label && (
              <h2
                tabIndex={-1}
                data-focus={`ticked-${aisle.id}`}
                className="border-b border-border pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground outline-none"
              >
                {aisle.label}
              </h2>
            )}
            <RowList
              rows={rows}
              list={list}
              handlers={handlers}
              variant="shop"
            />
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * An aisle marked done with lines still on it, folded away to one line: open
 * it to see them, or undo it.
 */
function DoneAisle({
  aisle,
  list,
  handlers,
  undo,
}: {
  aisle: ShopAisle;
  list: ShoppingList;
  handlers: RowHandlers;
  undo(): void;
}) {
  const [open, setOpen] = useState(false);
  const rowsId = useId();
  return (
    <div
      id={aisleAnchor(aisle)}
      tabIndex={-1}
      className="scroll-mt-4 rounded-lg border border-border outline-none"
      data-testid="shopping-aisle-done"
    >
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={rowsId}
          data-focus={`done-${aisle.id}`}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <Check aria-hidden className="size-4 shrink-0" />
          <span className="flex-1">{aisle.label} — done</span>
          <span className="font-mono text-xs tabular-nums">
            {aisle.ticked} of {aisle.rows.length}
          </span>
          <ChevronDown
            aria-hidden
            className={cn("size-4 shrink-0", open && "rotate-180")}
          />
        </button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-11 text-muted-foreground"
          onClick={undo}
          aria-label={`Undo: ${aisle.label} done`}
        >
          Undo
        </Button>
      </div>
      <div id={rowsId} hidden={!open} className="px-3 pb-1">
        <RowList
          rows={aisle.rows.filter((row) => !row.checked)}
          list={list}
          handlers={handlers}
          variant="shop"
        />
      </div>
    </div>
  );
}

/**
 * In the store (42g, canvas B "Shop"), phone first: one store at a time
 * (with the `stores` switch on), an aisle rail to jump, ticked rows moved to
 * their own list before the aisles, so an aisle holds only what is left to
 * find, what is
 * probably on hand as one quiet line per aisle, and a bottom bar in thumb
 * reach with Add and Done shopping. The screen stays on meanwhile
 * (`ScreenPill`), and Done shopping offers what was bought for the shelf
 * (`PutAway`).
 */
export function ShopView({
  list,
  fullView,
  later,
  view,
  held,
  expired,
  proposals,
  handlers: rowHandlers,
  store,
  setStore,
  storesOn,
  mode,
  setMode,
  exportTitle,
  next,
  listName,
}: {
  list: ShoppingList;
  fullView: ShoppingView;
  /** What waits for a second trip: folded under this one. */
  later?: LaterTrip;
  /** The list at the chosen store (or all of it). */
  view: ShoppingView;
  held: number;
  expired: number;
  /** 49a: how many "same thing, different names" proposals are open. */
  proposals: number;
  handlers: RowHandlers;
  /** The chosen store's id, or "all". */
  store: string;
  setStore(store: string): void;
  storesOn: boolean;
  mode: ShoppingMode;
  setMode(mode: ShoppingMode): void;
  /** What the exported text is headed: the list's name. */
  exportTitle: string;
  /** Where an empty list points. */
  next: EmptyListNext;
  /** 50d: which list this is, said once there is more than one. */
  listName?: string;
}) {
  const storeId = useId();
  const addId = useId();
  const barRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<string>();
  const [current, setCurrent] = useState<string>();
  const [done, setDone] = useDoneAisles();

  const scope = storesOn ? store : "list";
  const aisles = useMemo(
    () => shopAisles(view, list.settings.aisleOrder),
    [view, list.settings.aisleOrder],
  );
  const aislesOn = list.settings.features.aisles;
  const doneHere = done[scope] ?? {};
  const doneSet = new Set(
    aislesOn
      ? aisles
          .filter((aisle) => aisleIsDone(doneHere[aisle.id], aisle))
          .map((aisle) => aisle.id)
      : [],
  );
  const split = useMemo(() => splitTicked(aisles), [aisles]);
  const [tickedOpen, setTickedOpen] = useState(false);
  /* All ticked: nothing left to show in the aisle, so it is done by itself. */
  const finished = new Set(
    aisles
      .filter((aisle) => aisle.rows.length > 0 && aisle.left === 0)
      .map((aisle) => aisle.id),
  );
  /* An aisle still to walk, or one with only its "probably at home" line. */
  const open = aisles.filter(
    (aisle) =>
      !doneSet.has(aisle.id) &&
      (!finished.has(aisle.id) || aisle.onHand.length > 0),
  );
  /* The rail lists aisles with lines to tick, not ones holding only what is probably on hand. */
  const railAisles = aisles.filter((aisle) => aisle.rows.length > 0);
  const folded = aisles.filter(
    (aisle) => doneSet.has(aisle.id) && !finished.has(aisle.id),
  );
  const railDone = new Set([...doneSet, ...finished]);

  const ticked = aisles.reduce((sum, aisle) => sum + aisle.ticked, 0);
  const left = aisles.reduce((sum, aisle) => sum + aisle.left, 0);
  const total = ticked + left;
  const checkedIds = view.checked.flatMap((row) => row.ids);
  const here = storesOn && store !== "all" ? " here" : "";

  /*
   * Marking an aisle done (or undoing it) unmounts the pressed button, so
   * focus follows to what replaced it: the folded line, or the aisle
   * itself, after the next render.
   */
  const focusNext = useRef<string | undefined>(undefined);
  /* The last line ticked here, for the bar's Undo: a tick moves its row away. */
  const [lastTick, setLastTick] = useState<{ ids: string[]; label: string }>();
  useEffect(() => {
    const selector = focusNext.current;
    if (!selector) return;
    /* Kept until the target has rendered: another render may come first. */
    const target = document.querySelector<HTMLElement>(selector);
    if (!target) return;
    focusNext.current = undefined;
    target.focus();
  });
  const markDone = (aisle: ShopAisle, value: boolean) => {
    focusNext.current = value
      ? `[data-focus="done-${aisle.id}"]`
      : `section#${aisleAnchor(aisle)}`;
    setDone((current) => markAisle(current, scope, aisle, value, Date.now()));
  };

  /*
   * A tick moves its row to the ticked list (and an untick moves it back),
   * so the box that was pressed goes: focus moves to the next row of the
   * list it was in, else the one before it, else the ticked list's line.
   */
  const handlers: RowHandlers = {
    ...rowHandlers,
    tick: (ids, checked) => {
      const active = document.activeElement;
      const row = active?.closest<HTMLElement>('[data-testid="shopping-row"]');
      if (row) {
        const side = [
          ...document.querySelectorAll<HTMLElement>(
            '[data-testid="shopping-list"] [data-testid="shopping-row"]',
          ),
        ].filter(
          (each) =>
            each === row ||
            (each.dataset.checked === row.dataset.checked &&
              each.offsetParent !== null),
        );
        const at = side.indexOf(row);
        const next = side[at + 1] ?? side[at - 1];
        const box = next?.querySelector<HTMLElement>('input[type="checkbox"]');
        if (box) box.focus({ preventScroll: true });
        else focusNext.current = '[data-focus="ticked"]';
      }
      if (checked) {
        const wanted = new Set(ids);
        /* Only what this tick changes: a partly ticked row keeps its ticks. */
        const fresh = list.items.filter(
          (item) => wanted.has(item.id) && !item.checked,
        );
        const label = [
          ...aisles.flatMap((aisle) => aisle.rows),
          ...(later ? allRows(later.view) : []),
        ].find((each) => each.ids.some((id) => wanted.has(id)))?.label;
        setLastTick(
          fresh.length > 0
            ? { ids: fresh.map((item) => item.id), label: label ?? "the line" }
            : undefined,
        );
      } else {
        setLastTick(undefined);
      }
      rowHandlers.tick(ids, checked);
    },
  };
  /* Offered only while all of it is still ticked, here or on another device. */
  const tickedNow = new Set(
    list.items.filter((item) => item.checked).map((item) => item.id),
  );
  const canUntick =
    lastTick !== undefined && lastTick.ids.every((id) => tickedNow.has(id));

  /*
   * The aisle in view: the last whose top has passed under the pinned bar —
   * or, scrolled to the end, the last aisle (it may never reach the bar).
   */
  const sectionIds = railAisles
    .filter((aisle) => !finished.has(aisle.id))
    .map(aisleAnchor)
    .join(" ");
  useEffect(() => {
    if (!aislesOn || !sectionIds) return;
    const ids = sectionIds.split(" ");
    let frame = 0;
    const measure = () => {
      frame = 0;
      const line = pinnedBottom(barRef.current) + 8;
      const root = document.documentElement;
      const atEnd =
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >= root.scrollHeight - 2;
      /*
       * By position, not rail order: done aisles fold away above the open
       * ones, so the aisle in view is the one whose top is lowest while
       * still above the line — at the end of the page, the lowest of all.
       */
      let found: string | undefined;
      let best = -Infinity;
      for (const id of ids) {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        if (top !== undefined && (atEnd || top <= line) && top > best) {
          best = top;
          found = id;
        }
      }
      setCurrent((found ?? ids[0]).replace(/^shop-aisle-/, ""));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [sectionIds, aislesOn]);

  const jump = useCallback((aisle: ShopAisle) => {
    const target = document.getElementById(aisleAnchor(aisle));
    if (!target) {
      /* Every line of it is ticked: show them, in the ticked list. */
      focusNext.current = `[data-focus="ticked-${aisle.id}"]`;
      setTickedOpen(true);
      return;
    }
    const top =
      target.getBoundingClientRect().top +
      window.scrollY -
      pinnedBottom(barRef.current) -
      4;
    window.scrollTo({
      top: Math.max(0, top),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    target.focus({ preventScroll: true });
    setCurrent(aisle.id);
  }, []);

  /**
   * Done shopping (42-Dg4): held ticks are saved first (38d, one change);
   * then the ticked lines here leave the list, after an Undo window, and
   * this trip's done aisles are forgotten. What was bought is offered for
   * the shelf over that (`PutAway`): the Undo window opens once it is
   * answered, so nobody loses it to the question.
   */
  const saving = list.status === "saving";
  const putAway = usePutAway(list);
  const finish = async () => {
    setNote(undefined);
    setLastTick(undefined);
    putAway.forget();
    let saved: number | undefined;
    if (list.holding && list.pendingCount > 0) {
      const count = held;
      const went = await list.done();
      if (!went) return;
      /* "waiting": offline, they are kept and go when the editor is back. */
      if (went === "saved") saved = count;
    }
    if (checkedIds.length === 0) {
      if (saved !== undefined) setNote(`Saved ${lineCount(saved)}.`);
      return;
    }
    const rows = rowsHolding(view, new Set(checkedIds));
    const cleared = `${saved !== undefined ? `Saved and cleared` : "Cleared"} ${lineCount(rows)}.`;
    setNote(cleared);
    const bought = shelfOffer(view.checked, list.inventory);
    const asks = bought.items.length > 0;
    /* Done shopping disables itself: focus goes to Undo beside it. */
    if (!asks) focusNext.current = UNDO_CLEAR;
    list.startClear(
      checkedIds,
      () => {
        setDone((current) => {
          const next = { ...current };
          delete next[scope];
          return next;
        });
        /* Bought again: its day on the shelf starts over (`use-first.md`),
         * once the lines are gone for good and Undo can't take it back. */
        if (bought.again.length > 0) list.shelve(bought.again);
      },
      { wait: asks },
    );
    if (asks) putAway.ask(bought);
  };
  const clearing = list.clearing !== undefined;
  /* "Cleared 2 lines." stays while Undo can, then a few seconds more. */
  useEffect(() => {
    if (!note || clearing) return;
    const timer = window.setTimeout(() => setNote(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [note, clearing]);
  const canFinish =
    !saving &&
    !clearing &&
    ((list.holding && list.pendingCount > 0) || checkedIds.length > 0);

  let status: string;
  let detail: string | undefined;
  const sync = syncLabel(list, held);
  if (note) {
    status = note;
  } else if (list.holding) {
    status =
      list.pendingCount > 0
        ? `${lineCount(held)} ticked`
        : "Ticks stay on this device";
    detail =
      list.pendingCount > 0 ? "held on this device" : "until you're done";
  } else {
    status = `${ticked} ticked`;
    detail = sync;
  }

  const storeChoices = [
    { id: "all", name: "All stores", count: fullView.counts.remaining },
    /* With Stores off the view's one list has no store: nothing to pick. */
    ...fullView.stores.flatMap((each) =>
      each.store
        ? [{ id: each.store.id, name: each.store.name, count: each.count }]
        : [],
    ),
  ];

  return (
    <>
      <h1 className="sr-only">Shopping list</h1>
      <div
        ref={barRef}
        className="sticky-chrome top-[var(--header-height)] z-20 -mx-4 -mt-6 flex flex-col gap-2.5 border-b border-border bg-card px-4 pt-2.5 print:hidden"
        data-testid="shopping-shop-bar"
      >
        <div className="flex items-center gap-2.5">
          <ModeSwitch mode={mode} onChange={setMode} />
          <ExportList
            view={fullView}
            store={store}
            title={exportTitle}
            compact={storesOn}
            {...(later ? { later } : {})}
          />
          {!storesOn && total > 0 && <ScreenPill className="ml-auto" />}
          {storesOn && (
            <>
              <label htmlFor={storeId} className="sr-only">
                Store
              </label>
              {/* `w-0`: it grows into the room left, and its longest store
                  name never widens the page. */}
              <select
                id={storeId}
                className="h-11 w-0 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-base font-bold"
                value={store}
                onChange={(event) => setStore(event.target.value)}
              >
                {storeChoices.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.name} ({choice.count} left)
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        {listName && (
          <p
            className="truncate font-mono text-xs uppercase tracking-wider text-muted-foreground"
            data-testid="shopping-shop-list"
          >
            List: <span className="font-semibold">{listName}</span>
          </p>
        )}
        {/* The store menu takes the row's room: the screen's pill goes under. */}
        {storesOn && total > 0 && (
          <ScreenPill className="-my-1 self-start border-0 px-2.5" />
        )}
        <SyncChip list={list} className="self-start" />
        <div className="flex flex-col gap-1.5" data-testid="shopping-progress">
          <div className="flex items-baseline justify-between gap-2 font-mono text-xs uppercase tracking-wider">
            {/* One line whatever it says: the list under it never moves. */}
            <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
              <span
                role="status"
                className={
                  list.justNow
                    ? "truncate font-sans normal-case tracking-normal"
                    : "sr-only"
                }
                data-testid="shopping-just-now"
              >
                {list.justNow}
              </span>
              <span className={list.justNow ? "sr-only" : "truncate"}>
                {ticked} of {total} ticked{here}
              </span>
              <ScreensHere list={list} />
            </span>
            <span className="shrink-0 font-semibold">{left} left</span>
          </div>
          <div
            role="progressbar"
            aria-label={`Ticked${here}`}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={ticked}
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full bg-primary"
              style={{ width: `${total === 0 ? 0 : (ticked / total) * 100}%` }}
            />
          </div>
        </div>
        {aislesOn && railAisles.length > 1 ? (
          <AisleRail
            aisles={railAisles}
            done={railDone}
            current={current && finished.has(current) ? undefined : current}
            jump={jump}
          />
        ) : (
          <div className="pb-0.5" />
        )}
      </div>

      <ErrorBanner list={list} />
      <ExpiredTicks
        count={expired}
        needs={list.expiredNeeds.length}
        dismiss={list.dismissExpired}
      />
      <NotApplied list={list} />
      <ProposalsLine
        count={proposals}
        openPlan={() => {
          setMode("plan");
          window.scrollTo({ top: 0 });
        }}
      />

      <div data-testid="shopping-list" className="flex flex-col">
        {total === 0 && <EmptyList view={view} add="below" {...next} />}
        {split.ticked.length > 0 && (
          <TickedList
            groups={split.ticked}
            count={ticked}
            open={tickedOpen}
            setOpen={setTickedOpen}
            list={list}
            handlers={handlers}
          />
        )}
        {ticked > 0 && left === 0 && (
          <p className="py-6 text-center text-muted-foreground">
            Everything is ticked. Done shopping clears it from the list.
          </p>
        )}
        {folded.length > 0 && (
          <div className="flex flex-col gap-1.5 pt-3">
            {folded.map((aisle) => (
              <DoneAisle
                key={aisle.id}
                aisle={aisle}
                list={list}
                handlers={handlers}
                undo={() => markDone(aisle, false)}
              />
            ))}
          </div>
        )}
        {open.map((aisle) => (
          <section
            key={aisle.id}
            id={aisleAnchor(aisle)}
            tabIndex={-1}
            aria-label={aisle.label ?? "The list"}
            className="pt-3.5 outline-none"
            data-testid="shopping-aisle"
          >
            {aisle.label && (
              <h2 className="flex items-baseline justify-between border-b border-border pt-1 pb-1.5 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {aisle.label}{" "}
                <span className="font-mono text-xs font-medium normal-case tracking-wider">
                  {aisleCount(aisle)}
                </span>
              </h2>
            )}
            <RowList
              rows={aisle.rows.filter((row) => !row.checked)}
              list={list}
              handlers={handlers}
              variant="shop"
            />
            {aisle.onHand.length > 0 && (
              <OnHandLine rows={aisle.onHand} label={aisle.label} list={list} />
            )}
            {aislesOn && aisle.left > 0 && (
              <Button
                type="button"
                variant="outline"
                className="mt-2 h-11 w-full"
                onClick={() => markDone(aisle, true)}
                aria-label={`Aisle done: ${aisle.label}`}
              >
                <Check aria-hidden className="size-4" />
                Aisle done
              </Button>
            )}
          </section>
        ))}
        {later && (
          <WaitingRows
            later={later}
            store={store}
            list={list}
            handlers={handlers}
            shop
          />
        )}
      </div>

      <div
        className="sticky-chrome bottom-[calc(3.5rem+var(--timer-tray,0px)+env(safe-area-inset-bottom))] z-30 -mx-4 mt-4 border-t border-border bg-card px-4 pt-2.5 pb-3 shadow-[0_-4px_6px_-1px_rgb(0_0_0/0.06)] sm:bottom-[var(--timer-tray,0px)] print:hidden"
        data-testid="shopping-done"
      >
        <ShelvedNotice putAway={putAway} offline={list.offline} />
        <div id={addId} ref={addRef} hidden={!adding} className="mb-2.5">
          <AddBox list={list} />
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            className="size-11 shrink-0 p-0"
            aria-label={adding ? "Close adding" : "Add an item"}
            aria-expanded={adding}
            aria-controls={addId}
            onClick={() => {
              const next = !adding;
              setAdding(next);
              /* Into the box once it shows (the next frame). */
              if (next) {
                window.requestAnimationFrame(() =>
                  addRef.current?.querySelector("textarea")?.focus(),
                );
              }
            }}
          >
            {adding ? (
              <X aria-hidden className="size-5" />
            ) : (
              <Plus aria-hidden className="size-5" />
            )}
          </Button>
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            <span className="block font-mono text-sm font-semibold text-foreground">
              {status}
            </span>
            {detail}
          </p>
          {/* Announced: what Done shopping did, and a save that is late —
              not every tick's count. Always mounted, empty until then. */}
          <span role="status" className="sr-only">
            {note ?? (list.status === "retrying" ? sync : "")}
          </span>
          {canUntick && !clearing && (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => {
                focusNext.current = '[data-focus="done-shopping"]';
                setLastTick(undefined);
                rowHandlers.tick(lastTick.ids, false);
              }}
            >
              Undo
              <span className="sr-only"> tick: {lastTick.label}</span>
            </Button>
          )}
          {/* Only inside the window: once sent, Undo would be a lie. */}
          {clearing && !list.clearSent && (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              data-focus="undo-clear"
              onClick={() => {
                focusNext.current = '[data-focus="done-shopping"]';
                list.undoClear();
                setNote(undefined);
              }}
            >
              Undo
            </Button>
          )}
          <Button
            type="button"
            className="h-12 px-5 text-[0.9375rem]"
            data-focus="done-shopping"
            disabled={!canFinish}
            onClick={() => void finish()}
          >
            {saving ? "Saving…" : "Done shopping"}
          </Button>
        </div>
      </div>
      <PutAwaySheet
        putAway={putAway}
        closed={list.openClearWindow}
        focusAfter={() => {
          const target = [
            SHELVED_FOCUS,
            UNDO_CLEAR,
            '[data-focus="done-shopping"]',
          ]
            .map((selector) => document.querySelector<HTMLElement>(selector))
            .find((element) => element !== null);
          target?.focus();
        }}
      />
    </>
  );
}
