"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Check, GlassWater, Printer, Undo2, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { useScreenWakeLock } from "recipe-website-common/components/View/WakeLock";
import type { DrinkChoice } from "recipe-website-common/controller/data/readDrinkMenu";
import { drinkMenu, drinkRound } from "recipe-website-common/state/kinds";
import { useAppState } from "recipe-website-common/state/useAppState";
import {
  ordersAsRound,
  readyOrders,
  sameMenu,
  waitingOrders,
  type BarMenu,
  type BarOrder,
  type BarView,
} from "recipe-website-common/util/bar";
import { qrCode } from "recipe-website-common/util/qr";
import { MenuCard } from "../drinkMenu/MenuCard";
import { QrImage } from "../drinkMenu/QrImage";
import { useBar, type BarAction } from "./useBar";

type OpenBar = Extract<BarView, { open: true }>;
type Act = (action: BarAction) => Promise<void>;

function ago(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  return minutes === 0 ? "just now" : `${minutes} min ago`;
}

const itemsOf = ({ items }: BarOrder) =>
  items.map(({ count, name }) => `${count} × ${name}`).join(", ");

/** A press that can't be taken back asks once more, where it was pressed. */
function AskFirst({
  label,
  asks,
  yes,
  no,
  disabled,
  onYes,
  children,
}: {
  /** The button's name for a screen reader, when its picture isn't one. */
  label?: string;
  asks: string;
  yes: string;
  no: string;
  disabled: boolean;
  onYes: () => void;
  children: React.ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button
        type="button"
        variant="ghost"
        className="h-11"
        aria-label={label}
        disabled={disabled}
        onClick={() => setAsking(true)}
      >
        {children}
      </Button>
    );
  }
  return (
    <div role="group" aria-label={asks} className="flex flex-col gap-2">
      <p className="m-0 text-sm">{asks}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="destructive"
          className="h-11"
          disabled={disabled}
          onClick={() => {
            setAsking(false);
            onYes();
          }}
        >
          {yes}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          autoFocus
          onClick={() => setAsking(false)}
        >
          {no}
        </Button>
      </div>
    </div>
  );
}

function Line({ bar, busy, act }: { bar: OpenBar; busy: boolean; act: Act }) {
  const [round, keepRound] = useAppState(drinkRound);
  const waiting = waitingOrders(bar.orders);
  const ready = readyOrders(bar.orders);
  const next = ordersAsRound(waiting);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {waiting.length === 0 ? (
        <p className="m-0 text-muted-foreground">
          Orders show here as guests send them. Keep this page open.
        </p>
      ) : (
        <>
          <ol
            aria-label="Orders to make"
            className="m-0 flex list-none flex-col gap-3 p-0"
          >
            {waiting.map((order) => (
              <li
                key={order.id}
                data-testid="bar-order"
                className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-card-foreground"
              >
                <div className="flex items-start gap-3">
                  <div className="min-w-0 grow">
                    <ul className="m-0 list-none p-0 text-xl leading-snug font-semibold">
                      {order.items.map(({ slug, name, count }) => (
                        <li key={slug}>
                          <span className="text-primary tabular-nums">
                            {count} ×
                          </span>{" "}
                          {name}
                        </li>
                      ))}
                    </ul>
                    <p className="m-0 mt-1 text-sm break-words text-muted-foreground">
                      {order.who || "A guest"}, {ago(order.at, bar.now)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="lg"
                    className="h-12 shrink-0"
                    disabled={busy}
                    aria-label={`Ready: ${itemsOf(order)}${order.who ? ` for ${order.who}` : ""}`}
                    onClick={() => void act({ action: "ready", id: order.id })}
                  >
                    <Check aria-hidden />
                    Ready
                  </Button>
                </div>
                <div className="self-start">
                  <AskFirst
                    label={`Can't make it: ${itemsOf(order)}`}
                    asks="Take this order off? Their phone tells them to ask you."
                    yes="Take it off"
                    no="Keep it"
                    disabled={busy}
                    onYes={() => void act({ action: "remove", id: order.id })}
                  >
                    <X aria-hidden />
                    Can&apos;t make it
                  </AskFirst>
                </div>
              </li>
            ))}
          </ol>
          {next.orders > 0 && (
            <div className="flex flex-col items-start gap-1.5">
              <Button asChild variant="outline" className="h-11">
                <Link
                  href="/drinks/round"
                  onClick={() =>
                    keepRound({ items: next.items, pouring: false, done: [] })
                  }
                >
                  <GlassWater aria-hidden />
                  {next.orders < waiting.length
                    ? `Make the first ${next.orders} as one round`
                    : waiting.length === 1
                      ? "Make it as a round"
                      : "Make them all as one round"}
                </Link>
              </Button>
              {(round?.items.length ?? 0) > 0 && (
                <p className="m-0 text-sm text-muted-foreground">
                  This takes the place of the round you have now.
                </p>
              )}
            </div>
          )}
        </>
      )}
      {ready.length > 0 && (
        <section aria-labelledby="bar-ready" className="flex flex-col gap-2">
          <h2 id="bar-ready" className="m-0 font-display text-xl font-semibold">
            Called ready
          </h2>
          <ul className="m-0 list-none p-0">
            {ready.slice(0, 10).map((order) => (
              <li
                key={order.id}
                className="flex items-center gap-3 border-t border-border py-1.5"
              >
                <span className="min-w-0 grow break-words">
                  {itemsOf(order)}
                  <span className="text-sm text-muted-foreground">
                    {" "}
                    {order.who || "A guest"}, {ago(order.readyAt!, bar.now)}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 shrink-0"
                  disabled={busy}
                  aria-label={`Not ready: ${itemsOf(order)}`}
                  onClick={() => void act({ action: "waiting", id: order.id })}
                >
                  <Undo2 aria-hidden />
                  Not ready
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Code({
  bar,
  busy,
  act,
  draft,
}: {
  bar: OpenBar;
  busy: boolean;
  act: Act;
  /** The menu in this browser, when it isn't the one that is open. */
  draft: BarMenu | undefined;
}) {
  const code = qrCode(bar.url);
  return (
    <section
      aria-labelledby="bar-code"
      data-testid="bar-code"
      className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-card p-4 text-card-foreground sm:p-5"
    >
      <h2 id="bar-code" className="m-0 font-display text-xl font-semibold">
        The code guests scan
      </h2>
      {code && (
        <QrImage
          code={code}
          label="QR code to order at the bar"
          className="w-full max-w-72 self-center rounded-md"
        />
      )}
      <p className="m-0 text-sm text-muted-foreground">
        It works on your Wi-Fi only. Try it on a phone first:{" "}
        <a
          href={bar.url}
          target="_blank"
          rel="noreferrer"
          className="break-all text-foreground underline"
        >
          {bar.url}
        </a>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={() => window.print()}
        >
          <Printer aria-hidden />
          Print a card
        </Button>
        <Button asChild variant="outline" className="h-11">
          <Link href="/drinks/menu">Change the menu</Link>
        </Button>
        {draft && (
          <Button
            type="button"
            className="h-11"
            disabled={busy}
            onClick={() => void act({ action: "menu", menu: draft })}
          >
            Use the changed menu
          </Button>
        )}
      </div>
      <div className="border-t border-border pt-3">
        <AskFirst
          asks="Close the bar? Guests can't order, the code stops working, and these orders are deleted."
          yes="Close it"
          no="Keep it open"
          disabled={busy}
          onYes={() => void act({ action: "close" })}
        >
          Close the bar
        </AskFirst>
      </div>
    </section>
  );
}

function Closed({
  places,
  menu,
  names,
  busy,
  act,
}: {
  places: string[];
  menu: BarMenu;
  names: string[];
  busy: boolean;
  act: Act;
}) {
  const id = useId();
  const [picked, setPicked] = useState<string>();
  const place =
    picked !== undefined && places.includes(picked) ? picked : places[0];
  return (
    <div className="flex max-w-prose flex-col items-start gap-5">
      {names.length === 0 ? (
        <>
          <p className="m-0">Start with the menu they&apos;ll order from.</p>
          <Button asChild size="lg">
            <Link href="/drinks/menu">Make the menu</Link>
          </Button>
        </>
      ) : (
        <>
          <section aria-labelledby={`${id}-menu`}>
            <h2
              id={`${id}-menu`}
              className="m-0 mb-1 font-display text-xl font-semibold"
            >
              {menu.title.trim() || "Drinks"}
            </h2>
            <p className="m-0">{names.join(", ")}</p>
            <Button asChild variant="link" className="h-11 px-0">
              <Link href="/drinks/menu">Change the menu</Link>
            </Button>
          </section>
          {places.length > 1 && (
            <div className="flex w-full flex-col gap-1.5">
              <label htmlFor={`${id}-place`} className="text-sm font-medium">
                This machine&apos;s address on your Wi-Fi
              </label>
              <select
                id={`${id}-place`}
                value={place}
                onChange={(event) => setPicked(event.target.value)}
                className="h-11 w-full max-w-72 rounded-md border border-input bg-card px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {places.map((each) => (
                  <option key={each}>{each}</option>
                ))}
              </select>
            </div>
          )}
          <Button
            type="button"
            size="lg"
            disabled={busy || place === undefined}
            onClick={() => void act({ action: "open", menu, place })}
          >
            Open the bar
          </Button>
          <p className="m-0 text-sm text-muted-foreground">
            {place === undefined
              ? "This machine isn't on a home network right now, so guests couldn't reach it."
              : "Guests on your Wi-Fi can then order from this menu, and see nothing else here. It closes by itself after 12 hours."}
          </p>
        </>
      )}
    </div>
  );
}

/**
 * `/drinks/bar`: guests' orders in line, and "Ready" for each
 * (`docs/drinks-menu.md` › The bar). The menu is the one made in this browser.
 */
export function BarPage({
  bar: first,
  drinks,
}: {
  bar: BarView;
  drinks: DrinkChoice[];
}) {
  const { bar, problem, busy, act } = useBar(first);
  const [kept] = useAppState(drinkMenu);
  useScreenWakeLock(bar.open);

  const bySlug = new Map(drinks.map((drink) => [drink.slug, drink]));
  const choices = (slugs: readonly string[]) =>
    slugs.flatMap((slug) => bySlug.get(slug) ?? []);
  const menu: BarMenu = {
    title: kept?.title ?? "",
    also: kept?.also ?? "",
    drinks: choices(kept?.drinks ?? []).map(({ slug }) => slug),
  };
  const waiting = bar.open ? waitingOrders(bar.orders).length : 0;
  const code = bar.open ? qrCode(bar.url) : null;

  return (
    <>
      <div className="mb-6 print:hidden">
        <h1 className="mt-0 mb-1 text-2xl font-bold" aria-live="polite">
          {!bar.open
            ? "Take orders at the bar"
            : waiting === 0
              ? "The bar is open"
              : `${waiting} ${waiting === 1 ? "order" : "orders"} to make`}
        </h1>
        {!bar.open && (
          <p className="m-0 max-w-prose text-muted-foreground">
            Guests scan a code and order from their own phones. Their orders
            line up here, and “Ready” tells them to come and get it.
          </p>
        )}
        {problem && (
          <p role="alert" className="m-0 mt-2 font-medium text-destructive">
            {problem}
          </p>
        )}
        {bar.open && !bar.answering && !problem && (
          <p role="status" className="m-0 mt-2 text-muted-foreground">
            Starting again after a restart. Guests can order in a moment.
          </p>
        )}
      </div>
      {bar.open ? (
        <>
          <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] print:hidden">
            <Line bar={bar} busy={busy} act={act} />
            <Code
              bar={bar}
              busy={busy}
              act={act}
              draft={
                menu.drinks.length > 0 && !sameMenu(menu, bar.menu)
                  ? menu
                  : undefined
              }
            />
          </div>
          {code && (
            <MenuCard
              code={code}
              title={bar.menu.title || "Drinks"}
              also={bar.menu.also}
              drinks={choices(bar.menu.drinks)}
              says="On our Wi-Fi, scan to order from your phone"
            />
          )}
        </>
      ) : (
        <Closed
          places={bar.places}
          menu={menu}
          names={choices(menu.drinks).map(({ menuName }) => menuName)}
          busy={busy}
          act={act}
        />
      )}
    </>
  );
}
