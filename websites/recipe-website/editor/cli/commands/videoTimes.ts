/**
 * `recipes video-times <slug>`: where each step is in the recipe's video, as
 * a guess, from its chapters and captions. Written nowhere: it is read beside
 * the video, to see how good the guesses are.
 *
 * The recipe comes from whichever backend is in use; the video is read by
 * yt-dlp on this machine, one at a time. No model.
 */
import { videoClock } from "recipe-website-common/util/stepVideoTimes";
import { withVideoStart } from "recipe-website-common/util/videoUrl";
import { UsageError } from "../../controller/curation/errors";
import {
  proposeVideoTimes,
  type VideoTimesProposal,
} from "../../controller/curation/videoTimes";
import type { CommandDef } from "./types";

export type VideoTimesResult = VideoTimesProposal & { slug: string };

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

export function formatVideoTimes(result: VideoTimesResult): string {
  const { slug, video, read, steps } = result;
  const found = steps.filter(({ at }) => at !== undefined).length;
  return [
    `${slug}: ${found} of ${plural(steps.length, "step")} found in ${video}`,
    `read ${plural(read.chapters, "chapter")} and ${plural(read.captions, "caption")}, ${videoClock(read.seconds)} long`,
    ...steps.map(({ number, at, from, words }) =>
      at === undefined
        ? `  step ${number}: not found`
        : `  step ${number}: ${videoClock(at)}  ${from}${words.length > 0 ? ` (${words.join(", ")})` : ""}  ${withVideoStart(video, at)}`,
    ),
    "guesses, written nowhere",
  ].join("\n");
}

export const videoTimesCommand: CommandDef<VideoTimesResult> = {
  name: "video-times",
  usage: "recipes video-times <slug>",
  options: {},
  async run({ backend, positionals }) {
    const slug = positionals[0];
    if (!slug) throw new UsageError("video-times needs a slug.");
    const { recipe, slug: stored } = await backend.getRecipe(slug);
    return { slug: stored, ...(await proposeVideoTimes(recipe)) };
  },
  format: formatVideoTimes,
};

export default videoTimesCommand;
