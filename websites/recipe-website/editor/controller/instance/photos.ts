/**
 * The photos a HEAD move brought, handed on to have their copies made: a save
 * or an import here, another process's write, a sync's merge or a push. The
 * watcher sees them all, so no write path needs to know about photos.
 */
import { contentGit } from "@discontent/cms/git/client";
import {
  PHOTO_UPLOADS,
  queueUploadCopies,
} from "recipe-website-common/controller/photoCopies";

export async function queueChangedPhotos(
  contentDirectory: string,
  from: string | null,
  to: string,
): Promise<void> {
  /* No commit to compare with: pages ask for what they show. */
  if (!from) return;
  try {
    const out = await contentGit({ baseDir: contentDirectory }).raw([
      "diff",
      "--name-only",
      /* A renamed recipe's photo is a new one: its copies go by its path. */
      "--no-renames",
      "--diff-filter=d",
      "-z",
      from,
      to,
      "--",
      ...PHOTO_UPLOADS.map((type) => `uploads/${type}`),
    ]);
    await queueUploadCopies(
      contentDirectory,
      String(out).split("\0").filter(Boolean),
    );
  } catch (error) {
    console.warn(
      "[photos] could not look for new photos:",
      error instanceof Error ? error.message : error,
    );
  }
}
