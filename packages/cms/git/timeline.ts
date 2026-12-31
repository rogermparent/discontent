/**
 * Everything a site's records have ever been, read in one go: what a page
 * needs to show them as they were at any moment, without asking again for
 * each one.
 *
 * A save is a commit and a record is a file, so the history already holds
 * every version. This reads the commits with what each one changed, and each
 * different version of a record once. `timelineView.ts` turns that into the
 * records at any save, in the browser: for a small site it is little enough to
 * send whole (400 saves of a todo list are about 70 KB).
 */
import { posix } from "node:path";
import { upgradeRecord, type StoredRecord } from "../content/schema";
import { isContentSlug } from "../content/slugShape";
import type { AnyContentTypeConfig } from "../content/types";
import { hasCommits, readObjects } from "./objects";
import { directoryIsGitRepo, runGit } from "./run";
import type { Timeline, TimelineSave } from "./timelineView";

export type { Timeline, TimelineSave } from "./timelineView";

/** The most saves a timeline holds, newest first. */
export const TIMELINE_LIMIT = 2000;

const EMPTY: Timeline = { saves: [], versions: {}, starts: {}, more: false };

/** Which record a path is, as `<contentType>/<slug>`. */
function keyOf(
  types: readonly AnyContentTypeConfig[],
  path: string,
): string | undefined {
  const slug = posix.basename(posix.dirname(path));
  if (!isContentSlug(slug)) return undefined;
  const config = types.find(
    ({ dataDirectory, dataFilename }) =>
      path === posix.join(dataDirectory, slug, dataFilename),
  );
  return config && `${config.contentType}/${slug}`;
}

const GONE = /^0+$/;

/** Which files a timeline is about, and how to read one. */
export interface TimelineFiles {
  /** The folders they are in, with `/`. */
  folders: readonly string[];
  /**
   * Leave out the saves that touched nothing there, as a site whose other
   * records have a long history of their own wants. Each save's parents are
   * then the ones before it that did.
   */
  only?: boolean;
  /** The record a path is, as `<contentType>/<slug>`; undefined for none. */
  keyOf(path: string): string | undefined;
  /** A stored version as the page takes it; undefined when it can't be read. */
  read(key: string, record: StoredRecord): StoredRecord | undefined;
}

export function readTimeline(
  contentDirectory: string,
  types: readonly AnyContentTypeConfig[],
  options: { limit?: number } = {},
): Promise<Timeline> {
  return readFilesTimeline(
    contentDirectory,
    {
      folders: types.map(({ dataDirectory }) => dataDirectory),
      keyOf: (path) => keyOf(types, path),
      read: (key, record) => {
        const [contentType, slug] = key.split("/");
        const config = types.find((type) => type.contentType === contentType)!;
        try {
          return upgradeRecord(config, slug, record);
        } catch {
          /* No step can read it any more: shown as if it wasn't there. */
          return undefined;
        }
      },
    },
    options,
  );
}

/** `readTimeline` for JSON files that belong to no content type. */
export async function readFilesTimeline(
  contentDirectory: string,
  { folders, only, keyOf, read }: TimelineFiles,
  { limit = TIMELINE_LIMIT }: { limit?: number } = {},
): Promise<Timeline> {
  if (!(await directoryIsGitRepo(contentDirectory))) return EMPTY;
  if (!(await hasCommits(contentDirectory))) return EMPTY;
  /*
   * With no folder named, no commit is left out and each one's parents are in
   * the list too; with some, `--parents` gives the ones that are. A merge is
   * compared with its first parent: what the other side brought.
   */
  const out = await runGit(contentDirectory, [
    "-c",
    "log.showRoot=true",
    "log",
    "--topo-order",
    "--parents",
    `--max-count=${limit + 1}`,
    "--diff-merges=first-parent",
    "--raw",
    "--no-abbrev",
    "--no-renames",
    "-z",
    "--format=%x01%H%x00%P%x00%at%x00%an%x00",
    "--",
    ...(only ? folders : []),
  ]);
  const saves = out
    .split("\x01")
    .slice(1)
    .map((text): TimelineSave => {
      const [id, parents, at, by, ...rest] = text.split("\0");
      const changes: TimelineSave["changes"] = [];
      const tokens = rest.map((token) => token.trim()).filter(Boolean);
      for (let i = 0; i + 1 < tokens.length; i += 2) {
        const key = keyOf(tokens[i + 1]);
        /* ":100644 100644 <old> <new> M" */
        const blob = tokens[i].split(" ")[3];
        if (key) changes.push([key, GONE.test(blob) ? null : blob]);
      }
      return {
        id,
        parents: parents ? parents.split(" ") : [],
        at: Number(at) * 1000,
        by,
        changes,
      };
    });
  const more = saves.length > limit;
  if (more) saves.length = limit;
  saves.reverse();

  /* Where the list was cut: the records as they stood before it. */
  const known = new Set(saves.map(({ id }) => id));
  const starts: Timeline["starts"] = {};
  for (const parent of new Set(
    saves.flatMap(({ parents }) => parents.slice(0, 1)),
  )) {
    if (!known.has(parent)) {
      starts[parent] = await recordsAt(
        contentDirectory,
        folders,
        keyOf,
        parent,
      );
    }
  }

  const keys = new Map<string, string>();
  for (const [key, blob] of [
    ...saves.flatMap(({ changes }) => changes),
    ...Object.values(starts).flatMap((start) => Object.entries(start)),
  ]) {
    if (blob) keys.set(blob, key);
  }
  const blobs = [...keys.keys()];
  const texts = await readObjects(contentDirectory, blobs);
  const versions: Timeline["versions"] = {};
  blobs.forEach((blob, index) => {
    const record = parsed(texts[index]);
    const version = record && read(keys.get(blob)!, record);
    if (version) versions[blob] = version;
  });
  return { saves, versions, starts, more };
}

async function recordsAt(
  contentDirectory: string,
  folders: readonly string[],
  keyOf: TimelineFiles["keyOf"],
  commit: string,
): Promise<Record<string, string>> {
  const out = await runGit(contentDirectory, [
    "ls-tree",
    "-r",
    "-z",
    commit,
    "--",
    ...folders,
  ]);
  const found: Record<string, string> = {};
  for (const line of out.split("\0")) {
    const [about, path] = line.split("\t");
    const key = path && keyOf(path);
    if (key) found[key] = about.split(" ")[2];
  }
  return found;
}

function parsed(text: string | undefined): StoredRecord | undefined {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as StoredRecord)
      : undefined;
  } catch {
    return undefined;
  }
}
