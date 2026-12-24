/**
 * The cook's photos in the Made it log (72c): `<content>/cooked/photos/`, two
 * WebP files each, the photo and a small square for lists.
 *
 * **Private, in three ways.** They are made here, never by the site's image
 * transforms: those write to `transformed-images/`, which the public site
 * carries. A photo is encoded again, so what the phone wrote in it (where it
 * was taken, above all) is gone. And only the signed-in editor serves one
 * (`/made/photo/<name>`).
 */
import path from "node:path";
import { ulid } from "@discontent/cms/util/ulid";
import { PHOTO_SHARP_OPTIONS } from "../llm/photoPrep";
import { ValidationError } from "./errors";

/** Relative to the content directory. */
export const COOKED_PHOTO_DIRECTORY = path.join("cooked", "photos");

/** The longest side kept: a phone's screen, twice over. */
const FULL_SIDE = 1600;
const SMALL_SIDE = 320;
/** The largest file taken: more than any phone's photo. */
const INPUT_BYTES_MAX = 40 * 1024 * 1024;

export interface CookedPhoto {
  /** The entry's `photo`: `<ulid>.webp`. */
  name: string;
  full: Buffer;
  small: Buffer;
}

/** A photo's files, relative to the content directory. */
export function cookedPhotoFiles(name: string): {
  full: string;
  small: string;
} {
  return {
    full: path.join(COOKED_PHOTO_DIRECTORY, name),
    small: path.join(
      COOKED_PHOTO_DIRECTORY,
      name.replace(/\.webp$/, ".small.webp"),
    ),
  };
}

/** The two files of an uploaded picture: upright, smaller, nothing else in them. */
export async function makeCookedPhoto(bytes: Buffer): Promise<CookedPhoto> {
  if (bytes.length > INPUT_BYTES_MAX) {
    throw new ValidationError("That photo is over 40 MB. Pick a smaller one.");
  }
  const { default: sharp } = await import("sharp");
  try {
    const upright = sharp(bytes, PHOTO_SHARP_OPTIONS).rotate();
    const [full, small] = await Promise.all([
      upright
        .clone()
        .resize({
          width: FULL_SIDE,
          height: FULL_SIDE,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 80 })
        .toBuffer(),
      upright
        .clone()
        .resize({ width: SMALL_SIDE, height: SMALL_SIDE, fit: "cover" })
        .webp({ quality: 75 })
        .toBuffer(),
    ]);
    return { name: `${ulid().toLowerCase()}.webp`, full, small };
  } catch {
    throw new ValidationError(
      "That photo can't be read here. Try a JPEG or a PNG.",
    );
  }
}
