import type { ShoppingItem } from "./shoppingTypes";

/*
 * The shopping actions' answer shapes, apart from `useShoppingList`: the
 * recipe, plan, home and curator pages add to a list without the page's
 * hook, its outbox or its URL (64d; 67t's seams).
 */

/** A server action's failure, as the editor's shopping actions answer it. */
export interface ShoppingActionError {
  error: string;
  code: string;
}

export type ShoppingActionResult<T> = T | ShoppingActionError;

export function isActionError(value: unknown): value is ShoppingActionError {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { error?: unknown }).error === "string"
  );
}

/** What an add answers. */
export interface ShoppingAddAnswer {
  added: ShoppingItem[];
  items: ShoppingItem[];
  changed: boolean;
  warnings?: string[];
}
