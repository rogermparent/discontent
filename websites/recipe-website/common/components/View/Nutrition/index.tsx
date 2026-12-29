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
 * - **The page's own label** (58c): a recipe imported with its source
 *   page's JSON-LD `nutrition` shows it as a "From the source page" column
 *   beside the worked-out values (per serving only: the page's numbers are
 *   per its serving), with the page's serving size. Calories more than 25%
 *   apart are said to differ; neither is preferred. The closed button's
 *   calories stay the worked-out value. On a recipe with no yield the
 *   servings are counted by the page's own serving, and the panel says so.
 * - **≈** marks a per-serving value when the servings are worked out from
 *   the calories (D4), and any value with the model's numbers in it.
 * - **The reader's pick** (59a, Roger's b02): on a recipe with
 *   alternatives the label, its coverage and its details follow the
 *   options picked above (`useChoices`), from numbers the server worked
 *   out for each path (`panelForPicks`); "All" counts each set's first.
 *   "Compare options" sets each option's own share of a serving beside the
 *   others, and the label's calories with it.
 */
import { useId, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import { useMultiplier } from "../Multiplier/Provider";
import { useChoices } from "../Choices";
import {
  countOf,
  comparePathOf,
  panelForPicks,
  roundByUnit,
  type NutritionChoicesData,
  type NutritionPagePanel,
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

/** A page's value as it printed it: grams and milligrams to a tenth. */
const pageValueText = (row: NutritionPanelRow, value: number) =>
  `${Math.round(value * 10) / 10}${unitText(row)}`;

/**
 * A page's bound as it printed it, "<1 g" (59b): the stored value is half
 * the bound. Read out as "less than 1 g".
 */
function PageBound({ row, value }: { row: NutritionPanelRow; value: number }) {
  return (
    <>
      <span aria-hidden>&lt;</span>
      <span className="sr-only">less than </span>
      {pageValueText(row, value * 2)}
    </>
  );
}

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
  if (line.plain) notes.push(<span key="plain">{line.plain}</span>);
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
 * What the page's label is, its serving, and — when its calories and the
 * worked-out ones are more than 25% apart — that they differ (Dc6). Never
 * a quiet pick of one.
 */
function PageLabelNote({
  page,
  noun,
  data,
}: {
  page: NutritionPagePanel;
  noun: "serving" | "drink";
  data: NutritionPanelData;
}) {
  const compare = page.compare;
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid="nutrition-page">
      <p className="text-xs text-muted-foreground">
        The source page&apos;s own label
        {page.servingSize ? (
          <>
            {" "}
            · its {noun} is{" "}
            <span data-testid="nutrition-page-serving">{page.servingSize}</span>
          </>
        ) : null}
        . Read off the page when it was imported; not checked.
      </p>
      {data.servings.fromPage ? (
        <p
          className="text-xs text-muted-foreground"
          data-testid="nutrition-page-servings"
        >
          The recipe gives no servings count, so the servings here are counted
          by this label&apos;s calories. That is why the two calorie counts are
          close.
        </p>
      ) : null}
      {compare?.differs ? (
        <p
          className="border-l-4 border-foreground bg-muted px-2 py-1"
          data-testid="nutrition-differ"
        >
          <span className="font-semibold">
            The page and the worked-out label differ.
          </span>{" "}
          The page says {compare.page} kcal a {noun}; the worked-out label{" "}
          {compare.worked}, {compare.percent}%{" "}
          {compare.higher ? "more" : "less"}.
          {data.servings.estimate
            ? " The servings here are worked out, not the recipe's own, which can account for it."
            : ""}{" "}
          Neither is preferred.
        </p>
      ) : null}
    </div>
  );
}

type Picked = Readonly<Record<string, string>> | undefined;

/** A set's pick, as the label counts it: its first option for none, "All" or an unknown one. */
function pickedOption(
  set: NutritionChoicesData["sets"][number],
  picks: Picked,
) {
  return (
    set.options.find((option) => option.slug === picks?.[set.key]) ??
    set.options[0]
  );
}

/** "Counted with Bagels (Then make) and Cheese (Filling)." — the options the label counts. */
function CountedWith({
  choices,
  picks,
  fellBack,
}: {
  choices: NutritionChoicesData;
  picks: Picked;
  fellBack: boolean;
}) {
  const all = choices.sets.some((set) => picks?.[set.key] === "all");
  const named = choices.sets.map(
    (set) =>
      `${pickedOption(set, fellBack ? undefined : picks).label} (${set.label})`,
  );
  const list =
    named.length > 1
      ? `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`
      : named[0];
  return (
    <p
      className="text-xs text-muted-foreground"
      data-testid="nutrition-counted-with"
    >
      Counted with {list}
      {fellBack
        ? ": the first option of each choice, since this many combinations aren't worked out ahead"
        : all
          ? "; where all options show, the first is counted"
          : ""}
      .
    </p>
  );
}

const COMPARE_COLUMNS = [
  { key: "kcal", label: "Calories", unit: "" },
  { key: "protein", label: "Protein", unit: " g" },
  { key: "fat", label: "Fat", unit: " g" },
  { key: "carbs", label: "Carbohydrate", unit: " g" },
] as const;

/**
 * "Compare options" (59a, Roger's b02): per set, each option's own lines
 * as a serving's worth — calories, protein, fat, carbohydrate — and the
 * label's calories a serving with it, the other sets as picked. Worked
 * out on the server for each path; a path not worked out (too many
 * combinations) compares with the other sets on their first option.
 */
function CompareOptions({
  choices,
  picks,
  noun,
}: {
  choices: NutritionChoicesData;
  picks: Picked;
  noun: "serving" | "drink";
}) {
  const usedFirstOptions = choices.sets.some((set) =>
    set.options.some(
      (option) =>
        comparePathOf(choices, picks, set.key, option.slug).onFirstOptions,
    ),
  );
  return (
    <details className="text-sm" data-testid="nutrition-compare">
      <summary className="cursor-pointer font-medium">Compare options</summary>
      <p className="mt-1 text-xs text-muted-foreground">
        Each option&apos;s own ingredient lines, a {noun}&apos;s worth, and the
        whole label&apos;s calories a {noun} with that option. Estimated, like
        the label.
      </p>
      {choices.sets.map((set) => {
        const picked = pickedOption(set, picks);
        return (
          <div
            key={set.key}
            className="mt-2 overflow-x-auto"
            role="region"
            aria-label={`${set.label}: compare options`}
            tabIndex={0}
          >
            <table
              className="w-full text-sm"
              data-testid="nutrition-compare-set"
              data-set={set.key}
            >
              <caption className="text-left font-mono text-xs font-medium tracking-widest text-muted-foreground uppercase">
                {set.label}
              </caption>
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="py-1 pr-2 text-left font-medium">
                    Option
                  </th>
                  {COMPARE_COLUMNS.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      className="py-1 pl-2 text-right font-medium"
                    >
                      {column.label}
                    </th>
                  ))}
                  <th scope="col" className="py-1 pl-2 text-right font-medium">
                    Label, kcal
                  </th>
                </tr>
              </thead>
              <tbody>
                {set.options.map((option) => {
                  const { path } = comparePathOf(
                    choices,
                    picks,
                    set.key,
                    option.slug,
                  );
                  const share = path?.options[set.key];
                  const isPicked = option.slug === picked.slug;
                  return (
                    <tr
                      key={option.slug}
                      className={cn(
                        "border-b border-border last:border-b-0",
                        isPicked && "font-semibold",
                      )}
                      data-testid="nutrition-compare-row"
                      data-option={option.slug}
                      data-picked={isPicked ? "true" : undefined}
                    >
                      <th scope="row" className="py-1 pr-2 text-left">
                        {option.label}
                        {isPicked ? (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            (counted)
                          </span>
                        ) : null}
                        {share && share.counted < share.of ? (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {share.counted} of {share.of} lines counted
                          </span>
                        ) : null}
                      </th>
                      {COMPARE_COLUMNS.map((column) => (
                        <td
                          key={column.key}
                          className="py-1 pl-2 text-right font-mono whitespace-nowrap tabular-nums"
                        >
                          {share ? (
                            `${share.perServing[column.key]}${column.unit}`
                          ) : (
                            <>
                              <span aria-hidden>–</span>
                              <span className="sr-only">not worked out</span>
                            </>
                          )}
                        </td>
                      ))}
                      <td
                        className="py-1 pl-2 text-right font-mono whitespace-nowrap tabular-nums"
                        data-testid="nutrition-compare-label"
                      >
                        {path ? (
                          path.perServing.kcal
                        ) : (
                          <>
                            <span aria-hidden>–</span>
                            <span className="sr-only">not worked out</span>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
      {usedFirstOptions ? (
        <p
          className="mt-2 text-xs text-muted-foreground"
          data-testid="nutrition-compare-fallback"
        >
          Worked out with the other choices on their first option.
        </p>
      ) : null}
    </details>
  );
}

/**
 * The label itself — the view toggle, the servings line, the 13 rows, the
 * coverage and "How this was worked out" — at `multiplier` × for the whole
 * recipe, on the path `picks` choose (59a). The recipe page wraps it in its
 * disclosure; the edit page shows it in Add nutrition (the first options,
 * with Compare options).
 */
export function NutritionFacts({
  data: given,
  picks,
  multiplier = 1,
  view,
  setView,
}: {
  data: NutritionPanelData;
  /** The reader's picks among the recipe's alternatives; none is each set's first. */
  picks?: Picked;
  multiplier?: number;
  view: NutritionView;
  setView: (view: NutritionView) => void;
}) {
  const onPath = panelForPicks(given, picks);
  const data = onPath ?? given;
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
  const page = data.page;
  /* The page's numbers are per its serving: beside the whole recipe's
     they would mislead, so that view says so instead. */
  const showPage = page !== undefined && !whole;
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
      {page && whole ? (
        <p
          className="text-xs text-muted-foreground"
          data-testid="nutrition-page-whole"
        >
          The source page&apos;s label is per serving; choose Per {data.noun} to
          see it beside this one.
        </p>
      ) : null}
      <table
        className="w-full border-y-2 border-foreground text-sm"
        aria-describedby={`${id}-coverage`}
      >
        <caption className="sr-only">
          Nutrition: {caption.toLowerCase()}
          {approx ? ", estimated" : ""}
        </caption>
        {showPage ? (
          <thead>
            <tr className="border-b border-border text-xs text-muted-foreground">
              <th scope="col" className="py-1 pr-2 text-left font-normal">
                <span className="sr-only">Nutrient</span>
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                Worked out
              </th>
              <th
                scope="col"
                className="py-1 pl-3 text-right font-semibold"
                data-testid="nutrition-page-heading"
              >
                From the source page
              </th>
            </tr>
          </thead>
        ) : null}
        <tbody>
          {data.rows.map((row) => {
            const big = row.key === "kcal";
            const pageValue = page?.values[row.key];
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

                  data-testid={`nutrition-worked-${row.key}`}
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
                {showPage ? (
                  <td
                    className={cn(
                      "py-1 pl-3 text-right font-mono whitespace-nowrap text-muted-foreground tabular-nums",
                      big && "text-lg font-bold text-foreground",
                    )}
                    data-testid={`nutrition-page-${row.key}`}
                  >
                    {pageValue === undefined ? (
                      <>
                        <span aria-hidden>–</span>
                        <span className="sr-only">not stated</span>
                      </>
                    ) : page?.lessThan?.includes(row.key) ? (
                      <PageBound row={row} value={pageValue} />
                    ) : (
                      pageValueText(row, pageValue)
                    )}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
      {page ? <PageLabelNote page={page} noun={data.noun} data={data} /> : null}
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
      {given.choices ? (
        <>
          <CountedWith
            choices={given.choices}
            picks={picks}
            fellBack={!onPath}
          />
          <CompareOptions
            choices={given.choices}
            picks={onPath ? picks : undefined}
            noun={data.noun}
          />
        </>
      ) : data.firstOptions ? (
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
  /* 59a: the reader's pick (the server's HTML and hydration have the default, U1). */
  const picks = useChoices()?.picks;
  const shownData = panelForPicks(data, picks) ?? data;
  const kcal = shownData.rows.find((row) => row.key === "kcal");
  const approx = shownData.servings.estimate || shownData.modelEstimate;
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
        <h3 id={`${id}-heading`} className="text-xl font-bold">
          Nutrition
        </h3>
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
            picks={picks}
            multiplier={multiplier ? multiplier.valueOf() : 1}
            view={view}
            setView={setView}
          />
        ) : null}
      </div>
    </section>
  );
}
