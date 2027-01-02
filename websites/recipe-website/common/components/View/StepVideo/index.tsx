"use client";

/*
 * "Show me" on a step: the recipe's video from where the step starts, in the
 * step's own place, to where the next one starts (`docs/step-video-times.md`).
 * On the recipe page and in the cook view, in both apps. With no times nothing
 * is drawn.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CirclePlay, RotateCcw, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { VideoPlayer } from "@discontent/component-library/components/VideoPlayer";
import {
  useVideoPlayer,
  VideoPlayerProvider,
} from "@discontent/component-library/components/VideoPlayer/Provider";
import { cn } from "@discontent/component-library/lib/utils";
import { videoClock } from "../../../util/videoClock";
import type { VideoSpot } from "../../../util/videoTimes";
import { playerStart, playFrom } from "./playerStart";

interface StepVideos {
  /** Where the player finds it. */
  src: string;
  /** Each step's stretch, by entry and step. */
  spots: readonly (readonly (VideoSpot | undefined)[])[];
}

const Context = createContext<StepVideos | undefined>(undefined);

/** Round a recipe: its page's own player, and what its steps can show. */
export function RecipeVideoProvider({
  src,
  spots,
  children,
}: Partial<StepVideos> & { children: ReactNode }) {
  const value = useMemo(
    () => (src && spots ? { src, spots } : undefined),
    [src, spots],
  );
  return (
    <VideoPlayerProvider>
      <Context.Provider value={value}>{children}</Context.Provider>
    </VideoPlayerProvider>
  );
}

/** The player, its stretch's end, and the two buttons under it. */
function Stretch({
  src,
  spot,
  number,
  onClose,
}: {
  src: string;
  spot: VideoSpot;
  number: number;
  onClose: () => void;
}) {
  const [{ video }] = useVideoPlayer();
  /* Stopped once at the end: played on from there, it goes on. */
  const stopped = useRef(false);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  const { at, until } = spot;
  const again = () => {
    stopped.current = false;
    setEnded(false);
    playFrom(video, at);
  };
  return (
    <section
      aria-label={`Step ${number} in the video`}
      data-testid="step-video"
      className="flex flex-col gap-2"
    >
      {failed ? (
        <p role="status" className="text-base">
          The video didn’t load. It needs a connection.
        </p>
      ) : (
        <div className="aspect-video w-full overflow-hidden rounded-md bg-black">
          <VideoPlayer
            src={src}
            title={`Video: step ${number}`}
            className="h-full w-full"
            autoPlay
            playsInline
            {...playerStart(src, at)}
            onTimeUpdate={({ currentTarget }) => {
              if (until === undefined || stopped.current) return;
              if (currentTarget.currentTime < until) return;
              stopped.current = true;
              currentTarget.pause();
              setEnded(true);
            }}
            onError={() => setFailed(true)}
          />
        </div>
      )}
      <div className="flex flex-row flex-wrap items-center gap-2">
        {!failed && (
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={again}
          >
            <RotateCcw aria-hidden="true" />
            Again
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          className="h-11"
          onClick={onClose}
        >
          <X aria-hidden="true" />
          Close video
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {ended && "That’s this step. Press play to watch on."}
        </p>
      </div>
    </section>
  );
}

interface StepVideoProps {
  /** The step's entry in the recipe, and its place in that. */
  at: readonly [entry: number, step: number];
  number: number;
  /** For the cook view. */
  big?: boolean;
  className?: string;
}

/** A step's button, and the video in its place once pressed. */
export function StepVideo({ at, ...rest }: StepVideoProps) {
  const videos = useContext(Context);
  const spot = videos?.spots[at[0]]?.[at[1]];
  return spot ? <ShowMe src={videos!.src} spot={spot} {...rest} /> : null;
}

function ShowMe({
  src,
  spot,
  number,
  big = false,
  className,
}: Omit<StepVideoProps, "at"> & { src: string; spot: VideoSpot }) {
  const [{ video: page }] = useVideoPlayer();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const closed = useRef(false);
  useEffect(() => {
    if (open || !closed.current) return;
    closed.current = false;
    button.current?.focus();
  }, [open]);
  return (
    <div className={cn("print:hidden", className)}>
      {open ? (
        <VideoPlayerProvider>
          <Stretch
            src={src}
            spot={spot}
            number={number}
            onClose={() => {
              closed.current = true;
              setOpen(false);
            }}
          />
        </VideoPlayerProvider>
      ) : (
        <Button
          ref={button}
          type="button"
          size={big ? "default" : "sm"}
          variant="outline"
          className={cn("touch-tall", big && "h-11")}
          /* Its words as they are seen, first: said aloud, they press it. */
          aria-label={`Show me ${videoClock(spot.at)}, step ${number} in the video`}
          onClick={() => {
            /* One voice at a time: the page's own player stops. */
            page?.pause();
            setOpen(true);
          }}
        >
          <CirclePlay aria-hidden="true" />
          Show me{" "}
          <span className="font-mono text-xs text-muted-foreground">
            {videoClock(spot.at)}
          </span>
        </Button>
      )}
    </div>
  );
}
