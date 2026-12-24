/**
 * A conflicted file settled as one side has it, a deletion included.
 *
 * `git checkout --ours/--theirs` has nothing to check out when that side
 * deleted the file, so "keep the deletion" is a `git rm` of it. A record and
 * its pictures go together: the merge has already applied the deleting side's
 * removal of the pictures the other side never touched (they are no conflict),
 * so keeping the deletion takes away any the other side added, and keeping the
 * record brings its pictures back from the side that kept it.
 */
import { relative } from "node:path";
import type { SimpleGit } from "simple-git";
import { getUploadsBaseDirectory } from "@discontent/cms/content/filesystem";
import { isContentSlug } from "@discontent/cms/content/slugShape";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { recipeContentTypes } from "../contentTypes";
import { stageText } from "./conflicts";
import type { Side } from "./conflictMerge";

/** The uploads directory of the record whose data file is at `path`, if it is one. */
export function uploadsOfRecord(
  contentDirectory: string,
  path: string,
): string | undefined {
  for (const type of recipeContentTypes) {
    const config = type as unknown as ContentTypeConfig;
    const prefix = `${config.dataDirectory}/`;
    const suffix = `/${config.dataFilename}`;
    if (!path.startsWith(prefix) || !path.endsWith(suffix)) continue;
    const slug = path.slice(prefix.length, -suffix.length);
    if (!isContentSlug(slug)) continue;
    return relative(
      contentDirectory,
      getUploadsBaseDirectory(config, slug, contentDirectory),
    );
  }
  return undefined;
}

/** Inside a merge, under the write lock; `path` is one git left conflicted. */
export async function keepSide(
  git: SimpleGit,
  contentDirectory: string,
  path: string,
  side: Side,
): Promise<void> {
  const [ours, theirs] = await Promise.all([
    stageText(git, 2, path),
    stageText(git, 3, path),
  ]);
  const uploads = uploadsOfRecord(contentDirectory, path);
  const [kept, other] = side === "ours" ? [ours, theirs] : [theirs, ours];
  if (kept === undefined) {
    await git.raw([
      "rm",
      "-r",
      "-f",
      "-q",
      "--ignore-unmatch",
      "--",
      path,
      ...(uploads ? [uploads] : []),
    ]);
    return;
  }
  await git.raw(["checkout", `--${side}`, "--", path]);
  await git.add(path);
  if (other !== undefined || !uploads) return;
  const rev = side === "ours" ? "HEAD" : "MERGE_HEAD";
  const files = String(
    await git.raw(["ls-tree", "-r", "-z", "--name-only", rev, "--", uploads]),
  )
    .split("\0")
    .filter(Boolean);
  if (files.length > 0) await git.raw(["checkout", rev, "--", ...files]);
}
