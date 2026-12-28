import { readJson } from "fs-extra";

import { contentVersion } from "@discontent/cms/content/contentVersion";
import {
  ContentChangedError,
  ContentGoneError,
} from "@discontent/cms/content/errors";
import { saveFiles } from "@discontent/cms/content/saveFiles";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { getMenuDirectory, getMenuFilePath } from "./filesystemDirectories";
import type { Menu } from "./types";

/*
 * Menus are in no list (`filesystemDirectories.ts` says why), so they are saved
 * as the plain files they are: whole or not at all, in one commit.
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
  await saveFiles(
    { contentDirectory, author, message: commitMessage },
    async ({ writeJson }) => {
      if (expectVersion !== undefined) {
        const stored: unknown = await readJson(file).catch(() => undefined);
        if (stored === undefined) throw new ContentGoneError(slug);
        const version = contentVersion(stored);
        if (version !== expectVersion) {
          throw new ContentChangedError(slug, version, stored);
        }
      }
      await writeJson(file, menu, { spaces: 2 });
    },
  );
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
  await saveFiles(
    { contentDirectory, author, message: commitMessage },
    ({ remove }) => remove(getMenuDirectory(slug, contentDirectory)),
  );
}
