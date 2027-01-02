/**
 * Where each step is in the recipe's video, set by a person and saved as one
 * commit of its own (`docs/step-video-times.md`). Checked inside the write
 * lock against the steps and the video the page showed: one that has changed
 * since would give a time to another step.
 */
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { updateContent } from "@discontent/cms/content/updateContent";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import type {
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import { stepMark, videoTimesOf } from "recipe-website-common/util/videoTimes";
import { z } from "zod";
import { batchOptions, collectBatch, type CurationContext } from "./context";
import { NotFoundError } from "./errors";
import { parseInput } from "./schema";

/** A day: longer than any video. */
const LONGEST = 24 * 60 * 60;

export const VideoTimesSchema = z.strictObject({
  video: z.string().max(2000),
  /** Every step in the recipe's order: its words' mark, and its time. */
  steps: z
    .array(
      z.strictObject({
        of: z.string().max(20),
        at: z.number().int().min(0).max(LONGEST).nullable(),
      }),
    )
    .max(1000),
});
export type VideoTimesInput = z.infer<typeof VideoTimesSchema>;

/** `"changed"`: the recipe's steps or video are not the page's any more. */
export async function saveVideoTimes(
  ctx: CurationContext,
  slug: string,
  raw: unknown,
): Promise<{ timed: number } | "changed"> {
  const { video, steps } = parseInput(VideoTimesSchema, raw);
  return withWriteLock(
    ctx.contentDirectory,
    `video times ${slug}`,
    async () => {
      const current = await readContentFileOrNull<
        Recipe,
        RecipeEntryValue,
        RecipeEntryKey
      >({
        config: recipeContentConfig,
        slug,
        contentDirectory: ctx.contentDirectory,
      });
      if (!current)
        throw new NotFoundError(`No recipe at slug "${slug}"`, slug);
      let next = 0;
      let same = current.video === video;
      const times = (current.instructions ?? []).map((entry) =>
        ("instructions" in entry ? (entry.instructions ?? []) : [entry]).map(
          ({ text }) => {
            const step = steps[next++];
            same &&= step?.of === stepMark(text);
            return step?.at;
          },
        ),
      );
      if (!same || next !== steps.length) return "changed";
      const { videoTimes: _was, ...rest } = current;
      void _was;
      const videoTimes = videoTimesOf(current, times);
      const timed = videoTimes?.steps.length ?? 0;
      if (JSON.stringify(videoTimes) === JSON.stringify(_was)) return { timed };
      const result = await updateContent<
        Recipe,
        RecipeEntryValue,
        RecipeEntryKey
      >({
        config: recipeContentConfig,
        slug,
        currentSlug: slug,
        currentIndexKey: [current.date, slug],
        data: { ...rest, ...(videoTimes ? { videoTimes } : {}) } as Recipe,
        contentDirectory: ctx.contentDirectory,
        author: ctx.author,
        commitMessage: `Set video times: ${slug}`,
        ...batchOptions(ctx),
      });
      collectBatch(ctx, result);
      ctx.onWrite?.({
        contentType: recipeContentConfig.contentType,
        kind: "update",
        result,
        slug,
      });
      return { timed };
    },
  );
}
