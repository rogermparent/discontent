"use server";

import { curationContextFor } from "../apiContext";
import { toErrorObject } from "../curation/errors";
import {
  saveVideoTimes,
  type VideoTimesInput,
} from "../curation/saveVideoTimes";
import { authenticateUser } from "./shared";

/** Save where each step is in the video: signed in, one commit. */
export async function saveStepTimes(
  slug: string,
  times: VideoTimesInput,
): Promise<{ timed: number } | { error: string }> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to set the times." };
  try {
    const saved = await saveVideoTimes(curationContextFor(email), slug, times);
    return saved === "changed"
      ? {
          error:
            "The recipe's steps or its video changed since this page was opened, so nothing was saved. Reload to see it as it is now.",
        }
      : saved;
  } catch (error) {
    const { code, message } = toErrorObject(error).error;
    return {
      error:
        code === "busy"
          ? "Another change is being saved. Wait a few seconds and try again."
          : message,
    };
  }
}
