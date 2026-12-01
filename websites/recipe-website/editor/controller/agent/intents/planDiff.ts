/**
 * 56c: what replacing a plan's list would do — each dish kept, added or
 * dropped — for the replace answer and `/curator`'s Before/After card. Pure
 * and browser-safe: the card imports it.
 *
 * A row is its recipe (or nested plan) by slug; a label or a scale that
 * changes keeps the dish ("kept"), since the card shows both lists whole.
 */

/** A row as the comparison reads it: a recipe's slug, or a nested plan's. */
export interface DiffRow {
  slug: string;
  name?: string;
  /** A nested plan's row (`group`), not a recipe's. */
  sub?: boolean;
}

export type RowChange = "kept" | "added" | "dropped";

const key = (row: DiffRow) => `${row.sub ? "group" : "recipe"}:${row.slug}`;

/**
 * How each Before row and each After row fares: Before rows are kept or
 * dropped, After rows kept or added — in their own orders — with the counts.
 */
export function planDiff(
  before: readonly DiffRow[],
  after: readonly DiffRow[],
): {
  before: RowChange[];
  after: RowChange[];
  kept: number;
  added: number;
  dropped: number;
} {
  const was = new Set(before.map(key));
  const now = new Set(after.map(key));
  const beforeMarks = before.map((row): RowChange =>
    now.has(key(row)) ? "kept" : "dropped",
  );
  const afterMarks = after.map((row): RowChange =>
    was.has(key(row)) ? "kept" : "added",
  );
  return {
    before: beforeMarks,
    after: afterMarks,
    kept: afterMarks.filter((mark) => mark === "kept").length,
    added: afterMarks.filter((mark) => mark === "added").length,
    dropped: beforeMarks.filter((mark) => mark === "dropped").length,
  };
}

/** "2 kept, 1 added, 3 dropped" — the parts that are not zero, or "nothing changes". */
export function diffWords(diff: {
  kept: number;
  added: number;
  dropped: number;
}): string {
  const parts = [
    diff.kept ? `${diff.kept} kept` : "",
    diff.added ? `${diff.added} added` : "",
    diff.dropped ? `${diff.dropped} dropped` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "nothing changes";
}

/**
 * 56c review 1: a plan's items as keys, in order — a recipe's slug, a
 * nested plan's `group:<slug>` — from `group_get`'s `items` (or a group's
 * own). What Replace held against, and what the review reads again.
 */
export function planItemKeys(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((each): string[] => {
    if (!each || typeof each !== "object") return [];
    const item = each as Record<string, unknown>;
    if (typeof item.group === "string" && item.group) {
      return [`group:${item.group}`];
    }
    return typeof item.recipe === "string" && item.recipe ? [item.recipe] : [];
  });
}

/** Whether two key lists are the same items in the same order. */
export function sameItemKeys(
  a: readonly string[],
  b: readonly string[],
): boolean {
  return a.length === b.length && a.every((key, index) => key === b[index]);
}
