"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A short silent clip in a case study, with its still as the poster.
 *
 * It starts by itself the first time it is well in view, unless the reader has
 * asked for less motion or less data, and it waits whenever it is out of view.
 * It plays once: a reader who pauses it, or has seen it, is left in peace. What
 * the clip shows is written under it, for anyone who can't watch.
 */
export function Clip({
  src,
  poster,
  description,
}: {
  src: string;
  /** The clip's still, when there is one. */
  poster?: string;
  description: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video || typeof IntersectionObserver === "undefined") return;
    const { connection } = navigator as Navigator & {
      connection?: { saveData?: boolean };
    };
    const calm =
      connection?.saveData === true ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    /* Its own pauses, told apart from the reader's. */
    let leaving = false;
    let done = calm;
    const onPause = () => {
      if (!leaving) done = true;
      leaving = false;
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) {
          if (!video.paused) {
            leaving = true;
            video.pause();
          }
        } else if (!done) {
          video.play().catch(() => {
            /* The browser said no: the still and the controls remain. */
          });
        }
      },
      { threshold: 0.6 },
    );
    video.addEventListener("pause", onPause);
    observer.observe(video);
    return () => {
      observer.disconnect();
      video.removeEventListener("pause", onPause);
    };
  }, [failed]);

  if (failed) return <Still src={poster} description={description} />;
  return (
    <span className="my-8 block" data-testid="clip">
      <video
        ref={ref}
        src={src}
        poster={poster}
        aria-label={description}
        controls
        muted
        playsInline
        preload="metadata"
        onError={() => setFailed(true)}
        className="aspect-video w-full rounded-md border border-border bg-muted"
      />
      <Description>{description}</Description>
    </span>
  );
}

/** A clip that isn't there: its still, or nothing at all. */
export function Still({
  src,
  description,
}: {
  src?: string;
  description: string;
}) {
  if (!src) return null;
  return (
    <span className="my-8 block" data-testid="clip-still">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        loading="lazy"
        /* The prose gives a picture margins, and no utility outranks them. */
        style={{ margin: 0 }}
        className="aspect-video w-full rounded-md border border-border bg-muted object-cover"
      />
      <Description>{description}</Description>
    </span>
  );
}

function Description({ children }: { children: string }) {
  return (
    <span className="mt-2 block text-sm text-muted-foreground">{children}</span>
  );
}
