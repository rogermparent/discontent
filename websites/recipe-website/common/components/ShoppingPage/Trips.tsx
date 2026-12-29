"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CalendarClock, ChevronDown } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { formatDayShort, parseDayKey } from "../../util/holidays";
import { allRows } from "../../util/shoppingPage";
import {
  canWait,
  suggestedTrip,
  tripDayName,
  tripOptions,
  type TripTies,
} from "../../util/shoppingTrips";
import type { ShoppingItem } from "../../util/shoppingTypes";
import { viewForStore, type ShoppingView } from "../../util/shoppingView";
import { RowList, panelClass } from "./parts";
import type { RowHandlers } from "./ShoppingRowView";
import type { ShoppingList } from "./useShoppingList";

/** What waits for a second trip (`shoppingTrips.ts`, `splitTrips`). */
export interface LaterTrip {
  /** `YYYY-MM-DD`. */
  day: string;
  /** "Thursday". */
  name: string;
  ids: string[];
  view: ShoppingView;
}

/** The list's rows for some of its lines, as the page builds them. */
export type BuildShoppingView = (items: ShoppingItem[]) => ShoppingView;

const things = (n: number) => `${n} ${n === 1 ? "thing" : "things"}`;

/**
 * "Two trips?" (`docs/shopping-trips.md`), at home: for a dated plan, the
 * day to go again and what would wait for it, all ticked. With a trip
 * planned it says what waits, takes more of it, or makes it one trip again.
 * Nothing at all when everything on the list keeps.
 */
export function Trips({
  list,
  today,
  later,
  build,
}: {
  list: ShoppingList;
  today: string | null;
  later?: LaterTrip;
  build: BuildShoppingView;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const ids = { heading: useId(), day: useId() };
  const ties = useMemo<TripTies>(
    () => ({ layers: list.layers, merges: list.merges }),
    [list.layers, list.merges],
  );
  const options = useMemo(
    () => (today && !later ? tripOptions(list.items, today, ties) : []),
    [list.items, today, later, ties],
  );
  const [picked, setPicked] = useState<string>();
  /* Rows somebody unticked: they are bought now. */
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const option =
    options.find(({ day }) => day === picked) ??
    options.find(
      ({ day }) => options.length > 0 && day === suggestedTrip(options),
    );
  /* With a trip planned: what else could wait for it (a plan added since). */
  const wanted = useMemo(
    () => (later ? canWait(list.items, later.day, ties) : (option?.ids ?? [])),
    [later, list.items, ties, option],
  );
  const rows = useMemo(() => {
    if (wanted.length === 0) return [];
    const some = new Set(wanted);
    const view = build(list.items.filter((item) => some.has(item.id)));
    const dayOf = new Map(list.items.map((item) => [item.id, item.day]));
    return allRows(view)
      .map((row) => ({
        row,
        day: row.ids.flatMap((id) => dayOf.get(id) ?? []).sort()[0],
      }))
      .sort((a, b) => (a.day ?? "").localeCompare(b.day ?? ""));
  }, [wanted, list.items, build]);

  /*
   * Planning the trip (or undoing it) takes the pressed button away: focus
   * goes to the panel's heading once it has rendered as the other.
   */
  const moved = useRef(false);
  const planned = later !== undefined;
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    heading.current?.focus();
  }, [planned]);

  const move = async (moving: string[], day: string | null) => {
    moved.current = (day !== null) !== planned;
    const done = await list.update({ buyOn: { ids: moving, day } });
    if (!done) moved.current = false;
  };

  if (!later && !option) return null;
  const going = rows.filter(({ row }) => !skipped.has(row.key));
  const goingIds = going.flatMap(({ row }) => row.ids);

  const title = (children: ReactNode) => (
    <h2
      id={ids.heading}
      ref={heading}
      tabIndex={-1}
      className="flex items-center gap-2 font-semibold outline-none"
    >
      <CalendarClock aria-hidden className="size-4 shrink-0" />
      {children}
    </h2>
  );

  if (later) {
    const waiting = later.view.counts.remaining + later.view.counts.onHand;
    return (
      <section
        className={cn(panelClass, "flex flex-col gap-2 print:hidden")}
        aria-labelledby={ids.heading}
        data-testid="shopping-trips"
      >
        {title(<>Second trip on {later.name}</>)}
        <p className="text-sm text-muted-foreground">
          {things(waiting)} {waiting === 1 ? "waits" : "wait"} until then:{" "}
          {allRows(later.view)
            .map((row) => row.name)
            .join(", ")}
          .
        </p>
        {rows.length > 0 && (
          <p className="text-sm">
            {rows.map(({ row }) => row.name).join(", ")} would keep better
            bought then too.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {rows.length > 0 && (
            <Button
              type="button"
              size="sm"
              className="h-10"
              disabled={list.onlineOnly}
              onClick={() => void move(wanted, later.day)}
            >
              Add {things(rows.length)}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10"
            disabled={list.onlineOnly}
            onClick={() => void move(later.ids, null)}
          >
            Make it one trip
          </Button>
        </div>
      </section>
    );
  }

  const name = tripDayName(option!.day, today);
  return (
    <section
      className={cn(panelClass, "flex flex-col gap-2 print:hidden")}
      aria-labelledby={ids.heading}
      data-testid="shopping-trips"
    >
      {title("Two trips?")}
      <p className="text-sm text-muted-foreground">
        Fish, soft herbs, salad and berries for later meals can wait for a
        second trip. Everything else is bought now.
      </p>
      <div className="flex items-center gap-2">
        <label htmlFor={ids.day} className="text-sm font-medium">
          Go again on
        </label>
        <select
          id={ids.day}
          className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
          value={option!.day}
          onChange={(event) => setPicked(event.target.value)}
        >
          {options.map(({ day }) => (
            <option key={day} value={day}>
              {formatDayShort(parseDayKey(day))}
            </option>
          ))}
        </select>
      </div>
      <ul className="flex flex-col">
        {rows.map(({ row, day }) => (
          <li key={row.key} className="border-t border-border">
            <label className="flex min-h-10 items-center gap-2.5 py-1 text-sm">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-primary"
                checked={!skipped.has(row.key)}
                onChange={(event) => {
                  const next = new Set(skipped);
                  if (event.target.checked) next.delete(row.key);
                  else next.add(row.key);
                  setSkipped(next);
                }}
              />
              <span className="min-w-0 flex-1 break-words">{row.label}</span>
              {day && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  for {tripDayName(day, today)}
                </span>
              )}
            </label>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        className="h-auto min-h-10 whitespace-normal"
        disabled={list.onlineOnly || goingIds.length === 0}
        onClick={() => void move(goingIds, option!.day)}
      >
        Buy {things(going.length)} on {name}
      </Button>
    </section>
  );
}

/**
 * What waits, under this trip's list: open at home, folded in the store. The
 * rows tick as any other (nice salmon today): a ticked one joins this trip.
 */
export function WaitingRows({
  later,
  store,
  list,
  handlers,
  shop = false,
}: {
  later: LaterTrip;
  /** The page's chosen store, or "all". */
  store: string;
  list: ShoppingList;
  handlers: RowHandlers;
  shop?: boolean;
}) {
  const [open, setOpen] = useState(!shop);
  const rowsId = useId();
  const view = useMemo(
    () => (store === "all" ? later.view : viewForStore(later.view, store)),
    [later.view, store],
  );
  const rows = allRows(view);
  if (rows.length === 0) return null;
  const waiting: RowHandlers = {
    ...handlers,
    ...(handlers.trip ? { trip: { ...handlers.trip, waits: true } } : {}),
  };
  return (
    <section
      aria-label={`On ${later.name}`}
      data-testid="shopping-later"
      className={cn(
        "rounded-lg border border-dashed border-border px-4 py-1",
        shop && "mt-5 px-3",
      )}
    >
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={rowsId}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-11 w-full items-center gap-2.5 text-left text-sm font-semibold"
        >
          <CalendarClock aria-hidden className="size-4 shrink-0" />
          <span className="flex-1">
            {later.name}
            <span className="font-normal text-muted-foreground">
              {" "}
              · waits for the second trip
            </span>
          </span>
          <span className="font-mono text-xs tabular-nums">{rows.length}</span>
          <ChevronDown
            aria-hidden
            className={cn("size-4 shrink-0 print:hidden", open && "rotate-180")}
          />
        </button>
      </h2>
      <div id={rowsId} hidden={!open}>
        <RowList
          rows={rows}
          list={list}
          handlers={waiting}
          {...(shop ? { variant: "shop" as const } : {})}
        />
      </div>
    </section>
  );
}
