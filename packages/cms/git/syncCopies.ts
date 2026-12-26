/**
 * Keeping a site's copies the same: bring in what the shared repository has,
 * join it with what changed here, and send the outcome back.
 *
 * Every copy is a whole repository with its whole history, and none is the
 * main one. The shared one is only where they meet: a bare repository in a
 * folder both reach, or at a host. A copy that can't reach it carries on, and
 * the next sync brings the two together (`joinCopies.ts`).
 *
 * The recipe editor has a sync of its own (`controller/curation/sync.ts`), with
 * mirrors, media and jobs. This is the part any site can use.
 */
import { catchUpIndexes, noteFullRebuild } from "../content/catchUpIndexes";
import { rebuildIndex } from "../content/rebuildIndex";
import type { AnyContentTypeConfig, ContentTypeConfig } from "../content/types";
import { computeIndexVersion } from "./indexStamp";
import { joinCopies, type JoinClash, type JoinOptions } from "./joinCopies";
import { GitCommandError, readHeadCommit, runGit } from "./run";
import { withWriteLock } from "./writeLock";

export type SyncCopiesResult =
  /** Both sides are the same now. */
  | { state: "synced"; head: string; brought: number; sent: number }
  /** Nothing moved: these need `choices`. */
  | { state: "clash"; clashes: JoinClash[] }
  /** The shared repository didn't answer. Changes here are safe, and wait. */
  | { state: "unreachable"; message: string };

export interface SyncCopiesOptions extends Omit<JoinOptions, "theirs"> {
  /** The git remote both copies share. */
  remote?: string;
  /** How long to wait for it. */
  timeoutMs?: number;
}

/** Another copy sent first, this many times in a row: give up for now. */
const TRIES = 4;

const NO_PROMPT = { GIT_TERMINAL_PROMPT: "0" };

/** `git remote`'s names. */
export async function hasRemote(
  contentDirectory: string,
  remote = "origin",
): Promise<boolean> {
  return (await runGit(contentDirectory, ["remote"]))
    .split("\n")
    .includes(remote);
}

/** Saves made here that the shared repository doesn't have yet. */
export async function countUnsent(
  contentDirectory: string,
  remote = "origin",
): Promise<number> {
  const branch = await branchOf(contentDirectory);
  const seen = `refs/remotes/${remote}/${branch}`;
  const args = (await refExists(contentDirectory, seen))
    ? [`${seen}..HEAD`]
    : ["HEAD"];
  return Number(
    (await runGit(contentDirectory, ["rev-list", "--count", ...args])).trim(),
  );
}

async function branchOf(contentDirectory: string): Promise<string> {
  return (
    await runGit(contentDirectory, ["symbolic-ref", "--short", "HEAD"])
  ).trim();
}

async function refExists(contentDirectory: string, ref: string) {
  const found = await runGit(contentDirectory, [
    "for-each-ref",
    "--format=%(refname)",
    ref,
  ]);
  return found.trim() === ref;
}

/**
 * Bring this copy and the shared repository together.
 *
 * What goes over the network is outside the write lock, so a slow connection
 * never holds up a save here. Joining, and bringing the lists up to date with
 * what came in, are one hold.
 */
export async function syncCopies(
  contentDirectory: string,
  {
    remote = "origin",
    timeoutMs = 20_000,
    types,
    ...options
  }: SyncCopiesOptions,
): Promise<SyncCopiesResult> {
  const network = (args: string[]) =>
    runGit(contentDirectory, args, { env: NO_PROMPT, timeoutMs });
  const branch = await branchOf(contentDirectory);
  const theirs = `refs/remotes/${remote}/${branch}`;
  let brought = 0;
  for (let attempt = 1; ; attempt++) {
    try {
      await network(["fetch", "-q", "--no-tags", "--prune", remote]);
    } catch (error) {
      return { state: "unreachable", message: said(error) };
    }
    /* A shared repository nobody has sent to yet has no branch. */
    if (await refExists(contentDirectory, theirs)) {
      const joined = await withWriteLock(
        contentDirectory,
        `sync with ${remote}`,
        async () => {
          const result = await joinCopies(contentDirectory, {
            ...options,
            types,
            theirs,
          });
          if (result.state === "joined") {
            await freshLists(contentDirectory, types);
          }
          return result;
        },
      );
      if (joined.state === "clash") return joined;
      if (joined.state === "joined") brought += joined.commits;
    }
    const head = await readHeadCommit(contentDirectory);
    if (!head) return { state: "synced", head: "", brought, sent: 0 };
    const sent = await countUnsent(contentDirectory, remote);
    if (sent === 0) return { state: "synced", head, brought, sent };
    try {
      /* The commit just joined, not whatever HEAD is by then. */
      await network(["push", "-q", remote, `${head}:refs/heads/${branch}`]);
      return { state: "synced", head, brought, sent };
    } catch (error) {
      /* Another copy got there first: take its changes in, and try again. */
      if (attempt >= TRIES) {
        return { state: "unreachable", message: said(error) };
      }
    }
  }
}

function said(error: unknown): string {
  if (error instanceof GitCommandError) {
    return error.stderr.trim().split("\n")[0] || error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Every list as the records now are, reading only what changed when it can. */
async function freshLists(
  contentDirectory: string,
  types: readonly AnyContentTypeConfig[],
): Promise<void> {
  const version = computeIndexVersion(types);
  const caught = await catchUpIndexes({ types, contentDirectory, version });
  if (caught.caughtUp) return;
  const head = await readHeadCommit(contentDirectory);
  for (const config of types) {
    await rebuildIndex({
      config: config as unknown as ContentTypeConfig,
      contentDirectory,
      cascadeDependents: false,
    });
  }
  await noteFullRebuild({ types, contentDirectory, version, head });
}
