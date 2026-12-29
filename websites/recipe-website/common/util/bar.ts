/**
 * The bar at home (`docs/drinks-menu.md` › The bar): guests' orders in line,
 * as the host's page (`/drinks/bar`) and the server that takes them share
 * them. Types and small counting, for both sides.
 */
import { ROUND_COUNT_LIMIT } from "./round";

export interface BarItem {
  slug: string;
  /** As the menu said it when it was ordered. */
  name: string;
  count: number;
}

export interface BarOrder {
  id: string;
  /** What the guest called themselves; "" when they didn't. */
  who: string;
  items: BarItem[];
  at: number;
  /** When it was called ready. */
  readyAt?: number;
}

/** The menu guests order from. */
export interface BarMenu {
  title: string;
  also: string;
  drinks: string[];
}

/** What the host's page shows. */
export type BarView =
  | {
      open: false;
      /** This machine's addresses at home, best guess first. */
      places: string[];
    }
  | {
      open: true;
      /** What the code holds: the menu, on the home network. */
      url: string;
      /** It is answering there. False for a moment after a restart. */
      answering: boolean;
      closesAt: number;
      /** The machine's clock, which the orders' times are by. */
      now: number;
      menu: BarMenu;
      orders: BarOrder[];
    };

/** A bar left open closes by itself, and the names on it go. */
export const BAR_OPEN_MS = 12 * 60 * 60_000;
/** The most of one drink in an order, as the guests' page counts. */
export const BAR_COUNT_LIMIT = 20;

/** The oldest first: the line. */
export const waitingOrders = (orders: readonly BarOrder[]) =>
  orders
    .filter(({ readyAt }) => readyAt === undefined)
    .sort((a, b) => a.at - b.at);

/** The latest first: the last one pressed is the one to put back. */
export const readyOrders = (orders: readonly BarOrder[]) =>
  orders
    .filter(({ readyAt }) => readyAt !== undefined)
    .sort((a, b) => b.readyAt! - a.readyAt!);

/**
 * The orders from the front of the line as one round, each drink once, and
 * how many orders that is: up to the first that would make more of a drink
 * than a round holds.
 */
export function ordersAsRound(orders: readonly BarOrder[]): {
  items: { slug: string; count: number }[];
  orders: number;
} {
  const counts = new Map<string, number>();
  let taken = 0;
  for (const { items } of orders) {
    const after = items.map(
      ({ slug, count }) => [slug, (counts.get(slug) ?? 0) + count] as const,
    );
    if (after.some(([, count]) => count > ROUND_COUNT_LIMIT)) break;
    for (const [slug, count] of after) counts.set(slug, count);
    taken++;
  }
  return {
    items: [...counts].map(([slug, count]) => ({ slug, count })),
    orders: taken,
  };
}

export const sameMenu = (a: BarMenu, b: BarMenu) =>
  a.title.trim() === b.title.trim() &&
  a.also.trim() === b.also.trim() &&
  a.drinks.join() === b.drinks.join();
