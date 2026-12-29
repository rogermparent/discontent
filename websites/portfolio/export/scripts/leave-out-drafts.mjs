/*
 * The last step of `pnpm run build`: takes the pictures of projects this site
 * has no page for, the drafts, out of `out/uploads`.
 *
 * `public/uploads` is the content's own folder, and Next copies all of it into
 * `out/`. The build knows a project is published by having made its page, so
 * this asks for that page and reads no content.
 *
 *   node scripts/leave-out-drafts.mjs [out]
 */
import { existsSync, lstatSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The slugs whose uploads were taken out. */
export function leaveOutDrafts(outDirectory) {
  const uploads = join(outDirectory, "uploads", "project");
  if (!existsSync(uploads)) return [];
  /* Never through a link: what is behind one is the content's, not a copy. */
  for (const path of [outDirectory, dirname(uploads), uploads]) {
    if (lstatSync(path).isSymbolicLink()) {
      throw new Error(`${path} is a link, not this build's own copy`);
    }
  }
  const hasPage = (slug) =>
    [slug, encodeURIComponent(slug)].some((name) =>
      existsSync(join(outDirectory, "project", `${name}.html`)),
    );
  const left = readdirSync(uploads).filter((slug) => !hasPage(slug));
  for (const slug of left) rmSync(join(uploads, slug), { recursive: true });
  return left;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const here = dirname(fileURLToPath(import.meta.url));
  const left = leaveOutDrafts(resolve(here, "..", process.argv[2] ?? "out"));
  if (left.length > 0) {
    console.log(`Left out the files of what isn't published: ${left.length}.`);
  }
}
