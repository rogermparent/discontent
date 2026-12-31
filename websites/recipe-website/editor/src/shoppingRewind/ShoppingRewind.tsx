"use client";

import {
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Undo2 } from "lucide-react";
import type { Timeline, TimelineSave } from "@discontent/cms/git/timelineView";
import { personColours } from "@discontent/component-library/components/Rewind/people";
import { RewindBar } from "@discontent/component-library/components/Rewind/RewindBar";
import { useRewind } from "@discontent/component-library/components/Rewind/useRewind";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import {
  gramsPerCupTable,
  gramsTableOf,
} from "recipe-website-common/util/gramsBank";
import { DEFAULT_STAPLES } from "recipe-website-common/util/makeable";
import {
  isActionError,
  type ShoppingActionResult,
} from "recipe-website-common/util/shoppingActionResult";
import type {
  ShoppingLayer,
  ShoppingRule,
} from "recipe-website-common/util/shoppingLayers";
import { shoppingListHref } from "recipe-website-common/util/shoppingLists";
import type { ShoppingMerge } from "recipe-website-common/util/shoppingMerges";
import {
  rewindRow,
  rewindSettings,
  shoppingHistory,
  type RewindRow,
} from "recipe-website-common/util/shoppingRewind";
import type {
  ShoppingItem,
  ShoppingSettings,
} from "recipe-website-common/util/shoppingTypes";
import { buildShoppingView } from "recipe-website-common/util/shoppingView";

const UNREACHABLE =
  "Couldn't reach the editor, so nothing was put back. Try again.";
const WEEK = 6 * 86_400_000;

const never = () => () => {};

/** A save's time by the reader's own clock, once the browser has the page. */
function useWhen(newest: number): (at: number) => string {
  const ready = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return (at) => {
    if (!ready) return "";
    const date = new Date(at);
    const time = date.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    const day =
      newest - at < WEEK
        ? date.toLocaleDateString([], { weekday: "short" })
        : date.toLocaleDateString([], { month: "short", day: "numeric" });
    return `${day}, ${time}`;
  };
}

function Row({
  row: { row, now },
  children,
}: {
  row: RewindRow;
  children?: ReactNode;
}) {
  return (
    <li
      className="flex min-h-12 items-center gap-3 py-1.5"
      data-testid="rewind-row"
      data-now={now}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-5 shrink-0 items-center justify-center rounded border",
          row.checked
            ? "border-transparent bg-muted text-muted-foreground"
            : "border-input",
        )}
      >
        {row.checked && <Check className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block font-medium break-words",
            row.checked && "text-muted-foreground line-through",
          )}
        >
          {row.label}
          {row.checked && <span className="sr-only">, ticked</span>}
        </span>
        {now && (
          <span className="block text-sm text-muted-foreground">
            {now === "gone" ? "Not on the list now" : "Ticked now"}
          </span>
        )}
      </span>
      {children}
    </li>
  );
}

/**
 * Rewind for one shopping list (`docs/shopping-rewind.md`): the todo app's
 * strip under the list as it was, with Put back on what isn't there to buy
 * any more. It only looks: the list itself, its ticks and what waits offline
 * are `/shopping`'s.
 */
export function ShoppingRewind({
  list,
  main,
  timeline,
  current,
  putBack,
}: {
  list: { id: string; name: string; archived: boolean };
  main: boolean;
  timeline: Timeline;
  current: {
    items: ShoppingItem[];
    settings: ShoppingSettings;
    merges: ShoppingMerge[];
    layers: ShoppingLayer[];
    rules: ShoppingRule[];
    grams?: Parameters<typeof gramsTableOf>[0];
  };
  putBack(input: {
    save: string;
    ids: string[];
  }): Promise<ShoppingActionResult<{ back: ShoppingItem[] }>>;
}) {
  const router = useRouter();
  const history = useMemo(() => shoppingHistory(timeline), [timeline]);
  const rewind = useRewind(history.lines);
  const colour = useMemo(() => personColours(timeline.saves), [timeline]);
  const several = new Set(timeline.saves.map(({ by }) => by)).size > 1;
  const when = useWhen(timeline.saves.at(-1)?.at ?? 0);
  const [pending, start] = useTransition();
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState("");

  const { isNow, save } = rewind;
  const { settings, merges, rules, grams } = current;
  const view = useMemo(
    () =>
      buildShoppingView(
        isNow || !save ? current.items : history.itemsAt(save),
        rewindSettings(settings),
        [],
        DEFAULT_STAPLES,
        merges,
        {
          layers: isNow || !save ? current.layers : history.layersAt(save),
          rules,
        },
        grams?.length ? gramsPerCupTable(gramsTableOf(grams)) : undefined,
      ),
    [isNow, save, current, history, settings, merges, rules, grams],
  );
  const held = useMemo(
    () => new Map(current.items.map((item) => [item.id, item])),
    [current.items],
  );
  const sections = view.stores.flatMap((each) => each.sections);
  const toBuy = sections.flatMap((section) =>
    section.rows.map((row) => rewindRow(row, held)),
  );
  const missing = isNow ? [] : toBuy.filter(({ ids }) => ids.length > 0);
  const point = history.lines.points[rewind.place];
  const say = (one: TimelineSave) =>
    several && one.parents.length < 2
      ? `${one.by}: ${history.words(one)}`
      : history.words(one);

  const press = (rows: readonly RewindRow[]) => {
    if (!save) return;
    setSaid("");
    setProblem("");
    start(async () => {
      let answer: Awaited<ReturnType<typeof putBack>>;
      try {
        answer = await putBack({ save, ids: rows.flatMap(({ ids }) => ids) });
      } catch {
        setProblem(UNREACHABLE);
        return;
      }
      if (isActionError(answer)) {
        setProblem(answer.error);
        return;
      }
      setSaid(
        rows.length === 1
          ? `${rows[0].row.label} is on the list again.`
          : `${rows.length} lines are on the list again.`,
      );
      rewind.toNow();
      router.refresh();
    });
  };
  const backButton = (row: RewindRow) =>
    !isNow && !list.archived && row.ids.length > 0 ? (
      <Button
        type="button"
        variant="outline"
        className="h-11 shrink-0"
        aria-label={`Put back ${row.row.label}`}
        disabled={pending}
        onClick={() => press([row])}
      >
        <Undo2 aria-hidden className="size-4" />
        Put back
      </Button>
    ) : null;
  const rows = view.stores.length > 0 ? view.counts.remaining : 0;

  return (
    <div
      className="mx-auto flex min-h-[70vh] w-full max-w-2xl flex-col gap-4"
      data-testid="shopping-rewind"
    >
      <header className="flex items-center gap-1">
        <Button asChild variant="ghost" size="icon" className="-ml-2 size-11">
          <Link
            href={main ? "/shopping" : shoppingListHref(list.id)}
            aria-label="Back to the shopping list"
          >
            <ArrowLeft aria-hidden className="size-5" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold break-words">Rewind</h1>
          <p className="text-sm text-muted-foreground">
            {main ? "Shopping list" : list.name}
          </p>
        </div>
      </header>

      {problem && (
        <p role="alert" className="font-semibold text-destructive">
          {problem}
        </p>
      )}
      <p role="status" className="font-semibold empty:hidden">
        {said}
      </p>

      <div className="flex-1" data-testid="rewind-list">
        {history.lines.points.length < 2 ? (
          <p className="py-6 text-muted-foreground">
            Nothing to go back to yet. Each change to this list will show here.
          </p>
        ) : (
          rows + view.checked.length === 0 && (
            <p className="py-6 text-muted-foreground">
              {isNow
                ? "The list is empty now. Drag along the strip to see what was on it."
                : "Nothing was on it then."}
            </p>
          )
        )}
        {sections
          .filter((section) => section.rows.length > 0)
          .map((section, index) => (
            <section
              key={section.aisle ?? index}
              aria-label={section.label ?? "To buy"}
            >
              {section.label && (
                <h2 className="mt-4 text-sm font-semibold text-muted-foreground">
                  {section.label}
                </h2>
              )}
              <ul className="divide-y divide-border">
                {section.rows.map((row) => {
                  const shown = rewindRow(row, held);
                  return (
                    <Row key={row.key} row={isNow ? { row, ids: [] } : shown}>
                      {backButton(shown)}
                    </Row>
                  );
                })}
              </ul>
            </section>
          ))}
        {view.checked.length > 0 && (
          <section aria-label="Ticked">
            <h2 className="mt-4 text-sm font-semibold text-muted-foreground">
              Ticked
            </h2>
            <ul className="divide-y divide-border">
              {view.checked.map((row) => {
                const shown = rewindRow(row, held);
                return (
                  <Row
                    key={row.key}
                    row={
                      isNow || shown.now === "ticked"
                        ? { row, ids: shown.ids }
                        : shown
                    }
                  >
                    {backButton(shown)}
                  </Row>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      {point && (
        <div className="sticky-chrome bottom-[calc(3.5rem+var(--timer-tray,0px)+env(safe-area-inset-bottom))] z-30 -mx-4 space-y-3 border-t border-border bg-card px-4 pt-2.5 pb-3 sm:bottom-[var(--timer-tray,0px)]">
          <div
            className="flex min-h-12 items-center gap-2 text-sm"
            data-testid="rewind-moment"
          >
            <span
              aria-hidden
              className={cn(
                "size-3 shrink-0 rounded-full",
                point.save.parents.length > 1
                  ? "bg-foreground"
                  : colour(point.save.by).fill,
              )}
            />
            <span className="line-clamp-2 min-w-0 flex-1 break-words">
              {isNow ? "Now" : say(point.save)}
            </span>
            <span className="shrink-0 text-right text-muted-foreground">
              <span className="block">{when(point.save.at)}</span>
              {rows} to buy
            </span>
          </div>
          {rewind.sides.length > 0 && (
            <div
              role="group"
              aria-label="Two editors, apart"
              className="grid grid-cols-2 gap-2"
            >
              {rewind.sides.map(({ lane, names }, index) => (
                <Button
                  key={lane}
                  type="button"
                  variant={lane === rewind.lane ? "default" : "outline"}
                  aria-pressed={lane === rewind.lane}
                  className="h-11 min-w-0"
                  onClick={() => rewind.pickSide(lane)}
                >
                  <span className="truncate">
                    {index === 0 ? "One" : "The other"}: {names.join(" and ")}
                  </span>
                </Button>
              ))}
            </div>
          )}
          {!isNow && (
            <div className="flex flex-wrap gap-2">
              {missing.length > 1 && !list.archived && (
                <Button
                  type="button"
                  className="h-11 flex-1"
                  disabled={pending}
                  onClick={() => press(missing)}
                >
                  Put back all {missing.length}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className="h-11 flex-1"
                onClick={rewind.toNow}
              >
                Back to now
              </Button>
            </div>
          )}
          <RewindBar
            lines={history.lines}
            rewind={rewind}
            colour={colour}
            describe={(one) => `${when(one.at)}, ${say(one)}`}
          />
          {timeline.more && rewind.place === 0 && (
            <p className="text-sm text-muted-foreground">
              Older changes are not shown here.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
