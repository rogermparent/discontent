/**
 * yt-dlp's stand-in while the curator cases read a saved web (`savedWeb.ts`):
 * `agent-measure.ts` points `YTDLP_PATH` at it. It takes yt-dlp's own
 * arguments and answers as yt-dlp does, from `<folder>/videos/`:
 *
 * - `CURATOR_WEB_MODE=saved`: the saved answer, or exit 1 saying it is not
 *   saved;
 * - `CURATOR_WEB_MODE=save`: the saved answer, else the real program's
 *   (`CURATOR_WEB_YTDLP`), saved on the way.
 *
 * Each use is a line of JSON in `CURATOR_WEB_VIDEOS_USED`, which the run's
 * line counts. A video's failure is saved to be asked again (`again`).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

/** What the editor reads of yt-dlp's answer (`pickYtdlpMetadata`); the rest is megabytes. */
const FIELDS = [
  "title",
  "description",
  "thumbnail",
  "thumbnails",
  "webpage_url",
  "duration",
  "channel",
  "uploader",
  "upload_date",
  "chapters",
  "tags",
  "extractor",
  "extractor_key",
  "comments",
];

const args = process.argv.slice(2);
const env = process.env;
const url = args.at(-1) ?? "";
const comments = args.includes("--write-comments");
const directory = path.join(env.CURATOR_WEB_DIRECTORY ?? "", "videos");

/** @param {boolean} withComments */
const fileOf = (withComments) =>
  path.join(
    directory,
    `${createHash("sha256")
      .update(`${withComments ? "comments " : ""}${url}`)
      .digest("hex")
      .slice(0, 32)}.json`,
  );

/** @param {boolean} withComments */
function read(withComments) {
  try {
    return JSON.parse(readFileSync(fileOf(withComments), "utf8"));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

/** @param {"saved" | "live" | "missing"} how */
function used(how) {
  if (env.CURATOR_WEB_VIDEOS_USED) {
    appendFileSync(
      env.CURATOR_WEB_VIDEOS_USED,
      `${JSON.stringify({ how, url })}\n`,
    );
  }
}

/** Ask the real program, and save what it says. */
function ask() {
  const ran = spawnSync(env.CURATOR_WEB_YTDLP || "yt-dlp", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  used("live");
  let entry;
  if (ran.status === 0) {
    const all = JSON.parse(ran.stdout);
    entry = {
      url,
      comments,
      at: new Date().toISOString(),
      metadata: Object.fromEntries(
        FIELDS.filter((field) => field in all).map((field) => [
          field,
          all[field],
        ]),
      ),
    };
  } else {
    entry = {
      url,
      comments,
      at: new Date().toISOString(),
      again: true,
      error: (ran.error?.message ?? ran.stderr ?? "").trim().slice(-500),
    };
  }
  mkdirSync(directory, { recursive: true });
  const file = fileOf(comments);
  writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(entry, null, 2));
  renameSync(`${file}.${process.pid}.tmp`, file);
  return entry;
}

function answer() {
  const kept = read(comments);
  if (env.CURATOR_WEB_MODE === "save" && (!kept || kept.again)) return ask();
  const entry = kept ?? read(!comments);
  used(entry ? "saved" : "missing");
  return (
    entry ?? { error: `not saved for the curator cases: the video ${url}` }
  );
}

const { metadata, error } = answer();
if (metadata) {
  process.stdout.write(JSON.stringify(metadata));
} else {
  process.stderr.write(`${error || "yt-dlp failed"}\n`);
  process.exitCode = 1;
}
