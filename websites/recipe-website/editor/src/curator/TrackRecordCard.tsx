import { cn } from "@discontent/component-library/lib/utils";
import {
  RECORD_LABELS,
  asideWords,
  countWords,
  decided,
  monthCounts,
  recordByKind,
  recordSentence,
  sumCounts,
  type RecordCounts,
  type TrackRecord,
} from "recipe-editor/controller/agent/trackRecordWords";
import { monthName } from "recipe-editor/controller/jobs/monthSpendWords";

/**
 * R34: how much of the curator's work was kept as it came, changed first or
 * skipped. The sentence says it; each kind's bar shows the same three shares,
 * with their numbers in words beside it, so the bar itself is decoration.
 * Nothing shows until something was decided.
 */
export function TrackRecordCard({ record }: { record: TrackRecord }) {
  const total = sumCounts(record.months.map(monthCounts));
  const kinds = recordByKind(record).filter(({ counts }) => decided(counts));
  const aside = asideWords(total);
  if (decided(total) === 0 && !aside) return null;
  return (
    <section
      aria-labelledby="curator-record"
      data-testid="curator-record"
      className="flex min-w-0 flex-col gap-3"
    >
      <h2
        id="curator-record"
        className="font-mono text-xs font-medium tracking-wider text-muted-foreground uppercase"
      >
        How much you kept
      </h2>
      <p className="text-base">
        {recordSentence(total)}
        {record.since && (
          <span className="text-muted-foreground">
            {" "}
            Counted since {dayWords(record.since)}.
          </span>
        )}
      </p>
      {kinds.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="By kind">
          {kinds.map(({ kind, counts }) => (
            <li
              key={kind}
              data-kind={kind}
              className="grid grid-cols-1 items-center gap-x-4 gap-y-1 sm:grid-cols-[9rem_minmax(0,1fr)_auto]"
            >
              <span className="text-sm font-semibold">
                {RECORD_LABELS[kind]}
              </span>
              <Shares counts={counts} />
              <span className="text-sm text-muted-foreground tabular-nums">
                {countWords(counts)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {aside && <p className="text-sm text-muted-foreground">{aside}</p>}
      {record.months.length > 1 && (
        <details className="text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium underline-offset-4 hover:underline">
            Month by month
          </summary>
          <ul className="flex flex-col gap-1 pb-1">
            {record.months.map((month) => (
              <li key={month.month}>
                <span className="font-semibold">{monthName(month.month)}:</span>{" "}
                {countWords(monthCounts(month)).toLowerCase()}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

const SHARES = [
  ["kept", "bg-success"],
  ["changed", "bg-warning"],
  ["skipped", "bg-muted-foreground/40"],
] as const;

function Shares({ counts }: { counts: RecordCounts }) {
  const all = decided(counts);
  return (
    <span
      aria-hidden
      className="flex h-2.5 min-w-0 gap-0.5 overflow-hidden rounded-full"
    >
      {SHARES.map(([verdict, className]) =>
        counts[verdict] ? (
          <span
            key={verdict}
            data-share={verdict}
            className={cn("min-w-1", className)}
            style={{ flexGrow: counts[verdict]! / all, flexBasis: 0 }}
          />
        ) : null,
      )}
    </span>
  );
}

/** "16 December 2026", from its day as kept, in no time zone. */
function dayWords(day: string): string {
  return `${Number(day.slice(8))} ${monthName(day.slice(0, 7))}`;
}
