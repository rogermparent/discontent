import { Timeline, TimelineEvent } from "../../controller/types";
import { formatDurationCompact } from "../../util/formatDuration";

/** A step's colour, the same in the bar and in the list that names it. */
function eventColors(event: TimelineEvent): string {
  return event.activeTime
    ? "bg-primary/20 text-foreground"
    : "bg-muted text-muted-foreground";
}

/**
 * A read-only schedule strip for a single timeline. Each event becomes a segment
 * sized proportionally to its `defaultLength`; active (hands-on) events read in
 * the ember accent, rests stay quiet. Durations are set in mono tabular figures
 * — the recipe's timing treated as material (the Working Bench signature move).
 *
 * A box is as wide as its share of the time, so beside an 8-hour rise a
 * 20-minute step is a sliver with no room for its name. With two steps or more
 * a list under the bar names each one, with its length and, for hands-on work,
 * the words; each carries its box's colour, so the list is also the bar's key.
 * The list then speaks for the bar, which is hidden from screen readers rather
 * than read twice. It is for the screen: the printout stays the bar alone.
 *
 * The detail page's collapsed `RecipeSchedule` draws one per timeline. The
 * figure's accessible name is supplied by the caller (`label`), so a surface
 * names it in its own vocabulary while the visible strip stays identical.
 *
 * It had a second caller until the homepage redesign (2026-10-15): the hero's
 * `CompactTimeline`, which asked for a taller `size="lg"` bar with a
 * hands-on/rest legend. The hero went, and the two options with it; what is
 * left is the compact strip the detail page always drew.
 */
export function TimelineStrip({
  timeline,
  label,
  showNote = false,
  className = "m-0",
}: {
  timeline: Timeline;
  label: string;
  showNote?: boolean;
  className?: string;
}) {
  const events = timeline?.events ?? [];
  if (events.length === 0) return null;

  const total = events.reduce((sum, e) => sum + (e.defaultLength || 0), 0) || 1;
  // One step fills the bar, name and all: a list would only say it again.
  const listed = events.length > 1;

  return (
    <figure className={className} aria-label={label}>
      <figcaption className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="font-mono text-[0.65rem] uppercase tracking-widest text-muted-foreground">
          {timeline.name || "Schedule"}
        </span>
        <span className="font-mono tabular-nums text-[0.65rem] text-muted-foreground">
          {formatDurationCompact(total)}
        </span>
      </figcaption>
      {showNote && timeline.note && (
        <p className="mb-1.5 text-xs text-muted-foreground">{timeline.note}</p>
      )}
      <div
        className="flex h-11 w-full overflow-hidden rounded-md border border-border"
        role="presentation"
        aria-hidden={listed || undefined}
      >
        {events.map((event, i) => {
          const pct = ((event.defaultLength || 0) / total) * 100;
          return (
            <div
              key={i}
              className={`flex min-w-0 flex-col justify-center overflow-hidden px-2 ${
                i > 0 ? "border-l border-border" : ""
              } ${eventColors(event)}`}
              style={{ flexBasis: `${pct}%` }}
            >
              <span className="truncate font-medium leading-tight text-[0.7rem]">
                {event.name || "Step"}
              </span>
              <span className="truncate font-mono tabular-nums leading-tight text-[0.65rem]">
                {formatDurationCompact(event.defaultLength || 0)}
              </span>
            </div>
          );
        })}
      </div>
      {listed && (
        <ol className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm print:hidden">
          {events.map((event, i) => (
            <li key={i} className="flex min-w-0 items-baseline gap-1.5">
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 shrink-0 rounded-sm border border-border ${eventColors(event)}`}
              />
              <span className="min-w-0 break-words">
                {event.name || "Step"}{" "}
                <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                  {formatDurationCompact(event.defaultLength || 0)}
                </span>
                {event.activeTime && (
                  <>
                    {" "}
                    <span className="whitespace-nowrap text-xs text-muted-foreground">
                      hands-on
                    </span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </figure>
  );
}

export default TimelineStrip;
