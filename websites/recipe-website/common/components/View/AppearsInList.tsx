import { useId } from "react";
import Link from "next/link";
import { Badge } from "@discontent/component-library/components/ui/badge";
import type { AppearsInEntry } from "../../controller/groupAggregateConfigs";
import { groupKindLabel } from "../../util/groupKindLabel";

/**
 * The list itself, given the entries — synchronous, so both the recipe page's
 * block and the group page's (23c) render the same markup and answer to the
 * same testids.
 *
 * Split out rather than parameterised by a reader, because the two callers
 * differ only in *which* aggregate they read and both are async server
 * components; a component that took a reader would be the same split with the
 * seam in a worse place.
 *
 * Renders nothing at all for an empty list, including the `null` an unfolded
 * aggregate answers with — a content directory predating the aggregate has to
 * read as "in no group", not as an empty section with a heading and nothing
 * under it.
 */
export function AppearsInList({
  groups,
}: {
  groups?: AppearsInEntry[] | null;
}) {
  /* Two pages side by side may each have one. */
  const heading = useId();
  if (!groups || groups.length === 0) return null;

  return (
    <section
      data-testid="appears-in"
      aria-labelledby={heading}
      className="container mx-auto p-2 print:hidden"
    >
      <h2 id={heading} className="mb-2 font-display text-lg font-semibold">
        Appears in
      </h2>
      <ul className="flex flex-col flex-nowrap gap-2">
        {groups.map((group, index) => (
          <li
            /*
             * By position: a meal plan may list this member twice, under two
             * labels, and both lines are real.
             */
            key={`${index}-${group.slug}`}
            data-testid="appears-in-item"
            className="flex flex-row flex-wrap items-center gap-2 text-sm"
          >
            <Link
              href={`/group/${group.slug}`}
              className="text-primary hover:underline"
            >
              {group.name}
            </Link>
            <Badge variant="secondary">{groupKindLabel(group.kind)}</Badge>
            {group.label && (
              <span className="text-muted-foreground">{group.label}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
