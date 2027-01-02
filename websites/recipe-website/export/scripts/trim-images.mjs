/*
 * After `next build`: takes the photo files nobody asks this export for out of
 * `out/`.
 *
 * `public/image` is the content's `transformed-images/`, shared with the
 * editor, and Next copies all of it into `out/`: the editor's extra widths
 * (`imageSizes.mjs`) and photos of recipes long deleted. `public/uploads` is
 * the photos as they were added, which no page shows: pages show the copies. A
 * static host does not mind, but Cloudflare Pages takes 20,000 files a site.
 *
 * Only ever deletes inside the build's own copy: an `out/image` or
 * `out/uploads` that is a link (to the content's folder) is refused, and links
 * are never followed.
 */
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  rmSync,
  rmdirSync,
} from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { deviceSizes, EVERY_PHOTO_WIDTH, imageSizes } from "../imageSizes.mjs";

const VARIANT = /-w(\d+)q\d+\.webp$/;
/** A shared link's picture, and the version `shareImage.ts` makes now. */
const SHARED = /-share(\d+)\.jpg(\.[\w-]+\.partial)?$/;
const SHARE_VERSION = 1;

/** A photo's copy, or a file as it was added, as a page writes its address. */
const ADDRESS =
  /(\/image)?\/(uploads\/[^/"'\s\\]+\/[^/"'\s\\]+\/uploads)\/(?:[^"'\s\\]*?-w(\d+)q\d+\.webp)?/g;
/**
 * A page's data as Next puts it in its HTML, cut into pieces anywhere: half an
 * address could read as another one. The page's `.txt` has it whole.
 */
const IN_PIECES = /<script>self\.__next_f\.push\([\s\S]*?<\/script>/g;
/** Where pages and data are not. */
const NOT_PAGES = new Set(["_next", "image", "uploads", "icons"]);
/** What can name a file: pages, their data, and the files with no extension. */
const TEXT = new Set([".html", ".txt", ".json", ".xml", ".js", ""]);

const plain = (address) => {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
};

/**
 * What the build's pages and data ask for, by an item's uploads folder:
 * `photos` and the widest copy of each, and `files` asked for as they were
 * added.
 */
export function namedUploads(out) {
  const photos = new Map();
  const files = new Set();
  const read = (directory, top) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!top || !NOT_PAGES.has(entry.name)) read(path, false);
      } else if (entry.isFile() && TEXT.has(extname(entry.name))) {
        const text = readFileSync(path, "utf8").replace(IN_PIECES, "");
        for (const [, copy, folder, width] of text.matchAll(ADDRESS)) {
          if (!copy) files.add(plain(folder));
          else {
            const key = plain(folder);
            photos.set(key, Math.max(photos.get(key) ?? 0, Number(width) || 0));
          }
        }
      }
    }
  };
  read(out, true);
  return { photos, files };
}

/** The item's uploads folder a photo is in: `uploads/recipe/<slug>/uploads`. */
const folderOf = (photo) => dirname(photo).replaceAll("\\", "/");

/**
 * Whether `out/image/<path>` is a file this export can ask for: a width it
 * makes, or a shared link's picture, of a photo that is still there. A width
 * not every photo has is kept only where a page asks for it.
 */
export function isWanted(path, { widths, isThere, named }) {
  /* A copy the editor was making as it was copied, or was stopped at. */
  if (path.endsWith(".partial")) return false;
  const photo = dirname(path);
  const shared = SHARED.exec(path);
  if (shared) {
    const [, version, partial] = shared;
    return !partial && Number(version) === SHARE_VERSION && isThere(photo);
  }
  const width = Number(VARIANT.exec(path)?.[1]);
  if (!width) return true;
  return (
    widths.has(width) &&
    isThere(photo) &&
    (width <= EVERY_PHOTO_WIDTH ||
      (named.photos.get(folderOf(photo)) ?? 0) >= width)
  );
}

/** Deletes what `keep` doesn't want under `root`, and folders left empty. */
function sweep(root, keep) {
  const result = { kept: 0, removed: 0 };
  const walk = (directory) => {
    let left = 0;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (walk(path) === 0) rmdirSync(path);
        else left++;
      } else if (!entry.isFile() || keep(relative(root, path))) {
        left++;
        result.kept++;
      } else {
        rmSync(path);
        result.removed++;
      }
    }
    return left;
  };
  walk(root);
  return result;
}

export function trimImages(out) {
  const images = join(out, "image");
  const uploads = join(out, "uploads");
  const nothing = { kept: 0, removed: 0, originals: 0 };
  if (!existsSync(images)) return nothing;
  for (const own of [out, images, uploads]) {
    if (existsSync(own) && lstatSync(own).isSymbolicLink()) {
      throw new Error(`${own} is a link, not this build's own copy`);
    }
  }
  const named = namedUploads(out);
  /* No uploads at all is a build without them, not every photo deleted. */
  const anyUploads = existsSync(uploads);
  const there = new Map();
  const isThere = (photo) => {
    if (!anyUploads) return true;
    if (!there.has(photo)) {
      /* Or a page shows it: this has run before, and left the original out. */
      there.set(
        photo,
        existsSync(join(out, photo)) || named.photos.has(folderOf(photo)),
      );
    }
    return there.get(photo);
  };
  const widths = new Set([...deviceSizes, ...imageSizes]);
  const { kept, removed } = sweep(images, (path) =>
    isWanted(path, { widths, isThere, named }),
  );
  /* An original goes when pages have copies of it and none names a file of
     its folder: a video, or a photo linked from a recipe's text, stays. */
  const originals = anyUploads
    ? sweep(uploads, (path) => {
        const photo = join("uploads", path);
        return (
          !existsSync(join(images, photo)) || named.files.has(folderOf(photo))
        );
      }).removed
    : 0;
  return { kept, removed, originals };
}
