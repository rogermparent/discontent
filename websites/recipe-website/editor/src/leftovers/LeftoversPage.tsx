"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, PencilIcon, PlusIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { useAwayAdds } from "recipe-website-common/context/AwayAddsContext";
import { localDay } from "recipe-website-common/util/cookedEntry";
import {
  KEEP_SOURCES,
  type KeepPlace,
} from "recipe-website-common/util/keepTimes";
import {
  leftoverDayText,
  portionsText,
  untilText,
  type LeftoverAct,
  type LeftoverView,
} from "recipe-website-common/util/leftovers";
import { useOutbox } from "@/outbox/OutboxProvider";
import { OfflineGate } from "@/pwa/OfflineGate";
import { useOffline } from "@/pwa/offlineState";
import {
  LeftoverForm,
  UNREACHABLE,
  newLeftover,
  useFocusBack,
} from "./LeftoverForm";
import { useLeftoverWrite, type LeftoverWritten } from "./useLeftoverWrite";

export interface LeftoverRow extends LeftoverView {
  /** The recipe's photo or initial, drawn on the server. */
  picture: ReactNode;
}

/** What was just done, and the way back. */
interface Done {
  words: string;
  undo?: () => Promise<LeftoverWritten>;
}

/** What was done, and that it waits on this device where it does. */
const withKept = (done: Done, { kept }: { kept?: string }): Done =>
  kept ? { ...done, words: `${done.words} ${kept}` } : done;

const LINK =
  "underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** An entry's own fields, to put it back as it was. */
function fieldsOf({
  id,
  recipe,
  name,
  made,
  place,
  since,
  thawed,
  portions,
  eatBy,
}: LeftoverView) {
  return {
    id,
    ...(recipe ? { recipe } : {}),
    name,
    made,
    place,
    ...(since ? { since } : {}),
    ...(thawed ? { thawed } : {}),
    portions,
    ...(eatBy ? { eatBy } : {}),
  };
}

function Row({
  entry,
  today,
  waits,
  onDone,
}: {
  entry: LeftoverRow;
  today: string;
  /** A change to it is on this device, and not in what is shown. */
  waits: boolean;
  onDone: (done: Done) => void;
}) {
  const offline = useOffline();
  /* No editor, and nothing that keeps a change until there is. */
  const shut = (useAwayAdds() === undefined && offline) || waits;
  const write = useLeftoverWrite();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const edit = useFocusBack(editing);
  const { id, name, place, portions } = entry;

  const run = async (act: LeftoverAct, done: Done) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const answer = await write(name, act);
      if ("ok" in answer) onDone(withKept(done, answer));
      else setError(answer.error);
    } catch {
      setError(UNREACHABLE);
    }
    setBusy(false);
  };
  const putBack = () => write(name, { act: "put", entry: fieldsOf(entry) });

  if (editing) {
    return (
      <li className="py-3" data-testid="leftover">
        <p className="mb-2 font-semibold break-words">{name}</p>
        <LeftoverForm
          start={{
            name,
            portions,
            place,
            made: entry.made,
            eatBy: entry.eatBy ?? "",
          }}
          save={({ portions: next, made, eatBy }) =>
            write(name, {
              act: "change",
              id,
              portions: next,
              made,
              eatBy: eatBy || null,
            })
          }
          remove={async () => {
            const answer = await write(name, { act: "remove", id });
            if ("ok" in answer) {
              onDone(
                withKept({ words: `Removed ${name}.`, undo: putBack }, answer),
              );
            }
            return answer;
          }}
          onClose={() => setEditing(false)}
        />
      </li>
    );
  }
  return (
    <li className="flex flex-row items-start gap-3 py-3" data-testid="leftover">
      <div className="size-14 shrink-0 overflow-hidden rounded-md bg-muted">
        {entry.picture}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {entry.open ? (
          <Link
            href={`/recipe/${entry.recipe}`}
            className={cn("self-start font-semibold break-words", LINK)}
          >
            {name}
          </Link>
        ) : (
          <p className="font-semibold break-words">{name}</p>
        )}
        <p
          data-testid="leftover-until"
          data-status={entry.status}
          className={cn(
            entry.status === "undated" && "text-muted-foreground",
            (entry.status === "soon" || entry.status === "late") &&
              "font-semibold",
          )}
        >
          {/* A freezer's day is about taste, so only the fridge's is marked. */}
          {entry.status === "late" && place === "fridge" && (
            <CircleAlert
              aria-hidden
              className="mr-1.5 inline size-4 align-[-0.15em] text-destructive"
            />
          )}
          {untilText(entry, today)}
        </p>
        <p className="text-sm text-muted-foreground">
          {portionsText(portions)} · made {leftoverDayText(entry.made, today)}
          {entry.since &&
            ` · ${place === "freezer" ? "frozen" : "thawing since"} ${leftoverDayText(entry.since, today)}`}
        </p>
        <p className="text-sm text-muted-foreground">{entry.why}</p>
        {waits && (
          <p className="text-sm" data-testid="leftover-waits">
            A change to this is on this device, and goes when you’re home.
          </p>
        )}
        {!shut && (
          <div className="mt-1 flex flex-row flex-wrap gap-2">
            {portions > 1 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                aria-label={`Ate one: ${name}`}
                onClick={() =>
                  void run(
                    { act: "ate", id, all: false },
                    {
                      words: `${name}: ${portionsText(portions - 1)} left.`,
                      undo: putBack,
                    },
                  )
                }
              >
                Ate one
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={`${portions > 1 ? "Ate it all" : "Ate it"}: ${name}`}
              onClick={() =>
                void run(
                  { act: "ate", id, all: true },
                  {
                    words: `${name} is eaten.`,
                    undo: putBack,
                  },
                )
              }
            >
              {portions > 1 ? "Ate it all" : "Ate it"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              aria-label={
                place === "fridge" ? `Freeze it: ${name}` : `Thaw it: ${name}`
              }
              onClick={() =>
                void run(
                  {
                    act: "move",
                    id,
                    place: place === "fridge" ? "freezer" : "fridge",
                    day: localDay(),
                  },
                  {
                    words:
                      place === "fridge"
                        ? `${name} is in the freezer.`
                        : `${name} is in the fridge to thaw.`,
                    undo: putBack,
                  },
                )
              }
            >
              {place === "fridge" ? "Freeze it" : "Thaw it"}
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      {!shut && (
        <Button
          ref={edit}
          type="button"
          size="icon"
          variant="ghost"
          aria-label={`Edit ${name}`}
          onClick={() => setEditing(true)}
        >
          <PencilIcon aria-hidden />
        </Button>
      )}
    </li>
  );
}

/** The word a tap leaves, with its Undo, which takes the focus the row had. */
function DoneLine({
  done,
  onDone,
}: {
  done?: Done;
  onDone: (d: Done) => void;
}) {
  const undo = useRef<HTMLButtonElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (done) (undo.current ?? line.current)?.focus();
  }, [done]);
  return (
    <div className="flex min-h-8 flex-row flex-wrap items-center gap-3">
      <p
        ref={line}
        role="status"
        tabIndex={-1}
        className="text-sm outline-none"
        data-testid="leftovers-done"
      >
        {done?.words}
      </p>
      {done?.undo && (
        <Button
          ref={undo}
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const answer = await done.undo!().catch(() => ({
              error: UNREACHABLE,
            }));
            setBusy(false);
            onDone(
              "ok" in answer
                ? withKept({ words: "Put back." }, answer)
                : { words: answer.error, undo: done.undo },
            );
          }}
        >
          Undo
        </Button>
      )}
    </div>
  );
}

const PLACES: [place: KeepPlace, title: string][] = [
  ["fridge", "In the fridge"],
  ["freezer", "In the freezer"],
];

/**
 * `/leftovers`: what is left, what to eat first on top, each with its last
 * day and who says so. The cook's alone; the public site has no such page.
 */
export function LeftoversPage({
  entries,
  today,
  drawn = false,
}: {
  /** What to eat first, first. */
  entries: LeftoverRow[];
  today: string;
  /** Drawn without the editor: what waits on this device is in `entries`. */
  drawn?: boolean;
}) {
  const write = useLeftoverWrite();
  const keeps = useAwayAdds() !== undefined;
  const waiting = useOutbox()?.waiting;
  const waits = new Set(
    drawn
      ? []
      : waiting?.flatMap(({ change, why }) =>
          change.kind !== "leftover" || why
            ? []
            : change.act.act === "put"
              ? (change.act.entry.id ?? [])
              : change.act.id,
        ),
  );
  const kept = useRef<string>(undefined);
  const [adding, setAdding] = useState<ReturnType<typeof newLeftover>>();
  const [done, setDone] = useState<Done>();
  const add = useFocusBack(adding !== undefined);
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-6 sm:px-0">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-bold tracking-tight">
          Leftovers
        </h1>
        <p className="text-muted-foreground">
          {entries.length > 0
            ? "What to eat first is on top."
            : "Nothing put away. Add what is left of a dish and it is here, with the day to eat it by."}
        </p>
      </div>
      <OfflineGate keeps={keeps} reason="Offline: leftovers need the editor.">
        {adding ? (
          <LeftoverForm
            start={adding}
            naming
            placing
            save={async ({ name, recipe, portions, place, made, eatBy }) => {
              const answer = await write(name, {
                act: "put",
                entry: {
                  name,
                  ...(recipe ? { recipe } : {}),
                  portions,
                  place,
                  made,
                  ...(eatBy ? { eatBy } : {}),
                },
              });
              kept.current = answer.kept;
              return answer;
            }}
            onClose={(said) => {
              setAdding(undefined);
              setDone(
                said
                  ? withKept({ words: "Put away." }, { kept: kept.current })
                  : undefined,
              );
            }}
          />
        ) : (
          <Button
            ref={add}
            type="button"
            size="sm"
            data-testid="add-leftovers"
            onClick={() => {
              setDone(undefined);
              setAdding(newLeftover());
            }}
          >
            <PlusIcon aria-hidden />
            Add leftovers
          </Button>
        )}
      </OfflineGate>
      <DoneLine done={done} onDone={setDone} />
      {PLACES.map(([place, title]) => {
        const here = entries.filter((entry) => entry.place === place);
        if (here.length === 0) return null;
        return (
          <section key={place} aria-labelledby={`leftovers-${place}`}>
            <h2
              id={`leftovers-${place}`}
              className="border-b border-border pb-1 text-lg font-semibold"
            >
              {title}
            </h2>
            <ul className="divide-y divide-border">
              {here.map((entry) => (
                <Row
                  key={entry.id}
                  entry={entry}
                  today={today}
                  waits={waits.has(entry.id)}
                  onDone={setDone}
                />
              ))}
            </ul>
          </section>
        );
      })}
      <Sources />
    </div>
  );
}

/** Where the days come from, with the pages to check them on. */
function Sources() {
  return (
    <details className="text-sm text-muted-foreground">
      <summary className="min-h-6 cursor-pointer font-medium">
        Where the days come from
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        <p>
          A day in the fridge is the shorter of what the recipe says and what
          the USDA or FoodSafety.gov says for that kind of dish. Freezer times
          are about taste. The day is a guide: it can&apos;t know how the food
          was cooled or kept.
        </p>
        <p>
          The USDA says to put leftovers in the fridge within 2 hours, and to
          reheat them to 165°F.
        </p>
        <ul className="list-disc pl-5">
          {Object.values(KEEP_SOURCES).map(({ title, url }) => (
            <li key={url}>
              <a href={url} className="underline underline-offset-4">
                {title}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
