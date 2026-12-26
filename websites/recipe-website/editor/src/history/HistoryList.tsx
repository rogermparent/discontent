import Link from "next/link";
import { Badge } from "@discontent/component-library/components/ui/badge";
import { Button } from "@discontent/component-library/components/ui/button";
import { ChangeList } from "@discontent/component-library/components/History/ChangeList";
import { SavedAt } from "@discontent/component-library/components/History/SavedAt";
import type {
  HistoryRow,
  RecipeHistory,
} from "recipe-editor/controller/recipeHistory";

function Version({ slug, row }: { slug: string; row: HistoryRow }) {
  return (
    <li
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
      data-testid="recipe-version"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="flex-1 text-base font-semibold">
          <SavedAt at={row.at} />
        </h2>
        {row.current ? (
          <Badge variant="secondary">As it is now</Badge>
        ) : (
          <Button asChild size="sm" variant="outline" className="min-h-10">
            <Link href={`/recipe/${slug}/history?version=${row.commit}`}>
              Go back to this
              <span className="sr-only">
                : <SavedAt at={row.at} />
              </span>
            </Link>
          </Button>
        )}
      </div>
      {row.how || row.by ? (
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {[row.how, row.by && `by ${row.by}`].filter(Boolean).join(" ")}
        </p>
      ) : null}
      {row.changes.length > 0 ? (
        <ChangeList changes={row.changes} />
      ) : (
        <p className="text-sm">The oldest version kept.</p>
      )}
    </li>
  );
}

/** Every version of a recipe, newest first, with what each save changed. */
export function HistoryList({
  slug,
  history,
}: {
  slug: string;
  history: RecipeHistory;
}) {
  if (history.rows.length === 0) {
    return <p>No earlier versions are kept for this recipe.</p>;
  }
  return (
    <>
      <ol className="flex flex-col gap-3">
        {history.rows.map((row) => (
          <Version key={row.commit} slug={slug} row={row} />
        ))}
      </ol>
      {history.more ? (
        <Button asChild variant="outline" className="mt-4 min-h-10">
          <Link href={`/recipe/${slug}/history?show=all`}>
            Show older versions
          </Link>
        </Button>
      ) : null}
    </>
  );
}
