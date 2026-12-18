import type { TermTree } from "@discontent/cms/taxonomies/tree";
import type { GroupListEntry } from "./groupPaginationConfig";
import { latestYearPlans } from "./homepagePlans";
import { mergeTermRows, subtreeKeys } from "./tagVocabulary";

/**
 * Each holiday's plans for the homepage (66a, Roger 2026-12-18: "For each
 * holiday, show all plans tagged with that holiday made in the latest
 * year"). Server-side: it reads the term tree's subtrees, as `tag:` does
 * (43f) — a plan tagged `christmas-cookies` is a Christmas plan when that
 * term sits under `christmas`, and a plan carrying an alias's tag counts.
 *
 * - `filed`: every group filed under the holiday's subtree, newest first;
 * - `plans` / `year`: those of the latest year any is in
 *   (`latestYearPlans`), newest first.
 */
export function holidayPlans({
  tree,
  holidays,
  groupRows,
}: {
  tree: TermTree | null | undefined;
  holidays: readonly string[];
  /** The groups' by-term map: a key's carriers. */
  groupRows: (key: string) => readonly GroupListEntry[] | undefined;
}): Array<{ filed: GroupListEntry[]; plans: GroupListEntry[]; year?: number }> {
  return holidays.map((slug) => {
    const filed = mergeTermRows(
      subtreeKeys(tree, slug).map((key) => groupRows(key)),
    );
    return { filed, ...latestYearPlans(filed) };
  });
}

/** The holidays (of `holidays`) a plan is filed under, by `holidayPlans`' `filed`. */
export function holidaysOfPlan(
  slug: string,
  holidays: readonly string[],
  filed: ReadonlyArray<readonly GroupListEntry[]>,
): string[] {
  return holidays.filter((_, index) =>
    filed[index]?.some((group) => group.slug === slug),
  );
}
