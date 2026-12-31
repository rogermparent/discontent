"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import { cn } from "@discontent/component-library/lib/utils";
import { appState } from "../../state/appState";
import { shoppingLeft } from "../../state/kinds";
import { DEFAULT_STAPLES } from "../../util/makeable";
import {
  MAIN_SHOPPING_LIST,
  MAIN_SHOPPING_LIST_NAME,
  readCurrentShoppingList,
  saveCurrentShoppingList,
  shoppingListHref,
} from "../../util/shoppingLists";
import type { ShoppingPlanAhead } from "../../util/shoppingPlansAhead";
import type { EmptyListNext } from "./EmptyList";
import { ListSwitcher, type ShoppingListsSurface } from "./ListSwitcher";
import { findShoppingProposals } from "../../util/shoppingConsolidate";
import { gramsPerCupTable, gramsTableOf } from "../../util/gramsBank";
import { rowsHolding } from "../../util/shoppingPage";
import {
  buildShoppingView,
  subRecipeGroups,
  viewForStore,
  type ShoppingView,
} from "../../util/shoppingView";
import { PlanView } from "./PlanView";
import { ShopView } from "./ShopView";
import type { LaterTrip } from "./Trips";
import { useToday } from "../Homepage/useToday";
import { splitTrips, tripDayName } from "../../util/shoppingTrips";
import type { ShoppingItem } from "../../util/shoppingTypes";
import type { RowHandlers } from "./ShoppingRowView";
import { useShoppingMode, type ShoppingMode } from "./shopState";
import {
  useShoppingList,
  type ShoppingListState,
  type ShoppingPageActions,
} from "./useShoppingList";
import { useShoppingAsk, type ShoppingAskSurface } from "./useShoppingAsk";
import type { ShoppingTidySurface } from "./Tidy";
import { useUsuals, usualHandler, type ShoppingUsualsSurface } from "./Usuals";

export type { ShoppingPageActions, ShoppingListState };
export type {
  ShoppingAskProgressProps,
  ShoppingAskSurface,
} from "./useShoppingAsk";
export type { ShoppingTidySurface, TidyModelControlProps } from "./Tidy";
export type { ShoppingListsSurface, ShoppingListAnswer } from "./ListSwitcher";
export type { ShoppingUsualsSurface } from "./Usuals";

const STORE_KEY = "shopping-store";

function readStoreChoice(): string {
  try {
    return window.localStorage.getItem(STORE_KEY) ?? "all";
  } catch {
    return "all";
  }
}

const storeListeners = new Set<() => void>();

function subscribeStoreChoice(listener: () => void): () => void {
  storeListeners.add(listener);
  return () => storeListeners.delete(listener);
}

function saveStoreChoice(store: string): void {
  try {
    window.localStorage.setItem(STORE_KEY, store);
  } catch {
    /* A per-viewer convenience only. */
  }
  for (const listener of storeListeners) listener();
}

/**
 * The store switch's choice, remembered per viewer: "all" on the server and
 * through hydration, then what this browser chose last.
 */
const noSubscription = () => () => {};

/**
 * False on the server and through hydration, true once React owns the page:
 * `data-ready` on the page root, which a test waits for so a click under
 * `next dev`'s slow hydration is not swallowed.
 */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

function useStoreChoice(): [string, (store: string) => void] {
  const store = useSyncExternalStore(
    subscribeStoreChoice,
    readStoreChoice,
    () => "all",
  );
  return [store, saveStoreChoice];
}

/**
 * The editor's shared shopping list (epic 35, 35d; 42g's two jobs). **Plan**
 * — at home, on a wide screen by default — is the list by store and aisle
 * beside its panels: add, what is on it by plan and recipe, sub-recipes,
 * the switches, what is probably on hand. **Shop** — in the store, on a
 * phone by default — is one store's list with an aisle rail, ticked lines
 * moved to their own list before the aisles, and Done shopping in thumb
 * reach. Both are `buildShoppingView` over the server's items with this
 * page's pending ticks applied (D3, D9), regrouped for the page only
 * (42-D5).
 */
export function ShoppingPage({
  initial,
  actions,
  owner,
  usuals: usualsSurface,
  reachable,
  ask,
  tidy,
  lists,
  listNamed = true,
  plansAhead,
  rewindHref,
}: {
  initial: ShoppingListState;
  actions: ShoppingPageActions;
  /**
   * 64d: whose changes this device keeps for the list (a hash of the
   * signed-in user's id); another account's are dropped, never sent.
   */
  owner?: string;
  /** What is bought most weeks, added with one tap (Plan). */
  usuals?: ShoppingUsualsSurface;
  /** Is the editor there? The editor's shared probe (69c); else a GET. */
  reachable?: () => Promise<boolean>;
  /**
   * 49b: the model, where the editor has one — a note on a proposal or a
   * merged row. Absent: it does not show.
   */
  ask?: ShoppingAskSurface;
  /** 50b: "Tidy with the model" (Plan), where the editor has a model. */
  tidy?: ShoppingTidySurface;
  /** 50d: the saved lists and their actions (the switcher). */
  lists?: ShoppingListsSurface;
  /**
   * 50d: the address named this list (`?list=`). Without it the page opens
   * the list this browser used last (Dd5), when that is another one.
   */
  listNamed?: boolean;
  /** The dated meal plans an empty list may point at. */
  plansAhead?: ShoppingPlanAhead[];
  /** Where a list can be seen as it was (`docs/shopping-rewind.md`). */
  rewindHref?: string;
}) {
  const list = useShoppingList({ initial, actions, owner, reachable });
  const router = useRouter();
  const current = initial.list ?? {
    id: MAIN_SHOPPING_LIST,
    name: MAIN_SHOPPING_LIST_NAME,
    main: true as const,
  };
  /*
   * 50d (Dd5): the list this browser used last. A plain `/shopping` opens
   * it when it is another list still there; any list shown is remembered.
   */
  const knownLists = lists?.lists;
  useEffect(() => {
    if (!listNamed) {
      const stored = readCurrentShoppingList();
      if (
        stored !== current.id &&
        knownLists?.some((each) => each.id === stored)
      ) {
        router.replace(shoppingListHref(stored));
        return;
      }
    }
    if (!current.archived) saveCurrentShoppingList(current.id);
  }, [listNamed, current.id, current.archived, knownLists, router]);
  const switcher = lists ? (
    <ListSwitcher current={current} surface={lists} />
  ) : undefined;
  /* Shop says which list it is once there is more than one (Dd7). */
  const listName =
    lists && (lists.lists.length > 1 || current.id !== MAIN_SHOPPING_LIST)
      ? current.name
      : undefined;
  /* A shared text says "Main list" to nobody else: that one is the list. */
  const exportTitle =
    current.id === MAIN_SHOPPING_LIST ? "Shopping list" : current.name;
  /* Rewind reads the editor's history, so it is there while the editor is. */
  const rewind =
    rewindHref && !list.offline
      ? `${rewindHref}?list=${encodeURIComponent(current.id)}`
      : undefined;
  const next: EmptyListNext = {
    listId: current.id,
    lists: knownLists,
    ahead: plansAhead,
    rewind,
  };
  const asker = useShoppingAsk(list.canMerge ? ask : undefined);
  const [store, setStore] = useStoreChoice();
  const [mode, saveMode] = useShoppingMode();
  const hydrated = useHydrated();
  /*
   * Switching mode swaps the whole layout, the switch with it: focus goes to
   * the new layout's pressed button rather than to the page's start.
   */
  const modeSwitched = useRef(false);
  const setMode = useCallback(
    (next: ShoppingMode) => {
      modeSwitched.current = true;
      saveMode(next);
    },
    [saveMode],
  );
  useEffect(() => {
    if (!modeSwitched.current) return;
    modeSwitched.current = false;
    document
      .querySelector<HTMLElement>(
        '[data-testid="shopping-mode"] [aria-pressed="true"]',
      )
      ?.focus();
  }, [mode]);

  /*
   * 50a: the list composed — merges, the leave-off rules and this list's
   * layers over the base rows — or, with "As written" on (Plan only), the
   * base rows alone. Shop always shows the composed list.
   */
  const [asWrittenChosen, setAsWritten] = useState(false);
  const asWritten = asWrittenChosen && mode === "plan";
  /* 51f: the totals' densities, from the gram bank over the built-in seed. */
  const bank = initial.grams;
  const grams = useMemo(
    () => (bank?.length ? gramsPerCupTable(gramsTableOf(bank)) : undefined),
    [bank],
  );
  const today = useToday(null);
  const build = useCallback(
    (items: ShoppingItem[]) =>
      buildShoppingView(
        items,
        list.settings,
        list.inventory,
        DEFAULT_STAPLES,
        asWritten ? [] : list.merges,
        asWritten ? undefined : { layers: list.layers, rules: list.rules },
        grams,
      ),
    [
      asWritten,
      list.settings,
      list.inventory,
      list.merges,
      list.layers,
      list.rules,
      grams,
    ],
  );
  /*
   * Two trips (`shoppingTrips.ts`): `fullView` is this one, `later` what
   * waits for its day, `whole` both, for what counts a plan's lines.
   */
  const trips = useMemo(
    () =>
      splitTrips(list.items, today, {
        layers: list.layers,
        merges: list.merges,
      }),
    [list.items, today, list.layers, list.merges],
  );
  const fullView = useMemo(() => build(trips.now), [build, trips]);
  const later = useMemo<LaterTrip | undefined>(
    () =>
      trips.day
        ? {
            day: trips.day,
            name: tripDayName(trips.day, today),
            ids: trips.later.map((item) => item.id),
            view: build(trips.later),
          }
        : undefined,
    [build, trips, today],
  );
  const whole = useMemo(
    () => (later ? build(list.items) : fullView),
    [build, later, list.items, fullView],
  );
  /* The bottom bar's Shopping says what this page says, once it is left. */
  const left = asWritten ? undefined : fullView.counts.remaining;
  useEffect(() => {
    if (left === undefined || current.archived) return;
    appState().set(shoppingLeft, "", {
      list: current.id,
      left,
      at: Date.now(),
    });
  }, [left, current.id, current.archived]);
  /* 49a: the open "same thing, different names" proposals (Da8). */
  const proposals = useMemo(
    () =>
      list.canMerge
        ? findShoppingProposals(list.items, list.settings, list.merges, grams)
        : [],
    [list.canMerge, list.items, list.settings, list.merges, grams],
  );
  const storesOn = list.settings.features.stores;
  const known = fullView.stores.some((each) => each.store?.id === store);
  const chosen = storesOn && known ? store : "all";
  const view = useMemo(() => {
    const inStore = (all: ShoppingView) =>
      chosen !== "all" ? viewForStore(all, chosen) : all;
    const now = inStore(fullView);
    if (!later) return now;
    /* Between the trips the list isn't empty: what waits is on it too. */
    const items = now.counts.items + inStore(later.view).counts.items;
    return { ...now, counts: { ...now.counts, items } };
  }, [fullView, later, chosen]);
  /* Rows with a tick not yet saved (38d: the "Done shopping" count). */
  const held = useMemo(
    () => rowsHolding(fullView, list.pending),
    [fullView, list.pending],
  );
  /* 39-D3: lines whose held tick expired; none when they have left the list. */
  const expired = useMemo(
    () => rowsHolding(fullView, new Set(list.expiredTicks)),
    [fullView, list.expiredTicks],
  );
  /* 39c: the sub-recipes on the list, each with what "Remove these" takes. */
  const subRecipes = useMemo(() => subRecipeGroups(list.items), [list.items]);

  /*
   * 49a: Split re-keys the row (one `merge:` row becomes its names' rows),
   * so the button that was pressed is gone. Say what happened, and put focus
   * on the first of the rows it became.
   */
  const [splitNote, setSplitNote] = useState("");
  const [splitFocus, setSplitFocus] = useState<{ n: number; keys: string[] }>({
    n: 0,
    keys: [],
  });
  const split = async (id: string) => {
    const decision = list.merges.find((merge) => merge.id === id);
    const result = await list.splitMerge(id);
    if (!result || !decision) return;
    setSplitNote(
      `Split back into its own lines: ${decision.name ?? decision.keys.join(", ")}.`,
    );
    setSplitFocus((before) => ({ n: before.n + 1, keys: decision.keys }));
  };
  /*
   * 55d: the rows it became exist only once React has committed the new
   * merges, and an update after an `await` renders in a later task than the
   * one that set it. A requestAnimationFrame could run first and find no
   * row to focus, so focus waits for the commit instead of for a frame.
   */
  useEffect(() => {
    if (splitFocus.n === 0) return;
    for (const key of splitFocus.keys) {
      const box = document.querySelector<HTMLInputElement>(
        `[data-testid="shopping-row"][data-key="${CSS.escape(`name:${key}`)}"] input[type="checkbox"]`,
      );
      if (box) {
        box.focus();
        return;
      }
    }
  }, [splitFocus]);

  const usuals = useUsuals(usualsSurface, mode);
  const handlers: RowHandlers = {
    tick: list.tick,
    update: (patch) => void list.update(patch),
    saveSettings: (patch) => void list.saveSettings(patch),
    /* 64d (D1): merges and the model need the editor — not offline. */
    ...(later && !list.offline
      ? { trip: { day: later.day, name: later.name } }
      : {}),
    ...(list.canMerge && !list.offline
      ? { split: (id: string) => void split(id) }
      : {}),
    ...(usuals && !list.offline ? { usual: usualHandler(usuals, list) } : {}),
    /* 49b: a merged row's "Ask the model about this", at home (Plan). */
    ...(asker.available && mode === "plan" && !list.offline
      ? { askAbout: (id: string) => asker.askAbout(id) }
      : {}),
  };

  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col gap-4",
        mode === "plan" ? "max-w-6xl" : "max-w-2xl",
      )}
      data-testid="shopping-page"
      data-mode={mode}
      data-ready={hydrated ? "true" : undefined}
    >
      <p role="status" className="sr-only" data-testid="shopping-split-status">
        {splitNote}
      </p>
      {mode === "plan" ? (
        <PlanView
          list={list}
          fullView={fullView}
          whole={whole}
          today={today}
          build={build}
          {...(later ? { later } : {})}
          view={view}
          exportTitle={exportTitle}
          next={next}
          held={held}
          expired={expired}
          subRecipes={subRecipes}
          proposals={proposals}
          asker={asker}
          {...(tidy ? { tidy } : {})}
          handlers={handlers}
          asWritten={asWritten}
          setAsWritten={setAsWritten}
          store={chosen}
          setStore={setStore}
          storesOn={storesOn}
          mode={mode}
          setMode={setMode}
          {...(switcher ? { switcher } : {})}
          {...(usuals ? { usuals } : {})}
        />
      ) : (
        <ShopView
          list={list}
          fullView={fullView}
          {...(later ? { later } : {})}
          view={view}
          held={held}
          expired={expired}
          proposals={proposals.length}
          handlers={handlers}
          store={chosen}
          setStore={setStore}
          storesOn={storesOn}
          mode={mode}
          setMode={setMode}
          exportTitle={exportTitle}
          next={next}
          {...(listName ? { listName } : {})}
        />
      )}
    </div>
  );
}

export default ShoppingPage;
