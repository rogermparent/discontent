/**
 * 62m: a batch of links in words — the count line, each state's word, the
 * order the rows show in. Pure, no I/O: the batch page runs it in the
 * browser on what its server actions read.
 */
import type {
  LinkBatchCounts,
  LinkBatchItem,
  LinkBatchStatus,
  LinkState,
} from "./curation/linkBatchStore";

/** Each state as a row's chip says it. */
export const LINK_STATE_WORDS: Readonly<Record<LinkState, string>> = {
  waiting: "Waiting",
  importing: "Importing…",
  imported: "Imported",
  "needs-you": "Needs you",
  failed: "Failed",
  existing: "Already here",
  skipped: "Skipped",
};

/**
 * The rows' order: what needs the person first (held, then failed), then
 * what moves (importing, waiting), then what is settled — each group in
 * the order pasted.
 */
export const LINK_ROW_ORDER: readonly LinkState[] = [
  "needs-you",
  "failed",
  "importing",
  "waiting",
  "imported",
  "existing",
  "skipped",
];

export function orderedLinks(items: readonly LinkBatchItem[]): LinkBatchItem[] {
  const rank = (state: LinkState) => LINK_ROW_ORDER.indexOf(state);
  return [...items].sort(
    (left, right) => rank(left.state) - rank(right.state) || left.n - right.n,
  );
}

/**
 * The count line: "12 imported · 3 need you · 1 failed · 2 already here ·
 * 1 skipped · 4 waiting" — the parts that are not zero, importing counted
 * with waiting's place ("1 importing").
 */
export function countLine(counts: LinkBatchCounts): string {
  const parts = [
    counts.imported ? `${counts.imported} imported` : undefined,
    counts.needsYou
      ? `${counts.needsYou} need${counts.needsYou === 1 ? "s" : ""} you`
      : undefined,
    counts.failed ? `${counts.failed} failed` : undefined,
    counts.existing ? `${counts.existing} already here` : undefined,
    counts.skipped ? `${counts.skipped} skipped` : undefined,
    counts.importing ? `${counts.importing} importing` : undefined,
    counts.waiting ? `${counts.waiting} waiting` : undefined,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "No links";
}

/** What the batch is doing, in a line beside its count. */
export function batchStatusWords(
  status: LinkBatchStatus,
  counts: LinkBatchCounts,
): string {
  switch (status) {
    case "running":
      return "Importing in turn — it goes on if you leave this page.";
    case "stopping":
      return "Stopping after the link being read…";
    case "stopped":
      return counts.waiting
        ? `Stopped — ${counts.waiting} link${counts.waiting === 1 ? "" : "s"} still to import.`
        : "Stopped.";
    case "done":
      return counts.needsYou
        ? `Done — ${counts.needsYou} link${counts.needsYou === 1 ? " needs" : "s need"} you.`
        : "Done.";
  }
}

/** A link's short name before it is read: its host and path. */
export function linkLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/$/, "");
    return `${parsed.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return url;
  }
}
