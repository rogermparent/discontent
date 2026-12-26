/** One row of a before → after view. */
export interface DiffRow {
  kind: "same" | "removed" | "added";
  text: string;
}

/**
 * The lines of `before` and `after` in order, each kept, removed or added —
 * a longest-common-subsequence diff, so a line changed in place shows as
 * the old line removed and the new one added beside it. Long lists past
 * the table's bound are shown removed whole, then added whole.
 */
export function lineDiff(
  before: readonly string[],
  after: readonly string[],
): DiffRow[] {
  const n = before.length;
  const m = after.length;
  if (n * m > 250_000) {
    return [
      ...before.map((text) => ({ kind: "removed" as const, text })),
      ...after.map((text) => ({ kind: "added" as const, text })),
    ];
  }
  /* lengths[i][j]: the common run of before[i..] and after[j..]. */
  const lengths: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lengths[i][j] =
        before[i] === after[j]
          ? lengths[i + 1][j + 1] + 1
          : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      rows.push({ kind: "same", text: before[i] });
      i += 1;
      j += 1;
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      rows.push({ kind: "removed", text: before[i] });
      i += 1;
    } else {
      rows.push({ kind: "added", text: after[j] });
      j += 1;
    }
  }
  for (; i < n; i += 1) rows.push({ kind: "removed", text: before[i] });
  for (; j < m; j += 1) rows.push({ kind: "added", text: after[j] });
  return rows;
}
