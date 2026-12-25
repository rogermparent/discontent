import { randomUUID } from "node:crypto";
import {
  appendFile,
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { isContentSlug } from "../content/slugShape";
import { writeFileAtomic, writeJsonAtomic } from "../fs/atomicWrite";
import { assertNoMergeInProgress, commitContentChanges } from "../git/commit";
import { gitDirectory, runGit } from "../git/run";
import { currentWriteId, withWriteLock } from "../git/writeLock";
import type {
  CollectionLayout,
  ContentStore,
  ContentTx,
  RecordChange,
  RecordData,
  TransactResult,
  WriteMeta,
} from "./types";

const JOURNAL = "discontent-transaction";

/** One step, written down before it is taken, so it can be taken back. */
type Step =
  | { op: "write"; path: string; before: string | null }
  | { op: "move"; from: string; to: string }
  | { op: "remove"; path: string; kept: string };

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** `rename`, also across filesystems (a git directory can be on another). */
async function moveAcross(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  try {
    await rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    await cp(from, to, { recursive: true });
    await rm(from, { recursive: true });
  }
}

/**
 * The reference store: one JSON file per record in a git repository, in the
 * layout the engine already writes, byte for byte, through the engine's own
 * write lock and commit.
 *
 * What is new is that a write is all or nothing. Every step is first noted in
 * a journal in the git directory. A write that throws takes its steps back at
 * once; one whose process was killed is taken back by the next writer.
 */
export function gitContent({
  directory,
  layouts,
}: {
  directory: string;
  layouts: CollectionLayout[];
}): ContentStore {
  const byCollection = new Map(layouts.map((l) => [l.collection, l]));
  const layoutOf = (collection: string): CollectionLayout => {
    const layout = byCollection.get(collection);
    if (!layout) throw new Error(`Unknown collection "${collection}"`);
    return layout;
  };
  /** What a delete or a rename moves: the record's folder, or its file. */
  const itemPath = (collection: string, id: string) => {
    if (!isContentSlug(id)) throw new Error(`Not an id: ${JSON.stringify(id)}`);
    const { directory: folder, filename } = layoutOf(collection);
    return `${folder}/${id}${filename ? "" : ".json"}`;
  };
  const recordPath = (collection: string, id: string) => {
    const { filename } = layoutOf(collection);
    return `${itemPath(collection, id)}${filename ? `/${filename}` : ""}`;
  };
  const absolute = (path: string) => join(directory, path);

  /**
   * HEAD's commit. Read from the ref file where there is one, since this is
   * asked before and after every write and starting git takes longer than the
   * rest of the question; git answers for packed refs and other formats.
   */
  async function head(): Promise<string | null> {
    try {
      const gitDir = await gitDirectory(directory);
      const at = (await readFile(join(gitDir, "HEAD"), "utf8")).trim();
      const ref = at.startsWith("ref: ") ? at.slice(5) : null;
      const value = ref
        ? (await readFile(join(gitDir, ref), "utf8")).trim()
        : at;
      if (/^[0-9a-f]{40,64}$/.test(value)) return value;
    } catch {
      /* Not a loose ref: ask git. */
    }
    try {
      return (
        await runGit(directory, ["rev-parse", "--verify", "-q", "HEAD"])
      ).trim();
    } catch {
      return null;
    }
  }

  async function read(collection: string, id: string) {
    if (!isContentSlug(id)) return undefined;
    try {
      return JSON.parse(
        await readFile(absolute(recordPath(collection, id)), "utf8"),
      ) as RecordData;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  async function ids(collection: string) {
    const { directory: folder, filename } = layoutOf(collection);
    try {
      return (await readdir(absolute(folder), { withFileTypes: true }))
        .filter((entry) =>
          filename ? entry.isDirectory() : entry.name.endsWith(".json"),
        )
        .map(({ name }) => (filename ? name : name.slice(0, -5)))
        .filter(isContentSlug)
        .sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  /** The changed paths of a diff, as the records they belong to. */
  async function changesBetween(
    from: string | null,
    to: string,
  ): Promise<RecordChange[]> {
    const out = from
      ? await runGit(directory, [
          "diff-tree",
          "-r",
          "--name-status",
          "--no-renames",
          "-z",
          from,
          to,
        ])
      : (
          await runGit(directory, ["ls-tree", "-r", "--name-only", "-z", to])
        ).replace(/([^\0]+)\0/g, "A\0$1\0");
    const parts = out.split("\0");
    const changes: RecordChange[] = [];
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const [status, path] = [parts[i], parts[i + 1]];
      for (const layout of layouts) {
        if (!path.startsWith(`${layout.directory}/`)) continue;
        const [first, file, ...more] = path
          .slice(layout.directory.length + 1)
          .split("/");
        if (file !== layout.filename || more.length > 0) continue;
        if (!layout.filename && !first.endsWith(".json")) continue;
        const id = layout.filename ? first : first.slice(0, -5);
        changes.push({
          collection: layout.collection,
          id,
          kind: status === "D" ? "delete" : "put",
        });
      }
    }
    return changes;
  }

  /** Take `steps` back, newest first. Safe to run twice. */
  async function undo(journal: string, steps: Step[]): Promise<void> {
    for (const step of [...steps].reverse()) {
      if (step.op === "write") {
        const target = absolute(step.path);
        if (step.before) {
          await mkdir(dirname(target), { recursive: true });
          await copyFile(join(journal, step.before), target);
        } else {
          await rm(target, { force: true });
          /* The directory this write made, if nothing else is in it. */
          await rmdir(dirname(target)).catch(() => undefined);
        }
      } else {
        const [now, was] =
          step.op === "move"
            ? [absolute(step.to), absolute(step.from)]
            : [join(journal, step.kept), absolute(step.path)];
        if ((await exists(now)) && !(await exists(was))) {
          await moveAcross(now, was);
        }
      }
    }
  }

  /**
   * A journal found at the start of a write was left by a process that died
   * (its lock was ours to take). If its commit had landed, only the journal is
   * stale; if HEAD has not moved since it began, its steps are taken back; if
   * something else committed since, the files are that commit's business.
   */
  async function recover(journal: string): Promise<void> {
    const raw = await readFile(join(journal, "steps"), "utf8").catch(
      () => null,
    );
    if (raw !== null) {
      const lines = raw.split("\n");
      /* A last line with no newline was cut short: that step never began. */
      lines.pop();
      const [first, ...steps] = lines.map((line) => JSON.parse(line));
      const base = (first as { base: string | null } | undefined)?.base ?? null;
      if (first && (await head()) === base) await undo(journal, steps);
    }
    await rm(journal, { recursive: true, force: true });
  }

  return {
    kind: "git",
    capabilities: { history: true, files: true, network: false },
    revision: head,
    read,
    ids,
    transact<T>(
      meta: WriteMeta,
      fn: (tx: ContentTx) => Promise<T>,
    ): Promise<TransactResult<T>> {
      return withWriteLock(directory, meta.message, async () => {
        if (!currentWriteId()) {
          throw new Error(`${directory} is not a git repository`);
        }
        await assertNoMergeInProgress(directory);
        const journal = join(await gitDirectory(directory), JOURNAL);
        await recover(journal);

        const from = await head();
        await mkdir(journal, { recursive: true });
        const log = join(journal, "steps");
        await appendFile(log, `${JSON.stringify({ base: from })}\n`);
        const steps: Step[] = [];
        const touched = new Set<string>();
        const note = async (step: Step) => {
          await appendFile(log, `${JSON.stringify(step)}\n`);
          steps.push(step);
        };

        const write = async (path: string, run: () => Promise<void>) => {
          if (!touched.has(path)) {
            let before: string | null = null;
            if (await exists(absolute(path))) {
              before = randomUUID();
              await copyFile(absolute(path), join(journal, before));
            }
            await note({ op: "write", path, before });
            touched.add(path);
          }
          await run();
        };
        const remove = async (path: string) => {
          if (!(await exists(absolute(path)))) return;
          const kept = `${randomUUID()}/${basename(path)}`;
          await note({ op: "remove", path, kept });
          await moveAcross(absolute(path), join(journal, kept));
          touched.add(path);
        };
        const move = async (oldPath: string, newPath: string) => {
          if (!(await exists(absolute(oldPath)))) return;
          await note({ op: "move", from: oldPath, to: newPath });
          await moveAcross(absolute(oldPath), absolute(newPath));
          touched.add(oldPath);
          touched.add(newPath);
        };

        try {
          const value = await fn({
            read,
            ids,
            put: (collection, id, data) => {
              const path = recordPath(collection, id);
              return write(path, () =>
                writeJsonAtomic(absolute(path), data, { spaces: 2 }),
              );
            },
            delete: async (collection, id) => {
              await remove(itemPath(collection, id));
              await remove(`${layoutOf(collection).media}/${id}`);
            },
            move: async (collection, oldId, newId) => {
              await move(
                itemPath(collection, oldId),
                itemPath(collection, newId),
              );
              const { media } = layoutOf(collection);
              await move(`${media}/${oldId}`, `${media}/${newId}`);
            },
            files: {
              write: (path, bytes) =>
                write(path, () => writeFileAtomic(absolute(path), bytes)),
              remove,
            },
          });
          if (touched.size > 0) {
            await commitContentChanges(
              meta.message,
              meta.author,
              [...touched],
              directory,
            );
          }
          const revision = await head();
          return {
            value,
            from,
            revision,
            changes:
              revision && revision !== from
                ? await changesBetween(from, revision)
                : [],
          };
        } catch (error) {
          if ((await head()) === from) await undo(journal, steps);
          throw error;
        } finally {
          await rm(journal, { recursive: true, force: true });
        }
      });
    },
    async changesSince(revision) {
      const now = await head();
      if (!now) return null;
      try {
        return await changesBetween(revision, now);
      } catch {
        /* A revision this repository does not have (history rewritten). */
        return null;
      }
    },
    async history(collection, id, { limit = 50 } = {}) {
      if (!(await head())) return [];
      const out = await runGit(directory, [
        "log",
        `--max-count=${limit}`,
        "--format=%H%x1f%s%x1f%an%x1f%at",
        "--",
        recordPath(collection, id),
      ]);
      return out
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [revision, message, author, at] = line.split("\x1f");
          return { revision, message, author, at: Number(at) * 1000 };
        });
    },
    async readAt(revision, collection, id) {
      try {
        return JSON.parse(
          await runGit(directory, [
            "show",
            `${revision}:${recordPath(collection, id)}`,
          ]),
        ) as RecordData;
      } catch {
        return undefined;
      }
    },
    async close() {},
  };
}
