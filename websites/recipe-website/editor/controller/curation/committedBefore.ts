/**
 * Whether something a device sends was written before: its id is the device's
 * own, so it names the file, and the repository's history has the file even
 * when it has been removed since. What makes a second sending safe, for the
 * shopping list's offline lines (64d) and the changes made away from home
 * (`docs/away-changes.md`).
 */
import path from "node:path";
import { contentGit } from "@discontent/cms/git/client";
import { ulidTime } from "@discontent/cms/util/ulid";
import type { CurationContext } from "./context";

/** An id a device mints for a change: a lowercase ULID. */
const CHANGE_ID = /^[0-9a-hjkmnp-tv-z]{26}$/;

export function isChangeId(id: string): boolean {
  return CHANGE_ID.test(id);
}

/**
 * How far before a device's id was minted the history is read for it: a
 * device clock a few days fast still finds the commit that added it.
 */
const CLIENT_ID_SLACK_MS = 7 * 24 * 60 * 60_000;

/**
 * The furthest back the history is ever read for a device's ids (69d
 * review): an id claiming to be older — a device clock far behind, or an
 * id made up — costs no longer a walk than this.
 */
const CLIENT_ID_MAX_LOOKBACK_MS = 90 * 24 * 60 * 60_000;

/** From when the history is read for what `ids` wrote. */
function sinceIds(ids: readonly string[]): string {
  const now = Date.now();
  const oldest = Math.min(...ids.map((id) => Math.min(ulidTime(id), now)));
  return new Date(
    Math.max(oldest - CLIENT_ID_SLACK_MS, now - CLIENT_ID_MAX_LOOKBACK_MS),
  ).toISOString();
}

/** The line a commit names a device's change by, where no file can. */
export function changeNote(id: unknown): string | undefined {
  return typeof id === "string" && isChangeId(id) ? `Change: ${id}` : undefined;
}

/** Whether a commit names the change `id` (`changeNote`). */
export async function namedBefore(
  ctx: Pick<CurationContext, "contentDirectory">,
  id: string,
): Promise<boolean> {
  try {
    const out = await contentGit({ baseDir: ctx.contentDirectory }).raw([
      "log",
      "--max-count=1",
      `--since=${sinceIds([id])}`,
      "--format=%H",
      "--fixed-strings",
      `--grep=${changeNote(id)}`,
    ]);
    return out.trim() !== "";
  } catch {
    return false;
  }
}

/**
 * Those of `ids` (ULIDs) whose file, `fileOf(id)` from the content
 * directory, the history has. Not a repository, or git failing: none.
 */
export async function committedBefore(
  ctx: Pick<CurationContext, "contentDirectory">,
  ids: readonly string[],
  fileOf: (id: string) => string,
): Promise<string[]> {
  if (ids.length === 0) return [];
  const since = sinceIds(ids);
  const byPath = new Map(
    ids.map((id) => [fileOf(id).split(path.sep).join("/"), id]),
  );
  try {
    const out = await contentGit({ baseDir: ctx.contentDirectory }).raw([
      "log",
      "--full-history",
      `--since=${since}`,
      "--format=",
      "--name-only",
      /* Paths as from the content directory, should it sit inside a repo. */
      "--relative",
      "--",
      ...byPath.keys(),
    ]);
    const seen = new Set(out.split("\n").map((line) => line.trim()));
    return [...byPath].flatMap(([file, id]) => (seen.has(file) ? [id] : []));
  } catch {
    return [];
  }
}
