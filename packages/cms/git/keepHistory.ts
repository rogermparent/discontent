/**
 * Starting a small site's history, and keeping a private copy of it.
 *
 * A site saves to git only when its content folder is a repository, so
 * "Keep history" makes it one. The copy is a second repository in a place
 * the owner names: a folder on another disk, or an empty private repository
 * at a host. It is a remote of its own, sent to and never read from, never
 * with force, and only once the host has turned a stranger away.
 */
import { execFile } from "node:child_process";
import {
  appendFile,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { writeJsonAtomic } from "../fs/atomicWrite";
import { commitChanges } from "./commit";
import { hasCommits } from "./objects";
import {
  directoryIsGitRepo,
  GitCommandError,
  gitDirectory,
  runGit,
} from "./run";
import { withWriteLock } from "./writeLock";

const runFile = promisify(execFile);

interface Author {
  name: string;
  email: string;
}

/** A refusal in words for the person who asked. */
export class HistoryRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HistoryRefusal";
  }
}

/* --- keeping it ----------------------------------------------------------- */

/**
 * Who may sign in, password hashes and all (`<content>/users/<email>`): never
 * in a history made here, and never in a copy, whatever the folder's own
 * `.gitignore` says.
 */
const SIGN_INS = "users";
const isSignIn = (file: string) =>
  file.split("/")[0].toLowerCase() === SIGN_INS;

export interface StartHistoryOptions {
  /** The engine's derived paths (`derivedContentPaths`). */
  ignore: string;
  author?: Author;
  /** Whose name a save carries on a computer where git has none. */
  committer: string;
}

/** Make the content folder a repository and save all it holds. */
export async function startHistory(
  contentDirectory: string,
  { ignore, author, committer }: StartHistoryOptions,
): Promise<void> {
  if (await directoryIsGitRepo(contentDirectory)) return;
  await mkdir(contentDirectory, { recursive: true });
  /* Already kept by a repository around it: one inside would hide it there. */
  const kept = await runGit(contentDirectory, ["ls-files", "--", "."]).catch(
    () => "",
  );
  if (kept.trim() !== "") {
    throw new HistoryRefusal(
      "This folder is already part of a larger git repository, which keeps its history.",
    );
  }
  await runGit(contentDirectory, ["init", "-q", "-b", "main"]);
  try {
    await ensureCommitter(contentDirectory, committer);
    await commitAll(contentDirectory, "Start keeping history", ignore, author);
  } catch (error) {
    /* Only what `init` made just now; nothing was saved in it. */
    if (!(await hasCommits(contentDirectory))) {
      await rm(path.join(contentDirectory, ".git"), {
        recursive: true,
        force: true,
      });
    }
    throw error;
  }
}

async function ignorePaths(
  contentDirectory: string,
  ignore: string,
): Promise<void> {
  const lines = [...ignore.split("\n").filter(Boolean), `/${SIGN_INS}`];
  const file = path.join(contentDirectory, ".gitignore");
  const stored = await readFile(file, "utf8").catch(() => undefined);
  if (stored === undefined) {
    await writeFile(file, `${lines.join("\n")}\n`);
    return;
  }
  const known = new Set(stored.split(/\r?\n/));
  const missing = lines.filter((line) => !known.has(line));
  if (missing.length === 0) return;
  await appendFile(
    file,
    `${stored === "" || stored.endsWith("\n") ? "" : "\n"}${missing.join("\n")}\n`,
  );
}

/** A commit needs a name; without one every later save would fail. */
async function ensureCommitter(
  contentDirectory: string,
  name: string,
): Promise<void> {
  try {
    await runGit(contentDirectory, ["var", "GIT_COMMITTER_IDENT"]);
  } catch {
    await runGit(contentDirectory, ["config", "user.name", name]);
    await runGit(contentDirectory, [
      "config",
      "user.email",
      "editor@localhost",
    ]);
  }
}

/** What differs from the last save, the sign-in files left out. */
async function changedFiles(
  contentDirectory: string,
  untracked: "all" | "normal",
): Promise<string[]> {
  const out = await runGit(contentDirectory, [
    "--no-optional-locks",
    "status",
    "--porcelain",
    "-z",
    `--untracked-files=${untracked}`,
    "--no-renames",
  ]);
  return out
    .split("\0")
    .filter(Boolean)
    .map((line) => line.slice(3))
    .filter((file) => !isSignIn(file));
}

/**
 * Save everything but the sign-in files. The ignored paths are made sure of
 * each time: a folder that was a repository already never had them written.
 */
async function commitAll(
  contentDirectory: string,
  message: string,
  ignore: string,
  author?: Author,
): Promise<void> {
  await withWriteLock(contentDirectory, "keep outside changes", async () => {
    await ignorePaths(contentDirectory, ignore);
    /* Named one by one: no names at all would mean every file there is. */
    const files = await changedFiles(contentDirectory, "normal");
    if (files.length === 0) return;
    await commitChanges(contentDirectory, message, author, files);
  });
}

/** Files changed by hand, not through the site, and so in no save yet. */
export async function countOutsideChanges(
  contentDirectory: string,
): Promise<number> {
  return (await changedFiles(contentDirectory, "all")).length;
}

/** The save of what someone changed without the editor. */
export const OUTSIDE_CHANGES = "Changes made outside the editor";

/** Save what was changed by hand. */
export async function keepOutsideChanges(
  contentDirectory: string,
  { ignore, author }: Pick<StartHistoryOptions, "ignore" | "author">,
): Promise<void> {
  await commitAll(contentDirectory, OUTSIDE_CHANGES, ignore, author);
}

/* --- the backup's address -------------------------------------------------- */

/** Not plain "backup", which the owner may have pointed somewhere already. */
const REMOTE = "discontent-backup";
const STATUS = "discontent-backup.json";
/** A host is asked this long; a first copy with its pictures, longer. */
const ASK_MS = 20_000;
const SEND_MS = 10 * 60_000;

export type BackupPlace =
  | { type: "folder"; address: string }
  | {
      type: "host";
      address: string;
      /** Its address in a browser; for ssh, once the host's name is known. */
      web?: string;
      ssh?: { user?: string; host: string; port?: string; repo: string };
    };

/** `git@github.com:me/copy.git`, or `ssh://git@github.com/me/copy.git`. */
const SCP = /^([A-Za-z0-9_][\w.-]*)@([A-Za-z0-9][\w.-]*):([^\s:-][^\s:]*)$/;
const SSH =
  /^ssh:\/\/(?:([A-Za-z0-9_][\w.-]*)@)?([A-Za-z0-9][\w.-]*)(?::(\d+))?\/([^\s?#-][^\s?#]*)$/;

const WHERE =
  "Give a folder on another disk, like /mnt/backup/site, or the address of an empty private repository, like git@github.com:me/site-backup.git.";

/** What was typed, as a place git may be sent to, or a refusal. */
export function parseBackupPlace(
  typed: string,
  contentDirectory: string,
): BackupPlace {
  const text = typed.trim();
  if (text === "") throw new HistoryRefusal(WHERE);
  if (text.startsWith("/") || text.startsWith("~/")) {
    const address = path.resolve(
      text.startsWith("~/") ? path.join(homedir(), text.slice(2)) : text,
    );
    const within = (inner: string, outer: string) =>
      inner === outer || inner.startsWith(`${outer}${path.sep}`);
    const content = path.resolve(contentDirectory);
    if (within(address, content) || within(content, address)) {
      throw new HistoryRefusal(
        "The copy can't be in the same folder as the site. Pick another one.",
      );
    }
    return { type: "folder", address };
  }
  const scp = SCP.exec(text);
  if (scp) {
    const [, user, host, repo] = scp;
    return { type: "host", address: text, ssh: { user, host, repo } };
  }
  const ssh = SSH.exec(text);
  if (ssh) {
    const [, user, host, port, repo] = ssh;
    return { type: "host", address: text, ssh: { user, host, port, repo } };
  }
  if (/^https:\/\//i.test(text) && URL.canParse(text)) {
    const url = new URL(text);
    if (url.username || url.password) {
      throw new HistoryRefusal(
        "Leave the name and password out of the address. This page would show them.",
      );
    }
    if (!url.search && !url.hash && url.pathname !== "/") {
      return { type: "host", address: url.href, web: url.href };
    }
  }
  if (/^http:\/\//i.test(text)) {
    throw new HistoryRefusal(
      "That address isn't protected on its way there. Use one that starts with https://.",
    );
  }
  throw new HistoryRefusal(WHERE);
}

/**
 * What a stranger, with none of this computer's keys, is told there: they may
 * read it, they must sign in first, or nothing that settles it.
 */
export type StrangerAnswer = "open" | "refused" | "unknown";

/** What it takes to reach a host from here; nothing that says who is asking. */
const WAY_OUT = ["http.proxy", "http.sslCAInfo", "http.sslCAPath"];

/** Ask for the repository at `web` as a stranger would. */
export async function askAsStranger(
  contentDirectory: string,
  web: string,
): Promise<StrangerAnswer> {
  const way: [string, string][] = [["credential.helper", ""]];
  for (const key of WAY_OUT) {
    const value = await runGit(contentDirectory, [
      "config",
      "--get-urlmatch",
      key,
      web,
    ]).catch(() => "");
    if (value.trim()) way.push([key, value.trim()]);
  }
  try {
    /* From the top folder, so the site's own git settings don't count. */
    await runGit(path.parse(contentDirectory).root, ["ls-remote", "--", web], {
      timeoutMs: ASK_MS,
      env: {
        ...QUIET,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_PARAMETERS: "",
        GIT_CONFIG_COUNT: String(way.length),
        ...Object.fromEntries(
          way.flatMap(([key, value], index) => [
            [`GIT_CONFIG_KEY_${index}`, key],
            [`GIT_CONFIG_VALUE_${index}`, value],
          ]),
        ),
        HOME: path.join(await gitDirectory(contentDirectory), "nobody"),
      },
    });
    return "open";
  } catch (error) {
    /*
     * Only a host that asks who is there (401) has turned a stranger away.
     * "Not found" may be the wrong address for a public one, and 403 a filter
     * on the way. The host is named, since a proxy can ask for a name too.
     */
    return error instanceof GitCommandError &&
      error.stderr.includes(
        `could not read Username for '${new URL(web).origin}'`,
      )
      ? "refused"
      : "unknown";
  }
}

/** Hosts that take ssh under another name than their web address. */
const SSH_DOORS: Partial<Record<string, string>> = {
  "ssh.github.com": "github.com",
  "altssh.gitlab.com": "gitlab.com",
  "altssh.bitbucket.org": "bitbucket.org",
};

/**
 * The host an ssh address really goes to: "github-me" can be this computer's
 * own name for github.com. Asked of the same ssh that git will use.
 */
async function sshHost(
  contentDirectory: string,
  { user, host, port }: { user?: string; host: string; port?: string },
): Promise<string | undefined> {
  const command = (await ownSshCommand(contentDirectory)) || "ssh";
  const { stdout } = await runFile(
    "sh",
    [
      "-c",
      `${command} -G "$@"`,
      "ssh",
      ...(port ? ["-p", port] : []),
      user ? `${user}@${host}` : host,
    ],
    { timeout: ASK_MS },
  ).catch(() => ({ stdout: "" }));
  const name = /^hostname ([A-Za-z0-9][\w.-]*)$/m.exec(stdout)?.[1];
  return name && (SSH_DOORS[name.toLowerCase()] ?? name);
}

/** Refuse a host unless it turns a stranger away, asked before every send. */
async function requirePrivate(contentDirectory: string): Promise<void> {
  /* Where git will really send, after any rewriting its settings ask for. */
  const goes = (
    await runGit(contentDirectory, [
      "remote",
      "get-url",
      "--push",
      "--all",
      REMOTE,
    ])
  ).trim();
  const place = parseBackupPlace(goes, contentDirectory);
  if (place.type === "folder") return;
  let { web } = place;
  if (place.ssh) {
    const host = await sshHost(contentDirectory, place.ssh);
    web = host && `https://${host}/${place.ssh.repo.replace(/^\/+/, "")}`;
  }
  const answer = web ? await askAsStranger(contentDirectory, web) : "unknown";
  if (answer === "open") {
    throw new HistoryRefusal(
      "Anyone can read that address, so nothing was sent. Make the repository private, then try again.",
    );
  }
  if (answer === "unknown") {
    throw new HistoryRefusal(
      "There was no way to make sure that address is private, so nothing was sent. If it's online and private, try again; otherwise use a folder on another disk.",
    );
  }
}

/** Refuse while any save holds the sign-in files: a copy takes every save. */
async function requireNoSignIns(contentDirectory: string): Promise<void> {
  const holds = await runGit(contentDirectory, [
    "rev-list",
    "-1",
    "--full-history",
    "HEAD",
    "--",
    `:(icase)${SIGN_INS}`,
  ]);
  if (holds.trim() !== "") {
    throw new HistoryRefusal(
      "This folder's history holds the sign-in files (users), so nothing was sent. They have to be taken out of its history first.",
    );
  }
}

/** Nobody is there to answer a prompt. */
const QUIET = {
  GIT_TERMINAL_PROMPT: "0",
  GIT_ASKPASS: "",
  SSH_ASKPASS: "",
  /* Its answers are read here, so in one language. */
  LC_ALL: "C",
};

/** The ssh the owner set up for git, as a shell would run it. */
async function ownSshCommand(
  contentDirectory: string,
): Promise<string | undefined> {
  if (process.env.GIT_SSH_COMMAND) return process.env.GIT_SSH_COMMAND;
  const set = await runGit(contentDirectory, [
    "config",
    "core.sshCommand",
  ]).catch(() => "");
  if (set.trim()) return set.trim();
  return (
    process.env.GIT_SSH && `'${process.env.GIT_SSH.replaceAll("'", "'\\''")}'`
  );
}

async function sendEnv(
  contentDirectory: string,
): Promise<Record<string, string>> {
  const own = await ownSshCommand(contentDirectory);
  return {
    ...QUIET,
    ...(own
      ? {}
      : { GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=15" }),
  };
}

/* --- the backup ------------------------------------------------------------ */

interface BackupStatus {
  /** Epoch ms of the last copy that arrived. */
  sentAt?: number;
  /** Why the last try didn't, when it didn't. */
  problem?: string;
}

export interface BackupState extends BackupStatus {
  address: string;
  /** Saves made since the last copy. */
  waiting: number;
  /** The folder is on the site's own disk, and would be lost with it. */
  sameDisk: boolean;
}

export interface HistoryState {
  kept: boolean;
  /** Files changed by hand that no save has yet. */
  outside: number;
  backup?: BackupState;
}

async function statusFile(contentDirectory: string): Promise<string> {
  return path.join(await gitDirectory(contentDirectory), STATUS);
}

async function readStatus(contentDirectory: string): Promise<BackupStatus> {
  try {
    const raw: unknown = JSON.parse(
      await readFile(await statusFile(contentDirectory), "utf8"),
    );
    return raw && typeof raw === "object" ? (raw as BackupStatus) : {};
  } catch {
    return {};
  }
}

async function writeStatus(
  contentDirectory: string,
  status: BackupStatus,
): Promise<void> {
  await writeJsonAtomic(await statusFile(contentDirectory), status);
}

async function backupAddress(
  contentDirectory: string,
): Promise<string | undefined> {
  const out = await runGit(contentDirectory, [
    "config",
    "--local",
    "--get",
    `remote.${REMOTE}.url`,
  ]).catch(() => "");
  return out.trim() || undefined;
}

async function currentBranch(contentDirectory: string): Promise<string> {
  const out = await runGit(contentDirectory, [
    "symbolic-ref",
    "--short",
    "-q",
    "HEAD",
  ]).catch(() => "");
  return out.trim() || "main";
}

async function countWaiting(contentDirectory: string): Promise<number> {
  if (!(await hasCommits(contentDirectory))) return 0;
  const sent = `refs/remotes/${REMOTE}/${await currentBranch(contentDirectory)}`;
  const known = await runGit(contentDirectory, [
    "rev-parse",
    "--verify",
    "-q",
    sent,
  ]).then(
    () => true,
    () => false,
  );
  const out = await runGit(contentDirectory, [
    "rev-list",
    "--count",
    "HEAD",
    ...(known ? ["--not", sent] : []),
  ]);
  return Number(out.trim());
}

async function onSameDisk(a: string, b: string): Promise<boolean> {
  const [one, two] = await Promise.all(
    [a, b].map((target) => stat(target).catch(() => undefined)),
  );
  return Boolean(one && two && one.dev === two.dev);
}

/** What the history page says above its list. */
export async function readHistoryState(
  contentDirectory: string,
): Promise<HistoryState> {
  if (!(await directoryIsGitRepo(contentDirectory))) {
    return { kept: false, outside: 0 };
  }
  const [outside, address] = await Promise.all([
    countOutsideChanges(contentDirectory),
    backupAddress(contentDirectory),
  ]);
  if (!address) return { kept: true, outside };
  const [status, waiting, sameDisk] = await Promise.all([
    readStatus(contentDirectory),
    countWaiting(contentDirectory),
    address.startsWith("/")
      ? onSameDisk(address, contentDirectory)
      : Promise.resolve(false),
  ]);
  return {
    kept: true,
    outside,
    backup: { ...status, address, waiting, sameDisk },
  };
}

/** Git's own words, as ones the owner can act on. */
function sendProblem(error: unknown): string {
  if (!(error instanceof GitCommandError)) {
    return error instanceof Error ? error.message : String(error);
  }
  const said = error.stderr;
  if (/\[rejected\]|non-fast-forward|fetch first/i.test(said)) {
    return "That place already holds something else, so nothing was sent. Pick an empty one.";
  }
  if (/host key verification failed/i.test(said)) {
    return "This computer has never connected to that place. Connect to it once from a terminal, then try again.";
  }
  if (
    /permission denied|authentication failed|could not read username|terminal prompts disabled|403/i.test(
      said,
    )
  ) {
    return "That place didn't let this computer in, so nothing was sent.";
  }
  if (
    /not found|does not exist|does not appear to be a git repository/i.test(
      said,
    )
  ) {
    return "There is no repository at that address. Make an empty private one there first.";
  }
  if (
    error.exitCode === null ||
    /could not resolve|timed out|unable to access|connection|unreachable/i.test(
      said,
    )
  ) {
    return "That place didn't answer. The next try may get through.";
  }
  const line = said
    .split("\n")
    .map((one) => one.replace(/^(?:fatal|error|remote):\s*/i, "").trim())
    .find(Boolean);
  return `The copy wasn't sent: ${line ?? "git gave no reason"}`;
}

/** Ready a folder to send to: an empty or a new one becomes a repository. */
async function prepareFolder(address: string, branch: string): Promise<void> {
  const inside = await readdir(address).catch((error: unknown) => {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT") return undefined;
    throw new HistoryRefusal(
      code === "ENOTDIR"
        ? "That's a file, not a folder."
        : "This computer can't open that folder.",
    );
  });
  if (inside === undefined) {
    /* Never the folders above it: a disk that isn't there would be made up. */
    const parent = path.dirname(address);
    if (!(await stat(parent).catch(() => undefined))?.isDirectory()) {
      throw new HistoryRefusal(
        `There is no folder ${parent}. Is the disk connected?`,
      );
    }
    await mkdir(address);
  }
  if (inside?.length) {
    if (await isBareRepository(address)) return;
    throw new HistoryRefusal(
      "That folder has other things in it. Pick an empty one, or a new name.",
    );
  }
  await runGit(address, ["init", "-q", "--bare", "-b", branch, "."]);
}

/** `address` itself, not a repository some folder above it is in. */
async function isBareRepository(address: string): Promise<boolean> {
  return runGit(address, [
    "--git-dir=.",
    "rev-parse",
    "--is-bare-repository",
  ]).then(
    (out) => out.trim() === "true",
    () => false,
  );
}

async function send(contentDirectory: string): Promise<void> {
  const address = await backupAddress(contentDirectory);
  if (!address) throw new HistoryRefusal("No place for a backup is set.");
  const place = parseBackupPlace(address, contentDirectory);
  if (place.type === "folder" && !(await isBareRepository(address))) {
    throw new HistoryRefusal(
      "The backup's folder isn't there. Is the disk connected?",
    );
  }
  await requireNoSignIns(contentDirectory);
  await requirePrivate(contentDirectory);
  const branch = await currentBranch(contentDirectory);
  await runGit(
    contentDirectory,
    ["push", "-q", "--no-verify", REMOTE, `HEAD:refs/heads/${branch}`],
    { timeoutMs: SEND_MS, env: await sendEnv(contentDirectory) },
  );
}

const sending = new Map<string, Promise<void>>();

/**
 * Send every save the backup lacks. One at a time for a folder; the outcome
 * is kept for the page either way.
 */
export function backUp(contentDirectory: string): Promise<void> {
  const before = sending.get(contentDirectory) ?? Promise.resolve();
  const run = before
    .catch(() => undefined)
    .then(async () => {
      try {
        await send(contentDirectory);
      } catch (error) {
        const problem = sendProblem(error);
        await writeStatus(contentDirectory, {
          ...(await readStatus(contentDirectory)),
          problem,
        });
        throw new HistoryRefusal(problem);
      }
      await writeStatus(contentDirectory, { sentAt: Date.now() });
    });
  sending.set(contentDirectory, run);
  const done = () => {
    if (sending.get(contentDirectory) === run) sending.delete(contentDirectory);
  };
  run.then(done, done);
  return run;
}

/**
 * Name the backup's place and send the first copy there. A place that takes
 * no copy isn't kept: the one before it, if any, stays.
 */
export async function setBackup(
  contentDirectory: string,
  typed: string,
): Promise<void> {
  if (!(await directoryIsGitRepo(contentDirectory))) {
    throw new HistoryRefusal("Keep history first; the backup is a copy of it.");
  }
  const place = parseBackupPlace(typed, contentDirectory);
  if (place.type === "folder") {
    await prepareFolder(place.address, await currentBranch(contentDirectory));
  }
  const before = await backupAddress(contentDirectory);
  const status = await readStatus(contentDirectory);
  if (before !== place.address) {
    await stopBackup(contentDirectory);
    await runGit(contentDirectory, ["remote", "add", REMOTE, place.address]);
  }
  try {
    await backUp(contentDirectory);
  } catch (error) {
    if (before !== place.address) {
      await stopBackup(contentDirectory);
      if (before) {
        await runGit(contentDirectory, ["remote", "add", REMOTE, before]);
        await writeStatus(contentDirectory, status);
      }
    }
    throw error;
  }
}

/** Send no more. What the place already holds stays there. */
export async function stopBackup(contentDirectory: string): Promise<void> {
  if (await backupAddress(contentDirectory)) {
    await runGit(contentDirectory, ["remote", "remove", REMOTE]);
  }
  await rm(await statusFile(contentDirectory), { force: true });
}

/** How often a running site sends what is waiting. */
export const BACKUP_EVERY_MS = 10 * 60_000;

/** Send what is waiting, when a place is set. True when something went. */
export async function backUpWaiting(
  contentDirectory: string,
): Promise<boolean> {
  if (!(await directoryIsGitRepo(contentDirectory))) return false;
  if (!(await backupAddress(contentDirectory))) return false;
  if ((await countWaiting(contentDirectory)) === 0) return false;
  await backUp(contentDirectory);
  return true;
}

const WATCH = Symbol.for("discontent.backupWatch");

/**
 * While the site runs, send new saves every ten minutes. It does nothing
 * until a place is set; a failure is on the history page, and the next turn
 * tries again.
 */
export function startBackupWatch(
  contentDirectory: () => string,
  everyMs = BACKUP_EVERY_MS,
): () => void {
  const held = globalThis as { [WATCH]?: NodeJS.Timeout };
  clearInterval(held[WATCH]);
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void backUpWaiting(contentDirectory())
      .catch(() => undefined)
      .finally(() => {
        busy = false;
      });
  }, everyMs);
  timer.unref();
  held[WATCH] = timer;
  return () => clearInterval(timer);
}
