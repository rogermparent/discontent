import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { cn } from "@discontent/component-library/lib/utils";
import type {
  CompareFact,
  CompareRow,
  CompareSide,
} from "../../util/compareRecipes";

/*
 * A table by role, not by tag: on a phone each row's name sits above its
 * cells, so four recipes fit across with nothing to scroll sideways to.
 */
const ROW =
  "grid grid-cols-[repeat(var(--recipes),minmax(0,1fr))] gap-x-3 md:grid-cols-[11rem_repeat(var(--recipes),minmax(0,1fr))]";
const NAME = "col-span-full md:col-span-1";
const CELL = "min-w-0 wrap-break-word";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="rowgroup">
      <div role="row" className="border-b border-border pt-6 pb-1.5">
        <div
          role="rowheader"
          className="text-sm font-semibold text-muted-foreground"
        >
          {title}
        </div>
      </div>
      {children}
    </div>
  );
}

function Nothing() {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden>–</span>
      <span className="sr-only">none</span>
    </span>
  );
}

function IngredientRow({ row }: { row: CompareRow }) {
  return (
    <div
      role="row"
      data-testid="compare-row"
      data-ingredient={row.key}
      className={cn(ROW, "border-b border-border py-2")}
    >
      <div
        role="rowheader"
        className={cn(NAME, "text-sm font-medium first-letter:uppercase")}
      >
        {row.label}
      </div>
      {row.cells.map((cell, index) => (
        <div role="cell" key={index} className={CELL}>
          {cell ? (
            <>
              <span
                className={cn(
                  cell.differs ? "font-semibold" : "text-muted-foreground",
                )}
              >
                {cell.amount}
              </span>
              {cell.name && <span className="block text-sm">{cell.name}</span>}
              {cell.note && (
                <span className="block text-sm text-primary">{cell.note}</span>
              )}
              {cell.lines > 1 && (
                <span className="block text-sm text-muted-foreground">
                  in {cell.lines} places
                </span>
              )}
            </>
          ) : (
            <Nothing />
          )}
        </div>
      ))}
    </div>
  );
}

const made = (scale: number) => `made ${Number(scale.toFixed(2))}×`;

export function CompareTable({
  sides,
  scales,
  facts,
  rows,
}: {
  sides: readonly CompareSide[];
  scales: readonly number[];
  facts: readonly CompareFact[];
  rows: readonly CompareRow[];
}) {
  const shared = rows.filter((row) => row.shared);
  const some = rows.filter((row) => !row.shared);
  const two = sides.length === 2;
  return (
    <div
      role="table"
      aria-label="The recipes side by side"
      style={{ "--recipes": sides.length } as CSSProperties}
    >
      <div
        role="rowgroup"
        className="sticky-chrome top-[var(--header-height)] z-20 -mx-4 border-b border-border bg-background px-4 py-2"
      >
        <div role="row" className={ROW}>
          <div role="columnheader" className="hidden md:block">
            <span className="sr-only">What</span>
          </div>
          {sides.map(({ slug, name }, index) => (
            <div role="columnheader" key={slug} className={CELL}>
              <Link
                href={`/recipe/${slug}`}
                className="line-clamp-3 min-h-6 text-sm leading-snug font-semibold underline-offset-4 hover:underline sm:text-base"
              >
                {name}
              </Link>
              {Math.abs(scales[index] - 1) > 0.01 && (
                <span className="text-sm font-normal text-muted-foreground">
                  {made(scales[index])}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
      {facts.length > 0 && (
        <Section title="At a glance">
          {facts.map(({ label, values, differs }) => (
            <div
              role="row"
              key={label}
              data-testid="compare-fact"
              className={cn(ROW, "border-b border-border py-2")}
            >
              <div role="rowheader" className={cn(NAME, "text-sm font-medium")}>
                {label}
              </div>
              {values.map((value, index) => (
                <div
                  role="cell"
                  key={index}
                  className={cn(
                    CELL,
                    differs ? "font-semibold" : "text-muted-foreground",
                  )}
                >
                  {value || <Nothing />}
                </div>
              ))}
            </div>
          ))}
        </Section>
      )}
      {shared.length > 0 && (
        <Section title={two ? "In both" : "In all of them"}>
          {shared.map((row) => (
            <IngredientRow key={row.key} row={row} />
          ))}
        </Section>
      )}
      {some.length > 0 && (
        <Section title={two ? "In only one" : "Not in all of them"}>
          {some.map((row) => (
            <IngredientRow key={row.key} row={row} />
          ))}
        </Section>
      )}
    </div>
  );
}
