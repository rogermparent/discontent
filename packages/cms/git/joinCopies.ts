/**
 * Joining two copies of a site that were both changed: a merge that works
 * record by record, not line by line.
 *
 * Git joins two copies well when they changed different files, which is most
 * of the time here since each record is a file of its own. When both changed
 * one record it compares lines, and stops at two changes that have nothing to
 * do with each other because they sit next to each other in the file. So a
 * record both sides changed is always joined by its fields
 * (`content/mergeRecord.ts`), whatever git makes of it, and only a field both
 * changed differently, or a record one side deleted and the other changed, is
 * left for a person.
 *
 * ## Nothing half done
 *
 * The joined tree is made beside the working copy (`git merge-tree`, then a
 * private index), committed with both sides as its parents, and only then
 * brought in, as a fast-forward. So there is never a merge in progress to
 * finish or abort: a clash, a refusal or a crash before the last step leaves
 * the repository exactly as it was. The last step is git's own checkout, which
 * refuses to write over a file someone changed by hand.
 *
 * It does not touch the lists. Whoever joins brings them up to date
 * afterwards, inside the same write lock (`syncCopies.ts` does both).
 *
 * ## Not done
 *
 * - A record that one side renamed and the other changed reads as deleted and
 *   changed, so it asks.
 * - Keeping a record the other side deleted does not bring back the pictures
 *   that were deleted with it.
 */
import { rm } from "node:fs/promises";
import { join, posix } from "node:path";
import {
  mergeBoth,
  planConflict,
  type FieldClash,
  type JsonObject,
  type MergeRules,
  type Side,
} from "../content/mergeRecord";
import { isContentSlug } from "../content/slugShape";
import type { AnyContentTypeConfig } from "../content/types";
import { ulid } from "../util/ulid";
import { assertNoMergeInProgress, flushPendingIndex } from "./commit";
import { readObjects } from "./objects";
import { GitCommandError, gitDirectory, readHeadCommit, runGit } from "./run";
import { withWriteLock } from "./writeLock";

/** Something both sides changed that only a person can settle. */
export interface JoinClash {
  /** The file, from the repository's top: how a choice names it. */
  path: string;
  /** The record it holds; absent for a file that is no record. */
  contentType?: string;
  slug?: string;
  /** The fields to pick a side for. Empty: one side for the whole file. */
  fields: FieldClash[];
  /** The side that deleted it, while the other changed it. */
  deletedBy?: Side;
  /** The record on each side, where it is one there. */
  ours?: JsonObject;
  theirs?: JsonObject;
}

/** For each clash's path: a side for all of it, or one for each field. */
export type JoinChoices = Record<string, Side | Record<string, Side>>;

export type JoinResult =
  /** The other side has nothing this one lacks. */
  | { state: "same"; head: string }
  /** Both sides' changes are here. `commits` came in from the other. */
  | { state: "joined"; head: string; commits: number; forward: boolean }
  /** Nothing was changed: these need `choices`. */
  | { state: "clash"; clashes: JoinClash[] };

/** Why two copies could not be joined, for the person who asked. */
export class JoinRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JoinRefusal";
  }
}

export interface JoinOptions {
  /** What to join: a commit, a branch, a remote's branch already fetched. */
  theirs: string;
  /** The site's record types, whose files are joined by field. */
  types: readonly AnyContentTypeConfig[];
  choices?: JoinChoices;
  author?: { name: string; email: string };
  message?: string;
}

/** Join `theirs` into the branch this copy is on. */
export function joinCopies(
  contentDirectory: string,
  options: JoinOptions,
): Promise<JoinResult> {
  return withWriteLock(contentDirectory, `join ${options.theirs}`, async () => {
    await assertNoMergeInProgress(contentDirectory);
    return joinLocked(contentDirectory, options);
  });
}

const nul = (text: string) => text.split("\0").filter(Boolean);

async function changedPaths(cwd: string, from: string, to: string) {
  return new Set(
    nul(
      await runGit(cwd, [
        "diff",
        "--name-only",
        "--no-renames",
        "-z",
        from,
        to,
      ]),
    ),
  );
}

async function joinLocked(
  contentDirectory: string,
  { theirs: ref, types, choices = {}, author, message }: JoinOptions,
): Promise<JoinResult> {
  const git = (...args: string[]) => runGit(contentDirectory, args);
  const theirs = (
    await git(
      "rev-parse",
      "--verify",
      "-q",
      "--end-of-options",
      `${ref}^{commit}`,
    )
  ).trim();
  const ours = await readHeadCommit(contentDirectory);
  const count = async (range: string) =>
    Number((await git("rev-list", "--count", range)).trim());

  if (!ours) {
    await bringIn(contentDirectory, theirs);
    return {
      state: "joined",
      head: theirs,
      commits: await count(theirs),
      forward: true,
    };
  }
  const commits = await count(`${ours}..${theirs}`);
  if (commits === 0) return { state: "same", head: ours };
  if ((await count(`${theirs}..${ours}`)) === 0) {
    await bringIn(contentDirectory, theirs);
    return { state: "joined", head: theirs, commits, forward: true };
  }

  const base = (
    await runGit(contentDirectory, ["merge-base", ours, theirs], {
      accept: [1],
    })
  ).trim();
  if (!base) {
    throw new JoinRefusal(
      "These two copies never had anything in common, so they can't be joined.",
    );
  }
  /* What git makes of it: the tree, then the files it stopped at. */
  const [tree, ...stopped] = nul(
    await runGit(
      contentDirectory,
      [
        "-c",
        "merge.renames=false",
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        "-z",
        ours,
        theirs,
      ],
      { accept: [1] },
    ),
  );
  const [mine, other] = await Promise.all([
    changedPaths(contentDirectory, base, ours),
    changedPaths(contentDirectory, base, theirs),
  ]);
  const both = [...mine].filter((path) => other.has(path));
  const paths = [
    ...new Set([...stopped, ...both.filter((path) => recordAt(types, path))]),
  ].sort();
  const texts = await readObjects(
    contentDirectory,
    paths.flatMap((path) => [base, ours, theirs].map((at) => `${at}:${path}`)),
  );

  const clashes: JoinClash[] = [];
  const settled = new Map<string, Settled>();
  paths.forEach((path, index) => {
    const found = settle(
      { path, record: recordAt(types, path) },
      texts.slice(index * 3, index * 3 + 3),
      choices[path],
    );
    if ("fields" in found) clashes.push(found);
    else settled.set(path, found);
  });
  if (clashes.length > 0) return { state: "clash", clashes };

  const head = await commitJoined(contentDirectory, {
    tree,
    settled,
    ours,
    theirs,
    author,
    message: message ?? "Join two copies",
  });
  await bringIn(contentDirectory, head);
  return { state: "joined", head, commits, forward: false };
}

/* --- one file --------------------------------------------------------------- */

interface FoundRecord {
  config: AnyContentTypeConfig;
  slug: string;
}

/** Which record's data file `path` is, if it is one. */
function recordAt(
  types: readonly AnyContentTypeConfig[],
  path: string,
): FoundRecord | undefined {
  for (const config of types) {
    const slug = posix.basename(posix.dirname(path));
    if (
      isContentSlug(slug) &&
      path === posix.join(config.dataDirectory, slug, config.dataFilename)
    ) {
      return { config, slug };
    }
  }
  return undefined;
}

/** What a file becomes: new text, one side's own file, or nothing. */
type Settled = { text: string } | { side: Side };

function parsed(text: string | undefined): JsonObject | undefined {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as JsonObject)
      : undefined;
  } catch {
    return undefined;
  }
}

function settle(
  { path, record }: { path: string; record?: FoundRecord },
  [base, ours, theirs]: (string | undefined)[],
  choice: Side | Record<string, Side> | undefined,
): Settled | JoinClash {
  if (ours === theirs) return { side: "ours" };
  if (ours === base) return { side: "theirs" };
  if (theirs === base) return { side: "ours" };
  if (choice === "ours" || choice === "theirs") return { side: choice };

  const clash: JoinClash = {
    path,
    ...(record
      ? { contentType: record.config.contentType, slug: record.slug }
      : {}),
    fields: [],
    ...(ours === undefined ? { deletedBy: "ours" as const } : {}),
    ...(theirs === undefined ? { deletedBy: "theirs" as const } : {}),
    ours: parsed(ours),
    theirs: parsed(theirs),
  };
  if (!record || !clash.ours || !clash.theirs) return clash;
  /* Added on both sides: they agree on nothing yet but that it exists. */
  const from = parsed(base) ? base : "{}";
  const rules: MergeRules = {
    sets: new Set((record.config.taxonomies ?? []).map(({ field }) => field)),
  };
  const { clashes } = planConflict(from, ours, theirs, rules);
  if (clashes.some(({ field }) => !choice?.[field])) {
    return { ...clash, fields: clashes };
  }
  const merged = mergeBoth(from, ours, theirs, choice ?? {}, rules);
  return { text: `${JSON.stringify(merged, null, 2)}\n` };
}

/* --- the commit ------------------------------------------------------------- */

async function commitJoined(
  contentDirectory: string,
  {
    tree,
    settled,
    ours,
    theirs,
    author,
    message,
  }: {
    tree: string;
    settled: ReadonlyMap<string, Settled>;
    ours: string;
    theirs: string;
    author?: { name: string; email: string };
    message: string;
  },
): Promise<string> {
  let joined = tree;
  if (settled.size > 0) {
    const index = join(
      await gitDirectory(contentDirectory),
      `discontent-index-${ulid()}`,
    );
    const env = { GIT_INDEX_FILE: index };
    try {
      await runGit(contentDirectory, ["read-tree", tree], { env });
      const lines: string[] = [];
      for (const [path, found] of settled) {
        /* The conflicted text git may have left there goes first. */
        lines.push(`0 ${"0".repeat(tree.length)}\t${path}`);
        if ("text" in found) {
          const blob = await runGit(
            contentDirectory,
            ["hash-object", "-w", "--stdin"],
            { input: found.text },
          );
          lines.push(`100644 ${blob.trim()}\t${path}`);
          continue;
        }
        const kept = nul(
          await runGit(contentDirectory, [
            "ls-tree",
            "-z",
            found.side === "ours" ? ours : theirs,
            "--",
            path,
          ]),
        )[0];
        const entry = /^(\d+) blob ([0-9a-f]+)\t/.exec(kept ?? "");
        if (entry) lines.push(`${entry[1]} ${entry[2]}\t${path}`);
      }
      await runGit(contentDirectory, ["update-index", "-z", "--index-info"], {
        env,
        input: `${lines.join("\0")}\0`,
      });
      joined = (await runGit(contentDirectory, ["write-tree"], { env })).trim();
    } finally {
      await rm(index, { force: true });
    }
  }
  return (
    await runGit(
      contentDirectory,
      ["commit-tree", joined, "-p", ours, "-p", theirs, "-F", "-"],
      {
        input: message,
        env: author
          ? { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email }
          : undefined,
      },
    )
  ).trim();
}

/** Move the branch and the working copy forward to `commit`. */
async function bringIn(
  contentDirectory: string,
  commit: string,
): Promise<void> {
  await flushPendingIndex(contentDirectory);
  try {
    await runGit(contentDirectory, ["merge", "--ff-only", "-q", commit]);
  } catch (error) {
    if (!(error instanceof GitCommandError)) throw error;
    throw new JoinRefusal(
      "Files here were changed outside the app, so the other copy's changes were left where they are. Save or undo those first.",
    );
  }
}
