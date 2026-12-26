"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { CookingPot } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  changeCooked,
  forgetCooked,
  logCooked,
  type CookedFields,
} from "recipe-editor/controller/actions/cooked";
import { logCookedOnce } from "recipe-editor/controller/actions/cookedOnce";
import {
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
import { CookedForm, useFocusBack } from "./CookedForm";
import { CookedPhoto } from "./CookedPhoto";

const PHOTO_WAITS =
  "Couldn't reach the editor, and a photo can't wait on this device. Take it off to keep the rest, and add it later.";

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
        save={async (fields, photo) => {
          kept.current = undefined;
          if (!adds) return logCooked(recipe, fields, photo);
          /* A device keeps the words, not the picture. */
          if (photo) {
            return logCooked(recipe, fields, photo).catch(() => ({
              error: PHOTO_WAITS,
            }));
          }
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
