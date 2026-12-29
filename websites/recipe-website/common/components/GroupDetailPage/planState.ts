"use client";

import {
  useCallback,
  useMemo,
  useOptimistic,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { usePageAddress, type PageAddress } from "../../context/PageAddress";
import { dayKey, localDay } from "../../util/holidays";
import type { LoggedTick } from "../../util/planCooked";
import { isLeftoverRow } from "../../util/planDayItems";
import {
  madeStorageKey,
  parseTicks,
  tickKeys,
  type PlanRowView,
} from "../../util/planPage";
import { mixedStorageKey } from "../../util/planSheet";
import type { PlanCooked } from "./types";

/*
 * The plan page's per-browser state (43p1, D5), each a per-viewer
 * convenience kept in localStorage (and in memory where storage throws):
 * which mode the page is in — Plan at home, the run sheet (43p2), Cook
 * through it — which of a plan's rows this browser has marked made, and
 * (43p2) which doughs it has marked mixed the day before. Read through
 * `useSyncExternalStore`, so the server and the first client render agree
 * (no ticks, Plan) and a change in another tab shows here.
 */

const listeners = new Set<() => void>();

const MODE_KEY = "plan-mode";
/** Wide enough for the list beside its rail: `lg`, as /shopping's. */
const WIDE = "(min-width: 1024px)";

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === MODE_KEY ||
      event.key.startsWith("plan-made:") ||
      event.key.startsWith("plan-mixed:")
    ) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("popstate", listener);
  };
}

function notify(): void {
  for (const listener of listeners) listener();
}

const memory = new Map<string, string | null>();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string | null): void {
  memory.set(key, value);
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* In memory only. */
  }
  notify();
}

// --- the mode ---------------------------------------------------------------

export type PlanMode = "plan" | "sheet" | "cook";

export function isPlanMode(value: unknown): value is PlanMode {
  return value === "plan" || value === "sheet" || value === "cook";
}

/** `?mode=` in the address: the /groups list's Plan and Cook buttons. */
function urlMode(address: PageAddress): PlanMode | undefined {
  try {
    const value = address.read().searchParams.get("mode");
    return isPlanMode(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The viewport's default, decided once — the first time a plan page reads
 * its mode in this page load — so a window dragged across 1024 px, or a
 * tablet turned, does not flip the page under the reader (43p1 review).
 */
let viewportDefault: PlanMode | undefined;

/**
 * The address's `?mode=` first (a link chose it), then what this browser
 * chose last, then the viewport's job — planning on a wide screen, cooking
 * on a phone.
 */
function readMode(address: PageAddress): PlanMode {
  const fromUrl = urlMode(address);
  if (fromUrl) return fromUrl;
  const stored = read(MODE_KEY);
  if (isPlanMode(stored)) return stored;
  if (viewportDefault === undefined) {
    try {
      viewportDefault = window.matchMedia(WIDE).matches ? "plan" : "cook";
    } catch {
      viewportDefault = "plan";
    }
  }
  return viewportDefault;
}

/**
 * The page's mode. The server renders Plan (Dp1-2): the list in order is the
 * document — the export's static HTML and a reader without scripts get the
 * whole plan — and a phone switches to Cook as it hydrates. `serverMode`:
 * the address's `?mode=` as a dynamic page's server read it, so a
 * `?mode=cook` link renders Cook first instead of flashing Plan.
 *
 * `sheet`: the plan has a run sheet (43p2, `hasRunSheet`). Without one a
 * stored or linked "sheet" reads as Plan — the choice is kept for the next
 * plan that has one.
 */
export function usePlanMode(
  serverMode?: PlanMode,
  sheet = false,
): [PlanMode, (mode: PlanMode) => void] {
  const address = usePageAddress();
  const fit = useCallback(
    (mode: PlanMode): PlanMode => (mode === "sheet" && !sheet ? "plan" : mode),
    [sheet],
  );
  const mode = useSyncExternalStore(
    subscribe,
    () => fit(readMode(address)),
    () => fit(serverMode ?? "plan"),
  );
  const setMode = useCallback(
    (next: PlanMode) => {
      /* A link's `?mode=` would outrank the choice: say the new one there. */
      if (urlMode(address)) {
        try {
          const url = address.read();
          url.searchParams.set("mode", next);
          address.replace(url);
        } catch {
          /* The stored choice still lands below. */
        }
      }
      write(MODE_KEY, next);
    },
    [address],
  );
  return [mode, setMode];
}

// --- the made ticks ------------------------------------------------------------

const NO_TICKS: string[] = [];

/**
 * A set of row ticks stored under `key`, and the setters. Empty on the
 * server and in the first client render; the stored ticks arrive right
 * after hydration, so the HTML never disagrees with React.
 */
function useTicks(key: string): {
  made: ReadonlySet<string>;
  toggle: (key: string) => void;
  clear: () => void;
  /** All of them at once: a plan's rows changed places. */
  set: (ticks: readonly string[]) => void;
} {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
  const made = useMemo(
    () => new Set(raw === null ? NO_TICKS : parseTicks(raw)),
    [raw],
  );
  const toggle = useCallback(
    (tick: string) => {
      const current = new Set(parseTicks(read(key)));
      if (current.has(tick)) current.delete(tick);
      else current.add(tick);
      write(key, current.size > 0 ? JSON.stringify([...current]) : null);
    },
    [key],
  );
  const clear = useCallback(() => write(key, null), [key]);
  const set = useCallback(
    (ticks: readonly string[]) =>
      write(key, ticks.length > 0 ? JSON.stringify(ticks) : null),
    [key],
  );
  return { made, toggle, clear, set };
}

/** The rows this browser has marked made on plan `slug` (D5). */
export function useMadeTicks(slug: string) {
  return useTicks(madeStorageKey(slug));
}

/**
 * The doughs this browser has marked mixed on plan `slug` (43p2's day
 * before) — separate from "made": a dough mixed on Tuesday is not a
 * cookie baked on Wednesday. `made` in the answer is the mixed set.
 */
export function useMixedTicks(slug: string) {
  return useTicks(mixedStorageKey(slug));
}

const NOTHING_LOGGED: LoggedTick[] = [];

const UNREACHABLE = "Couldn't reach the editor.";

/** What a tick that was not simply saved says. */
export interface TickNotice {
  text: string;
  /** Something did not work. */
  failed: boolean;
}

/**
 * The plan's made ticks (72a). For the signed-in cook a recipe row's tick is
 * an entry in the cooked log, so it shows on every device and the planner
 * reads it; a tick the log could not take stays in this browser and says so.
 * A sub-plan's row, leftovers (eaten, not cooked), a guest's and the
 * export's stay in the browser, as they were.
 *
 * A log entry is this row's only while the row still holds the recipe that
 * was cooked: a cook row keeps its key when its dish is swapped.
 */
export function usePlanTicks(
  slug: string,
  rows: readonly PlanRowView[],
  cooked?: PlanCooked,
): {
  made: ReadonlySet<string>;
  toggle: (key: string) => void;
  clear: () => void;
  notice?: TickNotice;
} {
  const local = useMadeTicks(slug);
  const recipes = useMemo(() => {
    const items = rows.map((row) => row.item);
    const keys = tickKeys(items);
    return new Map(
      rows.flatMap((row, index) =>
        row.recipe && !isLeftoverRow(row.item, items)
          ? [[keys[index], row.recipe.slug] as const]
          : [],
      ),
    );
  }, [rows]);
  const stored = cooked?.ticks[slug] ?? NOTHING_LOGGED;
  const logged = useMemo(
    () =>
      new Set(
        stored
          .filter(({ row, recipe }) => recipes.get(row) === recipe)
          .map(({ row }) => row),
      ),
    [stored, recipes],
  );
  const [shown, show] = useOptimistic(
    logged as ReadonlySet<string>,
    (now, { row, on }: { row?: string; on: boolean }) => {
      if (row === undefined) return new Set<string>();
      const next = new Set(now);
      if (on) next.add(row);
      else next.delete(row);
      return next;
    },
  );
  const [, startTransition] = useTransition();
  const [notice, setNotice] = useState<TickNotice>();
  const made = useMemo(
    () => new Set([...shown, ...local.made]),
    [shown, local.made],
  );

  const write = (
    change: { row?: string; on: boolean },
    run: () => ReturnType<PlanCooked["tick"]>,
    settled: (error?: string) => TickNotice | undefined,
  ) => {
    setNotice(undefined);
    startTransition(async () => {
      show(change);
      const answer = await run().catch(() => ({ error: UNREACHABLE }));
      setNotice(settled("error" in answer ? answer.error : undefined));
    });
  };

  const toggle = (key: string) => {
    const recipe = recipes.get(key);
    if (!cooked || recipe === undefined) {
      local.toggle(key);
      return;
    }
    if (shown.has(key)) {
      if (local.made.has(key)) local.toggle(key);
      write(
        { row: key, on: false },
        () => cooked.untick({ recipe, row: key }),
        (error) =>
          error
            ? { text: `${error} It is still ticked.`, failed: true }
            : undefined,
      );
      return;
    }
    if (local.made.has(key)) {
      setNotice(undefined);
      local.toggle(key);
      return;
    }
    write(
      { row: key, on: true },
      () => cooked.tick({ recipe, row: key }, dayKey(localDay(new Date()))),
      (error) => {
        if (!error) return undefined;
        local.toggle(key);
        return {
          text: `${error} The tick is on this device only, not in your Made it log.`,
          failed: true,
        };
      },
    );
  };

  const clear = () => {
    local.clear();
    setNotice(undefined);
    if (!cooked || shown.size === 0) return;
    write(
      { on: false },
      () => cooked.untick(),
      (error) =>
        error
          ? { text: `${error} The ticks are as they were.`, failed: true }
          : {
              text: "Starting over. What you made is still in your Made it log.",
              failed: false,
            },
    );
  };

  return { made, toggle, clear, ...(notice ? { notice } : {}) };
}

/**
 * Another plan's made count, read-only (a sub-plan row's "2 of 6 made"):
 * this browser's ticks and, signed in, the log's (72a).
 */
export function useMadeCount(
  slug: string,
  logged: readonly LoggedTick[] = NOTHING_LOGGED,
): number {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(madeStorageKey(slug)),
    () => null,
  );
  return new Set([
    ...(raw === null ? NO_TICKS : parseTicks(raw)),
    ...logged.map(({ row }) => row),
  ]).size;
}
