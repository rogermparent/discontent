/**
 * A recipe's stored video times (`Recipe.videoTimes`), read against the
 * recipe as it is now, and written (`docs/step-video-times.md`).
 *
 * They are beside the steps and not in them, so that every write that builds
 * a step anew (a form, a patch, a model's edit) leaves them alone. Each says
 * which step it is of by its number and a mark of its words: a step that
 * moved is found by its words, one that was reworded where it stood by its
 * number, and one that is neither has no time.
 *
 * Pure.
 */
import type { InstructionEntry, Recipe, VideoTimes } from "../controller/types";
import { hash53 } from "./hash53";
import { stepPlainText } from "./stepPlainText";
import { writtenVideoTime } from "./stepVideoTimes";
import { youTubeSourceKey } from "./videoUrl";

type Timed = Pick<Recipe, "video" | "videoTimes" | "instructions">;

/** The same video, however its address is written and wherever it starts. */
export function videoKey(video: string): string {
  const youTube = youTubeSourceKey(video);
  if (youTube) return youTube;
  try {
    const url = new URL(video);
    url.searchParams.delete("t");
    return `${url.host}${url.pathname}${url.search}`;
  } catch {
    return video;
  }
}

/** A step's words, short: its tags and letters' case aside. */
export function stepMark(text: string | undefined): string {
  return hash53(stepPlainText(text).toLowerCase());
}

const stepsOf = (entry: InstructionEntry) =>
  "instructions" in entry ? (entry.instructions ?? []) : [entry];

/** Each step's time as a person set it, by entry and step; none set: nothing. */
export function setVideoTimes({
  video,
  videoTimes,
  instructions = [],
}: Timed): (number | undefined)[][] | undefined {
  if (!video || videoTimes?.video !== videoKey(video)) return undefined;
  const marks = instructions.flatMap(stepsOf).map(({ text }) => stepMark(text));
  const found = new Array<number | undefined>(marks.length);
  const moved = videoTimes.steps.filter(({ step, at, of }) => {
    if (marks[step - 1] !== of) return true;
    found[step - 1] = at;
    return false;
  });
  const reworded = moved.filter(({ at, of }) => {
    const now = marks.findIndex(
      (mark, i) => mark === of && found[i] === undefined,
    );
    if (now < 0) return true;
    found[now] = at;
    return false;
  });
  if (videoTimes.count === marks.length) {
    for (const { step, at } of reworded) found[step - 1] ??= at;
  }
  if (found.every((at) => at === undefined)) return undefined;
  let next = 0;
  return instructions.map((entry) => stepsOf(entry).map(() => found[next++]));
}

/** What to store for `times`, by entry and step; none: nothing to store. */
export function videoTimesOf(
  { video, instructions = [] }: Pick<Recipe, "video" | "instructions">,
  times: readonly (readonly (number | null | undefined)[])[],
): VideoTimes | undefined {
  if (!video) return undefined;
  let count = 0;
  const steps = instructions.flatMap((entry, i) =>
    stepsOf(entry).flatMap(({ text }, j) => {
      count += 1;
      const at = times[i]?.[j];
      return typeof at === "number"
        ? [{ step: count, at: Math.floor(at), of: stepMark(text) }]
        : [];
    }),
  );
  return steps.length > 0
    ? { video: videoKey(video), count, steps }
    : undefined;
}

/** A stretch of the video: from `at`, to where the next step starts. */
export interface VideoSpot {
  at: number;
  until?: number;
}

/** A stretch shorter than this shows nothing. */
const SHORTEST = 5;

/**
 * What "Show me" plays for each step: the time set, else the one written in
 * its words, to the next step's.
 */
export function videoSpots(
  recipe: Timed,
): (VideoSpot | undefined)[][] | undefined {
  if (!recipe.video) return undefined;
  const set = setVideoTimes(recipe);
  const times = (recipe.instructions ?? []).map((entry, i) =>
    stepsOf(entry).map(
      ({ text }, j) => set?.[i]?.[j] ?? writtenVideoTime(text),
    ),
  );
  const all = times
    .flat()
    .filter((at) => at !== undefined)
    .sort((a, b) => a - b);
  if (all.length === 0) return undefined;
  return times.map((steps) =>
    steps.map((at) => {
      if (at === undefined) return undefined;
      const until = all.find((other) => other >= at + SHORTEST);
      return { at, ...(until === undefined ? {} : { until }) };
    }),
  );
}

/**
 * `recipe` with the times it had, marked by its words as they are now; none
 * when its video is another. For every write that changes either.
 */
export function withVideoTimes<T extends Recipe>(
  recipe: T,
  stored: VideoTimes | undefined = recipe.videoTimes,
): T {
  const { videoTimes: _was, ...rest } = recipe;
  void _was;
  const set = stored && setVideoTimes({ ...recipe, videoTimes: stored });
  const videoTimes = set && videoTimesOf(recipe, set);
  return { ...rest, ...(videoTimes ? { videoTimes } : {}) } as T;
}
