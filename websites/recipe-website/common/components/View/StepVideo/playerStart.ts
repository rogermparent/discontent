import { isYouTubeUrl } from "../../../util/videoUrl";

/**
 * The player's props to start `video` at `seconds`: YouTube's embed takes a
 * player parameter (it doesn't read the address's `t=`), and any other is
 * moved there once it has loaded.
 */
export function playerStart(video: string, seconds: number | undefined) {
  if (seconds === undefined) return {};
  return isYouTubeUrl(video)
    ? { config: { youtube: { start: seconds } } }
    : { start: seconds };
}

/** Play it from `seconds`. A browser that won't start it by itself waits there. */
export function playFrom(
  video: HTMLVideoElement | null | undefined,
  seconds: number,
): void {
  if (!video) return;
  video.currentTime = seconds;
  void Promise.resolve(video.play()).catch(() => undefined);
}
