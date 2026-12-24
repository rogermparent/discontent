/**
 * "Re-read tags" (71d; Roger on epic 63: "Make it so it's okay to make a
 * mistake and re parse later"): what the editor answers and takes, and the
 * rules of the dialog over it. Pure, so a test can pin them. The reading
 * itself is the terminal's (`recipes retag`, 65b), behind the editor's
 * server actions.
 */

/** One tag to put on or take off, and why, in words. */
export interface RereadChange {
  tag: string;
  why: string;
}

/** A recipe whose tags read differently now. */
export interface RereadRow {
  slug: string;
  name: string;
  /** Tags it lacks: ticked to start with. */
  add: RereadChange[];
  /**
   * Tags it carries and reads against. A tag keeps no record of who added
   * it, so these start unticked: taking one off is always a person's choice.
   */
  doubts: RereadChange[];
}

export interface RereadPreview {
  /** How many recipes were read. */
  read: number;
  /** Only the recipes with something to change. */
  recipes: RereadRow[];
  /** Slugs that could not be read (deleted since, or a broken file). */
  unread: string[];
}

/** The ticked changes of one recipe, as a save sends them. */
export interface RereadPick {
  slug: string;
  add: string[];
  remove: string[];
}

export interface RereadSaved {
  ok: true;
  /** The recipes written, in one commit. */
  updated: string[];
  /**
   * Ticked changes left out: the recipe is gone, or it changed since it was
   * read and no longer reads that way.
   */
  skipped: number;
}

/** The two server actions, passed down by the editor's pages. */
export interface RereadTags {
  preview: (slugs: string[]) => Promise<RereadPreview | { error: string }>;
  save: (picks: RereadPick[]) => Promise<RereadSaved | { error: string }>;
}

/** The most recipes one press reads (as many as a selection's link holds). */
export const REREAD_MAX = 500;

/** A change's key among the ticks. */
export function changeKey(
  slug: string,
  kind: "add" | "remove",
  tag: string,
): string {
  return `${slug} ${kind} ${tag}`;
}

/** What starts ticked: every tag to add, no tag to take off. */
export function startingTicks(rows: readonly RereadRow[]): Set<string> {
  return new Set(
    rows.flatMap((row) =>
      row.add.map((change) => changeKey(row.slug, "add", change.tag)),
    ),
  );
}

/** The ticked changes, by recipe; a recipe with none ticked is left out. */
export function pickedChanges(
  rows: readonly RereadRow[],
  ticks: ReadonlySet<string>,
): RereadPick[] {
  const picks: RereadPick[] = [];
  for (const row of rows) {
    const ticked = (kind: "add" | "remove", changes: RereadChange[]) =>
      changes
        .map((change) => change.tag)
        .filter((tag) => ticks.has(changeKey(row.slug, kind, tag)));
    const add = ticked("add", row.add);
    const remove = ticked("remove", row.doubts);
    if (add.length + remove.length > 0) {
      picks.push({ slug: row.slug, add, remove });
    }
  }
  return picks;
}

/** How many tags a save would put on and take off. */
export function changeCount(picks: readonly RereadPick[]): number {
  return picks.reduce(
    (total, pick) => total + pick.add.length + pick.remove.length,
    0,
  );
}

const recipes = (n: number) => `${n} ${n === 1 ? "recipe" : "recipes"}`;

/**
 * What a read found: "Nothing to change." for one recipe, "2 of 12 recipes
 * read differently." for several.
 */
export function previewSummary(preview: RereadPreview): string {
  const { read, recipes: rows, unread } = preview;
  const lost =
    unread.length > 0
      ? ` ${recipes(unread.length)} couldn’t be read: ${unread.join(", ")}.`
      : "";
  if (read === 0) return lost.trim();
  if (rows.length === 0) {
    return `Nothing to change${read > 1 ? ` in ${recipes(read)}` : ""}.${lost}`;
  }
  if (read === 1) return lost.trim();
  return `${rows.length} of ${recipes(read)} ${rows.length === 1 ? "reads" : "read"} differently.${lost}`;
}

/** What a save did: "Changed the tags of 3 recipes." */
export function savedSummary(saved: RereadSaved): string {
  const done =
    saved.updated.length > 0
      ? `Changed the tags of ${recipes(saved.updated.length)}.`
      : "No tags were changed.";
  if (saved.skipped === 0) return done;
  return `${done} ${saved.skipped} ${saved.skipped === 1 ? "change was" : "changes were"} left out, because the recipe changed since it was read.`;
}
