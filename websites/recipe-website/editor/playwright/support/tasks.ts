import {
  copy,
  ensureDir,
  outputFile,
  outputJSON,
  pathExists,
  readFile,
  readJSON,
  remove,
  writeFile,
} from "fs-extra";
import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { simpleGit } from "simple-git";
import { gitWithEnv } from "@discontent/cms/git/client";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import {
  writeIndexedHead,
  writeIndexVersion,
} from "@discontent/cms/git/indexStamp";
import { ulid } from "@discontent/cms/util/ulid";
import { recipeContentTypes } from "../../controller/contentTypes";
import { writeExportStamp } from "../../controller/exportStamp";
import { currentIndexVersion } from "../../controller/indexVersion";
import type { JobLine } from "../../controller/jobs/log";
import {
  logPath,
  metaPath,
  newJobMeta,
  readJobMeta,
  writeJobMeta,
  type JobMeta,
} from "../../controller/jobs/store";
import { addTokenToUser, removeTokensFromUser } from "../../src/users";
import { FIXTURE_ORIGIN_PORT, workerDir, workerPort } from "./workers";

const projectRoot = resolve(__dirname, "..", "..");
/*
 * 66t2: this worker's state, beside its own server (`workers.ts`). Slot 0's
 * are `test-content`, `test-settings`, … as they always were.
 */
const testContentDir = workerDir("content");
const testSettingsDir = workerDir("settings");
const testRemotesDir = workerDir("remotes");
const testClonesDir = workerDir("clones");
const testJobsDir = workerDir("jobs");
const fixturesRoot = resolve(projectRoot, "playwright", "fixtures");
/*
 * What the server keeps of earlier imports in its job store, `test-jobs`:
 * the model's readings (38c, `controller/jobs/readingCache.ts`) and each
 * photo set's transcription beside its photos (38-De5,
 * `controller/jobs/photos.ts`). `test-jobs` outlives a test and a run, so
 * without this any second reading of the same photo — a rerun, a retry,
 * `--repeat-each` — reused the first one's transcription and never showed
 * the vision step `photo-import.spec` watches (40f). And (62m) the batches
 * of pasted links: one left with a link that needs you would put its chip
 * in every later page's masthead.
 */
const testKeptReadingDirs = ["readings", "photos", "batches"].map((name) =>
  resolve(testJobsDir, name),
);

/**
 * Remove a directory, recursively.
 *
 * `test-content` needs no retries: the `resetData` and `loadGitFixture`
 * fixtures (`support/test.ts`) hold the server's writes around the reset
 * (41b, `test-hold-writes`). The writes in flight finish before the removal
 * starts, and one that arrives before the release is refused, not deferred
 * to land in the new fixture. 40f's `maxRetries` and `EEXIST` loop absorbed
 * that race instead (40-Tf5) — and let a late file into the next test. A new
 * `ENOTEMPTY` or `EEXIST` here names a writer that bypasses the write gate
 * (`packages/cms/fs/writeGate.ts`): route it through the gate, don't retry.
 */
async function removeDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}

/**
 * The job store's kept readings and photos (Tf2), which `fs.rm` still
 * retries (`ENOTEMPTY`, `EBUSY`). An import job outlives the test that
 * started it and writes there without passing the content write gate — it
 * isn't content — so a job the previous test queued can still be filing its
 * reading as this test resets.
 */
async function removeJobStoreDir(dir: string): Promise<void> {
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 50,
  });
}

/**
 * A finished job written straight into the server's job store (38b), as
 * another process records one — the CLI's local backend, the stdio MCP
 * server — through the same module (`controller/jobs/store`). The server
 * never ran it, so only reading the store shows it. Answers its id.
 */
export async function recordOutsideJob(label: string): Promise<string> {
  const dir = testJobsDir;
  await ensureDir(dir);
  const id = ulid();
  const now = Date.now();
  await writeJobMeta(dir, {
    ...newJobMeta(
      id,
      {
        kind: "inspect",
        label,
        spec: { kind: "inspect", url: "https://pies.test/outside" },
        status: "done",
      },
      now,
    ),
    startedAt: now,
    endedAt: now + 5,
    result: {},
  });
  return id;
}

/**
 * A job planted in the server's store with a step log (48c), as another
 * process leaves one: `patch` over a fresh record (this test process's pid,
 * so a `running` one stays live until `endPlantedJob`), `lines` as its
 * `<id>.log.jsonl`. `at` dates its id (a ULID sorts by time). Answers its
 * id.
 */
export async function plantJob(
  patch: Partial<JobMeta> & Pick<JobMeta, "kind" | "label" | "spec">,
  { lines = [], at = Date.now() }: { lines?: JobLine[]; at?: number } = {},
): Promise<string> {
  const dir = testJobsDir;
  await ensureDir(dir);
  const id = ulid(at);
  const base = newJobMeta(
    id,
    { kind: patch.kind, label: patch.label, spec: patch.spec },
    at,
  );
  await writeJobMeta(dir, { ...base, ...patch, id });
  if (lines.length) {
    await writeFile(
      logPath(dir, id),
      lines.map((line) => JSON.stringify(line)).join("\n") + "\n",
    );
  }
  return id;
}

/** End a planted live job (48c): no other test sees it running. */
export async function endPlantedJob(
  id: string,
  status: JobMeta["status"] = "cancelled",
): Promise<void> {
  const dir = testJobsDir;
  const meta = await readJobMeta(dir, id).catch(() => undefined);
  if (!meta) return;
  const { waiting: _waiting, ...rest } = meta;
  await writeJobMeta(dir, { ...rest, status, endedAt: Date.now() });
}

/** Take planted jobs out of the store again (48c). */
export async function removePlantedJobs(ids: readonly string[]): Promise<void> {
  const dir = testJobsDir;
  for (const id of ids) {
    await remove(metaPath(dir, id));
    await remove(logPath(dir, id));
  }
}

export function fixturePath(...segments: string[]): string {
  return resolve(fixturesRoot, ...segments);
}

export function projectPath(relative: string): string {
  return resolve(projectRoot, relative);
}

export async function resetData(fixture?: string): Promise<void> {
  await removeDir(testSettingsDir);
  await removeDir(testContentDir);
  await removeDir(testRemotesDir);
  await removeDir(testClonesDir);
  for (const dir of testKeptReadingDirs) await removeJobStoreDir(dir);
  if (fixture) {
    await copy(fixturePath("test-content", fixture), testContentDir);
    await portFixturePages(testContentDir);
  }
  await copy(fixturePath("users"), resolve(testContentDir, "users"));
}

/**
 * The fixture pages a server imports from itself (`uploads/*.html`) name
 * their images on `localhost:3019`. A server on another port — another
 * worker's (66t2), or `PLAYWRIGHT_PORT` set — reads them as its own.
 */
async function portFixturePages(contentDir: string): Promise<void> {
  const port = workerPort();
  if (port === FIXTURE_ORIGIN_PORT) return;
  const uploads = resolve(contentDir, "uploads");
  if (!(await pathExists(uploads))) return;
  const from = `localhost:${FIXTURE_ORIGIN_PORT}`;
  const to = `localhost:${port}`;
  for (const name of await readdir(uploads)) {
    if (!/\.(html?|json)$/.test(name)) continue;
    const file = resolve(uploads, name);
    const text = await readFile(file, "utf8");
    if (text.includes(from)) await writeFile(file, text.split(from).join(to));
  }
}

/**
 * Mint an API token for a fixture user (22d/D10).
 *
 * Written straight into `test-content/users/<email>` through `src/users` — the
 * same module the server reads it back with, so the test cannot pass against a
 * path or a hash format the app does not use. That is the whole reason it goes
 * through the module rather than writing the JSON here.
 *
 * Call it *after* `resetData`, which recreates `test-content/users/` from the
 * fixture and would otherwise wipe the token.
 */
export async function createApiToken(
  email = "admin@nextmail.com",
  name = "playwright",
  scope: "read" | "write" = "write",
): Promise<string> {
  return addTokenToUser(testContentDir, email, name, { scope });
}

/** `scripts/revoke-token.ts`'s seat, by name (27b). Returns how many went. */
export async function revokeApiToken(
  email = "admin@nextmail.com",
  name = "playwright",
): Promise<number> {
  return (await removeTokensFromUser(testContentDir, email, { name })).length;
}

/**
 * A digest of the featured-recipes content index, as bytes on disk.
 *
 * The engine's dependent pass opens this environment only when a write moves a
 * field something borrows, and LMDB advances the meta page on any commit — so
 * an unchanged digest is the observable form of "this write did no featured
 * work at all", not merely "it wrote the same value back".
 *
 * Hashing the file rather than reading the index keeps the test process out of
 * LMDB entirely, so it cannot contend with the server that has the same
 * environment open. Absent file hashes to "", which is what a fixture with no
 * featured recipes gives.
 */
export async function readFeaturedRecipeIndexDigest(): Promise<string> {
  const dataFile = resolve(
    testContentDir,
    "featured-recipes",
    "index",
    "data.mdb",
  );
  if (!(await pathExists(dataFile))) return "";
  return createHash("sha256")
    .update(await readFile(dataFile))
    .digest("hex");
}

/**
 * Corrupt a recipe's data file behind the app's back.
 *
 * The point is a read that *must not happen*: a featured card renders from
 * borrowed values on the featured index, so it survives its recipe becoming
 * unparseable. Invalid JSON rather than a deletion, so the failure is a parse
 * error on a file that is still there — no code path can mistake it for the
 * ordinary dangling-reference case.
 */
export async function makeRecipeUnreadable(slug: string): Promise<void> {
  await writeFile(
    resolve(testContentDir, "recipes", "data", slug, "recipe.json"),
    "{ this is not json",
  );
}

/**
 * Delete a recipe's uploaded file behind the app's back (28d, D10): the
 * recipe still names it, as on a mirror that has not received it yet.
 */
export async function removeRecipeUpload(
  slug: string,
  filename: string,
): Promise<void> {
  await remove(
    resolve(testContentDir, "uploads", "recipe", slug, "uploads", filename),
  );
  await removePhotoCopies(slug);
}

/** Delete the resized copies of a recipe's photos, as if it were just saved. */
export async function removePhotoCopies(slug: string): Promise<void> {
  await remove(
    resolve(testContentDir, "transformed-images", "uploads", "recipe", slug),
  );
}

export async function copyFixtures(fixtureName: string): Promise<void> {
  const fixtureDir = fixturePath("test-content", fixtureName);
  await remove(fixtureDir);
  await copy(testContentDir, fixtureDir);
}

/** A JSON file of the test content, parsed (48d's merged record). */
export async function readContentJson(relative: string): Promise<unknown> {
  return readJSON(resolve(testContentDir, relative));
}

export async function getContentGitLog(): Promise<string[]> {
  const log = await simpleGit(testContentDir).log();
  return log.all.map((item) => item.message);
}

/**
 * `date` (an ISO instant) pins the initial commit's author and committer
 * date (54d): a visual test whose page shows the latest change's time would
 * otherwise draw today's, and its mask's width follows the date's text.
 */
export async function initializeContentGit({
  date,
}: { date?: string } = {}): Promise<void> {
  /* simple-git 4 refuses an `.env()` naming a `GIT_*` it was not told to allow. */
  const git = date
    ? gitWithEnv(
        { baseDir: testContentDir },
        { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      )
    : simpleGit(testContentDir);
  await git.init();
  /*
   * Every derived directory, from the same source the production writer uses
   * (§13, F21) — this list and that one drifted apart twice before they shared
   * an owner, in both directions: `/featured-recipes/index` was missing here
   * until D2a, and `/pages/index` was present only here.
   */
  await writeFile(
    resolve(testContentDir, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git.add(".").commit("Initial commit");
  /*
   * The fixture's prebuilt indexes describe exactly what was just committed,
   * so record that — as the editor's own Initialize does (27b). Without it
   * every `/git` visit would show the stale-index banner. And the code that
   * built them (epic 39, D1): the fixture rebuild runs this checkout's specs.
   */
  await writeIndexedHead(testContentDir);
  await writeIndexVersion(testContentDir, currentIndexVersion());
}

/**
 * Epic 39, D6: record an export of the test content's current HEAD, as a
 * finished Build does (`controller/exportStamp.ts`).
 */
export async function writeContentExportStamp(at: string): Promise<void> {
  const head = (await simpleGit(testContentDir).revparse(["HEAD"])).trim();
  await writeExportStamp(testContentDir, { head, at });
}

/** A plain commit in the test content (a file outside every content type). */
export async function commitInContent(relative: string): Promise<void> {
  const git = simpleGit(testContentDir);
  await outputFile(resolve(testContentDir, relative), `${ulid()}\n`);
  await git.add(relative).commit(`Add ${relative}`);
}

/** The test content's recorded index version (epic 39, D1), set by hand. */
export async function writeContentIndexVersion(version: string): Promise<void> {
  await writeIndexVersion(testContentDir, version);
}

export async function writeSettings(
  settings: Record<string, unknown>,
): Promise<void> {
  await outputJSON(resolve(testSettingsDir, "settings.json"), settings, {
    spaces: 2,
  });
}

/** The test server's settings.json as written, `{}` when there is none. */
export async function readSettings(): Promise<Record<string, unknown>> {
  try {
    return await readJSON(resolve(testSettingsDir, "settings.json"));
  } catch {
    return {};
  }
}

export async function loadGitFixture(fixture: string): Promise<void> {
  await removeDir(testContentDir);
  const fixtureBundlePath = fixturePath("git-test-content", fixture);
  await simpleGit().clone(fixtureBundlePath, testContentDir);
}

/** Create an empty bare repo to act as a sync remote. Returns its path. */
export async function createBareRemote(name = "origin"): Promise<string> {
  const remotePath = resolve(testRemotesDir, `${name}.git`);
  await remove(remotePath);
  await ensureDir(remotePath);
  await simpleGit().raw(["init", "--bare", remotePath]);
  return remotePath;
}

/** Point the content repo at a remote and push the current branch, setting upstream. */
export async function addRemoteAndPush(
  remoteUrl: string,
  name = "origin",
): Promise<void> {
  const git = simpleGit(testContentDir);
  await git.addRemote(name, remoteUrl);
  const status = await git.status();
  await git.push(["-u", name, status.current ?? "main"]);
}

/** Clone a remote into a scratch dir representing another app instance. */
export async function cloneFromRemote(
  remoteUrl: string,
  name = "clone",
): Promise<string> {
  const cloneDir = resolve(testClonesDir, name);
  await remove(cloneDir);
  await ensureDir(testClonesDir);
  await simpleGit().clone(remoteUrl, cloneDir);
  const git = simpleGit(cloneDir);
  await git.addConfig("user.email", "other@instance.test");
  await git.addConfig("user.name", "Other Instance");
  return cloneDir;
}

function recipeData(name: string) {
  return {
    name,
    description: "",
    date: 1767734335998,
    prepTime: 0,
    cookTime: 0,
    totalTime: 0,
    recipeYield: "",
  };
}

/** Add a brand-new recipe in a clone and commit it. */
export async function addRecipeInClone(
  cloneDir: string,
  slug: string,
  name: string,
): Promise<void> {
  const file = resolve(cloneDir, "recipes", "data", slug, "recipe.json");
  await outputJSON(file, recipeData(name));
  await simpleGit(cloneDir).add(".").commit(`Add new recipe: ${slug}`);
}

/** Change an existing recipe's name in a clone and commit it. */
export async function editRecipeInClone(
  cloneDir: string,
  slug: string,
  name: string,
): Promise<void> {
  const file = resolve(cloneDir, "recipes", "data", slug, "recipe.json");
  const data = await readJSON(file);
  data.name = name;
  await outputJSON(file, data);
  await simpleGit(cloneDir).add(".").commit(`Update recipe: ${slug}`);
}

/**
 * The other side adds a tag to a recipe (48d's "keep both"): a change to a
 * field this side's edit of the name leaves alone. Written as one line, as
 * `editRecipeInClone` writes, so git's text merge conflicts whatever the
 * fields were.
 */
export async function tagRecipeInClone(
  cloneDir: string,
  slug: string,
  tag: string,
): Promise<void> {
  const file = resolve(cloneDir, "recipes", "data", slug, "recipe.json");
  const data = await readJSON(file);
  data.tags = [...(Array.isArray(data.tags) ? data.tags : []), tag];
  await outputJSON(file, data);
  await simpleGit(cloneDir).add(".").commit(`Update recipe: ${slug}`);
}

/**
 * A push that lands *in* the content repository, as one lands on the Pi (27b).
 *
 * The content repo takes `receive.denyCurrentBranch updateInstead`, a scratch
 * clone of it commits a recipe, and pushes straight back: the working tree
 * moves and the editor is told nothing — exactly the case the stale-index
 * banner exists for.
 */
export async function pushIntoContent(
  slug: string,
  name: string,
): Promise<void> {
  const content = simpleGit(testContentDir);
  await content.addConfig("receive.denyCurrentBranch", "updateInstead");
  const branch = (await content.status()).current ?? "main";
  const cloneDir = await cloneFromRemote(testContentDir, "laptop");
  await addRecipeInClone(cloneDir, slug, name);
  await simpleGit(cloneDir).push("origin", branch);
}

/** Push a clone's commits back to its remote. */
export async function pushClone(cloneDir: string): Promise<void> {
  await simpleGit(cloneDir).push();
}

/** Read commit messages directly from a bare remote (empty repo → []). */
export async function getRemoteLog(remoteUrl: string): Promise<string[]> {
  try {
    const log = await simpleGit(remoteUrl).log();
    return log.all.map((item) => item.message);
  } catch {
    return [];
  }
}
