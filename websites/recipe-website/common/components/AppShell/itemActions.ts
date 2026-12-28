"use client";

import { useEffect, useSyncExternalStore, type ComponentType } from "react";

/*
 * 70i: what the installed app's own menu offers for the link it was opened
 * on. `LinkMenu.tsx` has what any link can do. What only some items can do,
 * or only some people, an app registers while that holds: cooking and saving a
 * recipe is `RecipeItemActions.tsx`, on both sites, and the editor's "Add to a
 * plan" is `src/pwa/OwnerItemActions.tsx`, for a signed-in owner.
 */

export type ItemKind = "recipe" | "plan" | "tag" | "page";

/** What a link leads to. */
export type MenuItem = {
  kind: ItemKind;
  /** The recipe's, plan's or tag's; "" for any other page. */
  slug: string;
  /** Absolute. */
  url: string;
  name: string;
};

type Offer = {
  /** Unique, and the row's `data-testid` stem. */
  id: string;
  /** Its words, or what they are for this item (saved already, say). */
  label: string | ((item: MenuItem) => string);
  icon: ComponentType<{ className?: string }>;
  /** The items it is for; every one when left out. */
  kinds?: readonly ItemKind[];
  /**
   * How these items are handed on: "Copy link" and "Share…" make way for it,
   * since both send the address of the site the link is on.
   */
  sends?: boolean;
};
/** Done at once, in the pick's own event. */
export type ItemRun = Offer & { run(item: MenuItem): void };
/** Asks something first, in the menu's place. */
export type ItemPanel = Offer & {
  panel: ComponentType<{ item: MenuItem; done(): void }>;
};
export type ItemAction = ItemRun | ItemPanel;

/** A row of the menu, and of what an action asks in its place. */
export const MENU_ROW =
  "flex min-h-11 w-full items-center gap-3 rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60";

const KINDS: Record<string, ItemKind> = {
  recipe: "recipe",
  group: "plan",
  tags: "tag",
};

/** What an in-app address is about: only an item's own page is that item. */
export function menuItem(url: string, name: string): MenuItem {
  const page: MenuItem = { kind: "page", slug: "", url, name };
  const [, base = "", raw, ...rest] = new URL(url).pathname.split("/");
  const kind = Object.hasOwn(KINDS, base) ? KINDS[base] : undefined;
  /* `/group/new` and `/tags/new` are forms. */
  if (!kind || !raw || raw === "new" || rest.some(Boolean)) return page;
  try {
    return { ...page, kind, slug: decodeURIComponent(raw) };
  } catch {
    return page;
  }
}

let registered: readonly ItemAction[] = [];
const listeners = new Set<() => void>();
const change = (next: readonly ItemAction[]) => {
  registered = next;
  for (const listener of listeners) listener();
};

/** Offers `actions` while mounted; pass a stable array. */
export function useRegisterItemActions(actions: readonly ItemAction[]): void {
  useEffect(() => {
    change([...registered, ...actions]);
    return () => change(registered.filter((one) => !actions.includes(one)));
  }, [actions]);
}

const NONE: readonly ItemAction[] = [];
/** What the app has registered. */
export function useItemActions(): readonly ItemAction[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => registered,
    () => NONE,
  );
}
