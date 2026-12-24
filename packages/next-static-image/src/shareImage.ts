import { randomUUID } from "node:crypto";
import { rename } from "node:fs/promises";
import { join, parse, posix } from "path";
import { ensureDir, remove, stat } from "fs-extra";
import sharp from "sharp";

/** What every chat app and social site crops a link's picture to. */
export const SHARE_WIDTH = 1200;
export const SHARE_HEIGHT = 630;
/**
 * Part of the file's name, so a change to how these are made remakes them.
 * `export/scripts/trim-images.mjs` knows the name's shape.
 */
export const SHARE_VERSION = 1;

export interface ShareImage {
  /** Site-relative, with its parts percent-encoded. */
  src: string;
  width: number;
  height: number;
}

/**
 * The picture a shared link shows: one JPEG per photo, upright, cropped to
 * 1.91:1 and never enlarged. A JPEG because not every app that draws a link's
 * card reads WebP, which is what the pages' own copies are.
 */
export async function getShareImage({
  srcPath,
  localOutputDirectory,
  src,
}: {
  srcPath: string;
  localOutputDirectory: string;
  /** The photo's key, as `getStaticImageProps` takes it. */
  src: string;
}): Promise<ShareImage> {
  const { mtime } = await stat(srcPath);
  const directory = join(localOutputDirectory, src);
  const filename = `${parse(src).name}-share${SHARE_VERSION}.jpg`;
  const path = join(directory, filename);

  const { autoOrient } = await sharp(srcPath).metadata();
  const width = Math.min(
    SHARE_WIDTH,
    autoOrient.width,
    Math.floor((autoOrient.height * SHARE_WIDTH) / SHARE_HEIGHT),
  );
  const height = Math.max(1, Math.round((width * SHARE_HEIGHT) / SHARE_WIDTH));

  const made = await stat(path).catch(() => undefined);
  if (!made || made.mtime <= mtime) {
    await ensureDir(directory);
    /* Two pages can want one photo at once: each writes its own file, then
       puts it in place whole. */
    const partial = `${path}.${randomUUID()}.partial`;
    try {
      await sharp(srcPath)
        .autoOrient()
        .resize({ width, height, fit: "cover" })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 80, progressive: true })
        .toFile(partial);
      await rename(partial, path);
    } catch (error) {
      await remove(partial);
      throw error;
    }
  }

  return {
    src: ["/image", ...posix.join(src, filename).split("/").filter(Boolean)]
      .map((part, index) => (index === 0 ? part : encodeURIComponent(part)))
      .join("/"),
    width,
    height,
  };
}
