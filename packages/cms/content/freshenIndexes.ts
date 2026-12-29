import {
  computeIndexVersion,
  readHead,
  readIndexFreshness,
} from "../git/indexStamp";
import { withWriteLock } from "../git/writeLock";
import { catchUpIndexes, noteFullRebuild } from "./catchUpIndexes";
import { rebuildIndex } from "./rebuildIndex";
import type { AnyContentTypeConfig, ContentTypeConfig } from "./types";

/**
 * Make every list say what the records say now: after a sync, in a fresh
 * clone (which has the records and no lists), or once new code reads them
 * another way. It reads only what changed when it can, and where the lists are
 * right already it reads two small files and stops, so a site may ask before
 * it draws a page. Answers whether there was anything to do.
 */
export async function freshenIndexes(
  types: readonly AnyContentTypeConfig[],
  contentDirectory: string,
): Promise<boolean> {
  const version = computeIndexVersion(types);
  const behind = async () => {
    const found = await readIndexFreshness(contentDirectory, { version });
    return found.stale || found.versionStale;
  };
  if (!(await behind())) return false;
  return withWriteLock(contentDirectory, "freshen the indexes", async () => {
    /* A save that was under way when it looked has finished by now. */
    if (!(await behind())) return false;
    const caught = await catchUpIndexes({ types, contentDirectory, version });
    if (caught.caughtUp) return true;
    const head = await readHead(contentDirectory);
    for (const config of types) {
      await rebuildIndex({
        config: config as unknown as ContentTypeConfig,
        contentDirectory,
        cascadeDependents: false,
      });
    }
    await noteFullRebuild({ types, contentDirectory, version, head });
    return true;
  });
}
