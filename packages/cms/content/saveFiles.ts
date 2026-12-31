import { lstat } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { getContentDirectory } from "../fs/getContentDirectory";
import { writeFileAtomic, writeJsonAtomic } from "../fs/atomicWrite";
import { resolveWithin } from "../fs/resolveWithin";
import {
  assertNoMergeInProgress,
  commitContentChanges,
  type CommitAuthor,
} from "../git/commit";
import { allOrNothing, removeFolder } from "../git/journal";
import { withWriteLock } from "../git/writeLock";

/**
 * A change to files that are in no list: a menu, what's on hand. Paths are the
 * content directory's own, or absolute ones inside it.
 */
export interface FileChanges {
  /** The commit's subject, where only the change itself knows it. */
  message: string;
  write(path: string, data: string | Uint8Array): Promise<void>;
  /** `JSON.stringify` and a newline. */
  writeJson(
    path: string,
    data: unknown,
    options?: { spaces?: number },
  ): Promise<void>;
  /** A file, or a folder with all that is in it. Fine if there is none. */
  remove(path: string): Promise<void>;
}

export interface SaveFilesOptions {
  contentDirectory?: string;
  author?: CommitAuthor;
  /** The commit's subject, and what the write lock says is going on. */
  message: string;
  /**
   * For a save that is part of a bigger one: no commit, and the paths it
   * touched go here for the one its caller makes, inside the same lock.
   */
  batch?: { paths: string[] };
}

/**
 * Save files that belong to no content type with what `createContent` and
 * `updateContent` promise for the ones that do:
 *
 * - **One writer at a time.** `change` runs under the write lock, so what it
 *   reads is still so when it writes. Read there, not before.
 * - **All or nothing.** If it throws, or the commit fails, every file is as it
 *   was; if the process dies, the next write puts them back.
 * - **One commit** of exactly the files it touched, or none if it touched
 *   none. Refused while a merge is under way, before anything is written.
 *
 * Outside a git repository the files are just written.
 */
export async function saveFiles<T>(
  {
    contentDirectory = getContentDirectory(),
    author,
    message,
    batch,
  }: SaveFilesOptions,
  change: (files: FileChanges) => Promise<T>,
): Promise<T> {
  const base = resolve(/*turbopackIgnore: true*/ contentDirectory);
  return withWriteLock(contentDirectory, message, async () => {
    await assertNoMergeInProgress(contentDirectory);
    return allOrNothing(contentDirectory, async () => {
      const touched = new Set<string>();
      const touch = (path: string) => {
        const file = resolveWithin(base, path);
        if (file === base) throw new Error("Name a file to save.");
        touched.add(relative(base, file));
        return file;
      };
      const files: FileChanges = {
        message,
        write: (path, data) => writeFileAtomic(touch(path), data),
        writeJson: (path, data, options) =>
          writeJsonAtomic(touch(path), data, options),
        async remove(path) {
          const target = touch(path);
          const found = await lstat(target).catch(() => undefined);
          if (found) await removeFolder(target);
        },
      };
      const result = await change(files);
      if (batch) batch.paths.push(...touched);
      else if (touched.size > 0) {
        await commitContentChanges(
          files.message,
          author,
          [...touched],
          contentDirectory,
        );
      }
      return result;
    });
  });
}
