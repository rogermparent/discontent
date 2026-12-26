/**
 * Opening, running and closing the bar (`docs/drinks-menu.md` › The bar).
 *
 * What is open is the file (`store.ts`); here is the listener that goes with
 * it, one to a process. It is on `globalThis` since Next bundles the server
 * start and the API route apart.
 */
import { randomInt } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Theme } from "@discontent/component-library/theming";
import { readGuestDrink } from "recipe-website-common/controller/data/readDrinkMenu";
import {
  BAR_OPEN_MS,
  type BarMenu,
  type BarView,
} from "recipe-website-common/util/bar";
import {
  MENU_ALSO_LIMIT,
  MENU_DRINK_LIMIT,
  MENU_TITLE_LIMIT,
} from "recipe-website-common/util/menuLink";
import { NotFoundError, ValidationError } from "../curation/errors";
import { barPlaces, barPort } from "./places";
import { barServer } from "./server";
import {
  changeBar,
  deleteBar,
  deleteFinishedBar,
  readBar,
  withBarLock,
  writeBar,
  type BarDrink,
} from "./store";

/** Letters that can't be taken for others, for a code read out loud. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const KEY_LENGTH = 10;
/** Ports tried after the first when something else has it. */
const MORE_PORTS = 9;
/** After a restart the old editor may have the port a moment longer. */
const AGAIN_MS = 2000;

interface Listening {
  server?: Server;
  /** The key of the bar it is open for. */
  key?: string;
  again?: ReturnType<typeof setTimeout>;
  closing?: ReturnType<typeof setTimeout>;
}

const HERE = Symbol.for("recipe-editor/bar");
const here = (): Listening => {
  const holder = globalThis as { [HERE]?: Listening };
  return (holder[HERE] ??= {});
};

function listen(host: string, port: number): Promise<Server> {
  const server = barServer();
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host, port, exclusive: true }, () => {
      server.off("error", reject);
      server.on("error", (error) => console.error("[bar]", error));
      resolve(server);
    });
  });
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException)?.code;

async function listenNear(host: string, port: number): Promise<Server> {
  for (let next = port; ; next++) {
    try {
      return await listen(host, next);
    } catch (error) {
      const more = port !== 0 && next < port + MORE_PORTS;
      if (codeOf(error) === "EADDRINUSE" && more) continue;
      if (codeOf(error) === "EADDRNOTAVAIL") {
        throw new ValidationError(
          `This machine isn't at ${host} any more. Load the page again.`,
        );
      }
      throw error;
    }
  }
}

/** Stops answering guests; the file is someone else's to delete. */
function stopListening(): void {
  const now = here();
  clearTimeout(now.again);
  clearTimeout(now.closing);
  now.server?.close();
  now.server?.closeAllConnections();
  now.server = now.key = now.again = now.closing = undefined;
}

function startedListening(server: Server, key: string, closesAt: number) {
  stopListening();
  const now = here();
  now.server = server;
  now.key = key;
  now.closing = setTimeout(
    () => {
      stopListening();
      deleteFinishedBar().catch((error) => console.error("[bar]", error));
    },
    Math.max(0, closesAt - Date.now()) + 1000,
  );
  now.closing.unref();
}

async function readMenu(menu: BarMenu): Promise<{
  title: string;
  also: string;
  drinks: BarDrink[];
}> {
  const slugs = [...new Set(menu.drinks)].slice(0, MENU_DRINK_LIMIT);
  const drinks = await Promise.all(
    slugs.map(async (slug) => {
      const drink = await readGuestDrink(slug);
      return drink ? [{ ...drink, slug }] : [];
    }),
  );
  if (drinks.flat().length === 0) {
    throw new ValidationError("Put a drink on the menu first.");
  }
  return {
    title: menu.title.trim().slice(0, MENU_TITLE_LIMIT),
    also: menu.also.trim().slice(0, MENU_ALSO_LIMIT),
    drinks: drinks.flat(),
  };
}

/** Opens the bar with this menu, at one of this machine's home addresses. */
export async function openBar(
  menu: BarMenu,
  { place, theme }: { place?: string; theme?: Theme } = {},
): Promise<BarView> {
  const read = await readMenu(menu);
  const places = barPlaces();
  if (places.length === 0) {
    throw new ValidationError(
      "This machine isn't on a home network right now, so guests couldn't reach it.",
    );
  }
  if (place !== undefined && !places.includes(place)) {
    throw new ValidationError(
      `This machine isn't at ${place} any more. Load the page again.`,
    );
  }
  const host = place ?? places[0];
  await withBarLock(async () => {
    /* Opened from another screen meanwhile: that one stands. */
    if (await readBar()) return;
    const server = await listenNear(host, barPort());
    const key = Array.from(
      { length: KEY_LENGTH },
      () => LETTERS[randomInt(LETTERS.length)],
    ).join("");
    const closesAt = Date.now() + BAR_OPEN_MS;
    try {
      await writeBar({
        v: 1,
        key,
        host,
        port: (server.address() as AddressInfo).port,
        closesAt,
        ...read,
        ...(theme ? { theme } : {}),
        orders: [],
      });
    } catch (error) {
      server.close();
      throw error;
    }
    startedListening(server, key, closesAt);
  });
  return barView();
}

async function orNoBar(
  change: Parameters<typeof changeBar>[0],
): Promise<BarView> {
  if (!(await changeBar(change))) {
    throw new NotFoundError("The bar isn't open.");
  }
  return barView();
}

/** The menu as it is now, on the code guests have already. */
export async function changeBarMenu(menu: BarMenu): Promise<BarView> {
  const read = await readMenu(menu);
  return orNoBar((bar) => ({ ...bar, ...read }));
}

/** Calls an order ready, or puts it back in line where it was. */
export function markOrder(id: string, ready: boolean): Promise<BarView> {
  return orNoBar((bar) => ({
    ...bar,
    orders: bar.orders.map((order) => {
      if (order.id !== id) return order;
      const { readyAt, ...waiting } = order;
      return ready ? { ...waiting, readyAt: readyAt ?? Date.now() } : waiting;
    }),
  }));
}

/** Takes an order off the list; the guest is told to ask. */
export function removeOrder(id: string): Promise<BarView> {
  return orNoBar((bar) => ({
    ...bar,
    orders: bar.orders.filter((order) => order.id !== id),
  }));
}

/** Closes the bar: nothing answers guests, and their names are gone. */
export async function closeBar(): Promise<BarView> {
  stopListening();
  await withBarLock(deleteBar);
  return barView();
}

export async function barView(): Promise<BarView> {
  const bar = await readBar();
  if (!bar) return { open: false, places: barPlaces() };
  const { key, host, port, closesAt, title, also, drinks, orders } = bar;
  return {
    open: true,
    url: `http://${host}:${port}/${key}`,
    answering: here().key === key && here().server !== undefined,
    closesAt,
    now: Date.now(),
    menu: { title, also, drinks: drinks.map(({ slug }) => slug) },
    orders,
  };
}

/**
 * At the editor's start: a bar left open answers again, at the same address
 * so the code still works. The old editor may still hold the port, and the
 * network may not be up yet, so it keeps trying while the bar is open. If the
 * router has given this machine another address, the code has to change.
 */
export async function resumeBar(): Promise<void> {
  const now = here();
  if (now.server) return;
  const bar = await readBar();
  if (!bar) {
    await deleteFinishedBar();
    return;
  }
  try {
    const server = await listen(bar.host, bar.port);
    startedListening(server, bar.key, bar.closesAt);
    return;
  } catch (error) {
    const [place] = barPlaces();
    if (codeOf(error) === "EADDRNOTAVAIL" && place && place !== bar.host) {
      await changeBar((open) => ({ ...open, host: place }));
    } else if (
      codeOf(error) !== "EADDRINUSE" &&
      codeOf(error) !== "EADDRNOTAVAIL"
    ) {
      console.error("[bar]", error);
    }
  }
  now.again = setTimeout(
    () => void resumeBar().catch((error) => console.error("[bar]", error)),
    AGAIN_MS,
  );
  now.again.unref();
}
