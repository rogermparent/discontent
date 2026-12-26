import { lineDiff } from "@discontent/component-library/lib/lineDiff";
import { cn } from "@discontent/component-library/lib/utils";

/** Before → after, line by line, long runs of unchanged lines left out. */
export function Changes({
  before,
  after,
}: {
  before: string[];
  after: string[];
}) {
  const rows = lineDiff(before, after);
  const shown = rows.filter((row) => row.kind !== "same");
  const same = rows.length - shown.length;
  return (
    <div className="flex flex-col gap-0.5">
      <ol className="flex flex-col gap-0.5 font-mono text-[0.8125rem] leading-5">
        {shown.map((row, index) => (
          <li
            key={index}
            className={cn(
              "flex gap-2 rounded-sm px-1.5",
              row.kind === "removed"
                ? "bg-destructive/10 line-through"
                : "bg-primary/10",
            )}
          >
            <span aria-hidden className="w-3 shrink-0">
              {row.kind === "removed" ? "−" : "+"}
            </span>
            <span className="sr-only">
              {row.kind === "removed" ? "Before: " : "After: "}
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{row.text}</span>
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="px-1.5 text-muted-foreground">
            A detail this view doesn&apos;t spell out.
          </li>
        ) : null}
      </ol>
      {same > 0 ? (
        <p className="px-1.5 text-xs text-muted-foreground">
          {same} {same === 1 ? "line" : "lines"} unchanged
        </p>
      ) : null}
    </div>
  );
}
