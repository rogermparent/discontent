import { randomUUID } from "node:crypto";
import { rename, utimes } from "node:fs/promises";
import { dirname } from "path";
import { ensureDir, remove, stat } from "fs-extra";
import sharp from "sharp";

interface ImageResizeProps {
  srcPath: string;
  srcMtime: Date;
  width: number;
  quality: number;
  resultPath: string;
}

/**
 * How these files are made. Raise it when a change should remake the ones on
 * disk; each is remade once, when a page next asks for it.
 *
 * 2: photos upright, and no width narrower than it says. Before, one `sharp`
 * object made every width and kept the last width it was given: an 800 px
 * photo's 1200 file was 640 px wide.
 */
const MAKER_VERSION = 2;

/**
 * A finished file's modification time: its photo's, less the version in
 * seconds. It says which photo and which maker the file came from, with no
 * second file to keep beside each one. Earlier than the photo's, which no
 * file of the first maker is: those were kept only while newer than it.
 */
function finishedTime(srcMtime: Date): Date {
  return new Date(srcMtime.getTime() - MAKER_VERSION * 1000);
}

/** Whether a copy is there and was made from this photo as it is now. */
export async function isFinished(
  path: string,
  srcMtime: Date,
): Promise<boolean> {
  try {
    const { mtimeMs } = await stat(path);
    /* A file system may keep the time a hair off what it was given. */
    return Math.abs(mtimeMs - finishedTime(srcMtime).getTime()) < 2;
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") return false;
    throw e;
  }
}

/** Writes one width of a photo, unless it is there and still right. */
export async function queuePossibleImageResize({
  srcPath,
  srcMtime,
  width,
  quality,
  resultPath,
}: ImageResizeProps) {
  if (await isFinished(resultPath, srcMtime)) return;
  await ensureDir(dirname(resultPath));

  /* Put in place whole: another page may be reading it, or making it too. */
  const partial = `${resultPath}.${randomUUID()}.partial`;
  try {
    await sharp(srcPath)
      /* A phone stores a portrait photo on its side, with a mark saying so
         that is not carried into the new file. */
      .autoOrient()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality })
      .toFile(partial);
    const time = finishedTime(srcMtime);
    await utimes(partial, time, time);
    await rename(partial, resultPath);
  } catch (error) {
    await remove(partial);
    throw error;
  }
}
