import { copy, ensureDir, pathExists, readJson, remove } from "fs-extra";
import { readdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { simpleGit } from "simple-git";

const projectRoot = resolve(__dirname, "..", "..");
const testContentDir = resolve(projectRoot, "test-content");
const fixturesRoot = resolve(projectRoot, "playwright", "fixtures");

export function fixturePath(...segments: string[]): string {
  return resolve(fixturesRoot, ...segments);
}

/** The server keeps its records in SQLite (`instrumentation.ts`). */
const inSqlite = process.env.DEMO_STORE === "sqlite";

/**
 * Must match `PORT` in playwright.config.ts: `PLAYWRIGHT_PORT` there and in
 * the `:test` scripts, 3011 by default (40f — another app can hold 3011).
 */
const serverURL = `http://localhost:${Number(process.env.PLAYWRIGHT_PORT) || 3011}`;

/**
 * Whether any reset has been attempted yet in this worker.
 *
 * The tolerance below is deliberately one-shot; see `resetData`.
 */
let firstReset = true;

/**
 * POST one of the server's test routes and answer its JSON body. `tolerant`
 * swallows a failure and answers null: see `resetData` for the one call that
 * may.
 */
async function postTestRoute(
  path: string,
  tolerant: boolean,
): Promise<Record<string, unknown> | null> {
  const attempt = fetch(`${serverURL}${path}`, { method: "POST" });
  if (tolerant) {
    return attempt
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
  }
  const response = await attempt;
  if (!response.ok) {
    throw new Error(
      `POST ${serverURL}${path} failed: ${response.status} ${response.statusText}: ${await response.text()}`,
    );
  }
  return response.json();
}

export async function resetData(fixture?: string): Promise<void> {
  /*
   * Tolerates failure on the *first* reset only: that one can land before the
   * server is up, and there is nothing cached or being written yet at that
   * point. Every later failure throws. Swallowing them all — which is what
   * this did — turns a dead reset endpoint into a poisoned cache that surfaces
   * as an unrelated assertion failing in whichever test happens to run next,
   * and makes the whole suite quietly order-dependent. That is a debugging
   * session nobody should have to repeat.
   */
  const tolerant = firstReset;
  firstReset = false;
  /*
   * Hold the server's writes first (41b, 40-Tf5): `hold-writes` answers once
   * whatever the previous test started and did not wait for has finished,
   * and from then until `reset-cache` releases the hold, the engine's write
   * gate refuses new writes — so a late write from the previous test fails
   * instead of landing in this test's fixture. The plain remove and copy
   * below cannot race it: 40f's `ENOTEMPTY` retries and `EEXIST` loop
   * absorbed that race instead, and let a late file into the next test. A
   * new `ENOTEMPTY` or `EEXIST` here names a writer that bypasses
   * `packages/cms/fs/writeGate.ts`.
   */
  const held = await postTestRoute("/test/hold-writes", tolerant);
  const hold = typeof held?.hold === "string" ? held.hold : null;
  let failed: { error: unknown } | null = null;
  try {
    await rm(testContentDir, { recursive: true, force: true });
    if (fixture) {
      await copy(fixturePath("test-content", fixture), testContentDir);
    } else {
      await ensureDir(testContentDir);
    }
  } catch (error) {
    failed = { error };
  }
  /*
   * Rewinding the content directory is not a write, so it fires no cache
   * tags and the running server has no way to learn the corpus went
   * backwards. Tell it explicitly, or a page cached by one test leaks into
   * the next. The same route releases the hold — always, the reset failed or
   * not. When the reset failed, its error is the one worth seeing, so a
   * failing release is swallowed then rather than thrown over it.
   */
  const path = hold
    ? `/test/reset-cache?hold=${encodeURIComponent(hold)}`
    : "/test/reset-cache";
  const done = await postTestRoute(path, tolerant || failed !== null);
  if (failed) throw failed.error;
  /*
   * The route has moved the fixture's files into the database. Without them,
   * whatever still read or wrote one would fail here.
   */
  if (inSqlite) {
    for (const name of await readdir(testContentDir)) {
      if (!/^(\.discontent|(content|lists)\.sqlite.*)$/.test(name)) {
        await remove(resolve(testContentDir, name));
      }
    }
  }
  if (hold && !tolerant && done?.released !== true) {
    throw new Error(
      `The write hold ${hold} had ended before the reset finished (its 30 s limit, or a newer hold): the server may have written into test-content during the reset.`,
    );
  }
}

export async function copyFixtures(fixtureName: string): Promise<void> {
  const fixtureDir = fixturePath("test-content", fixtureName);
  await remove(fixtureDir);
  await copy(testContentDir, fixtureDir);
}

/** One index's entry in the dirty-page artifact. */
export interface PaginationIndexChanges {
  dirtyPages: number[];
  removedPages: number[];
  headPage: number;
  total: number;
}

const changesPath = resolve(testContentDir, ".pagination-changes.json");

/**
 * The dirty-page artifact the write path accumulates, keyed
 * `<contentType>/<indexName>`. Missing file reads as no recorded changes.
 */
export async function readPaginationChanges(): Promise<
  Record<string, PaginationIndexChanges>
> {
  if (!(await pathExists(changesPath))) return {};
  const parsed = await readJson(changesPath);
  return parsed?.indexes ?? {};
}

/**
 * The other half of the same artifact: which aggregates moved, as
 * `<contentType>/<name>`. Absent reads as none, which is the common case — an
 * aggregate is unchanged by almost every write.
 */
export async function readAggregateChanges(): Promise<string[]> {
  if (!(await pathExists(changesPath))) return [];
  const parsed = await readJson(changesPath);
  return parsed?.aggregates ?? [];
}

/**
 * Clear it, so the next assertion sees exactly one write's worth of change.
 *
 * Specs call this *after* `resetData`: the artifact is a dotfile inside the
 * content directory and `copyFixtures` copies the directory whole, so a
 * fixture carries whatever the generator left behind.
 */
export async function clearPaginationChanges(): Promise<void> {
  await remove(changesPath);
}

/** What the database keeps in place of commits, newest first. */
function savesInSqlite(): Array<{ message: string; files: string[] }> {
  const db = new DatabaseSync(resolve(testContentDir, "content.sqlite"), {
    readOnly: true,
  });
  const files: Record<string, string> = {
    "notes/data": "note.json",
    "bookmarks/data": "bookmark.json",
  };
  try {
    const rows = db
      .prepare(
        `SELECT v.n, v.message, c.space, c.id FROM revision v
         JOIN change c ON c.revision = v.n ORDER BY v.n DESC`,
      )
      .all() as { n: number; message: string; space: string; id: string }[];
    const saves = new Map<number, { message: string; files: string[] }>();
    for (const { n, message, space, id } of rows) {
      if (!saves.has(n)) saves.set(n, { message, files: [] });
      saves.get(n)!.files.push(`${space}/${id}/${files[space]}`);
    }
    return [...saves.values()];
  } finally {
    db.close();
  }
}

export async function getContentGitLog(): Promise<string[]> {
  if (inSqlite) return savesInSqlite().map(({ message }) => message);
  const git = simpleGit(testContentDir);
  const log = await git.log();
  return log.all.map((item) => item.message);
}

export async function getContentGitCommitFiles(): Promise<
  Array<{ message: string; files: string[] }>
> {
  if (inSqlite) return savesInSqlite();
  const git = simpleGit(testContentDir);
  const log = await git.log();
  const result: Array<{ message: string; files: string[] }> = [];
  for (let i = 0; i < log.all.length - 1; i++) {
    const entry = log.all[i];
    const nextEntry = log.all[i + 1];
    const diff = await git.diffSummary([entry.hash, nextEntry.hash]);
    result.push({
      message: entry.message,
      files: diff.files.map((f) => f.file),
    });
  }
  return result;
}

export async function initializeContentGit(): Promise<void> {
  if (inSqlite) return;
  await ensureDir(testContentDir);
  const git = simpleGit(testContentDir);
  await git.init();
  await git.add(".").commit("Initial commit", { "--allow-empty": null });
}
