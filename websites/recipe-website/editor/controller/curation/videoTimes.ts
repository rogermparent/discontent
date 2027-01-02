/**
 * Where each of a recipe's steps is in its video, proposed and written
 * nowhere: the recipe's own video read once (`readVideoWords`) and laid
 * against its steps (`stepVideoTimes`).
 */
import type { Recipe } from "recipe-website-common/controller/types";
import {
  stepVideoTimes,
  type StepVideoTime,
} from "recipe-website-common/util/stepVideoTimes";
import { setVideoTimes } from "recipe-website-common/util/videoTimes";
import { videoStartSeconds } from "recipe-website-common/util/videoUrl";
import type { JobRun } from "../jobs/context";
import { readVideoWords } from "../videoCaptions";
import { CurationError, ValidationError } from "./errors";

export interface VideoTimesProposal {
  video: string;
  /** What there was to go by. */
  read: { chapters: number; captions: number; seconds: number };
  steps: StepVideoTime[];
}

export async function proposeVideoTimes(
  recipe: Pick<Recipe, "video" | "instructions" | "videoTimes">,
  options: { job?: JobRun } = {},
): Promise<VideoTimesProposal> {
  const { video, instructions } = recipe;
  if (!video) throw new ValidationError("This recipe has no video.");
  const read = await readVideoWords(video, options);
  switch (read.status) {
    case "not-a-video":
      throw new ValidationError(
        "Only a YouTube or Vimeo video's steps can be found.",
      );
    case "not-found":
      throw new CurationError(
        "import_failed",
        "yt-dlp isn't installed here, so the video can't be read.",
      );
    case "error":
      throw new CurationError(
        "import_failed",
        `The video couldn't be read: ${read.message}`,
      );
  }
  const { chapters, cues, duration } = read;
  return {
    video,
    read: {
      chapters: chapters.length,
      captions: cues.length,
      seconds: duration,
    },
    steps: stepVideoTimes(
      instructions,
      {
        chapters: chapters.map(({ title, start_time }) => ({
          title,
          start: start_time,
        })),
        cues,
        duration,
        from: videoStartSeconds(video),
      },
      setVideoTimes(recipe),
    ),
  };
}
