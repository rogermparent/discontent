import { mkdir, realpath } from "node:fs/promises";
import { recordsOf } from "../store/records";
import { directoryIsGitRepo, gitDirectory, readHeadCommit } from "./run";

/**
 * What a content directory is kept in: a git repository, or the database its
 * records are in (`store/records.ts`). Either way there is a folder for the
 * write lock and the undo notes, and a revision that moves when a save lands.
 */
export interface Home {
  /** Its real path, so that two spellings of one share one lock. */
  directory: string;
  git: boolean;
  /** HEAD, or the database's revision; `null` before the first. */
  head(): Promise<string | null>;
}

/** `null` for a plain folder, where a save is only the writing of files. */
export async function homeOf(contentDirectory: string): Promise<Home | null> {
  const records = recordsOf(contentDirectory);
  if (records) {
    await mkdir(records.directory, { recursive: true });
    return {
      directory: await realpath(records.directory),
      git: false,
      head: () => records.revision(),
    };
  }
  if (!(await directoryIsGitRepo(contentDirectory))) return null;
  return {
    directory: await gitDirectory(contentDirectory),
    git: true,
    head: () => readHeadCommit(contentDirectory),
  };
}
