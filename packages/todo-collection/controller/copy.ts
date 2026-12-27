/**
 * This copy of the lists: a folder that is a git repository of its own, whose
 * saves carry its owner's name, and which may be offline.
 */
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { freshenIndexes } from "@discontent/cms/content/freshenIndexes";
import { startHistory } from "@discontent/cms/git/keepHistory";
import {
  directoryIsGitRepo,
  gitDirectory,
  readHeadCommit,
} from "@discontent/cms/git/run";
import {
  countUnsent,
  hasRemote,
  syncCopies,
  type SyncCopiesOptions,
} from "@discontent/cms/git/syncCopies";
import { pathExists } from "fs-extra";
import { todoTypes } from "./config";

/** Where a change is made, and in whose name. */
export interface TodoPlace {
  contentDirectory: string;
  /** `at` is when they changed it, for a change that waited to be sent. */
  author: { name: string; email: string; at?: number };
}

/** The first save makes the folder a repository, so no save is ever left out. */
export async function ensureCopy({
  contentDirectory,
  author,
}: TodoPlace): Promise<string> {
  if (!(await directoryIsGitRepo(contentDirectory))) {
    await startHistory(contentDirectory, {
      ignore: derivedContentPaths(todoTypes),
      committer: author.name,
      author,
    });
  }
  await freshenIndexes(todoTypes, contentDirectory);
  return contentDirectory;
}

/* In the git directory: it is about this copy, so it is never sent. */
async function offlineFile(directory: string) {
  return path.join(await gitDirectory(directory), "todo-offline");
}

export interface CopyState {
  /** There is another copy to sync with. */
  shared: boolean;
  offline: boolean;
  /** Saves the others don't have yet. */
  unsent: number;
  /** The save this was read at. */
  head: string | null;
}

export async function readCopyState(directory: string): Promise<CopyState> {
  if (!(await directoryIsGitRepo(directory))) {
    return { shared: false, offline: false, unsent: 0, head: null };
  }
  const [head, shared, offline] = await Promise.all([
    readHeadCommit(directory),
    hasRemote(directory),
    offlineFile(directory).then((file) => pathExists(file)),
  ]);
  const unsent = shared && head ? await countUnsent(directory) : 0;
  return { shared, offline, unsent, head };
}

export async function setCopyOffline(
  place: TodoPlace,
  offline: boolean,
): Promise<void> {
  const file = await offlineFile(await ensureCopy(place));
  if (offline) await writeFile(file, "");
  else await rm(file, { force: true });
}

export async function syncCopy(
  { contentDirectory, author }: TodoPlace,
  choices?: SyncCopiesOptions["choices"],
) {
  return syncCopies(contentDirectory, {
    types: todoTypes,
    author,
    choices,
    message: "Join two copies",
  });
}
