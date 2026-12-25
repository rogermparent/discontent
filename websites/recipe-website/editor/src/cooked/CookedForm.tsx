"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { CameraIcon } from "lucide-react";
import {
  Button,
  buttonVariants,
} from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { useCloseOnBack } from "@discontent/component-library/lib/useCloseOnBack";
import { cn } from "@discontent/component-library/lib/utils";
import type {
  CookedFields,
  CookedResult,
  SentPhoto,
} from "recipe-editor/controller/actions/cooked";
import {
  COOKED_MINUTES_MAX,
  COOKED_NOTE_MAX,
  cookedPhotoHref,
  localDay,
} from "recipe-website-common/util/cookedEntry";
import { formatDurationLong } from "recipe-website-common/util/formatDuration";

interface PickedPhoto {
  file: File;
  /** The browser's own address for it, to show it before it is saved. */
  url: string;
}

function photoData(file: File): FormData {
  const data = new FormData();
  data.set("photo", file);
  return data;
}

/** A photo to go with the entry: the camera or the gallery, on a phone. */
function PhotoField({
  shown,
  disabled,
  onPick,
  onRemove,
}: {
  shown?: string;
  disabled: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-row flex-wrap items-center gap-3">
      {shown && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={shown}
          alt="The photo for this entry"
          className="size-20 rounded-md object-cover"
        />
      )}
      <input
        id={id}
        type="file"
        accept="image/*"
        disabled={disabled}
        className="peer sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          /* The same file can be picked again after it is taken off. */
          event.target.value = "";
          if (file) onPick(file);
        }}
      />
      <label
        htmlFor={id}
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          "cursor-pointer peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-disabled:opacity-50",
        )}
      >
        <CameraIcon aria-hidden />
        {shown ? "Change the photo" : "Add a photo"}
      </label>
      {shown && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={onRemove}
        >
          Take it off
        </Button>
      )}
    </div>
  );
}

/** What the cook's own ticks say it took, beside the recipe's time. */
export interface TickedTime {
  minutes: number;
  /** The recipe's own, when it gives one. */
  says?: number;
}

const digits = (text: string) => text.replace(/\D/g, "").slice(0, 4);

/** Hours and minutes, with the ticks' own time a press away. */
function TimeField({
  hours,
  minutes,
  ticked,
  disabled,
  onChange,
}: {
  hours: string;
  minutes: string;
  ticked?: TickedTime;
  disabled: boolean;
  onChange: (next: { hours: string; minutes: string }) => void;
}) {
  const id = useId();
  const parts = [
    ["hr", "Hours", hours, (text: string) => ({ hours: text, minutes })],
    ["min", "Minutes", minutes, (text: string) => ({ hours, minutes: text })],
  ] as const;
  return (
    <fieldset className="flex min-w-0 flex-col gap-2" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium">
        How long it took (optional)
      </legend>
      <div className="flex flex-row items-center gap-2">
        {parts.map(([unit, name, value, changed]) => (
          <label
            key={unit}
            htmlFor={`${id}-${unit}`}
            className="flex flex-row items-center gap-1.5 text-sm"
          >
            <Input
              id={`${id}-${unit}`}
              aria-label={name}
              inputMode="numeric"
              autoComplete="off"
              value={value}
              className="w-16"
              onChange={(event) =>
                onChange(changed(digits(event.target.value)))
              }
            />
            <span aria-hidden="true">{unit}</span>
          </label>
        ))}
      </div>
      {ticked && (
        <div className="flex flex-row flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-sm text-muted-foreground">
            Your ticks say about {formatDurationLong(ticked.minutes)}
            {ticked.says
              ? `; the recipe says ${formatDurationLong(ticked.says)}`
              : ""}
            .
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onChange(clockParts(ticked.minutes))}
          >
            Use {formatDurationLong(ticked.minutes)}
          </Button>
        </div>
      )}
    </fieldset>
  );
}

const clockParts = (total?: number | null) => ({
  hours: total && total >= 60 ? String(Math.floor(total / 60)) : "",
  minutes: total && total % 60 > 0 ? String(total % 60) : "",
});

const UNREACHABLE =
  "Couldn't reach the editor. Check the connection and try again.";

/**
 * The control a form stands in for, focused again once the form closes: a
 * keyboard reader is not dropped at the top of the page (or, in the cook
 * view, out of it).
 */
export function useFocusBack(open: boolean) {
  const control = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) control.current?.focus();
    wasOpen.current = open;
  }, [open]);
  return control;
}

/**
 * The day, the note, the time and the photo, for a new entry or one being changed. A save
 * that fails leaves them as they are and says why. Escape, or Back on a phone, closes
 * this form alone, not the cook view it may stand in.
 */
export function CookedForm({
  start,
  ticked,
  save,
  remove,
  onClose,
}: {
  start: CookedFields & { photo?: string };
  /** Offered, never filled in by itself. */
  ticked?: TickedTime;
  save: (fields: CookedFields, photo?: SentPhoto) => Promise<CookedResult>;
  /** Offered on an entry that exists. */
  remove?: () => Promise<CookedResult>;
  /** `said`: what was done, or nothing when it was left. */
  onClose: (said?: string) => void;
}) {
  const id = useId();
  const [date, setDate] = useState(start.date);
  const [note, setNote] = useState(start.note);
  const [took, setTook] = useState(() => clockParts(start.minutes));
  const minutes =
    Number(took.hours || 0) * 60 + Number(took.minutes || 0) || null;
  /* A new picture, none (taken off), or the entry's own, untouched. */
  const [picked, setPicked] = useState<PickedPhoto | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /* The form takes the focus its button had; not a field, which would open a
     phone's keyboard before the reader asked for it. */
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.focus(), []);
  const leave = () => {
    if (!busy) onClose();
  };
  useCloseOnBack(true, leave);

  const run = async (write: () => Promise<CookedResult>, said: string) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const answer = await write();
      if ("ok" in answer) {
        onClose(said);
        return;
      }
      setError(answer.error);
    } catch {
      setError(UNREACHABLE);
    }
    setBusy(false);
  };

  return (
    <form
      ref={form}
      tabIndex={-1}
      aria-label="Made it"
      className="flex max-w-md flex-col gap-3 rounded-md border border-border bg-card p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      data-testid="made-it-form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if ((minutes ?? 0) > COOKED_MINUTES_MAX) {
          setError("That is over two days. Is it hours and minutes?");
          return;
        }
        const fields = {
          date,
          note,
          ...(minutes === (start.minutes ?? null) ? {} : { minutes }),
        };
        void run(() => save(fields, picked && photoData(picked.file)), "Saved");
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        /* The cook view listens on the document, where React does too. */
        event.nativeEvent.stopImmediatePropagation();
        /* And the browser would make it a Back. */
        event.preventDefault();
        leave();
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-date`}>Day you made it</Label>
        <Input
          id={`${id}-date`}
          type="date"
          required
          max={localDay()}
          value={date}
          className="w-44"
          onChange={(event) => setDate(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-note`}>Note for next time (optional)</Label>
        <Textarea
          id={`${id}-note`}
          value={note}
          maxLength={COOKED_NOTE_MAX}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <TimeField {...took} ticked={ticked} disabled={busy} onChange={setTook} />
      <PhotoField
        shown={
          picked
            ? picked.url
            : picked === undefined && start.photo
              ? cookedPhotoHref(start.photo, true)
              : undefined
        }
        disabled={busy}
        onPick={(file) => setPicked({ file, url: URL.createObjectURL(file) })}
        /* One just picked goes back to what the entry has. */
        onRemove={() => setPicked(picked ? undefined : null)}
      />
      <div className="flex flex-row flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onClose()}
        >
          Cancel
        </Button>
        {remove && (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="ml-auto"
            disabled={busy}
            onClick={() => void run(remove, "Removed")}
          >
            Remove
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
