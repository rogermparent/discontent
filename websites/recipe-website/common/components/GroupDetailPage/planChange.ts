"use client";

import {
  useMemo,
  useRef,
  useState,
  useTransition,
  type RefObject,
} from "react";
import { useRouter } from "next/navigation";
import {
  dishWords,
  moveWords,
  refusedWords,
  swapDays,
  type PlanSaid,
  type SwapDay,
} from "../../util/planChangeWords";
import { planStart, rowDays, type PlanWhen } from "../../util/planCalendar";
import {
  carryTicks,
  eatersOf,
  planSlots,
  pushMeal,
  replaceDish,
  skipDish,
  swapMeals,
  tickRenames,
  type PlanChange,
} from "../../util/planMove";
import {
  planItemsKey,
  tickKeys,
  type PlanPageData,
  type PlanRowView,
} from "../../util/planPage";
import { usePageTime, useToday } from "../Homepage/useToday";
import { useMadeTicks, usePlanTicks } from "./planState";
import type { GroupItem } from "../../controller/types";
import type { InsteadOffer } from "../../util/planInstead";
import type { PlanCooked, PlanEditor } from "./types";

const UNREACHABLE =
  "Couldn't reach the editor — check the connection and try again.";

/** A change worked out before it is made: what it would say, and making it. */
export interface PlannedChange {
  words: string;
  /** Absent when it can't be made; `words` says why. */
  make?: () => void;
}

/** What can be done with one dish. */
export interface DishChanges {
  name: string;
  /** "Tuesday"; absent where the plan says no day for it. */
  day?: string;
  /** "Tomorrow instead" today, else "Move to Friday"; absent with no day. */
  next?: PlannedChange & { label: string };
  swaps: Array<PlannedChange & { day: SwapDay; dishes: string }>;
  skip: PlannedChange;
  /** Its leftovers are eaten later: cook it for the first of them instead. */
  cookLater?: PlannedChange & { label: string };
  /** Three to cook instead; `leaveOut`: offered already. */
  read?: (leaveOut: string[]) => Promise<InsteadOffer[] | { error: string }>;
  replace: (pick: InsteadOffer) => void;
}

/** What the last change did, or why it wasn't made. */
export interface ChangeSaid {
  text: string;
  failed?: true;
  undo?: () => void;
  /** Dishes went or came: the shopping list still has the old ones. */
  shop?: true;
}

export interface PlanChanges {
  /** Nothing for a sub-plan's row, or a dish that is made. */
  offers: (row: PlanRowView) => boolean;
  changes: (row: PlanRowView) => DishChanges | undefined;
  /** The dish whose choices are open. */
  open?: PlanRowView;
  /** `from`: the button that opened it, where focus goes back to. */
  setOpen: (row: PlanRowView | undefined, from?: HTMLElement | null) => void;
  /** Focus, once the choices close: what was done, else the button. */
  focusBack: () => void;
  /** The answer on the page. */
  answerRef: RefObject<HTMLDivElement | null>;
  said?: ChangeSaid;
  busy: boolean;
}

/**
 * The plan's changes for the signed-in cook (docs/plan-changes.md). Each is one
 * write, checked against the rows it was worked out over, with an Undo that is
 * another. Only a meal plan's: a collection has no days to move between.
 */
export function usePlanChanges(
  data: PlanPageData,
  editor: PlanEditor | undefined,
  cooked: PlanCooked | undefined,
  serverDay?: string,
): PlanChanges | undefined {
  const router = useRouter();
  const today = useToday(serverDay ?? null);
  const now = usePageTime();
  const { made } = usePlanTicks(data.slug, data.rows, cooked);
  const local = useMadeTicks(data.slug);
  const [open, setOpen] = useState<PlanRowView>();
  const opener = useRef<HTMLElement | null>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState<ChangeSaid>();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = saving || refreshing;

  const plan = useMemo(() => {
    const items = data.rows.map(({ item }) => item);
    const when: PlanWhen = {
      date: data.date,
      ...(data.holiday?.rule ? { rule: data.holiday.rule } : {}),
    };
    const start = planStart(when, items, now);
    return {
      items,
      start,
      names: data.rows.map(
        ({ recipe, group, missing }) =>
          recipe?.name ?? group?.name ?? missing ?? "",
      ),
      slots: planSlots(items, start),
      days: rowDays(when, items, now),
      keys: tickKeys(items),
    };
  }, [data, now]);

  const changeItems = editor?.changeItems;
  if (!changeItems || data.kind !== "meal-plan") return undefined;
  const { items, start } = plan;
  const words: PlanSaid = plan;

  /** One write; `after` is what to say, and to do here, once it is made. */
  const write = async (
    next: GroupItem[],
    base: string,
    ticks: [string, string][],
    after: () => ChangeSaid,
  ) => {
    setSaving(true);
    setSaid(undefined);
    try {
      const result = await changeItems(next, base, ticks);
      if ("error" in result) {
        setSaid({ text: result.error, failed: true });
        return;
      }
      const done = after();
      setSaid(
        result.note ? { ...done, text: `${done.text} ${result.note}` } : done,
      );
      startRefresh(() => router.refresh());
    } catch {
      setSaid({ text: UNREACHABLE, failed: true });
    } finally {
      setSaving(false);
    }
  };

  const make = (change: PlanChange, text: string, shop?: true) => () => {
    const before = [...local.made];
    const ticks = [...tickRenames(items, change)].flatMap(
      ([was, is]): [string, string][] =>
        is === undefined || is === was ? [] : [[was, is]],
    );
    void write(change.items, planItemsKey(items), ticks, () => {
      local.set(carryTicks(before, items, change));
      return {
        text,
        ...(shop && editor.shopping ? { shop } : {}),
        undo: () =>
          void write(
            items,
            planItemsKey(change.items),
            ticks.map(([was, is]) => [is, was]),
            () => {
              local.set(before);
              return { text: "The plan is as it was." };
            },
          ),
      };
    });
  };

  const offers = (row: PlanRowView) => {
    const at = data.rows.indexOf(row);
    return Boolean(row.recipe) && at >= 0 && !made.has(plan.keys[at]);
  };

  const nextOf = (at: number): DishChanges["next"] => {
    const slot = plan.slots[at];
    if (!slot) return undefined;
    const change = pushMeal(items, at, start);
    /* The day it lands on, named as the plan names it. */
    const to = change.ok
      ? planSlots(change.items, start)[change.order.indexOf(at)]?.name
      : undefined;
    const label =
      today !== null && plan.days[at] === today
        ? "Tomorrow instead"
        : to
          ? `Move to ${to}`
          : "The day after instead";
    if (!change.ok) return { label, words: refusedWords(words, change) };
    const text = moveWords(words, change);
    return { label, words: text, make: make(change, text) };
  };

  const changes = (row: PlanRowView): DishChanges | undefined => {
    const at = data.rows.indexOf(row);
    if (at < 0 || !row.recipe) return undefined;
    const skipped = skipDish(items, at, { start });
    const skipWords = dishWords(words, at, skipped);
    const later =
      eatersOf(items, at).leftovers.length > 0
        ? skipDish(items, at, { start, leftovers: "cook" })
        : undefined;
    const laterWords = later && dishWords(words, at, later);
    return {
      name: plan.names[at],
      ...(plan.slots[at] ? { day: plan.slots[at].name } : {}),
      ...(plan.slots[at] ? { next: nextOf(at) } : {}),
      swaps: swapDays(words, at).flatMap((day) => {
        const change = swapMeals(items, at, day.day, start);
        /* A night that can't be had is no choice. */
        if (!change.ok) return [];
        const text = moveWords(words, change);
        return [
          {
            day,
            dishes: [...new Set(day.rows.map((each) => plan.names[each]))].join(
              ", ",
            ),
            words: text,
            make: make(change, text),
          },
        ];
      }),
      skip: { words: skipWords, make: make(skipped, skipWords, true) },
      ...(later && laterWords
        ? {
            cookLater: {
              label: `Skip it, and cook it on ${plan.slots[later.replaced[0]]?.name ?? "its next day"}`,
              words: laterWords,
              make: make(later, laterWords),
            },
          }
        : {}),
      ...(editor.readInstead
        ? {
            read: async (leaveOut: string[]) => {
              try {
                const found = await editor.readInstead!(
                  at,
                  planItemsKey(items),
                  leaveOut,
                );
                return "error" in found ? found : found.picks;
              } catch {
                return { error: UNREACHABLE };
              }
            },
          }
        : {}),
      replace: (pick) => {
        const change = replaceDish(items, at, pick.slug, {
          ...(pick.was ? { was: pick.was } : {}),
          ...(pick.yields ? { now: pick.yields } : {}),
        });
        make(change, dishWords(words, at, change, pick.name), true)();
      },
    };
  };

  return {
    offers,
    changes,
    open,
    setOpen: (row, from) => {
      if (row) {
        setSaid(undefined);
        opener.current = from ?? null;
      }
      setOpen(row);
    },
    focusBack: () => (answerRef.current ?? opener.current)?.focus(),
    answerRef,
    ...(said ? { said } : {}),
    busy,
  };
}
