/**
 * A recipe video's chapters and captions, for its steps' times
 * (`common/util/stepVideoTimes.ts`): one yt-dlp run, which writes the caption
 * files into a folder of its own and prints the video's details. Node-safe,
 * as `ytdlp.ts` is.
 *
 * The same rules as every other run (`fetchYtdlpMetadata`): the address is
 * checked first, only a platform's own host, never the generic extractor, and
 * the machine's one `ytdlp` slot, so two never read at once.
 *
 * What comes back is somebody else's words. It is matched against a recipe
 * and shown to a person; nothing in it is ever followed.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  readCaptions,
  type CaptionCue,
} from "recipe-website-common/util/captions";
import { isEmbeddableVideoUrl } from "recipe-website-common/util/videoUrl";
import { assertFetchableUrl } from "./guardedFetch";
import { jobContext, type JobRun } from "./jobs/context";
import { withResource } from "./jobs/queue";
import { hostOf } from "./jobs/steps";
import {
  pickYtdlpMetadata,
  resolveYtdlpBinary,
  YTDLP_EXTRACTOR_ARGS,
  type YtdlpChapter,
} from "./ytdlp";

const run = promisify(execFile);

/**
 * English, since the steps are: what the video's maker wrote wins over the
 * automatic track of the same name. `en-orig` is the automatic track of a
 * video that also has a written one in another language.
 */
const LANGUAGES = ["en", "en-US", "en-GB", "en-orig"];
/** A caption file past this is not one. */
const CAPTION_MAX_BYTES = 8 * 1024 * 1024;

/**
 * The argv. `--no-simulate` with `--skip-download`: `-J` alone writes no
 * files. `--ignore-errors`: a track that can't be read leaves the chapters.
 */
export function captionArgs(url: string, directory: string): string[] {
  return [
    ...YTDLP_EXTRACTOR_ARGS,
    "--no-playlist",
    "--ignore-errors",
    "--no-simulate",
    "--skip-download",
    "--write-subs",
    "--write-auto-subs",
    "--sub-langs",
    LANGUAGES.join(","),
    "--sub-format",
    "json3/vtt",
    "-o",
    join(directory, "captions.%(ext)s"),
    "-J",
    "--",
    url,
  ];
}

export interface VideoReading {
  chapters: YtdlpChapter[];
  cues: CaptionCue[];
  /** Seconds. */
  duration: number;
}

export type VideoReadingResult =
  | ({ status: "success" } & VideoReading)
  /** Not a video the recipe page can play. */
  | { status: "not-a-video" }
  /** yt-dlp is not installed. */
  | { status: "not-found" }
  | { status: "error"; message: string };

/** The best caption file yt-dlp left, by `LANGUAGES`' order. */
async function readCaptionFile(directory: string): Promise<CaptionCue[]> {
  const files = await readdir(directory);
  for (const language of LANGUAGES) {
    for (const extension of ["json3", "vtt"]) {
      const name = `captions.${language}.${extension}`;
      if (!files.includes(name)) continue;
      const raw = await readFile(join(directory, name));
      if (raw.length > CAPTION_MAX_BYTES) continue;
      const cues = readCaptions(raw.toString("utf8"), extension);
      if (cues.length > 0) return cues;
    }
  }
  return [];
}

export async function readVideoWords(
  url: string,
  { job: jobRun }: { job?: JobRun } = {},
): Promise<VideoReadingResult> {
  if (!isEmbeddableVideoUrl(url)) return { status: "not-a-video" };
  const job = jobContext(jobRun);
  await assertFetchableUrl(url);
  return withResource("ytdlp", job, () =>
    job.log.step(
      "ytdlp",
      { host: hostOf(url), captions: true },
      async (step) => {
        const directory = await mkdtemp(join(tmpdir(), "captions-"));
        try {
          job.signal?.throwIfAborted();
          const { stdout } = await run(
            await resolveYtdlpBinary(),
            captionArgs(url, directory),
            {
              timeout: 60_000,
              maxBuffer: 64 * 1024 * 1024,
              ...(job.signal ? { signal: job.signal } : {}),
            },
          );
          const data: unknown = JSON.parse(stdout);
          /* `--ignore-errors` prints `null` for a video it couldn't open. */
          if (!data || typeof data !== "object") {
            throw new Error("yt-dlp couldn't open the video.");
          }
          const { chapters, duration } = pickYtdlpMetadata(
            data as Record<string, unknown>,
            url,
          );
          const cues = await readCaptionFile(directory);
          step.set({ exit: 0, chapters: chapters.length, cues: cues.length });
          return { status: "success" as const, chapters, cues, duration };
        } catch (error) {
          if (job.signal?.aborted) throw job.signal.reason ?? error;
          if ((error as { code?: unknown } | undefined)?.code === "ENOENT") {
            step.fail("yt-dlp is not installed");
            return { status: "not-found" as const };
          }
          const message =
            error instanceof Error ? error.message : String(error);
          step.fail(message);
          return { status: "error" as const, message };
        } finally {
          await rm(directory, { recursive: true, force: true });
        }
      },
    ),
  );
}
