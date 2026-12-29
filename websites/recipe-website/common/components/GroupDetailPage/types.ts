import type { ReactNode } from "react";
import type { GroupItem, GroupItemRef } from "../../controller/types";
import type { AddToList, CreateList } from "../ShoppingPage/AddToShopping";
import type { ShoppingListSummary } from "../../util/shoppingLists";
import type { SecondList } from "../MakePage/InventoryPanel";
import type { InsteadPick } from "../../util/planInstead";
import type { DishYield } from "../../util/planMove";
import type { PlanPageData } from "../../util/planPage";
import type { PlanDocket } from "../../util/planSheet";
import type { CookedBefore, LoggedTick } from "../../util/planCooked";
import type { PlanMode } from "./planState";

/** A write's answer, as the page's server actions give it. */
export type PlanWriteResult = { ok: true } | { error: string };

/** A recipe offered in a dish's place, and both yields, to scale it by. */
export type InsteadOffer = InsteadPick & {
  yields?: DishYield;
  /** The dish's it would replace. */
  was?: DishYield;
};

/** What to cook instead of a row's dish (`planInstead.ts`), best first. */
export interface PlanInstead {
  picks: InsteadOffer[];
}

/** The plan's lines on the shopping list (the editor, signed in). */
export interface PlanShoppingSummary {
  /** Stored lines that came through this plan. */
  lines: number;
  /** The rows they merge into, as /shopping shows them. */
  rows: number;
  /** Lines ticked. */
  ticked: number;
  /** The run sheet's docket (43p2): rows by aisle and the big ones. */
  docket?: PlanDocket;
  /** 50d: the list these lines are on — the plan's own, else the main list. */
  list?: { id: string; name: string; main?: true };
}

/**
 * The cook's own log on a plan (72a): a recipe row ticked made is an entry in
 * it, so the ticks are the same on every device and the planner knows what
 * was eaten. The signed-in editor's only; a guest's and the export's ticks
 * stay in their browser.
 */
export interface PlanCooked {
  /** Each recipe on the plan made before: when, and the note for next time. */
  before: Record<string, CookedBefore>;
  /** The rows ticked in the log, by plan: this one and its sub-plans. */
  ticks: Record<string, LoggedTick[]>;
  tick: (tick: LoggedTick, date: string) => Promise<PlanWriteResult>;
  /** Without a tick: every one of the plan ("Start over"). */
  untick: (tick?: LoggedTick) => Promise<PlanWriteResult>;
}

/**
 * What a signed-in editor can do on a plan page (43p1). Absent on the export
 * and for a guest: the page is then read-only — no Save, no Add, no More.
 */
export interface PlanEditor {
  /**
   * D5: reorder, scale and remove, as one commit (`setItems`). `base` is
   * `planItemsKey` of the rows the draft was made over; a plan that has
   * changed since is refused with `PLAN_CHANGED` and nothing is written.
   */
  saveItems: (items: GroupItem[], base: string) => Promise<PlanWriteResult>;
  /**
   * "Tomorrow instead", a swap, a skip or something else (`planMove.ts`): the
   * rows it gave, checked against `base` as a Save is, and the log's ticks
   * moved to their rows' new keys (before and after).
   */
  changeItems?: (
    items: GroupItem[],
    base: string,
    ticks: [string, string][],
  ) => Promise<{ ok: true; note?: string } | { error: string }>;
  /** Three recipes for a row's place; `leaveOut`: offered already. */
  readInstead?: (
    row: number,
    base: string,
    leaveOut: string[],
  ) => Promise<PlanInstead | { error: string }>;
  /**
   * "Try to merge" (46h, 43-Dp1-11): the rows stored now, and each row's
   * name by `recipe:<slug>` / `group:<slug>`, after a Save was refused.
   */
  readItems: () => Promise<
    { items: GroupItem[]; names: Record<string, string> } | { error: string }
  >;
  /** "Add a recipe or a plan by name": one commit (`addItem`). */
  addItem: (ref: GroupItemRef) => Promise<PlanWriteResult>;
  /** The delete form's action (`deleteGroup`, bound to the plan). */
  deleteAction: () => Promise<void>;
  /** On the shopping list, or `null` when none of its lines are. */
  shopping: PlanShoppingSummary | null;
  /** 50d: onto a list by its id (the current one, or the one picked). */
  addToShopping: AddToList;
  /** Take every line that came through this plan off the summary's list. */
  removeFromShopping: () => Promise<PlanWriteResult>;
  /** 50d: the lists not deleted, for the add's picker. */
  lists?: ShoppingListSummary[];
  /** 50d: "New list…" in the add's picker. */
  createList?: CreateList;
  /** 50d: the list made from this plan, when there is one (the newest). */
  planList?: ShoppingListSummary;
  /**
   * 50d: "Make a shopping list" — a list named after the plan, holding its
   * recipes as the plan scales them; one commit. Answers the new list's id.
   */
  makeShoppingList?: () => Promise<
    { ok: true; list: string } | { error: string }
  >;
  /** 72b: "How did it go?" in the More menu: its address, once it can be asked. */
  lookBackHref?: string;
}

/** The page's server-rendered pieces, handed to the client page. */
export interface PlanSlots {
  /** The plan's own description, rendered (Markdown). */
  description?: ReactNode;
  /** The plan's own picture, rendered. */
  media?: ReactNode;
  /** 72b: "How did it go?", the signed-in editor's only. */
  lookBack?: ReactNode;
  /** "Appears in": the plans this one is part of. */
  appearsIn?: ReactNode;
  /** Each recipe's picture by slug, rendered on the server (both apps). */
  images: Record<string, ReactNode>;
  /**
   * 66d2: a Shopping list panel for a reader without an `editor` — the
   * export's, onto lists kept in the browser. The rail shows it where the
   * editor's own panel goes; ignored when there is an `editor`.
   */
  shoppingPanel?: ReactNode;
  /** The editor's "Take it with me", under the head in every mode. */
  takeAway?: ReactNode;
}

export interface PlanPageProps extends PlanSlots {
  data: PlanPageData;
  editor?: PlanEditor;
  /** 72a: the signed-in cook's log. Absent when it could not be read. Apart
   * from `editor`: a plan opened beside a recipe has no writes but this. */
  cooked?: PlanCooked;
  /** The page's second list for From your shelf, as /make's and /drinks'. */
  second?: SecondList;
  /** `?mode=` as the server read it (the editor's dynamic page only). */
  serverMode?: PlanMode;
  /** The server's day, `YYYY-MM-DD` (the editor's dynamic page only). */
  serverDay?: string;
}
