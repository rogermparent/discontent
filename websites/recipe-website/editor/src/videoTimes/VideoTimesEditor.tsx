"use client";

/*
 * Where each step is in the recipe's video (`docs/step-video-times.md`): play
 * it, and press "Starts here" on a step as it comes. "Find the steps" guesses
 * the rest from the video's chapters and captions; a guess is marked as one,
 * and nothing is kept before Save.
 */
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Play, Search, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { VideoPlayer } from "@discontent/component-library/components/VideoPlayer";
import {
  useVideoPlayer,
  VideoPlayerProvider,
} from "@discontent/component-library/components/VideoPlayer/Provider";
import {
  playerStart,
  playFrom,
} from "recipe-website-common/components/View/StepVideo/playerStart";
import {
  readVideoClock,
  videoClock,
} from "recipe-website-common/util/videoClock";
import { videoStartSeconds } from "recipe-website-common/util/videoUrl";
import { saveStepTimes } from "recipe-editor/controller/actions/videoTimes";
import type { VideoTimesProposal } from "recipe-editor/controller/curation/videoTimes";
import { useOffline } from "@/pwa/offlineState";

export interface TimedStep {
  /** Its words' mark (`stepMark`): what the save checks it by. */
  of: string;
  text: string;
  /** Its group's name, on the group's first step. */
  group?: string;
  /** Seconds, as stored. */
  at: number | null;
  /** A time written into the step's own words, which stands until one is set. */
  written?: number;
}

interface Row {
  /** As typed: a time half typed is kept as it is. */
  typed: string;
  /** What a guess rests on, until the time is changed or confirmed. */
  guess?: string;
}

const rowOf = (at: number | null | undefined): Row => ({
  typed: at === null || at === undefined ? "" : videoClock(at),
});

const timeOf = ({ typed }: Row): number | null | undefined =>
  typed.trim() === "" ? null : readVideoClock(typed);

/** What a guess says for itself. */
function guessWords({
  from,
  words,
}: VideoTimesProposal["steps"][number]): string {
  const heard = words.slice(0, 3).join(", ");
  return from === "chapter"
    ? `Guess, from a chapter's name${heard ? ` (${heard})` : ""}`
    : `Guess, from what is said there${heard ? ` (${heard})` : ""}`;
}

export function VideoTimesEditor(props: {
  slug: string;
  /** As the recipe stores it. */
  video: string;
  src: string;
  steps: readonly TimedStep[];
  /** A video whose chapters and captions can be read. */
  canFind: boolean;
}) {
  return (
    <VideoPlayerProvider>
      <Editor {...props} />
    </VideoPlayerProvider>
  );
}

function Editor({
  slug,
  video,
  src,
  steps,
  canFind,
}: Parameters<typeof VideoTimesEditor>[0]) {
  const router = useRouter();
  const offline = useOffline();
  const id = useId();
  const [{ video: player }] = useVideoPlayer();
  const [rows, setRows] = useState<Row[]>(() =>
    steps.map(({ at }) => rowOf(at)),
  );
  const [busy, setBusy] = useState<"find" | "save">();
  const [said, setSaid] = useState<{ text: string; wrong?: boolean }>();
  const set = (index: number, row: Row) => {
    setRows((old) => old.map((one, i) => (i === index ? row : one)));
    setSaid(undefined);
  };

  const find = async () => {
    setBusy("find");
    setSaid(undefined);
    try {
      const response = await fetch(
        `/api/recipe/${encodeURIComponent(slug)}/video-times`,
        { method: "POST" },
      );
      const answer = (await response.json()) as
        VideoTimesProposal | { error?: { message?: string } };
      if (!("steps" in answer)) {
        setSaid({
          text: answer.error?.message ?? "The video couldn’t be read.",
          wrong: true,
        });
        return;
      }
      /* The recipe's steps in the same order; a time already here stays. */
      const open = rows.filter(({ typed }) => !typed.trim()).length;
      let found = 0;
      const next = rows.map((row, i) => {
        const guess = answer.steps[i];
        if (
          row.typed.trim() ||
          guess?.at === undefined ||
          guess.from === "written"
        ) {
          return row;
        }
        found += 1;
        return { ...rowOf(guess.at), guess: guessWords(guess) };
      });
      setRows(next);
      setSaid({
        text:
          found === 0
            ? "None of the steps without a time could be found. Play the video and press “Starts here” as each one comes."
            : `Found ${found} of ${open}. Play each one to check it, then save.`,
      });
    } catch {
      setSaid({ text: "The editor didn’t answer. Try again.", wrong: true });
    } finally {
      setBusy(undefined);
    }
  };

  const wrong = rows.findIndex((row) => timeOf(row) === undefined);
  const save = async () => {
    if (wrong >= 0) {
      setSaid({
        text: `Step ${wrong + 1} needs a time like 4:12.`,
        wrong: true,
      });
      document.getElementById(`${id}-${wrong}`)?.focus();
      return;
    }
    setBusy("save");
    setSaid(undefined);
    const answer = await saveStepTimes(slug, {
      video,
      steps: steps.map(({ of }, i) => ({ of, at: timeOf(rows[i]) ?? null })),
    }).catch(() => ({ error: "The editor didn’t answer. Try again." }));
    setBusy(undefined);
    if ("error" in answer) {
      setSaid({ text: answer.error, wrong: true });
      return;
    }
    router.push(`/recipe/${slug}`);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Stays in sight beside the step being set. */}
      <div className="sticky top-[var(--sticky-chrome-offset)] z-10 -mx-4 bg-background px-4 py-2 sm:mx-0 sm:px-0">
        <div className="mx-auto aspect-video w-full max-w-md overflow-hidden rounded-md bg-black lg:max-w-xl">
          <VideoPlayer
            src={src}
            title="The recipe's video"
            className="h-full w-full"
            playsInline
            {...playerStart(video, videoStartSeconds(video))}
          />
        </div>
      </div>
      <p>
        Play the video and press “Starts here” as each step comes. A step with a
        time gets a “Show me” button, on its page and in Cook view.
      </p>
      {canFind && (
        <div className="flex flex-col items-start gap-1">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={busy !== undefined || offline}
            onClick={() => void find()}
          >
            <Search aria-hidden="true" />
            {busy === "find" ? "Reading the video…" : "Find the steps for me"}
          </Button>
          <p className="text-sm text-muted-foreground">
            Reads its chapters and captions. Times already here stay.
          </p>
        </div>
      )}
      <ol className="flex flex-col gap-3">
        {steps.map((step, i) => {
          const row = rows[i];
          const at = timeOf(row);
          const shown = typeof at === "number" ? at : undefined;
          return (
            <li key={i} className="flex flex-col gap-2">
              {step.group && (
                <h2 className="pt-2 text-lg font-semibold">{step.group}</h2>
              )}
              <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                <p className="flex gap-3">
                  <span className="font-mono font-semibold">{i + 1}</span>
                  <span className="min-w-0">{step.text}</span>
                </p>
                <div className="flex flex-row flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    className="h-11"
                    aria-label={`Step ${i + 1} starts here`}
                    onClick={() =>
                      set(i, rowOf(Math.floor(player?.currentTime ?? 0)))
                    }
                  >
                    Starts here
                  </Button>
                  <Input
                    id={`${id}-${i}`}
                    className="h-11 w-24 font-mono"
                    inputMode="text"
                    autoComplete="off"
                    placeholder={
                      step.written === undefined
                        ? "0:00"
                        : videoClock(step.written)
                    }
                    aria-label={`Where step ${i + 1} starts`}
                    aria-invalid={at === undefined || undefined}
                    value={row.typed}
                    onChange={({ target }) => set(i, { typed: target.value })}
                  />
                  {shown !== undefined && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        aria-label={`Play step ${i + 1}`}
                        onClick={() => playFrom(player, shown)}
                      >
                        <Play aria-hidden="true" />
                        Play
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="size-11 p-0"
                        aria-label={`Clear step ${i + 1}'s time`}
                        onClick={() => set(i, { typed: "" })}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </>
                  )}
                </div>
                {row.guess && (
                  <p
                    className="text-sm text-muted-foreground"
                    data-testid="video-time-guess"
                  >
                    {row.guess}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="sticky bottom-0 -mx-4 flex flex-row flex-wrap items-center gap-3 border-t border-border bg-background px-4 py-3">
        <Button
          type="button"
          className="h-11"
          disabled={busy !== undefined || offline}
          onClick={() => void save()}
        >
          {busy === "save" ? "Saving…" : "Save"}
        </Button>
        <p
          role={said?.wrong ? "alert" : "status"}
          className="min-w-0 flex-1 text-sm"
        >
          {offline
            ? "Offline: saving needs the editor."
            : (said?.text ?? "Nothing is kept until you save.")}
        </p>
      </div>
    </div>
  );
}
