/**
 * "This shopping list changed", for the page's change stream: two phones open
 * on one list each show what the other ticks (`docs/shopping-live.md`).
 *
 * A **version** is a short text that differs whenever anything `/shopping`
 * reads for a list may have: its lines, changes and record, the rules,
 * merges and settings, and what's on hand. It is made from the modified
 * times of the folders those files are in, since every write here renames a
 * file into place or deletes one, and either moves its folder's time. So it
 * answers for the CLI, an agent, a pull and a revert as well as for this
 * process, and costs a few `stat`s.
 *
 * A watch looks again the moment this process has written a list
 * (`noteShoppingWrite`) and every `POLL_MS` for everybody else, and only
 * while a page listens. Nothing of the list leaves here: a page that hears a
 * new version reads the list as it always has.
 */
import { stat } from "fs-extra";
import path from "path";

/** How often a watched list is looked at for another process's writes. */
export const POLL_MS = 2000;
/**
 * A folder touched this recently may be touched again within the same tick
 * of the file system's clock, which its time would not show: look later.
 */
const SETTLE_MS = 25;

type Listener = (version: string) => void;

interface Watch {
  readonly paths: readonly string[];
  readonly listeners: Set<Listener>;
  timer: NodeJS.Timeout;
  last: string | undefined;
  checking: boolean;
  again: boolean;
}

interface WatchState {
  /** This process: a restart reads as a change, never as the same version. */
  readonly boot: string;
  /** Content directory → how many times this process has written a list. */
  readonly writes: Map<string, number>;
  /** Content directory and paths → its watch. */
  readonly watches: Map<string, Watch>;
  /** Content directory and list → the pages that have it in view. */
  readonly pages: Map<string, Set<(pages: number) => void>>;
}

/*
 * One a process: the page, its server actions and the routes are bundled
 * apart, and a write in one has to reach a stream held by another.
 */
const STATE = Symbol.for("recipe-editor/shoppingWatch");

function watchState(): WatchState {
  const holder = globalThis as { [STATE]?: WatchState };
  return (holder[STATE] ??= {
    boot: Date.now().toString(36),
    writes: new Map(),
    watches: new Map(),
    pages: new Map(),
  });
}

/** `undefined` where there is no such folder yet. */
async function changedAt(file: string): Promise<bigint | undefined> {
  try {
    return (await stat(file, { bigint: true })).mtimeNs;
  } catch {
    return undefined;
  }
}

/** The version of what is in `folders`, relative to `contentDirectory`. */
export async function foldersVersion(
  contentDirectory: string,
  folders: readonly string[],
): Promise<string> {
  const state = watchState();
  const files = folders.map((folder) => path.join(contentDirectory, folder));
  let writes = state.writes.get(contentDirectory) ?? 0;
  let times = await Promise.all(files.map(changedAt));
  const newest = times.reduce<bigint>((a, b) => (b && b > a ? b : a), 0n);
  const age = Date.now() - Number(newest / 1_000_000n);
  if (age >= 0 && age < SETTLE_MS) {
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    writes = state.writes.get(contentDirectory) ?? 0;
    times = await Promise.all(files.map(changedAt));
  }
  const stamps = times.map((time) => time?.toString(36) ?? "").join(".");
  return `${state.boot}.${writes}.${stamps}`;
}

/** This process has written (or put back) a list's files: look now. */
export function noteShoppingWrite(contentDirectory: string): void {
  const state = watchState();
  state.writes.set(
    contentDirectory,
    (state.writes.get(contentDirectory) ?? 0) + 1,
  );
  for (const [key, watch] of state.watches) {
    if (key.startsWith(`${contentDirectory}\n`)) {
      void look(contentDirectory, watch);
    }
  }
}

/** Look at a watched list, one look at a time, and say if it moved. */
async function look(contentDirectory: string, watch: Watch): Promise<void> {
  if (watch.checking) {
    watch.again = true;
    return;
  }
  watch.checking = true;
  try {
    do {
      watch.again = false;
      const version = await foldersVersion(contentDirectory, watch.paths);
      if (version === watch.last) continue;
      watch.last = version;
      for (const listener of [...watch.listeners]) listener(version);
    } while (watch.again && watch.listeners.size > 0);
  } finally {
    watch.checking = false;
  }
}

/**
 * Hear a list's version now, and again each time it changes. The answer
 * stops it; with nobody listening nothing is looked at.
 */
export function watchFolders(
  contentDirectory: string,
  folders: readonly string[],
  listener: Listener,
): () => void {
  const { watches } = watchState();
  const key = `${contentDirectory}\n${folders.join("\n")}`;
  let watch = watches.get(key);
  if (!watch) {
    const made: Watch = {
      paths: folders,
      listeners: new Set(),
      timer: setInterval(() => void look(contentDirectory, made), POLL_MS),
      last: undefined,
      checking: false,
      again: false,
    };
    made.timer.unref?.();
    watches.set(key, made);
    watch = made;
  }
  const mine = watch;
  mine.listeners.add(listener);
  if (mine.last !== undefined) listener(mine.last);
  void look(contentDirectory, mine);
  return () => {
    mine.listeners.delete(listener);
    if (mine.listeners.size > 0) return;
    clearInterval(mine.timer);
    if (watches.get(key) === mine) watches.delete(key);
  };
}

/**
 * A page has this list in view: each is told how many do, now and whenever one
 * comes or goes. A number and nothing else: not whose, nor which device. The
 * answer is the page gone.
 */
export function joinList(
  contentDirectory: string,
  list: string,
  hear: (pages: number) => void,
): () => void {
  const { pages } = watchState();
  const key = `${contentDirectory}\n${list}`;
  const here = pages.get(key) ?? new Set();
  pages.set(key, here);
  const tell = () => {
    for (const each of [...here]) each(here.size);
  };
  /* Its own, so that one listener given twice is two pages. */
  const mine = (count: number) => hear(count);
  here.add(mine);
  tell();
  return () => {
    if (!here.delete(mine)) return;
    if (here.size === 0 && pages.get(key) === here) pages.delete(key);
    tell();
  };
}
