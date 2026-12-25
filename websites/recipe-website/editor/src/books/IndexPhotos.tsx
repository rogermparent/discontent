"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@discontent/component-library/components/ui/button";
import { Label } from "@discontent/component-library/components/ui/label";
import {
  readIndexPhotosAction,
  readPhotoAgainAction,
  type BookResult,
} from "recipe-editor/controller/actions/books";
import type { IndexReaders } from "recipe-editor/controller/books/reader";
import { PHOTO_ACCEPT } from "recipe-editor/controller/photoLimits";
import type { BookReading } from "recipe-website-common/util/bookReading";
import { useBookWrite } from "./useBookWrite";
import { WriteNote } from "./WriteNote";

type Reader = BookReading["model"];

/** How often the page looks again while photos are being read. */
const LOOK_AGAIN_MS = 5_000;

const isLive = ({ state }: BookReading) =>
  state === "waiting" || state === "reading";

function lines(count: number): string {
  return `${count} line${count === 1 ? "" : "s"}`;
}

function readingWords(reading: BookReading): string {
  switch (reading.state) {
    case "waiting":
      return "Waiting its turn";
    case "reading":
      return "Reading…";
    case "failed":
      return reading.why;
    case "read": {
      const { found, added, check } = reading;
      return [
        added === found
          ? `${lines(found)} added`
          : `${lines(found)} read, ${added} new`,
        ...(check > 0 ? [`${check} to check`] : []),
      ].join(", ");
    }
  }
}

/**
 * Photos of the index, read on the server one after another, so the page can
 * be closed. The free reader is picked whenever there is one; Claude, which
 * is paid for, only by a person's own pick, for these photos or for one that
 * the free reader read badly.
 */
export function IndexPhotos({
  book,
  readers,
  readings,
}: {
  book: string;
  readers: IndexReaders;
  readings: readonly BookReading[];
}) {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [picked, setPicked] = useState<Reader | undefined>(
    readers.local ? "local" : undefined,
  );
  const { busy, error, run } = useBookWrite();
  const again = useBookWrite();
  const live = readings.some(isLive);

  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => router.refresh(), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [live, router]);

  /* A photo to a request: a book's worth of them is too much for one. What
   * was not sent stays chosen, so the button sends the rest. */
  const send = () => {
    if (!picked) return;
    void run(async () => {
      let answer: BookResult = { ok: true };
      let sent = 0;
      try {
        for (const photo of photos) {
          const form = new FormData();
          form.set("model", picked);
          form.append("photos", photo);
          answer = await readIndexPhotosAction(book, form);
          if ("error" in answer) break;
          sent += 1;
        }
      } finally {
        setPhotos(photos.slice(sent));
        if (input.current) input.current.value = "";
      }
      return "error" in answer && photos.length > 1
        ? { error: `${photos[sent].name}: ${answer.error}` }
        : answer;
    });
  };

  const options: { value: Reader; label: string; note: string }[] = [
    {
      value: "local",
      label: "Free",
      note: readers.local
        ? "read by your own computer: slower, and not while that is busy with something else"
        : "this editor has no model of its own that reads photos",
    },
    {
      value: "claude",
      label: "Claude",
      note: readers.claude
        ? `paid, ${readers.claude}`
        : "not set up in this editor",
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <form
        aria-label="Photograph the index"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-photos`}>Photos of the index</Label>
          <input
            ref={input}
            id={`${id}-photos`}
            type="file"
            multiple
            accept={PHOTO_ACCEPT}
            aria-describedby={`${id}-help`}
            className="text-sm file:mr-3 file:min-h-9 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-input file:bg-background file:px-3 file:text-sm file:font-medium"
            onChange={(event) =>
              setPhotos(Array.from(event.target.files ?? []))
            }
          />
          <p id={`${id}-help`} className="text-sm text-muted-foreground">
            One column to a photo reads best, close up and flat.
          </p>
        </div>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">Read them with</legend>
          {options.map(({ value, label, note }) => (
            <label
              key={value}
              className="flex min-h-6 items-baseline gap-2 text-sm has-disabled:text-muted-foreground"
            >
              <input
                type="radio"
                name={`${id}-reader`}
                value={value}
                checked={picked === value}
                disabled={!readers[value]}
                onChange={() => setPicked(value)}
                aria-describedby={`${id}-${value}`}
              />
              <span>
                <b className="font-medium">{label}</b>{" "}
                <span id={`${id}-${value}`} className="text-muted-foreground">
                  {note}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-row flex-wrap items-center gap-3">
          <Button
            type="submit"
            size="sm"
            disabled={busy || photos.length === 0 || !picked}
          >
            {busy
              ? "Sending…"
              : photos.length > 1
                ? `Read ${photos.length} photos`
                : "Read the photo"}
          </Button>
          <WriteNote error={error} />
        </div>
      </form>
      {readings.length > 0 && (
        <section aria-label="Photos given" className="flex flex-col gap-1">
          {live && (
            <p className="text-sm text-muted-foreground">
              You can close this page. The reading goes on without it.
            </p>
          )}
          <ul
            className="divide-y divide-border"
            aria-live="polite"
            data-testid="index-readings"
          >
            {readings.map((reading) => (
              <li
                key={reading.job}
                className="flex flex-row flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm"
                data-state={reading.state}
              >
                <span className="font-medium break-all">{reading.photo}</span>
                <span
                  className={
                    reading.state === "failed"
                      ? "min-w-0 flex-1 basis-60 break-words text-destructive"
                      : "min-w-0 flex-1 basis-60 text-muted-foreground"
                  }
                >
                  {readingWords(reading)}
                  {reading.state === "read" && reading.warning
                    ? `. ${reading.warning}`
                    : null}
                </span>
                {reading.state === "failed" && (
                  <AgainButton
                    reading={reading}
                    model={reading.model}
                    disabled={again.busy || !readers[reading.model]}
                    run={again.run}
                  />
                )}
                {!isLive(reading) &&
                  reading.model === "local" &&
                  readers.claude && (
                    <AgainButton
                      reading={reading}
                      model="claude"
                      disabled={again.busy}
                      run={again.run}
                    />
                  )}
              </li>
            ))}
          </ul>
          <WriteNote error={again.error} />
        </section>
      )}
    </div>
  );
}

function AgainButton({
  reading,
  model,
  disabled,
  run,
}: {
  reading: BookReading;
  model: Reader;
  disabled: boolean;
  run: ReturnType<typeof useBookWrite>["run"];
}) {
  const words =
    model === reading.model ? "Try again" : "Read with Claude (paid)";
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={disabled}
      aria-label={`${words}: ${reading.photo}`}
      onClick={() => void run(() => readPhotoAgainAction(reading.job, model))}
    >
      {words}
    </Button>
  );
}
