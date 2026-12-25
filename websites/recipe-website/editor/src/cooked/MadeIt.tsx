"use client";

import { useState } from "react";
import Link from "next/link";
import { CookingPot } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  changeCooked,
  forgetCooked,
  logCooked,
  type CookedFields,
} from "recipe-editor/controller/actions/cooked";
import {
  cookedDayText,
  cookedSummary,
  localDay,
  newestNoted,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";
import type { NoteWish } from "recipe-website-common/util/noteChanges";
import { OfflineGate } from "@/pwa/OfflineGate";
import { useOffline } from "@/pwa/offlineState";
import { CookedForm, useFocusBack } from "./CookedForm";
import { CookedPhoto } from "./CookedPhoto";
import { NextTime } from "./NextTime";

/** The button, its form, and the word it leaves. */
function MadeItButton({
  recipe,
  size = "sm",
}: {
  recipe: string;
  size?: "sm" | "default";
}) {
  /* The day is read when the form opens: the reader's own calendar. */
  const [form, setForm] = useState<CookedFields>();
  const [said, setSaid] = useState<string>();
  const button = useFocusBack(form !== undefined);
  if (form) {
    return (
      <CookedForm
        start={form}
        save={(fields, photo) => logCooked(recipe, fields, photo)}
        onClose={(what) => {
          setForm(undefined);
          setSaid(what);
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
          start={{
            date: entry.date,
            note: entry.note ?? "",
            photo: entry.photo,
          }}
          save={(fields, photo) =>
            changeCooked(recipe, entry.id, fields, photo)
          }
          remove={() => forgetCooked(recipe, entry.id)}
          onClose={() => setEditing(false)}
        />
      ) : (
        <div className="flex flex-row items-start gap-3">
          {entry.photo && (
            <CookedPhoto
              photo={entry.photo}
              title={entry.name}
              day={day}
              className="size-14"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{day}</p>
            {entry.note && (
              <p className="whitespace-pre-line break-words text-sm text-muted-foreground">
                {entry.note}
              </p>
            )}
            {entry.applied && (
              <p className="text-sm text-muted-foreground">
                Done with on {cookedDayText(entry.applied)}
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
  entries,
  wishes,
}: {
  recipe: string;
  entries: CookedEntry[];
  /** What the newest note asks of the recipe (`noteChanges.ts`). */
  wishes?: NoteWish[];
}) {
  const summary = cookedSummary(entries);
  const noted = newestNoted(entries);
  return (
    <section
      aria-label="Made it"
      data-testid="cooked-log"
      className="my-4 flex flex-col gap-2 print:hidden"
    >
      {summary && <p className="text-sm text-muted-foreground">{summary}</p>}
      {noted && (
        <NextTime
          key={noted.id}
          recipe={recipe}
          entry={noted}
          wishes={wishes ?? []}
        />
      )}
      <OfflineGate reason="Offline: logging what you made needs the editor.">
        <MadeItButton recipe={recipe} />
      </OfflineGate>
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
          <Link
            href="/made"
            className="inline-flex min-h-6 items-center text-sm text-primary underline-offset-4 hover:underline"
          >
            Everything you&rsquo;ve made
          </Link>
        </details>
      )}
    </section>
  );
}

/** The same button at the end of the cook view. */
export function MadeItAfterCooking({ recipe }: { recipe: string }) {
  return (
    <section
      aria-label="Made it"
      data-testid="made-it-after"
      className="border-t border-border pt-4"
    >
      <OfflineGate reason="Offline: logging what you made needs the editor.">
        <MadeItButton recipe={recipe} size="default" />
      </OfflineGate>
    </section>
  );
}
