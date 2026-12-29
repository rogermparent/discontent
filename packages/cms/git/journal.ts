/**
 * All or nothing: how a write takes back what it did.
 *
 * A save is several steps: uploads, a folder renamed, the record, its place in
 * a few lists, the records that name it, then the commit. This notes how to
 * undo each step before it is taken: the old file, the old rows. A write that
 * fails is undone at once. One whose process was killed is undone by whoever
 * next takes the write lock, from what it left in the git directory. The
 * commit settles it: from there the steps stand.
 *
 * ```
 * <git dir>/discontent-undo-<write id>/steps    a JSON line per step, noted first
 * <git dir>/discontent-undo-<write id>/<n>      what step n replaced or removed
 * ```
 *
 * - **Only inside `allOrNothing`**, which only means something under the write
 *   lock (`writeLock.ts` opens a journal per hold). In a plain folder there
 *   is neither, and a write that fails half way stays half way.
 * - **Records in a database** (`store/records.ts`) need no step: what a write
 *   does to them waits here, in its scope, and lands at once when it commits
 *   (`content/records.ts`). Files and rows are noted as ever, in the folder
 *   the store names, and its revision is what HEAD is.
 * - **Scopes nest.** A write inside a batch is undone alone if it fails; the
 *   steps of one that succeeds become the batch's, undone if that fails.
 *   Two writes started together in one hold run one after the other: undoing
 *   one would otherwise put back a count the other had moved on.
 * - **Never over a commit.** Nothing is undone once HEAD is not where the
 *   write found it: the files may be the other commit's by then. That is what
 *   a `CommitConflictError` leaves on disk for a person.
 * - **A killed process, not a power cut.** Nothing here is flushed to the disk
 *   before the step it describes; git and the files are not either.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import {
  appendFile,
  copyFile,
  cp,
  link,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
} from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { deserialize, serialize } from "node:v8";
import type {
  BatchOptions,
  IndexOp,
  IndexStore,
  Key,
  RecordChange,
} from "../store/types";
import { homeOf, type Home } from "./home";
import { addIndexedSince } from "./indexedSince";
import { runGit } from "./run";

/** `fs/atomicWrite.ts`'s temp names. */
export const ATOMIC_TEMP = /^\..+\.[0-9A-HJKMNP-TV-Z]{26}\.\d+\.tmp$/;
/** Paths git's own index is behind HEAD at (`commit.ts`, step 6). */
export const PENDING_NAME = "discontent-index-pending";
const NAME = "discontent-undo-";
const JOURNAL = /^discontent-undo-[0-9A-HJKMNP-TV-Z]{26}$/;

/** The rows a batch is about to change, as they are. */
interface Rows {
  /** The batch empties the space: put back means emptying it again first. */
  clear?: boolean;
  rows: { key: Key; value?: unknown; missing?: boolean }[];
}

/** Paths are relative to the content directory. */
type Step = { id: number } & (
  | {
      op: "write";
      path: string;
      /** Whether a file was there, kept under the step's id. */
      kept: boolean;
      /** The outermost folder the write has to make. */
      made?: string;
    }
  | { op: "move"; from: string; to: string; made?: string }
  | { op: "remove"; path: string }
  | { op: "rows"; space: string; rows: string }
);

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** `rename`, also when the git directory is on another filesystem. */
async function moveAcross(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  try {
    await rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    await cp(from, to, { recursive: true, preserveTimestamps: true });
    await rm(from, { recursive: true });
  }
}

/**
 * Keep the file at `path` as it is. A link where it can be one: every engine
 * write puts a new file in the old one's place, so the old one is untouched.
 */
async function keepFile(path: string, kept: string): Promise<void> {
  await link(path, kept).catch(() => copyFile(path, kept));
}

/** The outermost missing folder on the way to `path`, or undefined. */
async function firstMissing(
  directory: string,
  path: string,
): Promise<string | undefined> {
  let missing: string | undefined;
  let at = dirname(path);
  while (at !== "." && !(await exists(join(directory, at)))) {
    missing = at;
    at = dirname(at);
  }
  return missing;
}

/** Remove the folders a step made, innermost first, while they are empty. */
async function removeMade(
  directory: string,
  path: string,
  made: string | undefined,
): Promise<void> {
  if (!made) return;
  let at = dirname(path);
  try {
    while (at === made || at.startsWith(`${made}${sep}`)) {
      await rmdir(join(directory, at));
      at = dirname(at);
    }
  } catch {
    /* Not empty, or already gone: something else is using it. */
  }
}

/**
 * Take one step back. Safe to run twice, and for a step that was noted and
 * never taken.
 */
async function undoStep(
  step: Step,
  directory: string,
  journalPath: string,
  indexes: () => Promise<IndexStore>,
): Promise<void> {
  const kept = join(journalPath, String(step.id));
  switch (step.op) {
    case "write": {
      const target = join(directory, step.path);
      if (step.kept) {
        if (await exists(kept)) await moveAcross(kept, target);
      } else {
        await rm(target, { force: true });
        await removeMade(directory, step.path, step.made);
      }
      return;
    }
    case "move": {
      const from = join(directory, step.from);
      const to = join(directory, step.to);
      if ((await exists(to)) && !(await exists(from))) {
        await moveAcross(to, from);
      }
      await removeMade(directory, step.to, step.made);
      return;
    }
    case "remove": {
      const path = join(directory, step.path);
      if ((await exists(kept)) && !(await exists(path))) {
        await moveAcross(kept, path);
      }
      return;
    }
    case "rows": {
      const { clear, rows } = deserialize(
        Buffer.from(step.rows, "base64"),
      ) as Rows;
      const store = await indexes();
      /* Lists nobody has built must not come to look built (F30). */
      if (!(await store.has(step.space))) return;
      await store.batch(
        step.space,
        rows.map(({ key, value, missing }) =>
          missing ? { remove: key } : { put: key, value },
        ),
        { clear },
      );
    }
  }
}

/** One hold's journal. `writeLock.ts` opens and closes it. */
export class Journal {
  open = true;
  private started: Promise<void> | undefined;
  private head: string | null = null;
  private nextId = 1;
  /** Steps of finished outermost writes the hold has not committed. */
  private loose: Step[] = [];
  /** An undo failed part-way: what is left of it is the next holder's. */
  private unfinished = false;
  readonly path: string;

  constructor(
    readonly home: Home,
    readonly directory: string,
    writeId: string,
    readonly stillHeld: () => Promise<boolean>,
  ) {
    this.path = join(home.directory, `${NAME}${writeId}`);
  }

  /** The revision this write is made over. */
  get expected(): string | null {
    return this.head;
  }

  private line(value: object): Promise<void> {
    return appendFile(join(this.path, "steps"), `${JSON.stringify(value)}\n`);
  }

  /** Where HEAD is as an outermost scope begins. */
  async begin(): Promise<void> {
    const head = await this.home.head();
    if (head === this.head) return;
    this.head = head;
    if (this.started) await this.settle(this.loose.splice(0));
  }

  /** An outermost scope is over. Its steps wait for a commit, or for nobody. */
  finish(steps: Step[]): void {
    this.loose.push(...steps);
  }

  /** The hold committed outside any scope. */
  settleFinished(head?: string): Promise<void> {
    return this.settle(this.loose.splice(0), head);
  }

  async note(
    step: (id: number, kept: string) => Promise<Omit<Step, "id">>,
  ): Promise<Step> {
    this.started ??= (async () => {
      await mkdir(this.path, { recursive: true });
      await this.line({ head: this.head });
    })();
    await this.started;
    const id = this.nextId++;
    const noted = {
      id,
      ...(await step(id, join(this.path, String(id)))),
    } as Step;
    await this.line(noted);
    return noted;
  }

  /** These steps stand, or never happened: nobody takes them back. */
  async settle(steps: Step[], head?: string): Promise<void> {
    if (head) this.head = head;
    if (!this.started) return;
    await this.line({ settled: steps.map(({ id }) => id), head: this.head });
  }

  /** Whether the steps were taken back. */
  async undo(steps: Step[], indexes: () => Promise<IndexStore>) {
    if (steps.length === 0) return true;
    /*
     * In a database another program's revision is only records, and none of
     * this write's have landed: its files and rows are still its own.
     */
    const moved = async () =>
      this.home.git && (await this.home.head()) !== this.head;
    if (!(await this.stillHeld()) || (await moved())) {
      await addIndexedSince(this.directory, { all: true });
      await this.settle(steps);
      return false;
    }
    try {
      for (const step of [...steps].reverse()) {
        await undoStep(step, this.directory, this.path, indexes);
      }
    } catch (error) {
      this.unfinished = true;
      throw error;
    }
    await this.settle(steps);
    return true;
  }

  async close(): Promise<void> {
    this.open = false;
    if (this.started && !this.unfinished) {
      await rm(this.path, { recursive: true, force: true });
    }
  }
}

/** Take back one dead writer's steps, and answer how many there were. */
async function recover(
  path: string,
  home: Home,
  directory: string,
  indexes: () => Promise<IndexStore>,
): Promise<number> {
  const raw = await readFile(join(path, "steps"), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      /* Killed between making the folder and writing to it. */
      if (error.code === "ENOENT") return "";
      throw error;
    },
  );
  const lines = raw.split("\n");
  /* What follows the last newline was cut short: that step never began. */
  lines.pop();
  let head: string | null = null;
  const steps = new Map<number, Step>();
  /** Every file it changed or was about to, whatever became of them. */
  const paths = new Set<string>();
  for (const line of lines) {
    const noted = JSON.parse(line) as
      Step | { settled?: number[]; head: string | null };
    if ("id" in noted) {
      steps.set(noted.id, noted);
      if (noted.op === "move") paths.add(noted.from).add(noted.to);
      else if (noted.op !== "rows") paths.add(noted.path);
    } else {
      head = noted.head;
      for (const id of noted.settled ?? []) steps.delete(id);
    }
  }
  /* First, while the folders are where it left them. */
  await removeTemporaries(directory, paths, basename(path).slice(NAME.length));
  /* HEAD elsewhere: its commit landed and only the note of it is missing, or
   * something else has committed since. Either way the files stay. */
  if (steps.size > 0 && (await home.head()) !== head) {
    await addIndexedSince(directory, { all: true });
    steps.clear();
  }
  const last = await stat(join(path, "steps")).catch(() => null);
  for (const step of [...steps.values()].sort((a, b) => b.id - a.id)) {
    if (last && step.op === "write") {
      await keepLaterEdit(directory, step.path, path, last.mtimeMs);
    }
    await undoStep(step, directory, path, indexes);
  }
  /* Killed between its commit and bringing git's own index up to it, it would
   * leave these files looking changed, and staged back to what they were. Held
   * up by another git command, that is the next commit's to do. */
  if (home.git && head !== null && paths.size > 0) {
    const args = [...paths].map((name) => `:(literal)${name}`);
    await runGit(directory, ["reset", "-q", "--", ...args]).catch(() =>
      appendFile(
        join(dirname(path), PENDING_NAME),
        `${[...paths].join("\0")}\0`,
      ),
    );
  }
  await rm(path, { recursive: true, force: true });
  return steps.size;
}

/** Longer than a step takes after it is noted. */
const LATER_MS = 5_000;

/**
 * A file someone changed after the write died is about to be replaced by the
 * one from before it. Keep theirs beside the journal, and say where.
 */
async function keepLaterEdit(
  directory: string,
  name: string,
  path: string,
  lastStep: number,
): Promise<void> {
  const target = join(directory, name);
  const found = await stat(target).catch(() => null);
  if (!found?.isFile() || found.mtimeMs <= lastStep + LATER_MS) return;
  const kept = join(`${path}.edited`, name);
  await mkdir(dirname(kept), { recursive: true });
  await copyFile(target, kept);
  console.warn(
    `${name} was changed after the write that was interrupted; that version is in ${kept}`,
  );
}

/** The half-written files a dead write left beside `paths` (`atomicWrite.ts`). */
async function removeTemporaries(
  directory: string,
  paths: Iterable<string>,
  writeId: string,
): Promise<void> {
  for (const folder of new Set([...paths].map((path) => dirname(path)))) {
    const names = await readdir(join(directory, folder)).catch(() => []);
    for (const name of names) {
      if (ATOMIC_TEMP.test(name) && name.includes(`.${writeId}.`)) {
        await rm(join(directory, folder, name), { force: true });
      }
    }
  }
}

/**
 * Take back what writers that died left half done. Called with the lock just
 * taken, before anything is written. One that can't be undone is set aside
 * under its own name, `.failed` added, rather than stop every later write.
 */
export async function recoverJournals(
  home: Home,
  directory: string,
  indexes: () => Promise<IndexStore>,
): Promise<void> {
  const names = (await readdir(home.directory)).filter((name) =>
    JOURNAL.test(name),
  );
  for (const name of names.sort().reverse()) {
    const path = join(home.directory, name);
    try {
      const undone = await recover(path, home, directory, indexes);
      if (undone > 0) {
        console.warn(
          `A write was interrupted; what it had changed was put back (${undone} steps).`,
        );
      }
    } catch (error) {
      await addIndexedSince(directory, { all: true }).catch(() => undefined);
      await rename(path, `${path}.failed`).catch(() => undefined);
      console.warn(
        `A write was interrupted and could not be put back; what it noted is in ${path}.failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

/** What one `allOrNothing` has done so far, its finished inner ones included. */
interface Scope {
  journal: Journal;
  /** The content directory, as its writer spells it. */
  directory: string;
  /** Absent on a hold's own scope, which records nothing. */
  steps?: Step[];
  /** The inner scopes' queue. */
  turn: Promise<void>;
  /** The lists its rows were noted from. */
  store?: IndexStore;
  /** What it does to records in a database, by `recordKey`: not there yet. */
  records: Map<string, RecordChange>;
}

const scopes = new AsyncLocalStorage<readonly Scope[]>();

/** Run a hold's `fn` with its journal in reach. */
export function withJournal<T>(
  journal: Journal,
  fn: () => Promise<T>,
): Promise<T> {
  const scope: Scope = {
    journal,
    directory: journal.directory,
    turn: Promise.resolve(),
    records: new Map(),
  };
  return scopes.run([...(scopes.getStore() ?? []), scope], fn);
}

/** Work that outlives the hold belongs to no write of it. */
export function outsideJournal<T>(fn: () => T): T {
  return scopes.exit(fn);
}

/** The innermost scope that `matches`, unless its hold is over. */
function innermost(matches: (scope: Scope) => boolean): Scope | undefined {
  const scope = scopes.getStore()?.findLast(matches);
  return scope?.journal.open ? scope : undefined;
}

/** An error that says what a failed write left behind, told it left nothing. */
export interface TellsWhatIsLeft {
  tookBack?(): void;
}

/**
 * Run a write so that it lands whole or leaves nothing: if `fn` throws, every
 * file and list row it changed is put back before the error goes on.
 *
 * Under the write lock. Without it (in a plain folder, that is) `fn` just runs.
 */
export async function allOrNothing<T>(
  contentDirectory: string,
  fn: () => Promise<T>,
): Promise<T> {
  const home = await homeOf(contentDirectory);
  if (!home) return fn();
  const parent = innermost((s) => s.journal.home.directory === home.directory);
  if (!parent) return fn();

  const run = parent.turn.then(async () => {
    const { journal } = parent;
    if (!parent.steps) await journal.begin();
    const scope: Scope & { steps: Step[] } = {
      journal,
      directory: contentDirectory,
      steps: [],
      turn: Promise.resolve(),
      records: new Map(),
    };
    try {
      const result = await scopes.run(
        [...(scopes.getStore() ?? []), scope],
        fn,
      );
      if (parent.steps) parent.steps.push(...scope.steps);
      else journal.finish(scope.steps);
      for (const [key, change] of scope.records) {
        parent.records.set(key, change);
      }
      parent.store ??= scope.store;
      return result;
    } catch (error) {
      try {
        const undone = await journal.undo(scope.steps, async () => {
          if (!scope.store) throw new Error("rows were noted from no store");
          return scope.store;
        });
        if (undone) (error as TellsWhatIsLeft | null)?.tookBack?.();
      } catch (problem) {
        /* The write's own error is the one to answer. */
        console.warn(
          `Taking back a write that failed did not finish; the next write will: ${problem instanceof Error ? problem.message : String(problem)}`,
        );
      }
      throw error;
    }
  });
  parent.turn = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** The recording scope `path` is written in, and the path inside it. */
function scopeOf(path: string) {
  const absolute = resolve(path);
  let inside = "";
  const scope = innermost(({ directory }) => {
    inside = relative(resolve(directory), absolute);
    return (
      inside !== "" &&
      inside !== ".." &&
      !inside.startsWith(`..${sep}`) &&
      inside !== ".git" &&
      !inside.startsWith(`.git${sep}`)
    );
  });
  return scope?.steps ? { ...scope, steps: scope.steps, inside } : undefined;
}

/** Call before the file at `path` is written, replaced or removed. */
export async function beforeWrite(path: string): Promise<void> {
  const scope = scopeOf(path);
  if (!scope) return;
  const { journal, steps, directory, inside } = scope;
  steps.push(
    await journal.note(async (_id, keptPath) => {
      const kept = await exists(path);
      if (kept) await keepFile(path, keptPath);
      const made = kept ? undefined : await firstMissing(directory, inside);
      return { op: "write", path: inside, kept, ...(made ? { made } : {}) };
    }),
  );
}

/** Call before `from` is renamed to `to`. */
export async function beforeMove(from: string, to: string): Promise<void> {
  const scope = scopeOf(to);
  if (!scope) return;
  const { journal, steps, directory, inside } = scope;
  steps.push(
    await journal.note(async () => {
      const made = await firstMissing(directory, inside);
      return {
        op: "move",
        from: relative(resolve(directory), resolve(from)),
        to: inside,
        ...(made ? { made } : {}),
      };
    }),
  );
}

/** Remove a folder, so that the write it belongs to can put it back. */
export async function removeFolder(path: string): Promise<void> {
  const scope = scopeOf(path);
  if (!scope) return rm(path, { recursive: true });
  const { journal, steps, inside } = scope;
  const step = await journal.note(async () => ({ op: "remove", path: inside }));
  steps.push(step);
  await moveAcross(path, join(journal.path, String(step.id)));
}

/** The rows `ops` are about to change, as they are now. */
async function rowsBefore(
  store: IndexStore,
  space: string,
  ops: IndexOp[],
  clear: boolean | undefined,
): Promise<Rows> {
  if (clear) {
    return {
      clear,
      rows: await store.range(space, { start: null }),
    };
  }
  const rows: Rows["rows"] = [];
  for (const op of ops) {
    if ("removeRange" in op) {
      rows.push(...(await store.range(space, op.removeRange)));
      continue;
    }
    const key = "put" in op ? op.put : op.remove;
    const value = await store.get(space, key);
    rows.push(value === undefined ? { key, missing: true } : { key, value });
  }
  return { rows };
}

/** `store` for `directory`, noting each batch's old rows where a write is on. */
export function journaled(store: IndexStore, directory: string): IndexStore {
  return {
    ...store,
    async batch(space: string, ops: IndexOp[], options: BatchOptions = {}) {
      const scope = innermost((s) => resolve(s.directory) === directory);
      if (!scope?.steps || (ops.length === 0 && !options.clear)) {
        return store.batch(space, ops, options);
      }
      const { journal, steps } = scope;
      scope.store = store;
      const step = await journal.note(async () => ({
        op: "rows",
        space,
        rows: serialize(
          await rowsBefore(store, space, ops, options.clear),
        ).toString("base64"),
      }));
      try {
        await store.batch(space, ops, options);
      } catch (error) {
        /* A batch that throws changed nothing (`store/types.ts`), and one that
         * is tried again is noted again. */
        await journal.settle([step]);
        throw error;
      }
      steps.push(step);
    },
  };
}

/**
 * The commit landed (or there was nothing to commit), so what it was for
 * stands: the write it was made in, or the hold's finished ones when it was
 * made in none. Never throws: the commit is made, and one this could not note
 * still shows by HEAD having moved.
 */
export async function settleWrites(
  directory: string,
  commit?: string,
): Promise<void> {
  const scope = innermost((s) => s.journal.home.directory === directory);
  if (!scope) return;
  const { journal, steps } = scope;
  await (
    steps
      ? journal.settle(steps.splice(0), commit)
      : journal.settleFinished(commit)
  ).catch(() => undefined);
}

const recordKey = (space: string, id: string) => `${space}\0${id}`;

/** The open scopes of `contentDirectory`'s hold, the innermost first. */
function scopesOf(contentDirectory: string): Scope[] {
  const directory = resolve(contentDirectory);
  return (scopes.getStore() ?? [])
    .filter((s) => s.journal.open && resolve(s.directory) === directory)
    .reverse();
}

/** Every record change this write can see and nobody else can yet. */
export function pendingRecords(contentDirectory: string): RecordChange[] {
  const seen = new Map<string, RecordChange>();
  for (const { records } of scopesOf(contentDirectory)) {
    for (const [key, change] of records) {
      if (!seen.has(key)) seen.set(key, change);
    }
  }
  return [...seen.values()];
}

/** Keep a change for when the write lands; false when there is no write on. */
export function holdRecord(
  contentDirectory: string,
  change: RecordChange,
): boolean {
  const scope = scopesOf(contentDirectory)[0];
  scope?.records.set(recordKey(change.space, change.id), change);
  return scope !== undefined;
}

/**
 * Land what the innermost scope did to records, with `apply`, which is told
 * the revision they were made over. An outer scope's own changes wait for it,
 * but for those to the same records, which these ones came after.
 */
export async function landRecordsWith(
  contentDirectory: string,
  apply: (
    changes: RecordChange[],
    expect: string | null,
  ) => Promise<string | null>,
): Promise<{ from: string | null; to: string | null } | undefined> {
  const [scope, ...outer] = scopesOf(contentDirectory);
  if (!scope) return undefined;
  const { journal, records } = scope;
  if (!scope.steps) await journal.begin();
  const from = await journal.home.head();
  const changes = [...records];
  let to = from;
  if (changes.length > 0) {
    if (!(await journal.stillHeld())) {
      throw new Error(
        "this write's lock was taken over as stale before it could land",
      );
    }
    to = await apply(
      changes.map(([, change]) => change),
      journal.expected,
    );
    for (const [key] of changes) {
      records.delete(key);
      for (const other of outer) other.records.delete(key);
    }
  }
  await settleWrites(journal.home.directory, to ?? undefined);
  return { from, to };
}
