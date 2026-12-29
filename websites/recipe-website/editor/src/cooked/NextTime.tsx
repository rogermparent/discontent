"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import Link from "next/link";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { Input } from "@discontent/component-library/components/ui/input";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { useCloseOnBack } from "@discontent/component-library/lib/useCloseOnBack";
import {
  applyNote,
  type ApplyNoteResult,
  type NoteChange,
} from "recipe-editor/controller/actions/cookedNote";
import { LINE_TEXT_MAX } from "recipe-website-common/util/changeLine";
import {
  localDay,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";
import type {
  NoteEdit,
  NoteWish,
} from "recipe-website-common/util/noteChanges";
import { useOffline } from "@/pwa/offlineState";
import { useFocusBack } from "./CookedForm";

const UNREACHABLE =
  "Couldn't reach the editor. Check the connection and try again.";

type Noted = CookedEntry & { note: string };
type Written = Extract<ApplyNoteResult, { ok: true }>["written"];

/** What was saved, for Undo. */
interface Saved {
  written: Written;
  done: boolean;
}

const quoted = (text: string) => `“${text}”`;

const keyOf = ({ place }: NoteEdit) => JSON.stringify(place);

/** Every write goes through here: one at a time, and said when it fails. */
function useApply() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ error: string; stale?: true }>();
  const apply = async (change: NoteChange) => {
    if (busy) return undefined;
    setBusy(true);
    setFailed(undefined);
    let answer: ApplyNoteResult;
    try {
      answer = await applyNote(change);
    } catch {
      answer = { error: UNREACHABLE };
    }
    setBusy(false);
    if ("ok" in answer) return answer.written;
    setFailed(answer);
    return undefined;
  };
  return {
    busy,
    apply,
    alert: failed && (
      <p role="alert" className="text-sm text-destructive">
        {failed.error}{" "}
        {failed.stale && (
          <button
            type="button"
            className="min-h-6 underline underline-offset-2"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        )}
      </p>
    ),
  };
}

/** One line, as it is and as it would be, ticked to change it. */
function EditRow({
  edit,
  on,
  text,
  disabled,
  onToggle,
  onText,
}: {
  edit: NoteEdit;
  on: boolean;
  text: string;
  disabled: boolean;
  onToggle: (on: boolean) => void;
  onText: (text: string) => void;
}) {
  const id = useId();
  const step = edit.place.part === "step";
  const Field = step ? Textarea : Input;
  return (
    <div
      className="flex flex-row items-start gap-3"
      data-testid="note-edit"
      data-on={on || undefined}
    >
      <Checkbox
        checked={on}
        disabled={disabled}
        onCheckedChange={(next) => onToggle(next === true)}
        aria-label={`Change ${step ? `step ${edit.step}` : quoted(edit.plain)}`}
        className="mt-0.5 size-5"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p
          id={`${id}-was`}
          className="whitespace-pre-line break-words text-sm text-muted-foreground"
        >
          <b className="font-semibold">
            {step ? `Step ${edit.step} now:` : "Now:"}
          </b>{" "}
          {edit.plain}
        </p>
        {on && (
          <>
            {edit.options.length > 1 && (
              <div
                role="group"
                aria-label="How much"
                className="flex flex-row flex-wrap gap-1.5"
              >
                {edit.options.map((option) => (
                  <Button
                    key={option.text}
                    type="button"
                    size="sm"
                    variant={option.text === text ? "default" : "outline"}
                    aria-pressed={option.text === text}
                    disabled={disabled}
                    onClick={() => onText(option.text)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            )}
            <label htmlFor={`${id}-text`} className="text-sm font-semibold">
              It would say
            </label>
            <Field
              id={`${id}-text`}
              aria-describedby={`${id}-was`}
              value={text}
              disabled={disabled}
              maxLength={LINE_TEXT_MAX[edit.place.part]}
              {...(step ? { rows: 4 } : {})}
              onChange={(event) => onText(event.target.value)}
            />
          </>
        )}
      </div>
    </div>
  );
}

function NoteForm({
  recipe,
  entry,
  wishes,
  onClose,
}: {
  recipe: string;
  entry: Noted;
  wishes: NoteWish[];
  onClose: (saved?: Saved) => void;
}) {
  const id = useId();
  const edits = wishes.flatMap((wish) => wish.edits);
  const [chosen, setChosen] = useState(
    () =>
      new Map(
        edits.map((edit) => [
          keyOf(edit),
          { on: edit.sure, text: edit.options[edit.start].text },
        ]),
      ),
  );
  /* The note is done with once each of its wishes is in the recipe; until the
     cook says otherwise, that follows the ticks. */
  const [doneSet, setDoneSet] = useState<boolean>();
  const done =
    doneSet ??
    (wishes.length > 0 &&
      wishes.every(
        (wish) =>
          wish.edits.some((edit) => chosen.get(keyOf(edit))?.on) ||
          (wish.edits.length === 0 && wish.covered === true),
      ));
  const changes = edits.flatMap((edit) => {
    const { on, text } = chosen.get(keyOf(edit))!;
    return on && text.trim() !== edit.plain
      ? [{ place: edit.place, was: edit.was, text }]
      : [];
  });
  const { busy, apply, alert } = useApply();
  const leave = () => {
    if (!busy) onClose();
  };
  useCloseOnBack(true, leave);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.focus(), []);
  const set = (edit: NoteEdit, next: { on?: boolean; text?: string }) =>
    setChosen((kept) =>
      new Map(kept).set(keyOf(edit), { ...kept.get(keyOf(edit))!, ...next }),
    );

  return (
    <form
      ref={form}
      tabIndex={-1}
      aria-label="Change the recipe"
      data-testid="note-changes"
      className="flex max-w-xl flex-col gap-4 rounded-md border border-border bg-card p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      onSubmit={async (event: FormEvent) => {
        event.preventDefault();
        const written = await apply({
          recipe,
          entry: entry.id,
          note: entry.note,
          changes,
          ...(done ? { applied: localDay() } : {}),
        });
        if (written) onClose({ written, done });
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        /* The browser would make it a Back. */
        event.preventDefault();
        event.stopPropagation();
        leave();
      }}
    >
      <p className="text-sm text-muted-foreground">
        Nothing changes until you save. Amounts are the recipe&rsquo;s own,
        before scaling.
      </p>
      {wishes.map((wish, index) => (
        <fieldset key={index} className="flex min-w-0 flex-col gap-3">
          <legend className="mb-2 font-semibold">{quoted(wish.said)}</legend>
          {wish.edits.map((edit) => (
            <EditRow
              key={keyOf(edit)}
              edit={edit}
              {...chosen.get(keyOf(edit))!}
              disabled={busy}
              onToggle={(on) => set(edit, { on })}
              onText={(text) => set(edit, { text })}
            />
          ))}
          {wish.aside && <p className="text-sm">{wish.aside}</p>}
        </fieldset>
      ))}
      {wishes.some((wish) => wish.edits.length === 0 && !wish.covered) && (
        <Link
          href={`/recipe/${recipe}/edit?note=${entry.id}`}
          className="inline-flex min-h-6 w-fit items-center text-sm text-primary underline underline-offset-4"
        >
          Open the edit page with this note
        </Link>
      )}
      <div className="flex flex-row items-center gap-3 border-t border-border pt-3">
        <Checkbox
          id={`${id}-done`}
          checked={done}
          disabled={busy}
          onCheckedChange={(next) => setDoneSet(next === true)}
          className="size-5"
        />
        <label htmlFor={`${id}-done`} className="text-sm">
          Stop showing this note. It stays in the log.
        </label>
      </div>
      <div className="flex flex-row flex-wrap gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={busy || (changes.length === 0 && !done)}
        >
          {busy
            ? "Saving…"
            : changes.length > 0 || !done
              ? "Save to the recipe"
              : "Stop showing it"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={leave}
        >
          Cancel
        </Button>
      </div>
      {alert}
    </form>
  );
}

/** What was just saved, with its Undo. */
function SavedLine({
  recipe,
  entry,
  saved,
  onUndone,
}: {
  recipe: string;
  entry: Noted;
  saved: Saved;
  onUndone: () => void;
}) {
  const { busy, apply, alert } = useApply();
  const lines = saved.written.filter(({ same }) => !same);
  const undo = async () => {
    const written = await apply({
      recipe,
      entry: entry.id,
      note: entry.note,
      changes: [...lines].reverse().map(({ place, was, text, wasFills }) => ({
        place,
        was: text,
        text: was,
        exact: true,
        ...(wasFills ? { fills: wasFills } : {}),
      })),
      ...(saved.done ? { applied: null } : {}),
    });
    if (written) onUndone();
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-row flex-wrap items-center gap-3">
        <p role="status" className="text-sm">
          {lines.length > 0
            ? `Saved to the recipe: ${lines.length === 1 ? "1 line" : `${lines.length} lines`} changed.`
            : "The note won’t show here again."}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          autoFocus
          disabled={busy}
          onClick={() => void undo()}
        >
          {busy ? "Undoing…" : "Undo"}
        </Button>
      </div>
      {alert}
    </div>
  );
}

/**
 * The newest note, up where the recipe is read before starting, and "Change
 * the recipe": what it asks as a before and after of the lines it is about
 * (`noteChanges.ts`), saved only once the cook says so. A note that is in the
 * recipe is no longer for next time, and shows only in the log.
 */
export function NextTime({
  recipe,
  entry,
  wishes,
}: {
  recipe: string;
  entry: Noted;
  /** What the note asks, as the page read it with the recipe. */
  wishes: NoteWish[];
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<Saved>();
  const button = useFocusBack(open);
  /* A kept copy has nothing to save to; "Made it" below says why. */
  const offline = useOffline();
  return (
    <>
      {!entry.applied && (
        <p
          className="whitespace-pre-line break-words border-l-2 border-primary pl-3"
          data-testid="next-time"
        >
          <b className="font-semibold">Next time:</b> {entry.note}
        </p>
      )}
      {saved ? (
        <SavedLine
          recipe={recipe}
          entry={entry}
          saved={saved}
          onUndone={() => setSaved(undefined)}
        />
      ) : (
        !entry.applied &&
        (open ? (
          <NoteForm
            recipe={recipe}
            entry={entry}
            wishes={wishes}
            onClose={(what) => {
              setOpen(false);
              setSaved(what);
            }}
          />
        ) : (
          !offline && (
            <Button
              ref={button}
              type="button"
              size="sm"
              variant="outline"
              className="w-fit"
              onClick={() => setOpen(true)}
            >
              Change the recipe
            </Button>
          )
        ))
      )}
    </>
  );
}
