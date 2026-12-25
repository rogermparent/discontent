/**
 * A shopping list now and as it would be, row by row ("Replace my shopping
 * list with …"): what stays, what stays with another amount, what goes and
 * what is new. Pure and browser-safe: the answer and the card share it.
 */

/** A row of one list, as `previewShoppingReplace` reads it. */
export interface ListRowNow {
  /** The ingredient it is ("flour"), whatever the amount. */
  key: string;
  text: string;
  checked?: true;
}

export type ListRowChange = "kept" | "amount" | "dropped" | "added";

export interface ListDiff {
  before: (ListRowNow & { change: ListRowChange })[];
  after: (ListRowNow & { change: ListRowChange })[];
  counts: Record<ListRowChange, number>;
}

export function listDiff(
  before: readonly ListRowNow[],
  after: readonly ListRowNow[],
): ListDiff {
  /* Each row pairs with one of the other list: the same words first, then
   * the same ingredient (a list that merges nothing has several of one). */
  const pairs = new Map<number, { at: number; change: "kept" | "amount" }>();
  const taken = new Set<number>();
  for (const change of ["kept", "amount"] as const) {
    before.forEach((row, index) => {
      if (pairs.has(index)) return;
      const at = after.findIndex(
        (each, other) =>
          !taken.has(other) &&
          each.key === row.key &&
          (change === "amount" || each.text === row.text),
      );
      if (at < 0) return;
      pairs.set(index, { at, change });
      taken.add(at);
    });
  }
  const back = new Map(
    [...pairs.values()].map((pair) => [pair.at, pair.change]),
  );
  const left = before.map((row, index) => ({
    ...row,
    change: pairs.get(index)?.change ?? ("dropped" as const),
  }));
  const right = after.map((row, index) => ({
    ...row,
    change: back.get(index) ?? ("added" as const),
  }));
  const count = (rows: readonly { change: ListRowChange }[], change: string) =>
    rows.filter((row) => row.change === change).length;
  return {
    before: left,
    after: right,
    counts: {
      kept: count(left, "kept"),
      amount: count(left, "amount"),
      dropped: count(left, "dropped"),
      added: count(right, "added"),
    },
  };
}

/** "9 new, 7 gone, 2 with another amount, 3 the same". */
export function listDiffWords({ counts }: Pick<ListDiff, "counts">): string {
  const parts = [
    counts.added ? `${counts.added} new` : "",
    counts.dropped ? `${counts.dropped} gone` : "",
    counts.amount ? `${counts.amount} with another amount` : "",
    counts.kept ? `${counts.kept} the same` : "",
  ].filter(Boolean);
  return parts.join(", ") || "nothing on either";
}
