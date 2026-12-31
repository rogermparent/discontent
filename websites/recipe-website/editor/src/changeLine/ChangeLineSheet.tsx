"use client";

import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Label } from "@discontent/component-library/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@discontent/component-library/components/ui/sheet";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import {
  saveLine,
  type ChangeLineResult,
} from "recipe-editor/controller/actions/changeLine";
import {
  LINE_TEXT_MAX,
  lineWords,
  type HeldLine,
  type LineChange,
} from "recipe-website-common/util/changeLine";
import { OfflineGate } from "@/pwa/OfflineGate";

const UNREACHABLE =
  "Couldn't reach the editor. Check the connection and try again.";

type Written = Extract<ChangeLineResult, { ok: true }>["written"];

const listed = (items: (string | number)[]) =>
  items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** What else to look at after a change, or nothing. */
function afterWords({ lostSteps, lostFills }: Written): string | undefined {
  const said = [
    lostSteps.length > 0 &&
      `${lostSteps.length > 1 ? "Steps" : "Step"} ${listed(lostSteps)} still ${lostSteps.length > 1 ? "use" : "uses"} the old name.`,
    lostFills.length > 0 &&
      `Plans can't fill in ${listed(lostFills)} on this line any more.`,
  ].filter(Boolean);
  return said.length > 0 ? said.join(" ") : undefined;
}

/**
 * "Change this": one ingredient or step changed where the cook stands, saved
 * by itself, with Undo in the same place. A save that fails keeps the words
 * as typed and says why; one refused because the line is another by now
 * offers the reload that shows it.
 *
 * Mount it with a `key` per line, or only while a line is held.
 */
export function ChangeLineSheet({
  recipe,
  line,
  onClose,
  onWritten,
}: {
  /** The recipe's slug. */
  recipe: string;
  line: HeldLine;
  onClose: () => void;
  /** The recipe says something else there now, by a save or its Undo. */
  onWritten?: (written: Written, undone: boolean) => void;
}) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => lineWords(line.stored));
  /* What the recipe says now, as far as this sheet knows: an Undo moves it. */
  const [held, setHeld] = useState(line);
  const [written, setWritten] = useState<Written>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ error: string; stale?: true }>();
  const step = line.place.part === "step";
  const what = step ? "step" : "ingredient";

  const send = async (change: LineChange, undo: boolean) => {
    if (busy) return;
    setBusy(true);
    setFailed(undefined);
    try {
      const answer = await saveLine(recipe, change);
      if ("error" in answer) setFailed(answer);
      else {
        setHeld({ place: answer.written.place, stored: answer.written.text });
        if (!answer.written.same) onWritten?.(answer.written, undo);
        if (undo) {
          setWritten(undefined);
          setText(lineWords(answer.written.text));
        } else if (answer.written.same) onClose();
        else setWritten(answer.written);
      }
    } catch {
      setFailed({ error: UNREACHABLE });
    }
    setBusy(false);
  };

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="gap-0 pb-[calc(1rem+env(safe-area-inset-bottom))]"
        panelClassName="mx-auto max-w-xl rounded-t-xl"
        data-testid="change-line"
        onOpenAutoFocus={(event) => {
          /* The words, with the cursor after them: the change is usually one
             number, and the sheet was asked for. */
          event.preventDefault();
          const words = field.current;
          words?.focus();
          words?.setSelectionRange(words.value.length, words.value.length);
        }}
      >
        <SheetHeader>
          <SheetTitle>Change this {what}</SheetTitle>
          <SheetDescription>
            Only this line is saved. Numbers go on scaling as they did.
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 px-4">
          {written ? (
            <>
              <div role="status" className="flex flex-col gap-1">
                <p className="font-medium">Saved, changed by you.</p>
                <p className="whitespace-pre-line break-words">
                  {lineWords(written.text)}
                </p>
                <p className="whitespace-pre-line break-words text-sm text-muted-foreground">
                  It was: {lineWords(written.was)}
                </p>
                {afterWords(written) && (
                  <p className="text-sm">{afterWords(written)}</p>
                )}
              </div>
              <div className="flex flex-row flex-wrap gap-2">
                <Button type="button" autoFocus onClick={onClose}>
                  Done
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void send(
                      {
                        place: written.place,
                        was: written.text,
                        text: written.was,
                        exact: true,
                        ...(written.wasFills
                          ? { fills: written.wasFills }
                          : {}),
                      },
                      true,
                    )
                  }
                >
                  {busy ? "Undoing…" : "Undo"}
                </Button>
              </div>
            </>
          ) : (
            <OfflineGate reason="Offline: changing a recipe needs the editor.">
              <form
                aria-label={`Change this ${what}`}
                className="flex flex-col gap-3"
                onSubmit={(event: FormEvent) => {
                  event.preventDefault();
                  void send(
                    { place: held.place, was: held.stored, text },
                    false,
                  );
                }}
              >
                <Label htmlFor={`${id}-text`} className="sr-only">
                  {step ? "The step" : "The ingredient"}
                </Label>
                <Textarea
                  ref={field}
                  id={`${id}-text`}
                  value={text}
                  rows={step ? 6 : 2}
                  maxLength={LINE_TEXT_MAX[line.place.part]}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    /* An ingredient is one line: Enter saves it. */
                    if (
                      event.key === "Enter" &&
                      !step &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <div className="flex flex-row flex-wrap gap-2">
                  <Button type="submit" disabled={busy || !text.trim()}>
                    {busy ? "Saving…" : "Save"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={onClose}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </OfflineGate>
          )}
          {failed && (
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
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
