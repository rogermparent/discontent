"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { CookingPot } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { useCloseOnBack } from "@discontent/component-library/lib/useCloseOnBack";
import {
  changeCooked,
  forgetCooked,
  logCooked,
  type CookedFields,
  type CookedResult,
} from "recipe-editor/controller/actions/cooked";
import { logCookedOnce } from "recipe-editor/controller/actions/cookedOnce";
import {
  COOKED_NOTE_MAX,
  cookedDayText,
  cookedSummary,
  localDay,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";
import {
  isKept,
  useAwayAdds,
} from "recipe-website-common/context/AwayAddsContext";
import { useOffline } from "@/pwa/offlineState";

const UNREACHABLE =
  "Couldn't reach the editor. Check the connection and try again.";

/**
 * The control a form stands in for, focused again once the form closes: a
 * keyboard reader is not dropped at the top of the page (or, in the cook
 * view, out of it).
 */
function useFocusBack(open: boolean) {
  const control = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) control.current?.focus();
    wasOpen.current = open;
  }, [open]);
  return control;
}

/**
 * The day and the note, for a new entry or one being changed. A save that
 * fails leaves both as typed and says why. Escape, or Back on a phone, closes
 * this form alone, not the cook view it may stand in.
 */
function CookedForm({
  start,
  save,
  remove,
  onClose,
}: {
  start: CookedFields;
  save: (fields: CookedFields) => Promise<CookedResult>;
  /** Offered on an entry that exists. */
  remove?: () => Promise<CookedResult>;
  /** `said`: what was done, or nothing when it was left. */
  onClose: (said?: string) => void;
}) {
  const id = useId();
  const [date, setDate] = useState(start.date);
  const [note, setNote] = useState(start.note);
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
        void run(() => save({ date, note }), "Saved");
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

/**
 * The button, its form, and the word it leaves. With the editor out of reach
 * the entry waits on the device (`docs/away-changes.md`).
 */
function MadeItButton({
  recipe,
  name,
  size = "sm",
}: {
  recipe: string;
  name: string;
  size?: "sm" | "default";
}) {
  /* The day is read when the form opens: the reader's own calendar. */
  const [form, setForm] = useState<CookedFields>();
  const [said, setSaid] = useState<string>();
  const button = useFocusBack(form !== undefined);
  const adds = useAwayAdds();
  const kept = useRef<string>(undefined);
  if (form) {
    return (
      <CookedForm
        start={form}
        save={async (fields) => {
          kept.current = undefined;
          if (!adds) return logCooked(recipe, fields);
          const answer = await adds.through(
            { kind: "made", recipe, name, ...fields },
            (id) => logCookedOnce(recipe, fields, id),
          );
          if (!isKept(answer)) return answer;
          kept.current = answer.kept;
          return { ok: true };
        }}
        onClose={(what) => {
          setForm(undefined);
          setSaid(what && (kept.current ?? what));
        }}
      />
    );
  }
  return (
    <div className="flex flex-row flex-wrap items-center gap-3">
      <Button
        ref={button}
        type="button"
        size={size}
        variant="outline"
        data-testid="made-it"
        onClick={() => {
          setSaid(undefined);
          setForm({ date: localDay(), note: "" });
        }}
      >
        <CookingPot aria-hidden="true" />
        Made it
      </Button>
      <p role="status" className="text-sm text-muted-foreground">
        {said}
      </p>
    </div>
  );
}

/** One cooking in the list: its day, its note and Edit. */
function CookedRow({ recipe, entry }: { recipe: string; entry: CookedEntry }) {
  const offline = useOffline();
  const [editing, setEditing] = useState(false);
  const button = useFocusBack(editing);
  const day = cookedDayText(entry.date);
  return (
    <li className="py-2" data-testid="cooked-entry">
      {editing ? (
        <CookedForm
          start={{ date: entry.date, note: entry.note ?? "" }}
          save={(fields) => changeCooked(recipe, entry.id, fields)}
          remove={() => forgetCooked(recipe, entry.id)}
          onClose={() => setEditing(false)}
        />
      ) : (
        <div className="flex flex-row items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{day}</p>
            {entry.note && (
              <p className="whitespace-pre-line break-words text-sm text-muted-foreground">
                {entry.note}
              </p>
            )}
          </div>
          {!offline && (
            <Button
              ref={button}
              type="button"
              size="sm"
              variant="ghost"
              aria-label={`Edit the entry for ${day}`}
              onClick={() => setEditing(true)}
            >
              Edit
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * "Made it" on the recipe page (71f): when this was last cooked, the newest
 * note for next time where it is read before starting, the button, and every
 * cooking behind "All N". `entries` are newest first; a save's own response
 * brings the page back with the new ones.
 */
export function CookedLog({
  recipe,
  name,
  entries,
}: {
  recipe: string;
  name: string;
  entries: CookedEntry[];
}) {
  const summary = cookedSummary(entries);
  const noted = entries.find((entry) => entry.note);
  return (
    <section
      aria-label="Made it"
      data-testid="cooked-log"
      className="my-4 flex flex-col gap-2 print:hidden"
    >
      {summary && <p className="text-sm text-muted-foreground">{summary}</p>}
      {noted && (
        <p
          className="whitespace-pre-line break-words border-l-2 border-primary pl-3"
          data-testid="next-time"
        >
          <b className="font-semibold">Next time:</b> {noted.note}
        </p>
      )}
      <MadeItButton recipe={recipe} name={name} />
      {entries.length > 0 && (
        <details>
          <summary className="min-h-6 cursor-pointer text-sm font-medium">
            {entries.length === 1
              ? "The time you made it"
              : `All ${entries.length} times`}
          </summary>
          <ul className="mt-1 divide-y divide-border">
            {entries.map((entry) => (
              <CookedRow key={entry.id} recipe={recipe} entry={entry} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** The same button at the end of the cook view. */
export function MadeItAfterCooking({
  recipe,
  name,
}: {
  recipe: string;
  name: string;
}) {
  return (
    <section
      aria-label="Made it"
      data-testid="made-it-after"
      className="border-t border-border pt-4"
    >
      <MadeItButton recipe={recipe} name={name} size="default" />
    </section>
  );
}
