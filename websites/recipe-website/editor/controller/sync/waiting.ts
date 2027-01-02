/**
 * What is still waiting to reach the other editor, and since when: the
 * commits its remote-tracking ref lacks, and when the oldest was made.
 *
 * On the workstation git keeps that ref right, by every fetch and push. A
 * mirror neither fetches nor pushes: its workstation does both. So a mirror
 * notes here what its workstation is known to hold, and its own page then
 * counts what waits as the workstation's does.
 */
import { type SimpleGit } from "simple-git";
import type { WaitingChanges } from "@discontent/cms/git/syncState";
import { contentGit } from "@discontent/cms/git/client";

/** `undefined` when nothing waits, or nothing is known of the other side. */
export async function waitingFor(
  git: SimpleGit,
  ref: string,
): Promise<WaitingChanges | undefined> {
  const dates = String(
    await git.raw(["log", "--format=%cI", "HEAD", `^refs/remotes/${ref}`]),
  )
    .split("\n")
    .map((line) => Date.parse(line.trim()))
    .filter(Number.isFinite);
  if (dates.length === 0) return undefined;
  const since = dates.reduce((oldest, date) => Math.min(oldest, date));
  return { count: dates.length, since: new Date(since).toISOString() };
}

/**
 * On a mirror: its workstation holds `commit`. Moves the upstream's
 * remote-tracking ref there, forwards only. Never throws: a page that counts
 * too many is all that is lost.
 */
export async function noteWorkstationHolds(
  contentDirectory: string,
  commit: string,
): Promise<void> {
  try {
    const git = contentGit({ baseDir: contentDirectory });
    const ref = String(
      await git.raw(["rev-parse", "--symbolic-full-name", "@{upstream}"]),
    ).trim();
    if (!ref.startsWith("refs/remotes/")) return;
    const known = String(
      await git.raw(["rev-list", "--max-count=1", ref]).catch(() => ""),
    ).trim();
    if (known === commit) return;
    if (known) {
      const ahead = String(
        await git.raw(["rev-list", "--count", `${commit}..${ref}`]),
      ).trim();
      if (ahead !== "0") return;
    }
    await git.raw([
      "update-ref",
      "-m",
      "the workstation holds it",
      ref,
      commit,
    ]);
  } catch {
    /* No upstream, or not a commit here. */
  }
}

/**
 * The newest commit a push left at HEAD, by HEAD's own log. Only the
 * workstation pushes to a mirror, so it holds that commit.
 */
export async function lastReceived(
  contentDirectory: string,
): Promise<string | undefined> {
  try {
    const log = String(
      await contentGit({ baseDir: contentDirectory }).raw([
        "log",
        "--walk-reflogs",
        "--max-count=50",
        "--format=%H %gs",
        "HEAD",
      ]),
    );
    const push = log.split("\n").find((line) => /^\S+ push\b/.test(line));
    return push?.split(" ")[0];
  } catch {
    return undefined;
  }
}
