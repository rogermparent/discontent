import { readJson, remove } from "fs-extra";
import { relative } from "path";

import {
  ContentChangedError,
  ContentGoneError,
} from "@discontent/cms/content/errors";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import { writeJsonAtomic } from "@discontent/cms/fs/atomicWrite";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  assertNoMergeInProgress,
  commitContentChanges,
} from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { getMenuDirectory, getMenuFilePath } from "./filesystemDirectories";
import type { Menu } from "./types";

/*
 * Menus aren't on the content pipeline (`filesystemDirectories.ts` says why),
 * so these are its two promises kept by hand: one writer at a time, and a
 * commit of exactly what was written when the content is a git repository.
 */

interface MenuWriteOptions {
  contentDirectory?: string;
  author?: { name: string; email: string };
  commitMessage?: string;
}

/** Store a menu; writing one that doesn't exist yet creates it. */
export async function writeMenu(
  slug: string,
  menu: Menu,
  {
    contentDirectory = getContentDirectory(),
    author,
    commitMessage = `Update menu: ${slug}`,
    expectVersion,
  }: MenuWriteOptions & {
    /** Refuse unless this is the version stored (`contentVersion`). */
    expectVersion?: string;
  } = {},
): Promise<void> {
  const file = getMenuFilePath(getMenuDirectory(slug, contentDirectory));
  await withWriteLock(contentDirectory, `menu ${slug}`, async () => {
    await assertNoMergeInProgress(contentDirectory);
    if (expectVersion !== undefined) {
      const stored: unknown = await readJson(file).catch(() => undefined);
      if (stored === undefined) throw new ContentGoneError(slug);
      const version = contentVersion(stored);
      if (version !== expectVersion) {
        throw new ContentChangedError(slug, version, stored);
      }
    }
    await writeJsonAtomic(file, menu, { spaces: 2 });
    await commitContentChanges(
      commitMessage,
      author,
      [relative(contentDirectory, file)],
      contentDirectory,
    );
  });
}

/** Remove a menu and whatever is beside it. */
export async function removeMenu(
  slug: string,
  {
    contentDirectory = getContentDirectory(),
    author,
    commitMessage = `Delete menu: ${slug}`,
  }: MenuWriteOptions = {},
): Promise<void> {
  const directory = getMenuDirectory(slug, contentDirectory);
  await withWriteLock(contentDirectory, `delete menu ${slug}`, async () => {
    await assertNoMergeInProgress(contentDirectory);
    await remove(directory);
    await commitContentChanges(
      commitMessage,
      author,
      [relative(contentDirectory, directory)],
      contentDirectory,
    );
  });
}
