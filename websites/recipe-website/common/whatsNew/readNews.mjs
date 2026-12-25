/*
 * What each change to the app is called, for the person using it
 * (`docs/whats-new.md`). Read once when an app is built and baked into it:
 * each app's `next.config.mjs` sets `NEXT_PUBLIC_WHATS_NEW` to the list.
 *
 * - A merged pull request that changed the app is told in its title's own
 *   words. Tests, docs and the like are left out by how their title starts.
 * - A file in `whats-new/` says it better, says where to see it, lets the
 *   public site tell it too, or (`-`) says there is nothing to tell. One file
 *   a change, so two pull requests never meet in one.
 *
 * Nothing here may fail a build: a file that can't be read, or a build with
 * no git history (CI's shallow checkout, a tarball), is passed over.
 *
 *   node common/whatsNew/readNews.mjs   prints the editor's list
 *     (`scripts/deploy-pi.sh`: the Pi's image is built without `.git`)
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** @typedef {import("./whatsNew").NewsItem} NewsItem */
/** @typedef {{ text: string, to?: string, everyone?: true }} NewsLine */
/**
 * @typedef {object} Merge
 * @property {number} pr
 * @property {number} at when it was merged (ms)
 * @property {string} title
 * @property {string[]} added the files it added to `whats-new/`, by name
 */

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NEWS_DIR = join(SITE, "whats-new");

/** How many a build carries, newest first. */
export const NEWS_KEPT = 40;
/** How far back on main the titles are read. */
const MERGES_READ = 200;

/** What the apps are made of; the tests and docs beside it are not. */
const APP = [
  ...["common", "editor/src", "editor/controller", "editor/public"],
  ...["export/src", "export/public", "whats-new"],
].map((path) => `:/websites/recipe-website/${path}`);
const ENGINE = [":/packages", ":(top,exclude,glob)**/*.md"];

/** Titles of changes nobody would see in the app. */
const NOT_TOLD =
  /^(tests?|ci|docs?|deps|dependencies|ship( runner)?|portfolio|resume|refactor|chore)\b/i;

/** @param {string} text */
const sentence = (text) => {
  const upper = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?…]["”]?$/.test(upper) ? upper : `${upper}.`;
};

/**
 * A pull request's title as a line, or undefined when it isn't told. A phase
 * number in front ("71h: Change password…") is ours, not the reader's.
 *
 * @param {string} title
 */
export function lineOfTitle(title) {
  const text = title
    .replace(/^\d+[a-z]*\d*(,\s*\d+[a-z]*\d*)*( [a-z-]+)?:\s*/i, "")
    .trim();
  return text && !NOT_TOLD.test(text) ? sentence(text) : undefined;
}

/**
 * A `whats-new/` file: the line, then in any order a page of the app that
 * shows it and `public`. Undefined for `-` or nothing.
 *
 * @param {string} content
 * @returns {NewsLine | undefined}
 */
export function lineOfFile(content) {
  const [text, ...rest] = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!text || text === "-") return undefined;
  const to = rest.find((line) => /^\/(?!\/)[\w\-/?=&.%]*$/.test(line));
  return {
    text: sentence(text),
    ...(to ? { to } : {}),
    ...(rest.includes("public") ? { everyone: true } : {}),
  };
}

/** @param {string} log `git log`'s records, as `readMerges` asks for them */
export function parseMerges(log) {
  /** @type {Merge[]} */
  const merges = [];
  for (const record of log.split("\x1e").slice(1)) {
    const [parents = "", at = "", subject = "", body = "", files = ""] =
      record.split("\x1f");
    /* A shallow clone's last commit: everything looks added by it. */
    if (!parents.trim()) continue;
    const merged = /^Merge pull request #(\d+) from /.exec(subject);
    const squashed = /^(.+) \(#(\d+)\)$/.exec(subject);
    const pr = Number(merged?.[1] ?? squashed?.[2]);
    if (!pr) continue;
    merges.push({
      pr,
      at: Number(at) * 1000,
      title: squashed?.[1] ?? body.trim().split("\n")[0].trim(),
      added: files
        .split("\n")
        .map((line) => /^A\t(.*\/whats-new\/[^/]+\.txt)$/.exec(line)?.[1])
        .flatMap((path) => (path ? [basename(path)] : [])),
    });
  }
  return merges;
}

/** @param {string} name `pr-157.txt`: the line for a merged pull request */
const prOf = (name) => Number(/^pr-(\d+)\.txt$/.exec(name)?.[1] ?? 0);

/**
 * Every change with a line, newest first.
 *
 * @param {ReadonlyMap<string, string>} files `whats-new/`, by name
 * @param {readonly Merge[]} merges newest first
 * @returns {NewsItem[]}
 */
export function newsFrom(files, merges) {
  const left = new Map(files);
  /** @type {(name: string, at?: number) => NewsItem[]} */
  const take = (name, at) => {
    const line = lineOfFile(left.get(name) ?? "");
    left.delete(name);
    const id = name.replace(/\.txt$/, "");
    return line ? [{ id, ...line, ...(at ? { at } : {}) }] : [];
  };
  const shipped = merges.flatMap(({ pr, at, title, added }) => {
    const about = `pr-${pr}.txt`;
    if (left.has(about)) return take(about, at);
    /* Lines written later for older changes are those changes', not its. */
    const own = added.filter((name) => !prOf(name));
    if (own.length > 0) {
      return own.flatMap((name) => (left.has(name) ? take(name, at) : []));
    }
    const text = lineOfTitle(title);
    return text ? [{ id: `pr-${pr}`, text, at }] : [];
  });
  /* No merge read brought these: written just now, or no history here. */
  const names = [...left.keys()].sort(
    (a, b) => prOf(b) - prOf(a) || a.localeCompare(b),
  );
  return [
    ...names.filter((name) => !prOf(name)).flatMap((name) => take(name)),
    ...shipped,
    ...names.filter((name) => prOf(name)).flatMap((name) => take(name)),
  ];
}

/** @param {string} dir */
function readFiles(dir) {
  try {
    return new Map(
      readdirSync(dir)
        .filter((name) => name.endsWith(".txt"))
        .map((name) => [name, readFileSync(join(dir, name), "utf8")]),
    );
  } catch {
    return new Map();
  }
}

/** @param {string} dir */
function readMerges(dir) {
  try {
    return parseMerges(
      execFileSync(
        "git",
        [
          ...["log", "--first-parent", "--diff-merges=first-parent"],
          ...["-n", String(MERGES_READ), "--name-status"],
          ...["--format=%x1e%P%x1f%ct%x1f%s%x1f%b%x1f", "--", ...APP],
          ...ENGINE,
        ],
        {
          cwd: dir,
          encoding: "utf8",
          maxBuffer: 1 << 25,
          stdio: ["ignore", "pipe", "ignore"],
        },
      ),
    );
  } catch {
    return [];
  }
}

/**
 * The list a build carries. `everyone`: the public site's, which tells only
 * the lines marked `public`, never a title: its readers have no editor.
 *
 * @param {{ dir?: string, everyone?: boolean }} [options]
 * @returns {NewsItem[]}
 */
export function readNews({ dir = NEWS_DIR, everyone = false } = {}) {
  return newsFrom(readFiles(dir), readMerges(dir))
    .filter((item) => !everyone || item.everyone)
    .slice(0, NEWS_KEPT)
    .map(({ everyone: _, ...item }) => item);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.stdout.write(JSON.stringify(readNews()));
}
