import { access } from "fs/promises";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { resolveWithin } from "@discontent/cms/fs/resolveWithin";
import { clipsIn, stillOf } from "../../components/View/clips";

/**
 * Which of a case study's clips, and their stills, are there to show.
 *
 * The text names its files and nothing checks them, so a page can be written
 * before its clips are made. This is how it tells the two apart.
 */
export async function readClips(content?: string): Promise<string[]> {
  const files = clipsIn(content ?? "").flatMap((src) => [src, stillOf(src)]);
  const found = await Promise.all(
    files.map(async (src) => {
      try {
        const path = decodeURIComponent(src.slice(1));
        await access(resolveWithin(getContentDirectory(), path, "clip"));
        return [src];
      } catch {
        /* Not made yet, or not a path of ours. */
        return [];
      }
    }),
  );
  return found.flat();
}
