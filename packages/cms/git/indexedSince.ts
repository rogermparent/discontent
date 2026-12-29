/**
 * What the lists hold beside the commit their stamp names.
 *
 * The stamp (`indexStamp.ts`) says which commit the lists were last known to
 * describe. Git can say what differs between that and HEAD, but not what the
 * lists have picked up on their own since: this file does, so that catching up
 * (`content/catchUpIndexes.ts`) reads those records again too. A line each in
 * `<git dir>/discontent-indexed-since`:
 *
 * - `commit <sha>`: a save made while the stamp was behind, which kept the
 *   lists in step with itself and left the stamp where it was. Nothing else
 *   would name its records if it were then undone by a reset.
 * - `path <file>`: a record that was changed and not committed when the lists
 *   were made, or one that catching up is about to read.
 * - `all`: anything. One type was rebuilt, or a write that failed could not be
 *   put back. Only a full rebuild will do.
 *
 * Written before the lists are touched and dropped when they are known right,
 * so one that stops half way leaves more here, never less.
 */
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { homeOf } from "./home";

const NAME = "discontent-indexed-since";

export interface IndexedSince {
  commits: string[];
  paths: string[];
  all: boolean;
}

/** One path to a line, whatever is in it. */
const lines = (since: Partial<IndexedSince>) =>
  [
    ...(since.commits ?? []).map((commit) => `commit ${commit}`),
    ...(since.paths ?? []).map((path) => `path ${JSON.stringify(path)}`),
    ...(since.all ? ["all"] : []),
  ]
    .map((line) => `${line}\n`)
    .join("");

/** Undefined in a plain folder. */
const fileIn = async (contentDirectory: string) => {
  const home = await homeOf(contentDirectory);
  return home ? join(home.directory, NAME) : undefined;
};

export async function readIndexedSince(
  contentDirectory: string,
): Promise<IndexedSince> {
  const since: IndexedSince = { commits: [], paths: [], all: false };
  const file = await fileIn(contentDirectory);
  if (!file) return since;
  const raw = await readFile(file, "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    },
  );
  for (const line of raw.split("\n").filter(Boolean)) {
    if (line.startsWith("commit ")) since.commits.push(line.slice(7));
    else if (line.startsWith("path ")) {
      since.paths.push(JSON.parse(line.slice(5)) as string);
    } else since.all = true;
  }
  return since;
}

/** Add to what the lists hold. Nothing outside a repository. */
export async function addIndexedSince(
  contentDirectory: string,
  since: Partial<IndexedSince>,
): Promise<void> {
  const file = await fileIn(contentDirectory);
  if (file) await appendFile(file, lines(since));
}

/** The lists were just made, or put right, from the files as they are. */
export async function resetIndexedSince(
  contentDirectory: string,
  since: Partial<IndexedSince> = {},
): Promise<void> {
  const file = await fileIn(contentDirectory);
  if (file) await writeFile(file, lines(since));
}
