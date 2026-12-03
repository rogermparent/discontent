"use client";

/**
 * The recipe page's Nutrition panel (58b): the full label (D2) for one
 * serving — or the whole recipe, scaled with the scaler — under the
 * ingredients in their rail, with what it counted and what it couldn't
 * (D3) and how each line was worked out.
 *
 * - **Worked out on the server** (`nutritionPanelOf` in `RecipeView`): this
 *   module gets numbers and words only, so the USDA seed and the grams bank
 *   never ship to the browser.
 * - **Opt-in, like Show grams** (51f Df6): a heading and a closed
 *   disclosure button that says the calories; the reader opens it. Open or
 *   closed, and per serving or the whole recipe, are the reader's choices,
 *   kept in this browser and read only after hydration (the server's HTML
 *   and hydration both use the defaults, so they agree: U1).
 * - **Per serving doesn't scale**: a serving is a serving at any batch
 *   size. The whole recipe's values follow the scaler.
 * - **≈** marks a per-serving value when the servings are worked out from
 *   the calories (D4), and any value with the model's numbers in it.
 */
import { useId, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import { useMultiplier } from "../Multiplier/Provider";
import {
  countOf,
  roundByUnit,
  type NutritionPanelData,
  type NutritionPanelLine,
  type NutritionPanelRow,
} from "../../../util/nutritionLabel";

export type NutritionView = "serving" | "whole";

const VIEW_KEY = "recipe-nutrition-view";
const OPEN_KEY = "recipe-nutrition-open";

function readStored(key: string): string | undefined {
  try {
    return window.localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* Blocked storage: the choice lasts this page only. */
  }
}

const OPEN_STATES = ["open", "closed"] as const;

/** This page's choices, over what storage holds (blocked storage still works for the page). */
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/**
 * A choice kept in this browser (Show grams' pattern): the server's HTML
 * and hydration use the default (`getServerSnapshot`), and storage is read
 * only after, so the two never disagree (U1).
 */
function useStoredChoice<T extends string>(
  key: string,
  values: readonly T[],
  fallback: T,
): [T, (value: T) => void] {
  const stored = useSyncExternalStore(
    subscribe,
    () => memory.get(key) ?? readStored(key),
    () => undefined,
  );
  const value =
    stored !== undefined && (values as readonly string[]).includes(stored)
      ? (stored as T)
      : fallback;
  return [
    value,
    (next: T) => {
      memory.set(key, next);
      writeStored(key, next);
      listeners.forEach((listener) => listener());
    },
  ];
}

const VIEWS = ["serving", "whole"] as const;

/** The view toggle and the label's own state, for the page and the edit page. */
export function useNutritionView(): [
  NutritionView,
  (view: NutritionView) => void,
] {
  return useStoredChoice<NutritionView>(VIEW_KEY, VIEWS, "serving");
}

const unitText = (row: NutritionPanelRow) =>
  row.unit === "kcal" ? "" : ` ${row.unit}`;

function ViewToggle({
  view,
  setView,
  noun,
}: {
  view: NutritionView;
  setView: (view: NutritionView) => void;
  noun: "serving" | "drink";
}) {
  const option = (value: NutritionView, label: string) => (
    <button
      type="button"
      aria-pressed={view === value}
      onClick={() => setView(value)}
      className={cn(
        "rounded-sm px-2.5 py-1 text-sm transition-colors",
        view === value
          ? "bg-card text-foreground shadow-xs"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
  return (
    <div
      role="group"
      aria-label="Nutrition for"
      className="inline-flex rounded-md bg-muted p-0.5"
      data-testid="nutrition-view"
    >
      {option("serving", noun === "drink" ? "Per drink" : "Per serving")}
      {option("whole", "Whole recipe")}
    </div>
  );
}

const HOW_TEXT: Record<NonNullable<NutritionPanelLine["how"]>, string> = {
  stored: "the line's grams",
  volume: "by volume",
  weight: "by weight",
  each: "by the piece",
};

function LineStory({ line }: { line: NutritionPanelLine }) {
  const notes: ReactNode[] = [];
  if (line.grams !== undefined) {
    notes.push(
      <span key="grams" className="font-mono tabular-nums">
        {line.grams} g
      </span>,
    );
  }
  if (line.how) {
    notes.push(
      <span key="how">
        {HOW_TEXT[line.how]}
        {line.why ? `: ${line.why}` : ""}
      </span>,
    );
  }
  if (line.key) {
    notes.push(
      <span key="key">
        as <q>{line.key}</q>
        {line.loose ? " (a loose match)" : ""}
      </span>,
    );
  }
  if (line.house) {
    notes.push(<span key="house">a house estimate of one piece</span>);
  }
  if (line.source) notes.push(<span key="source">{line.source}</span>);
  if (line.added) notes.push(<span key="added">sugars counted as added</span>);
  return (
    <li
      className="border-b border-border py-1.5 last:border-b-0"
      data-testid="nutrition-line"
      data-status={line.status}
    >
      <span className="block">
        {line.estimate ? (
          <span className="mr-1 rounded-sm bg-muted px-1 font-mono text-xs">
            ≈ Model
          </span>
        ) : null}
        {line.text}
      </span>
      <span className="block text-xs text-muted-foreground">
        {notes.map((note, index) => (
          <span key={index}>
            {index > 0 ? " · " : ""}
            {note}
          </span>
        ))}
        {notes.length ? " · " : ""}
        <span
          className={cn(line.status !== "counted" && "text-foreground")}
          data-testid="nutrition-line-status"
        >
          {line.statusText}
        </span>
      </span>
    </li>
  );
}

/**
 * The label itself — the view toggle, the servings line, the 13 rows, the
 * coverage and "How this was worked out" — at `multiplier` × for the whole
 * recipe. The recipe page wraps it in its disclosure; the edit page shows
 * it in Add nutrition.
 */
export function NutritionFacts({
  data,
  multiplier = 1,
  view,
  setView,
}: {
  data: NutritionPanelData;
  multiplier?: number;
  view: NutritionView;
  setView: (view: NutritionView) => void;
}) {
  const id = useId();
  const whole = view === "whole";
  const approx = whole
    ? data.modelEstimate
    : data.servings.estimate || data.modelEstimate;
  const scaled = multiplier !== 1 && Number.isFinite(multiplier);
  const value = (row: NutritionPanelRow) =>
    whole ? roundByUnit(row.unit, row.total * multiplier) : row.perServing;
  const caption = whole
    ? scaled
      ? `The whole recipe, scaled ×${Math.round(multiplier * 100) / 100}`
      : "The whole recipe"
    : `Per ${data.noun}`;
  const servingsLine = data.servings.estimate
    ? data.servings.how
    : countOf(data.servings.count, data.noun);
  return (
    <div className="flex flex-col gap-2" data-testid="nutrition-facts">
      <div className="flex flex-wrap items-center gap-2">
        <ViewToggle view={view} setView={setView} noun={data.noun} />
      </div>
      <p className="text-sm" data-testid="nutrition-servings">
        <span className="font-semibold">{caption}</span>
        {" · "}
        <span className={cn(data.servings.estimate && "italic")}>
          {servingsLine}
        </span>
      </p>
      <table
        className="w-full border-y-2 border-foreground text-sm"
        aria-describedby={`${id}-coverage`}
      >
        <caption className="sr-only">
          Nutrition: {caption.toLowerCase()}
          {approx ? ", estimated" : ""}
        </caption>
        <tbody>
          {data.rows.map((row) => {
            const big = row.key === "kcal";
            return (
              <tr
                key={row.key}
                className={cn(
                  "border-b border-border last:border-b-0",
                  big && "border-b-4 border-foreground",
                )}
                data-testid={`nutrition-row-${row.key}`}
              >
                <th
                  scope="row"
                  className={cn(
                    "py-1 pr-2 text-left",
                    big ? "text-lg font-bold" : "font-semibold",
                    row.indent && "pl-4 font-normal",
                    row.key === "addedSugars" && "pl-8",
                  )}
                >
                  {row.label}
                </th>
                <td
                  className={cn(
                    "py-1 text-right font-mono whitespace-nowrap tabular-nums",
                    big && "text-2xl font-bold",
                  )}
                >
                  {approx ? (
                    <>
                      <span aria-hidden>≈ </span>
                      <span className="sr-only">about </span>
                    </>
                  ) : null}
                  {value(row)}
                  {unitText(row)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p
        id={`${id}-coverage`}
        className="text-sm text-muted-foreground"
        data-testid="nutrition-coverage"
      >
        {data.coverage.text}
        {data.coverage.notCounted.length ? (
          <>
            {" "}
            Not counted:{" "}
            {data.coverage.notCounted
              .map((each) =>
                each.why ? `${each.text} (${each.why})` : each.text,
              )
              .join(", ")}
            .
          </>
        ) : null}
      </p>
      {data.addedFrom.length ? (
        <p className="text-xs text-muted-foreground">
          Added sugars are worked out from the sweeteners:{" "}
          {data.addedFrom.join(", ")}.
        </p>
      ) : null}
      {data.firstOptions ? (
        <p className="text-xs text-muted-foreground">
          Counted with the first option of each choice.
        </p>
      ) : null}
      <details className="text-sm" data-testid="nutrition-details">
        <summary className="cursor-pointer font-medium">
          How this was worked out
        </summary>
        <p className="mt-1 text-xs text-muted-foreground">
          Each line&apos;s grams, how they were found, and the bank entry its
          nutrients come from: USDA FoodData Central (SR Legacy) built in, with
          your own entries over it.
        </p>
        <ul className="mt-1">
          {data.lines.map((line) => (
            <LineStory key={line.line} line={line} />
          ))}
        </ul>
      </details>
    </div>
  );
}

/** The panel on the recipe page: a closed disclosure the reader opens. */
export function NutritionPanel({ data }: { data: NutritionPanelData }) {
  const [{ multiplier }] = useMultiplier();
  const [view, setView] = useNutritionView();
  const [open, setOpen] = useStoredChoice<"open" | "closed">(
    OPEN_KEY,
    OPEN_STATES,
    "closed",
  );
  const kcal = data.rows.find((row) => row.key === "kcal");
  const approx = data.servings.estimate || data.modelEstimate;
  const id = useId();
  const shown = open === "open";
  /* A heading beside a disclosure button, not a heading inside a
     <summary>: a summary is a button, and a heading in it is lost. */
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="my-2 border-t border-border pt-2 print:hidden"
      data-testid="nutrition-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 id={`${id}-heading`} className="text-xl font-bold">
          Nutrition
        </h2>
        <button
          type="button"
          aria-expanded={shown}
          aria-controls={`${id}-label`}
          onClick={() => setOpen(shown ? "closed" : "open")}
          className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 font-mono text-sm text-muted-foreground tabular-nums hover:bg-muted hover:text-foreground"
          data-testid="nutrition-toggle"
        >
          <span data-testid="nutrition-summary">
            {kcal
              ? `${approx ? "≈ " : ""}${kcal.perServing} kcal a ${data.noun}`
              : "Show"}
          </span>
          <ChevronDown
            aria-hidden
            className={cn("size-4 transition-transform", shown && "rotate-180")}
          />
        </button>
      </div>
      <div id={`${id}-label`} hidden={!shown} className="pt-2">
        {shown ? (
          <NutritionFacts
            data={data}
            multiplier={multiplier ? multiplier.valueOf() : 1}
            view={view}
            setView={setView}
          />
        ) : null}
      </div>
    </section>
  );
}
