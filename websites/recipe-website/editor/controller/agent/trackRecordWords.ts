/**
 * The curator's track record in words and sums (R34), for its history page.
 * Its own module, with no file code, so a client component can import it.
 */

export const RECORD_KINDS = [
  "recipes",
  "plans",
  "tags",
  "ready",
  "shopping",
  "shelf",
  "homepage",
  "other",
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** How a held change ended (`trackRecord.ts` says what each is). */
export const RECORD_VERDICTS = [
  "kept",
  "changed",
  "skipped",
  "auto",
  "failed",
] as const;
export type RecordVerdict = (typeof RECORD_VERDICTS)[number];

export type RecordCounts = Partial<Record<RecordVerdict, number>>;

export interface TrackRecord {
  /** Newest first. */
  months: { month: string; kinds: Partial<Record<RecordKind, RecordCounts>> }[];
  /** The day of the oldest decision counted (YYYY-MM-DD). */
  since?: string;
}

export const RECORD_LABELS: Readonly<Record<RecordKind, string>> = {
  recipes: "New recipes",
  plans: "Meal plans",
  tags: "Tags",
  ready: "Ready to cook",
  shopping: "Shopping list",
  shelf: "What's on hand",
  homepage: "Homepage",
  other: "Other changes",
};

/** Two counts added, or a list of them. */
export function sumCounts(list: readonly RecordCounts[]): RecordCounts {
  const out: RecordCounts = {};
  for (const counts of list) {
    for (const verdict of RECORD_VERDICTS) {
      const n = counts[verdict];
      if (n) out[verdict] = (out[verdict] ?? 0) + n;
    }
  }
  return out;
}

/** Those a person decided: kept, changed or skipped. */
export function decided(counts: RecordCounts): number {
  return (counts.kept ?? 0) + (counts.changed ?? 0) + (counts.skipped ?? 0);
}

/** Every month's counts, by kind; kinds with none left out. */
export function recordByKind(
  record: TrackRecord,
): { kind: RecordKind; counts: RecordCounts }[] {
  return RECORD_KINDS.flatMap((kind) => {
    const counts = sumCounts(
      record.months.flatMap((month) => month.kinds[kind] ?? []),
    );
    return Object.keys(counts).length > 0 ? [{ kind, counts }] : [];
  });
}

/** One month's counts, every kind. */
export function monthCounts(
  month: TrackRecord["months"][number],
): RecordCounts {
  return sumCounts(Object.values(month.kinds));
}

/** "Kept 30, changed 4, skipped 8": those there are. */
export function countWords(counts: RecordCounts): string {
  const parts = (["kept", "changed", "skipped"] as const).flatMap((verdict) =>
    counts[verdict] ? [`${verdict} ${counts[verdict]}`] : [],
  );
  const said = parts.join(", ");
  return said ? `${said[0].toUpperCase()}${said.slice(1)}` : "None decided";
}

/** "You kept 30 of the 42 changes the curator offered, changed 4 and skipped 8." */
export function recordSentence(counts: RecordCounts): string {
  const all = decided(counts);
  if (all === 0)
    return "You have not decided on any of the curator's changes yet.";
  const kept = counts.kept ?? 0;
  const rest = [
    ...(counts.changed ? [`changed ${counts.changed} first`] : []),
    ...(counts.skipped ? [`skipped ${counts.skipped}`] : []),
  ];
  const lead =
    kept === all
      ? all === 1
        ? "You kept the one change the curator offered"
        : all === 2
          ? "You kept both changes the curator offered"
          : `You kept all ${all} changes the curator offered`
      : `You kept ${kept === 0 ? "none" : kept} of the ${all} change${all === 1 ? "" : "s"} the curator offered${rest.length > 0 ? `${rest.length === 1 ? " and" : ","} ${rest.join(" and ")}` : ""}`;
  return `${lead}.`;
}

/** What it did unasked, and what could not be saved, when there is any. */
export function asideWords(counts: RecordCounts): string | undefined {
  const auto = counts.auto ?? 0;
  const failed = counts.failed ?? 0;
  const parts = [
    ...(auto > 0
      ? [
          `It imported ${auto} recipe${auto === 1 ? "" : "s"} on its own, from the sites you prefer.`,
        ]
      : []),
    ...(failed > 0 ? [`${failed} could not be saved.`] : []),
  ];
  return parts.length > 0 ? parts.join(" ") : undefined;
}
