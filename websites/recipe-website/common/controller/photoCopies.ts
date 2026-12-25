import { join, sep } from "path";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  outsideContentWrite,
  trackContentWrite,
} from "@discontent/cms/fs/writeGate";
import {
  getPhotoCopy,
  queuePhotoCopies,
} from "@discontent/next-static-image/src";
import { makeCopiesBehind } from "@discontent/next-static-image/src/copyQueue";

/*
 * The smaller copies of recipe, plan and tag photos, made behind the editor's
 * pages: when a photo is saved, imported or synced (`queueUploadCopies`), when
 * a page names one that is missing, and at once when a browser asks for it
 * (`makeAskedForCopy`). The export never turns this on, so its build waits
 * for every copy it publishes.
 */

/** Under `uploads/`: the types whose pages show resized photos. */
export const PHOTO_UPLOADS = ["recipe", "group", "tag-term"] as const;

const UPLOAD = new RegExp(
  `^uploads/(?:${PHOTO_UPLOADS.join("|")})/[^/]+/uploads/[^/]+$`,
);
/**
 * What the copies made ahead are for: a recipe card, whose `sizes` go down to
 * this. It asks for every width from there up, so for a full-width photo's too.
 */
const CARD_SIZES = "16vw";

/** Recipes keep videos in the same folder. */
const PICTURE = /\.(?:jpe?g|png|webp|avif|gif|tiff?|svg|heic|heif)$/i;

const outputDirectory = (contentDirectory: string) =>
  join(contentDirectory, "transformed-images");

/** Pages in this process stop waiting for copies; for the editor's server. */
export function makePhotoCopiesBehind(onReadableChange: () => void): void {
  makeCopiesBehind({
    run: (what, make) =>
      /* A page may have asked for it from inside a write of its own. */
      outsideContentWrite(() =>
        trackContentWrite(getContentDirectory(), what, make),
      ),
    onReadableChange,
  });
}

/**
 * Queues the copies pages will ask for of each photo among `paths` (relative
 * to the content directory), so they are there before anyone looks.
 */
export async function queueUploadCopies(
  contentDirectory: string,
  paths: readonly string[],
): Promise<void> {
  for (const path of paths) {
    if (!UPLOAD.test(path) || !PICTURE.test(path)) continue;
    await queuePhotoCopies(
      {
        srcPath: join(contentDirectory, path),
        localOutputDirectory: outputDirectory(contentDirectory),
      },
      { src: `/${path}`, sizes: CARD_SIZES },
    ).catch(() => {
      /* Gone again, or not on this machine yet: a page will ask. */
    });
  }
}

/**
 * Before the photo route serves `transformed-images/<path>`: makes that copy
 * now if it is one pages use and is missing or out of date.
 */
export async function makeAskedForCopy(
  contentDirectory: string,
  path: string,
): Promise<void> {
  const parts = path.split(sep);
  const file = parts.pop() ?? "";
  const upload = parts.join("/");
  if (!UPLOAD.test(upload)) return;
  await getPhotoCopy(
    {
      srcPath: join(contentDirectory, upload),
      localOutputDirectory: outputDirectory(contentDirectory),
    },
    { src: `/${upload}`, file },
  );
}
