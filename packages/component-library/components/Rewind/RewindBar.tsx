"use client";

import { useRef, type PointerEvent } from "react";
import type {
  TimelineLines,
  TimelineSave,
} from "@discontent/cms/git/timelineView";
import { Play, Square } from "lucide-react";
import { Button } from "../ui/button";
import { cn } from "../../lib/utils";
import type { PersonColour } from "./people";
import type { Rewind } from "./useRewind";

const HEIGHT = 64;
/** Room for a thumb at either end, in px. */
const EDGE = 22;

/** Where each line runs: one in the middle, or side by side while apart. */
function heightOf(lane: number, lanes: number): number {
  return lanes < 2 ? HEIGHT / 2 : 12 + (lane * (HEIGHT - 24)) / (lanes - 1);
}

/**
 * A page's whole history along its bottom edge: a dot for each save, in the
 * colour of whoever made it, and two lines where two copies were apart. Drag
 * along it and the page shows what there was then. The way back to now
 * (`rewind.toNow`) is the page's to draw, where its own controls would be.
 */
export function RewindBar({
  lines: { points, branches },
  rewind,
  colour,
  describe,
  className,
}: {
  lines: TimelineLines;
  rewind: Rewind;
  colour: (name: string) => PersonColour;
  /** A save in words, for a screen reader. */
  describe: (save: TimelineSave) => string;
  className?: string;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const last = points.length - 1;
  if (last < 1) return null;

  const x = (place: number) => (Math.max(0, place) / last) * 100;
  const branchAt = (place: number) =>
    branches.find(({ from, to }) => from < place && place < to);
  const y = (place: number) => {
    const branch = branchAt(place);
    return heightOf(points[place].lane, branch ? branch.lane + 1 : 1);
  };

  const drag = (event: PointerEvent) => {
    const box = strip.current!.getBoundingClientRect();
    const along = (event.clientX - box.left - EDGE) / (box.width - 2 * EDGE);
    rewind.goTo(Math.round(along * last));
  };
  const stop = () => {
    dragging.current = false;
  };

  /* The middle line, wherever nobody was apart. */
  const straight: [number, number][] = [];
  let from = 0;
  for (const branch of branches) {
    if (branch.from > from) straight.push([from, branch.from]);
    from = Math.max(from, branch.to);
  }
  if (from < last) straight.push([from, last]);

  const size = points.length <= 60 ? 10 : points.length <= 150 ? 6 : 4;
  return (
    <div className={cn("flex gap-2", className)} data-testid="rewind">
      <Button
        type="button"
        variant="outline"
        className="h-auto w-11 shrink-0 rounded-lg"
        aria-label={rewind.playing ? "Stop" : "Play it all"}
        onClick={rewind.togglePlay}
      >
        {rewind.playing ? (
          <Square aria-hidden className="size-5 fill-current" />
        ) : (
          <Play aria-hidden className="size-5 fill-current" />
        )}
      </Button>
      <div
        ref={strip}
        data-testid="rewind-strip"
        className="bg-accent has-focus-visible:ring-ring relative min-w-0 flex-1 cursor-ew-resize touch-pan-y rounded-lg select-none has-focus-visible:ring-[3px]"
        style={{ height: HEIGHT }}
        onPointerDown={(event) => {
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          input.current?.focus({ preventScroll: true });
          event.preventDefault();
          drag(event);
        }}
        onPointerMove={(event) => dragging.current && drag(event)}
        onPointerUp={stop}
        onPointerCancel={stop}
      >
        <div className="absolute inset-y-0" style={{ left: EDGE, right: EDGE }}>
          <svg
            aria-hidden
            className="absolute inset-0 size-full overflow-visible fill-none stroke-[3]"
            viewBox={`0 0 100 ${HEIGHT}`}
            preserveAspectRatio="none"
          >
            {straight.map(([a, b]) => (
              <path
                key={a}
                className="stroke-muted-foreground"
                vectorEffect="non-scaling-stroke"
                d={`M${x(a)} ${HEIGHT / 2}H${x(b)}`}
              />
            ))}
            {branches.map((branch) =>
              [0, branch.lane].map((lane) => {
                const inside = points
                  .slice(branch.from + 1, branch.to)
                  .find((point) => point.lane === lane);
                const at = heightOf(lane, branch.lane + 1);
                return (
                  <path
                    key={`${branch.to}-${lane}`}
                    className={
                      inside
                        ? colour(inside.save.by).stroke
                        : "stroke-muted-foreground"
                    }
                    vectorEffect="non-scaling-stroke"
                    d={`M${x(branch.from)} ${HEIGHT / 2}L${x(branch.from + 1)} ${at}H${x(branch.to - 1)}L${x(branch.to)} ${HEIGHT / 2}`}
                  />
                );
              }),
            )}
          </svg>
          {points.map(({ save }, place) => (
            <span
              key={save.id}
              className={cn(
                "absolute -translate-1/2 rounded-full",
                save.parents.length > 1
                  ? "bg-foreground"
                  : colour(save.by).fill,
              )}
              style={{
                left: `${x(place)}%`,
                top: y(place),
                width: size,
                height: size,
              }}
            />
          ))}
          <span
            className="bg-foreground after:bg-foreground after:border-background absolute inset-y-0 w-1 -translate-x-1/2 rounded-full after:absolute after:-bottom-1.5 after:left-1/2 after:size-5 after:-translate-x-1/2 after:rounded-full after:border-3"
            style={{ left: `${x(rewind.place)}%` }}
          />
        </div>
        <input
          ref={input}
          type="range"
          aria-label="Go back in time"
          aria-valuetext={
            rewind.isNow ? "Now" : describe(points[rewind.place].save)
          }
          className="pointer-events-none absolute inset-0 m-0 size-full opacity-0"
          min={0}
          max={last}
          value={rewind.place}
          onChange={(event) => rewind.goTo(Number(event.target.value))}
        />
      </div>
    </div>
  );
}
