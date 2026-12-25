"use server";

/**
 * The `/git` page's server actions.
 *
 * Since 23d the `simple-git` reads and the push live in
 * `controller/curation/git.ts`, which is plain Node and therefore reachable
 * from a route handler, the CLI and the MCP registry (T22). What stays here is
 * what only a *page* needs: the `auth()` gate, `revalidatePath("/git")`, and
 * the fetch/pull/sync/merge/conflict flows, which are interactive by nature
 * (D22). Since 27b agents have their own fetch and pull (`gitFetch`,
 * `gitPull`), which never leave a merge half-done; resolving a conflict stays
 * the page's, because that is a person's job.
 *
 * Every path below that moves the tree rebuilds **every** index
 * (`rebuildAllIndexes`, epic-27 D2). They used to rebuild recipes and featured
 * only, which left groups, term records and pages describing the tree from
 * before the pull.
 *
 * Since 34d (epic 34 D6) every action that writes the work tree, the index or
 * HEAD holds the repository's write lock together with its rebuild — see
 * `locked` — and network (fetch, push) stays outside it.
 *
 * The wrappers below are deliberately shape-preserving: `getCommitDiff` still
 * answers with its error *as the diff string* and `getCommitLogPage` still
 * swallows failures into an empty page, because the components render those
 * values directly and `git.spec.ts` is the gate that says so.
 */
import { isMirror, mirrorRefusal } from "recipe-website-common/config/role";
import { auth } from "@/auth";
import { revalidatePath } from "next/cache";
import { SimpleGit } from "simple-git";
import { contentGit } from "@discontent/cms/git/client";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  directoryIsGitRepo,
  commitContentChanges,
  flushPendingIndex,
} from "@discontent/cms/git/commit";
import {
  RepositoryBusyError,
  withWriteLock,
} from "@discontent/cms/git/writeLock";
import { readContext } from "../apiContext";
import type { CurationContext } from "../curation/context";
import { CurationError } from "../curation/errors";
import {
  gitLog,
  gitPush,
  gitShow,
  gitStatus,
  indexFreshness,
  mergeInProgress,
} from "../curation/git";
import { rebuildAllIndexes } from "./index";
import { join } from "node:path";
import { writeJsonAtomic } from "@discontent/cms/fs/atomicWrite";
import {
  ConflictChoiceError,
  mergeBoth,
  type Side,
} from "../sync/conflictMerge";
import { keepSide } from "../sync/keepSide";
import { stageText } from "../sync/conflicts";
import { readDirections } from "../sync/view";
import {
  commitPhoto,
  commitTitle,
  contentNames,
  namedLabelForPath,
} from "../curation/historyNames";
import type {
  CommitLogPage,
  CommitSummary,
  SyncStatus,
} from "../../src/app/(editor)/(settings)/git/types";

const LOG_PAGE_SIZE = 30;
const MERGE_COMMIT_MESSAGE = "Merge remote content";

function getGit(contentDirectory: string): SimpleGit {
  return contentGit({ baseDir: contentDirectory });
}

/**
 * The curation context these actions read with.
 *
 * No `author`: the two actions that commit (`commitMerge`,
 * `commitWorkingChanges`) pass the session's email themselves, and everything
 * delegated here either reads or pushes.
 */
function readCtx(): CurationContext {
  return readContext();
}

function normalizeError(e: unknown): string {
  if (
    e &&
    typeof e === "object" &&
    "message" in e &&
    typeof (e as { message: unknown }).message === "string"
  ) {
    return (e as { message: string }).message;
  }
  return String(e);
}

/**
 * Read the cheap sync status for the page. Auth is enforced by the route.
 * 47h: the history and the conflicted files say names, not slugs and ids
 * (`historyNames.ts`) — the page's view only; `git_status` is unchanged.
 */
export async function getSyncStatus(): Promise<SyncStatus> {
  const ctx = readCtx();
  const status = await gitStatus(ctx);
  const names = contentNames(ctx.contentDirectory);
  const [log, conflicted] = await Promise.all([
    titledCommits(status.log, names),
    Promise.all(
      status.merge.conflicted.map(async (file) => ({
        ...file,
        label: await namedLabelForPath(file.path, names),
      })),
    ),
  ]);
  return { ...status, log, merge: { ...status.merge, conflicted } };
}

/** Each commit with its `title`, its subject in names (47h), and its photo (71h). */
async function titledCommits(
  commits: CommitSummary[],
  names: ReturnType<typeof contentNames>,
): Promise<CommitSummary[]> {
  return Promise.all(
    commits.map(async (commit) => {
      const [title, photo] = await Promise.all([
        commitTitle(commit.message, names),
        commitPhoto(commit.message, names),
      ]);
      return {
        ...commit,
        ...(title === commit.message ? {} : { title }),
        ...(photo ? { photo } : {}),
      };
    }),
  );
}

/**
 * Whether the indexes describe HEAD, for the stale-index banner (27b/D3).
 *
 * Its own read rather than `getSyncStatus().indexStale`: the banner reads
 * only this (it was on Settings → Maintenance too, until 48d moved that
 * page's rebuilds into Sync & upkeep).
 */
export async function getIndexFreshness() {
  return indexFreshness(readCtx());
}

/**
 * "Rebuild indexes", on the banner and in the Search indexes row: every index
 * from every file, which also stamps HEAD. It is the repair for lists that are
 * wrong while the stamp says they are right, so it never settles for the
 * records git says changed.
 *
 * Auth-gated here because it is a form action a page renders; `/git` is
 * revalidated so the banner goes away on the next render.
 */
export async function rebuildIndexesAction(): Promise<void> {
  const session = await auth();
  if (!session?.user?.email) return;
  try {
    await rebuildAllIndexes();
  } catch (error) {
    /*
     * A form action with no message slot: a write holding the lock past the
     * wait (34d, `busy`) leaves the banner up for another click, rather than
     * throwing the page into its error boundary.
     */
    if (!(error instanceof RepositoryBusyError)) throw error;
    console.warn(`[git] rebuild skipped: ${error.message}`);
    return;
  }
  revalidatePath("/git");
}

async function doFetch(git: SimpleGit, remote?: string): Promise<void> {
  const args = ["fetch", "--prune"];
  if (remote) args.push(remote);
  await git.raw(args);
}

/**
 * Run `fn` under the content repository's write lock (34d, epic 34 D6): every
 * page action below that writes the work tree, the index or HEAD — the merge
 * half of a pull, a conflict resolution, the merge commit, an abort, "Commit
 * working changes" — together with the rebuild that follows it. A write in
 * another process (the CLI, MCP, a script) waits for it rather than landing
 * files mid-merge; one that waits too long gets `busy`, and so does this
 * action, whose message then names the holder.
 */
function locked<T>(
  contentDirectory: string,
  op: string,
  fn: () => Promise<T>,
): Promise<T> {
  return withWriteLock(contentDirectory, op, fn);
}

/**
 * `git pull --no-rebase --no-edit`, in its two halves (34d): the fetch over
 * the network, unlocked, then the merge and the rebuild under the write lock.
 *
 * `--no-rebase` was not a preference, it is what made the old single `git
 * pull` deterministic. A bare `git pull` consults the *user's* `pull.rebase`:
 * unset, git ≥2.34 refuses divergent branches outright ("you need to specify
 * how to reconcile them"); set to true, it rebases. Either way the merge this
 * UI is built around never happens — `mergeInProgress` stays false, the
 * conflict resolver never appears, and `merge --abort` has nothing to abort.
 * Fetch-then-`merge` keeps that (it passed locally only because the
 * developer's global config happened to say `pull.rebase=false`; in a
 * container with no git config, three conflict-resolution tests failed on an
 * empty page).
 *
 * **What is merged is pinned right after the fetch:** the upstream's sha, or
 * `FETCH_HEAD`'s for a named remote without one (as `git pull <remote>
 * <branch>` merges), read before the lock is waited for. A fetch that another
 * caller runs meanwhile rewrites `FETCH_HEAD` and moves the remote-tracking
 * refs; the merge still takes what this pull fetched, and under the lock the
 * branch is checked to be the one the fetch was for. The merge message names
 * the ref, as `git pull` would.
 *
 * **A mirror only fast-forwards** (epic 28, D1): its merge is `--ff-only`, so
 * commits of its own that landed after the action's unlocked `ahead` check
 * make it fail cleanly rather than merge.
 *
 * Unlike the agents' `gitPull`, a conflict is left in place for the page's
 * resolver — the lock is released with `MERGE_HEAD` present, and every engine
 * write refuses (`dirty_tree`) until it is committed or aborted.
 */
async function doPull(
  git: SimpleGit,
  contentDirectory: string,
  remote?: string,
): Promise<{ conflict: boolean; error?: string }> {
  let sha: string;
  let label: string;
  let branch: string | null;
  try {
    const status = await git.status();
    branch = status.current;
    if (status.tracking) {
      await git.raw(["fetch", "--prune"]);
      sha = String(
        await git.raw(["rev-parse", "--verify", "@{upstream}^{commit}"]),
      ).trim();
      label = `remote-tracking branch '${status.tracking}'`;
    } else if (remote && status.current) {
      await git.raw(["fetch", remote, status.current]);
      sha = String(
        await git.raw(["rev-parse", "--verify", "FETCH_HEAD^{commit}"]),
      ).trim();
      label = `branch '${status.current}' of ${remote}`;
    } else {
      return {
        conflict: false,
        error:
          "No upstream configured. Choose a remote and use “Set upstream & push” first.",
      };
    }
  } catch (e) {
    return { conflict: false, error: normalizeError(e) };
  }

  return locked(contentDirectory, "git pull (Git page)", async () => {
    try {
      /* Committed paths the shared index is behind on would block the merge. */
      await flushPendingIndex(contentDirectory);
      const now = (await git.status()).current;
      if (now !== branch) {
        return {
          conflict: false,
          error: `The branch changed during the fetch (${branch ?? "detached"} → ${now ?? "detached"}), so nothing was merged. Pull again.`,
        };
      }
      await git.raw([
        "merge",
        "--no-edit",
        ...(isMirror() ? ["--ff-only"] : []),
        "-m",
        `Merge ${label}`,
        sha,
      ]);
      /*
       * A conflicted merge can *resolve*: git prints the CONFLICT lines on
       * stdout and exits 1, and `simple-git`'s `raw` only rejects on stderr
       * (epic-27 T3). So ask the repository, or the rebuild below runs over
       * files full of conflict markers.
       */
      if (await mergeInProgress(contentDirectory)) return { conflict: true };
    } catch (e) {
      const inMerge = await mergeInProgress(contentDirectory);
      const status = await git.status().catch(() => null);
      if (inMerge || (status && status.conflicted.length > 0)) {
        return { conflict: true };
      }
      return { conflict: false, error: normalizeError(e) };
    }
    await rebuildAllIndexes({ onlyChanged: true });
    return { conflict: false };
  });
}

/**
 * The push seat, as a string-or-null the form action renders.
 *
 * `gitPush` owns the contract now (D22), including the "Push rejected" sentence
 * — which arrives as a `git_conflict` `CurationError` whose message is that
 * same sentence, so the panel's copy is unchanged.
 */
async function doPush({
  remote,
  setUpstream,
}: {
  remote?: string;
  setUpstream?: boolean;
}): Promise<string | null> {
  try {
    await gitPush(readCtx(), { remote, setUpstream });
    return null;
  } catch (e) {
    return e instanceof CurationError ? e.message : normalizeError(e);
  }
}

async function doSync(
  git: SimpleGit,
  contentDirectory: string,
  remote?: string,
): Promise<string | null> {
  try {
    await doFetch(git, remote);
  } catch (e) {
    return normalizeError(e);
  }

  let status = await git.status();
  if (!status.tracking && !remote) {
    return "No upstream configured. Choose a remote and use “Set upstream & push”.";
  }

  if (status.behind > 0 || (!status.tracking && remote)) {
    /* The merge rebuilds every index, under the same lock. */
    const result = await doPull(git, contentDirectory, remote);
    if (result.error) return result.error;
    if (result.conflict) {
      // Stop here — the conflict resolver renders on reload.
      revalidatePath("/git");
      return null;
    }
  }

  if (await mergeInProgress(contentDirectory)) {
    return null;
  }

  status = await git.status();
  if (status.ahead > 0 || !status.tracking) {
    const error = await doPush({ remote });
    if (error) return error;
  }
  return null;
}

/** Primary sync entry point. Reads `command` and `remote` from the form. */
export async function remoteCommandAction(
  _previousState: string | null,
  formData: FormData,
): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.email) {
    return "Authentication required";
  }

  const contentDirectory = getContentDirectory();
  if (!(await directoryIsGitRepo(contentDirectory))) {
    return "Content directory is not a Git repository.";
  }

  const command = formData.get("command");
  const remote = (formData.get("remote") as string) || undefined;
  const git = getGit(contentDirectory);

  /*
   * A mirror (epic 28, D1/D2) fetches and fast-forwards; it never pushes and
   * never merges — the workstation does both. The page hides these buttons;
   * this is the guard.
   */
  if (isMirror()) {
    if (
      command === "push" ||
      command === "pushSetUpstream" ||
      command === "sync"
    ) {
      return mirrorRefusal("pushing and syncing");
    }
    if (command === "pull" && (await git.status()).ahead > 0) {
      return mirrorRefusal("merging this mirror's own changes");
    }
  }

  try {
    switch (command) {
      case "fetch":
        await doFetch(git, remote);
        break;
      case "pull": {
        const result = await doPull(git, contentDirectory, remote);
        if (result.error) return result.error;
        if (result.conflict) {
          revalidatePath("/git");
          return null;
        }
        break;
      }
      case "push": {
        const error = await doPush({ remote });
        if (error) return error;
        break;
      }
      case "pushSetUpstream": {
        const error = await doPush({ remote, setUpstream: true });
        if (error) return error;
        break;
      }
      case "sync": {
        const error = await doSync(git, contentDirectory, remote);
        if (error) return error;
        break;
      }
      default:
        return `Invalid command: ${String(command)}`;
    }
  } catch (e) {
    return normalizeError(e);
  }

  revalidatePath("/git");
  return null;
}

export async function resolveConflict(
  _previousState: string | null,
  formData: FormData,
): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.email) {
    return "Authentication required";
  }

  const path = formData.get("path");
  const choice = formData.get("choice");
  if (typeof path !== "string" || !path) {
    return "Invalid file path";
  }
  if (choice !== "ours" && choice !== "theirs" && choice !== "both") {
    return "Invalid resolution choice";
  }

  const contentDirectory = getContentDirectory();
  if (!(await directoryIsGitRepo(contentDirectory))) {
    return "Content directory is not a Git repository.";
  }

  try {
    const git = getGit(contentDirectory);
    const refusal = await locked(
      contentDirectory,
      `resolve conflict: ${path}`,
      async () => {
        /* Only a file the merge left conflicted, never a path the form
         * merely names: keeping a deletion removes it. */
        if (!(await git.status()).conflicted.includes(path)) {
          return "That file isn't waiting for a choice.";
        }
        if (choice !== "both") {
          await keepSide(git, contentDirectory, path, choice);
          return null;
        }
        /* 48d (Dd4): both sides' changes, field by field, from git's own
         * three stages of the file. */
        const picks: Record<string, Side> = {};
        for (const [key, value] of formData.entries()) {
          if (!key.startsWith("pick:")) continue;
          if (value === "ours" || value === "theirs") {
            picks[key.slice("pick:".length)] = value;
          }
        }
        const [base, ours, theirs] = await Promise.all([
          stageText(git, 1, path),
          stageText(git, 2, path),
          stageText(git, 3, path),
        ]);
        let merged;
        try {
          merged = mergeBoth(base, ours, theirs, picks);
        } catch (error) {
          if (error instanceof ConflictChoiceError) return error.message;
          throw error;
        }
        await writeJsonAtomic(
          join(/*turbopackIgnore: true*/ contentDirectory, path),
          merged,
          { spaces: 2 },
        );
        await git.add(path);
        return null;
      },
    );
    if (refusal) return refusal;
  } catch (e) {
    return normalizeError(e);
  }

  revalidatePath("/git");
  return null;
}

export async function commitMerge(
  _previousState: string | null,
  _formData: FormData,
): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.email) {
    return "Authentication required";
  }
  const { email } = session.user;

  const contentDirectory = getContentDirectory();
  const git = getGit(contentDirectory);
  let refusal: string | null = null;
  try {
    /*
     * A raw `git commit` through the shared index — a merge commit needs
     * `MERGE_HEAD`, which the engine's private-index commits refuse — so it
     * and the rebuild after it hold the write lock (34c's "For 34d").
     */
    refusal = await locked(contentDirectory, "commit merge", async () => {
      if (!(await mergeInProgress(contentDirectory))) {
        return "No merge in progress.";
      }
      const status = await git.status();
      if (status.conflicted.length > 0) {
        return "Resolve all conflicts before completing the merge.";
      }
      await git.commit(MERGE_COMMIT_MESSAGE, {
        "--author": `${email} <${email}>`,
      });
      await rebuildAllIndexes({ onlyChanged: true });
      return null;
    });
  } catch (e) {
    return normalizeError(e);
  }
  if (refusal) return refusal;

  revalidatePath("/git");
  return null;
}

export async function abortMerge(
  _previousState: string | null,
  _formData: FormData,
): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.email) {
    return "Authentication required";
  }

  const contentDirectory = getContentDirectory();
  if (!(await directoryIsGitRepo(contentDirectory))) {
    return "Content directory is not a Git repository.";
  }

  try {
    await locked(contentDirectory, "abort merge", async () => {
      await getGit(contentDirectory).raw(["merge", "--abort"]);
      await rebuildAllIndexes({ onlyChanged: true });
    });
  } catch (e) {
    return normalizeError(e);
  }

  revalidatePath("/git");
  return null;
}

export async function commitWorkingChanges(
  _previousState: string | null,
  _formData: FormData,
): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.email) {
    return "Authentication required";
  }
  const { email } = session.user;

  const contentDirectory = getContentDirectory();
  if (!(await directoryIsGitRepo(contentDirectory))) {
    return "Content directory is not a Git repository.";
  }

  try {
    /*
     * The commit takes the lock itself; holding it here too keeps the rebuild
     * in the same scope, so it indexes exactly the tree that was committed.
     */
    await locked(contentDirectory, "commit working changes", async () => {
      await commitContentChanges(
        "Commit working changes",
        { name: email, email },
        undefined,
        contentDirectory,
      );
      /* Every record: these edits were made around the engine, and the commit
       * moved the stamp past them. */
      await rebuildAllIndexes();
    });
  } catch (e) {
    return normalizeError(e);
  }

  revalidatePath("/git");
  return null;
}

export async function getCommitDiff(hash: string): Promise<string> {
  const session = await auth();
  if (!session?.user?.email) {
    return "Authentication required";
  }
  if (!/^[0-9a-f]{7,40}$/i.test(hash)) {
    return "Invalid commit hash";
  }

  const contentDirectory = getContentDirectory();
  if (!(await directoryIsGitRepo(contentDirectory))) {
    return "Content directory is not a Git repository.";
  }

  try {
    /* Truncation, marker included, is `gitShow`'s (D19/D22). */
    return (await gitShow({ contentDirectory }, hash)).diff;
  } catch (e) {
    return e instanceof CurationError ? e.message : normalizeError(e);
  }
}

export async function getCommitLogPage(offset: number): Promise<CommitLogPage> {
  const session = await auth();
  if (!session?.user?.email) {
    return { commits: [], hasMore: false };
  }

  const contentDirectory = getContentDirectory();
  if (!(await directoryIsGitRepo(contentDirectory))) {
    return { commits: [], hasMore: false };
  }

  try {
    const { commits, hasMore } = await gitLog(
      { contentDirectory },
      { limit: LOG_PAGE_SIZE, offset },
    );
    /*
     * The entries' `files` are dropped rather than forwarded: the log list does
     * not render them, and they would ride every "Load more" over the RSC wire.
     */
    const titled = await titledCommits(
      commits.map(({ hash, message, author_name, date }) => ({
        hash,
        message,
        author_name,
        date,
      })),
      contentNames(contentDirectory),
    );
    /* 48d: which way each went, as the first page's (`readSyncView`). */
    const directions = await readDirections(contentDirectory, titled).catch(
      () => ({}),
    );
    return { commits: titled, hasMore, directions };
  } catch {
    return { commits: [], hasMore: false };
  }
}
