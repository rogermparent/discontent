import { access } from "fs/promises";
import sharp from "sharp";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { resolveWithin } from "@discontent/cms/fs/resolveWithin";
import {
  clipsIn,
  darkOf,
  isClip,
  stillOf,
  type ClipFiles,
} from "../../components/View/clips";

/**
 * Which of a case study's clips, and their stills, are there to show.
 *
 * The text names its files and nothing checks them, so a page can be written
 * before its clips are made. This is how it tells the two apart. A still's size
 * comes along, so the page keeps the clip's place before either has loaded.
 */
export async function readClips(content?: string): Promise<ClipFiles> {
  const files = clipsIn(content ?? "")
    .flatMap((src) => [src, darkOf(src)])
    .flatMap((src) => [src, stillOf(src)]);
  const found = await Promise.all(
    files.map(async (src): Promise<[string, ClipFiles[string]][]> => {
      try {
        const path = resolveWithin(
          getContentDirectory(),
          decodeURIComponent(src.slice(1)),
          "clip",
        );
        await access(path);
        if (isClip(src)) return [[src, {}]];
        const { width, height } = await sharp(path)
          .metadata()
          .catch(() => ({ width: undefined, height: undefined }));
        return [[src, { width, height }]];
      } catch {
        /* Not made yet, or not a path of ours. */
        return [];
      }
    }),
  );
  return Object.fromEntries(found.flat());
}
