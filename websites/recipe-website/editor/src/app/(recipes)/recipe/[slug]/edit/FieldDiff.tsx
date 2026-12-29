import { cn } from "@discontent/component-library/lib/utils";
import type { DiffRow } from "recipe-website-common/util/editRequest";

/** A field's before → after, line by line. */
export function FieldDiff({
  rows,
  title = "Before → after",
}: {
  rows: readonly DiffRow[];
  title?: string;
}) {
  return (
    <details open={rows.length <= 12}>
      <summary className="cursor-pointer text-sm text-muted-foreground">
        {title}
      </summary>
      <ol className="mt-1 flex flex-col gap-0.5 font-mono text-[0.8125rem] leading-5">
        {rows.map((row, index) => (
          <li
            key={index}
            className={cn(
              "flex gap-2 rounded-sm px-1.5",
              row.kind === "removed" && "bg-destructive/10 line-through",
              row.kind === "added" && "bg-primary/10",
              row.kind === "same" && "text-muted-foreground",
            )}
          >
            <span aria-hidden className="w-3 shrink-0">
              {row.kind === "removed" ? "−" : row.kind === "added" ? "+" : ""}
            </span>
            <span className="sr-only">
              {row.kind === "removed"
                ? "Before: "
                : row.kind === "added"
                  ? "After: "
                  : "Unchanged: "}
            </span>
            <span className="min-w-0 break-words">{row.text || "(empty)"}</span>
          </li>
        ))}
      </ol>
      {rows.some((row) => row.text.includes("<Multiplyable")) ? (
        <p className="mt-1 text-xs text-muted-foreground">
          A number written as {'<Multiplyable baseNumber="2" />'} scales with
          the recipe.
        </p>
      ) : null}
    </details>
  );
}
