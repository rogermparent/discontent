/**
 * Reading files as earlier commits left them: what every history view is
 * made of (a recipe's versions, a site's saves).
 */
import path from "node:path";
import { runGit, runGitBytes } from "./run";

/** `target` as git names it: from the repository's top, with `/`. */
export function inRepo(contentDirectory: string, target: string): string {
  return path.relative(contentDirectory, target).split(path.sep).join("/");
}

/** Each `<commit>:<path>`'s text in turn, in one git; undefined when absent. */
export async function readObjects(
  contentDirectory: string,
  names: readonly string[],
): Promise<(string | undefined)[]> {
  if (names.length === 0) return [];
  const out = await runGitBytes(contentDirectory, ["cat-file", "--batch"], {
    input: `${names.join("\n")}\n`,
  });
  const texts: (string | undefined)[] = [];
  let at = 0;
  while (texts.length < names.length) {
    const end = out.indexOf(10, at);
    if (end < 0) break;
    const size = / blob (\d+)$/.exec(out.toString("utf8", at, end))?.[1];
    at = end + 1;
    if (size === undefined) {
      texts.push(undefined);
      continue;
    }
    texts.push(out.toString("utf8", at, at + Number(size)));
    at += Number(size) + 1;
  }
  return texts;
}

/** Each name's blob id, or undefined when that commit has no such file. */
export async function blobIds(
  contentDirectory: string,
  names: readonly string[],
): Promise<(string | undefined)[]> {
  if (names.length === 0) return [];
  const out = await runGit(contentDirectory, ["cat-file", "--batch-check"], {
    input: `${names.join("\n")}\n`,
  });
  return out
    .split("\n")
    .slice(0, names.length)
    .map((line) => /^([0-9a-f]{40,64}) blob \d+$/.exec(line)?.[1]);
}

/** git-annex keeps a big file elsewhere and this in its place. */
const ANNEX_POINTER = "/annex/objects/";

/** A stored file's bytes, or undefined when the repository only points at it. */
export async function readBlob(
  contentDirectory: string,
  id: string | undefined,
): Promise<Buffer | undefined> {
  if (!id) return undefined;
  const bytes = await runGitBytes(contentDirectory, ["cat-file", "blob", id]);
  return bytes.toString("latin1", 0, ANNEX_POINTER.length) === ANNEX_POINTER
    ? undefined
    : bytes;
}

/** Whether the repository has a commit to read. */
export async function hasCommits(contentDirectory: string): Promise<boolean> {
  try {
    await runGit(contentDirectory, ["rev-parse", "--verify", "-q", "HEAD"]);
    return true;
  } catch {
    return false;
  }
}
