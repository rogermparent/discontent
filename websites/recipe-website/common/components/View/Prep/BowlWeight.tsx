"use client";

/**
 * A group's running weight, under each of its lines: what the line adds, and
 * what the scale reads once it is in the bowl (`docs/prep-groups.md`). The
 * scale is zeroed once, with the empty bowl on it.
 */
import { cn } from "@discontent/component-library/lib/utils";
import type { Ingredient } from "../../../controller/types";
import {
  bowlRows,
  bowlUnit,
  type BowlLine,
  type BowlRow,
  type BowlWeights,
  type Reading,
} from "../../../util/bowlWeight";
import {
  prepTick,
  type PrepList,
  type PrepListGroup,
} from "../../../util/prepGroups";
import { useViewGrams } from "../Grams";
import { useMultiplier } from "../Multiplier/Provider";

/**
 * How to weigh a group: a row for each of its lines, or none where a running
 * weight says nothing. Only a group somebody named or noted goes in one bowl;
 * what a step happens to use may not.
 */
export function useBowls(
  list: PrepList,
  weights: BowlWeights | undefined,
  lines: readonly Ingredient[],
  ticks: readonly string[],
  gathered: readonly string[] = [],
): (group: PrepListGroup) => BowlRow[] | undefined {
  const [{ multiplier }] = useMultiplier();
  const { shown } = useViewGrams();
  const scale = multiplier ? multiplier.valueOf() : 1;
  const inGrams =
    shown || lines.some((line) => weights?.[line.ingredient]?.from === "grams");
  return (group) => {
    if (!weights || !(group.name || group.notes.length > 0)) return undefined;
    const bowl = group.lines.map((line): BowlLine => {
      const weight = weights[lines[line].ingredient];
      const ticked = gathered.indexOf(prepTick(list, ticks, line, group.key));
      return {
        weight,
        /* "Divided", and only one step found that uses it. */
        part:
          list.shared.has(line) ||
          (weight?.divided === true && group.steps.length === 1),
        ...(ticked < 0 ? {} : { ticked }),
      };
    });
    const unit = bowlUnit(bowl, { inGrams, scale });
    return unit && bowlRows(bowl, { scale, unit });
  };
}

/** Once, over the groups: what the big numbers are. */
export function WeighHint() {
  return (
    <p
      data-testid="weigh-hint"
      className="mt-2 text-base text-muted-foreground print:text-xs"
    >
      Zero the scale once, with the bowl on it. The big number is what it then
      reads.
    </p>
  );
}

const WHY = {
  "no-weight": "No weight, so not counted",
  part: "Only some goes in, so not counted",
} as const;
const LIGHT = {
  spoon: "by spoon",
  scale: "light for a scale",
} as const;

/** "≈ 248 g", and under it what the number leaves out. */
function Reads({ reads, className }: { reads: Reading; className?: string }) {
  return (
    <span className={className}>
      <span className="sr-only">
        {`The scale then reads ${reads.about ? "about " : ""}${reads.text}${
          reads.without ? `, plus ${reads.without}` : ""
        }.`}
      </span>
      <span
        aria-hidden="true"
        className="block text-[1.25em] leading-tight font-bold whitespace-nowrap tabular-nums"
      >
        {reads.about && "≈ "}
        {reads.text}
      </span>
      {reads.without && (
        <span
          aria-hidden="true"
          className="block text-base leading-tight print:text-xs"
        >
          + {reads.without}
        </span>
      )}
    </span>
  );
}

export function BowlWeight({
  row: { adds, why, reads, printed },
  done,
}: {
  row: BowlRow;
  /** It is in the bowl. */
  done: boolean;
}) {
  return (
    <div
      data-testid="bowl-weight"
      className="-mt-1 mb-2 flex items-baseline justify-between gap-3 pl-10 print:break-inside-avoid"
    >
      <span className="min-w-0 text-base text-muted-foreground print:text-xs">
        {adds ? (
          <>
            Add{" "}
            <span className="whitespace-nowrap tabular-nums">
              {adds.about && (
                <>
                  <span aria-hidden="true">≈ </span>
                  <span className="sr-only">about </span>
                </>
              )}
              {adds.text}
            </span>
            {adds.light && ` · ${LIGHT[adds.light]}`}
          </>
        ) : (
          why && WHY[why]
        )}
      </span>
      {reads && (
        <Reads
          reads={reads}
          className={cn(
            "shrink-0 text-right print:text-foreground",
            done && "text-muted-foreground",
            printed && "print:hidden",
          )}
        />
      )}
      {printed && (
        <Reads
          reads={printed}
          className="hidden shrink-0 text-right print:block"
        />
      )}
    </div>
  );
}
