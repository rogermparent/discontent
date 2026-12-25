"use client";

import { useEffect, useRef, useState } from "react";

export interface ClipSource {
  /** Undefined for a clip that isn't made yet. */
  src?: string;
  /** The clip's still, when there is one. */
  still?: string;
  /** The still's shape, `width / height`. */
  shape?: string;
}

/**
 * A short silent clip in a case study, with its still as the poster, or the
 * still alone while there is no clip.
 *
 * With a pair for the dark theme, both are on the page and the theme's own
 * class shows one: that is right before any script runs, and the hidden one,
 * never in view, never loads its video.
 *
 * What the clip shows is written under it, for anyone who can't watch.
 */
export function Clip({
  light,
  dark,
  description,
}: {
  light: ClipSource;
  dark?: ClipSource;
  description: string;
}) {
  return (
    <span className="my-8 block" data-testid="clip">
      <Player
        {...light}
        description={description}
        className={dark ? "dark:hidden" : ""}
      />
      {dark && (
        <Player
          {...dark}
          description={description}
          className="hidden dark:block"
        />
      )}
      <span className="mt-2 block text-sm text-muted-foreground">
        {description}
      </span>
    </span>
  );
}

const FRAME = "w-full rounded-md border border-border bg-muted";

/**
 * It starts by itself the first time it is well in view, unless the reader has
 * asked for less motion or less data, and it waits whenever it is out of view.
 * It plays once: a reader who pauses it, or has seen it, is left in peace.
 *
 * The file is fetched whole and played from memory. Safari asks a server for a
 * video in parts, and a static host may answer with all of it (Cloudflare Pages
 * does), which Safari can refuse to play. These clips are about a megabyte at
 * most, so there is nothing to gain from parts.
 */
function Player({
  src,
  still,
  shape = "16 / 9",
  description,
  className,
}: ClipSource & { description: string; className: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video || !src) return;
    const { connection } = navigator as Navigator & {
      connection?: { saveData?: boolean };
    };
    let done =
      connection?.saveData === true ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let inView = false;
    /* Its own pauses, told apart from the reader's. */
    let leaving = false;
    let gone = false;
    let kept: string | undefined;
    let loading: Promise<void> | undefined;

    const load = () =>
      (loading ??= fetch(src)
        .then(async (answer) => {
          if (!answer.ok) throw new Error(String(answer.status));
          const file = await answer.blob();
          /* Playing from its address already: this browser had no need. */
          if (gone || (!video.paused && video.readyState > 2)) return;
          kept = URL.createObjectURL(file);
          video.src = kept;
        })
        .catch(() => {
          /* Its address is still there to try. */
        }));
    const play = () =>
      video.play().catch(() => {
        /* The browser said no: the still and the controls remain. */
      });
    /* The reader pressed play before the file was fetched. */
    const onPlay = () => {
      if (!loading) void load().then(() => (gone ? undefined : play()));
    };
    /* From its address it may well fail; from memory, that is that. */
    const onError = () => {
      if (kept) setFailed(true);
      else if (loading) void loading.then(() => kept || setFailed(true));
      else void load().then(() => kept || setFailed(true));
    };
    const onPause = () => {
      if (!leaving) done = true;
      leaving = false;
    };
    const observer =
      typeof IntersectionObserver === "undefined"
        ? undefined
        : new IntersectionObserver(
            ([entry]) => {
              inView = entry.isIntersecting;
              if (inView && !done) {
                void load().then(() => {
                  if (inView && !done && !gone) void play();
                });
              } else if (!inView && !video.paused) {
                leaving = true;
                video.pause();
              }
            },
            { threshold: 0.6 },
          );
    video.addEventListener("error", onError);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    observer?.observe(video);
    return () => {
      gone = true;
      observer?.disconnect();
      video.removeEventListener("error", onError);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      if (kept) URL.revokeObjectURL(kept);
    };
  }, [src]);

  if (src && !failed) {
    return (
      <video
        ref={ref}
        src={src}
        poster={still}
        aria-label={description}
        controls
        muted
        playsInline
        preload="none"
        style={{ aspectRatio: shape }}
        className={`${FRAME} ${className || "block"}`}
      />
    );
  }
  if (!still) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={still}
      alt=""
      loading="lazy"
      /* The prose gives a picture margins, and no utility outranks them. */
      style={{ aspectRatio: shape, margin: 0 }}
      className={`${FRAME} object-cover ${className || "block"}`}
    />
  );
}
