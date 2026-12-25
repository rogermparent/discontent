/*
 * The last step of `pnpm run build`: takes the photo files no page of this
 * export asks for out of `out/image`.
 *
 * `public/image` is the content's `transformed-images/`, shared with the
 * editor, and Next copies all of it into `out/`: the editor's extra widths
 * (`imageSizes.mjs`) and photos of recipes long deleted. A static host does
 * not mind, but Cloudflare Pages takes 20,000 files a site.
 *
 *   node scripts/trim-images.mjs [out]
 *
 * Only ever deletes inside the build's own copy: an `out/image` that is a
 * link (to the content's folder) is refused, and links are never followed.
 */
import { existsSync, lstatSync, readdirSync, rmSync, rmdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deviceSizes, imageSizes } from "../imageSizes.mjs";

const VARIANT = /-w(\d+)q\d+\.webp$/;
/** A shared link's picture, and the version `shareImage.ts` makes now. */
const SHARED = /-share(\d+)\.jpg(\.[\w-]+\.partial)?$/;
const SHARE_VERSION = 1;

/**
 * Whether `out/image/<path>` is a file this export can ask for: a width it
 * makes, or a shared link's picture, of an upload that is still in
 * `out/uploads`.
 */
export function isWanted(path, { widths, hasUpload }) {
  /* A copy the editor was making as it was copied, or was stopped at. */
  if (path.endsWith(".partial")) return false;
  const shared = SHARED.exec(path);
  if (shared) {
    const [, version, partial] = shared;
    return (
      !partial && Number(version) === SHARE_VERSION && hasUpload(dirname(path))
    );
  }
  const width = VARIANT.exec(path)?.[1];
  if (!width) return true;
  return widths.has(Number(width)) && hasUpload(dirname(path));
}

export function trimImages(outDirectory) {
  const images = join(outDirectory, "image");
  const result = { kept: 0, removed: 0 };
  if (!existsSync(images)) return result;
  if (
    lstatSync(outDirectory).isSymbolicLink() ||
    lstatSync(images).isSymbolicLink()
  ) {
    throw new Error(`${images} is a link, not this build's own copy`);
  }
  const widths = new Set([...deviceSizes, ...imageSizes]);
  /* No uploads at all is a build without them, not every photo deleted. */
  const anyUploads = existsSync(join(outDirectory, "uploads"));
  const uploads = new Map();
  const hasUpload = (path) => {
    if (!anyUploads) return true;
    if (!uploads.has(path)) {
      uploads.set(path, existsSync(join(outDirectory, path)));
    }
    return uploads.get(path);
  };

  const walk = (directory) => {
    let left = 0;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (walk(path) === 0) rmdirSync(path);
        else left++;
      } else if (
        !entry.isFile() ||
        isWanted(relative(images, path), { widths, hasUpload })
      ) {
        left++;
        result.kept++;
      } else {
        rmSync(path);
        result.removed++;
      }
    }
    return left;
  };
  walk(images);
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const here = dirname(fileURLToPath(import.meta.url));
  const out = resolve(
    here,
    "..",
    process.argv[2] ?? process.env.EXPORT_OUT_DIR ?? "out",
  );
  const { kept, removed } = trimImages(out);
  console.log(
    `Photos: kept ${kept} files, left out ${removed} this site never asks for.`,
  );
}
