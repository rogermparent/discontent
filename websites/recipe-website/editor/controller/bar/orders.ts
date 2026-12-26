/**
 * Reading what a guest's phone sent. Anyone on the Wi-Fi can send anything,
 * so an order is only ever counts of drinks that are on the menu and a name.
 */
import {
  BAR_COUNT_LIMIT,
  waitingOrders,
  type BarItem,
  type BarOrder,
} from "recipe-website-common/util/bar";

/** Drinks in one order, and orders in line and in all, before it is no party. */
const ORDER_LIMIT = 40;
export const LINE_LIMIT = 60;
export const ORDERS_LIMIT = 500;
const WHO_LIMIT = 40;

/** The phone makes it up, so an order sent twice is one order. */
export const ORDER_ID = /^[0-9a-f]{32}$/;

export type OrderReading =
  | { order: Omit<BarOrder, "at">; problem?: undefined }
  /** `gone`: something on it is off the menu now. */
  | { problem: "bad" | "gone" };

/** One line of plain text, with nothing that could reorder the host's. */
function oneLine(value: unknown): string {
  return typeof value === "string"
    ? [...value.replace(/[\p{C}\s]+/gu, " ").trim()]
        .slice(0, WHO_LIMIT)
        .join("")
        .trim()
    : "";
}

export function readOrder(
  body: unknown,
  menu: readonly { slug: string; name: string }[],
): OrderReading {
  if (!body || typeof body !== "object") return { problem: "bad" };
  const { id, who, items } = body as Record<string, unknown>;
  if (typeof id !== "string" || !ORDER_ID.test(id)) return { problem: "bad" };
  if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
    return { problem: "bad" };
  }
  const read: BarItem[] = [];
  let total = 0;
  for (const item of items as unknown[]) {
    const { slug, count } = (item ?? {}) as Record<string, unknown>;
    if (
      typeof slug !== "string" ||
      typeof count !== "number" ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > BAR_COUNT_LIMIT ||
      read.some((each) => each.slug === slug)
    ) {
      return { problem: "bad" };
    }
    const drink = menu.find((each) => each.slug === slug);
    if (!drink) return { problem: "gone" };
    total += count;
    read.push({ slug, name: drink.name, count });
  }
  if (total > ORDER_LIMIT) return { problem: "bad" };
  return { order: { id, who: oneLine(who), items: read } };
}

/** What a guest is told about an order: never anyone else's. */
export interface OrderStanding {
  id: string;
  state: "waiting" | "ready" | "gone";
  /** Orders to be made before it. */
  ahead?: number;
}

export function orderStanding(
  id: string,
  orders: readonly BarOrder[],
): OrderStanding {
  const order = orders.find((each) => each.id === id);
  if (!order) return { id, state: "gone" };
  if (order.readyAt !== undefined) return { id, state: "ready" };
  return {
    id,
    state: "waiting",
    ahead: waitingOrders(orders).findIndex((each) => each.id === id),
  };
}
