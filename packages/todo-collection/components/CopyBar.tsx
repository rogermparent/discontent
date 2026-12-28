"use client";

import { useState } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { durationWords } from "@discontent/timers/time";
import type { JoinChoices, JoinClash } from "@discontent/cms/git/joinCopies";
import type { TodoTimer } from "../controller/attached";
import type { CopyState } from "../controller/copy";
import { repeatWords, stampWords } from "../controller/dates";
import { tagWords, timerWords } from "./history";
import type { Sync } from "./useSync";

/** Whether this copy is in step with the others, and the switch to go offline. */
export function CopyBar({
  owner,
  copy,
  sync,
  pending,
  setOffline,
}: {
  owner: string;
  copy: CopyState;
  sync: Sync;
  pending: boolean;
  setOffline: (offline: boolean) => void;
}) {
  if (!copy.shared && !sync.away && sync.waiting === 0) return null;
  const unsent = sync.answer?.unsent ?? copy.unsent;
  const waiting = `${unsent} ${unsent === 1 ? "change" : "changes"} waiting`;
  const here = `${sync.waiting} ${sync.waiting === 1 ? "change waits" : "changes wait"} on this device`;
  const state = sync.away
    ? sync.waiting > 0
      ? `Out of reach, ${here}`
      : "Out of reach, so these are the lists as last seen"
    : sync.waiting > 0
      ? `Sending, ${here}`
      : copy.offline
        ? copy.unsent > 0
          ? `Offline, ${waiting}`
          : "Offline"
        : sync.answer?.state === "clash"
          ? "One to settle"
          : sync.answer?.state === "unreachable"
            ? `Can’t reach the other copy, ${waiting}`
            : sync.answer?.state === "refused"
              ? sync.answer.message
              : unsent > 0
                ? "Syncing"
                : "In sync";
  return (
    <div className="flex items-center gap-2 text-sm" data-testid="copy-bar">
      <p role="status" className="min-w-0 flex-1">
        <span className="font-bold">{owner}</span>
        <span aria-hidden> · </span>
        {state}
      </p>
      {copy.shared && !sync.away && (
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={pending}
          onClick={() => setOffline(!copy.offline)}
        >
          {copy.offline ? <RefreshCw aria-hidden /> : <CloudOff aria-hidden />}
          {copy.offline ? "Go online" : "Go offline"}
        </Button>
      )}
    </div>
  );
}

const FIELDS: Record<string, string> = {
  title: "words",
  name: "name",
  note: "note",
  minutes: "timer",
  timers: "timers",
  tags: "tags",
  priority: "priority",
  scheduled: "day",
  deadline: "deadline",
  repeat: "repeating",
  lastDone: "last time",
  done: "tick",
  list: "list",
  lists: "lists",
  todos: "changes",
  position: "place on the list",
};

function valueWords(field: string, value: unknown): string {
  if (field === "done") return value ? "Done" : "Not done";
  if (value === undefined || value === "") return "Nothing";
  if (field === "timers") return timerWords(value as TodoTimer[]);
  if (field === "tags") return tagWords(value as string[]);
  if (field === "repeat") return `Repeats ${repeatWords(String(value))}`;
  if (["scheduled", "deadline", "lastDone"].includes(field)) {
    return stampWords(String(value));
  }
  if (field === "minutes") return durationWords(Number(value) * 60);
  if (field === "position") return "Its place here";
  if (Array.isArray(value)) return `${value.length} lists`;
  return typeof value === "object"
    ? `${Object.keys(value ?? {}).length} changes`
    : String(value);
}

/** What both copies changed differently, with a side to pick for each. */
export function ClashCard({
  clashes,
  settle,
}: {
  clashes: JoinClash[];
  settle: (choices: JoinChoices) => Promise<void>;
}) {
  const [picked, setPicked] = useState<
    Record<string, Record<string, "ours" | "theirs">>
  >({});
  const [sending, setSending] = useState(false);
  const questions = clashes.flatMap((clash) => {
    const about = (clash.ours ?? clash.theirs) as
      { title?: string; name?: string } | undefined;
    const name = about?.title ?? about?.name ?? clash.path;
    return clash.fields.length > 0
      ? clash.fields.map(({ field, ours, theirs }) => ({
          path: clash.path,
          field,
          ask: `Both copies changed the ${FIELDS[field] ?? field} of “${name}”.`,
          ours: valueWords(field, ours),
          theirs:
            field === "position"
              ? "Its place there"
              : valueWords(field, theirs),
        }))
      : [
          {
            path: clash.path,
            field: "",
            ask: clash.deletedBy
              ? `“${name}” was deleted on one copy and changed on the other.`
              : `Both copies changed “${name}”.`,
            ours: clash.deletedBy === "ours" ? "Delete it" : "Keep it",
            theirs:
              clash.deletedBy === "theirs"
                ? "Delete it"
                : clash.deletedBy
                  ? "Keep it"
                  : "Take the other copy’s",
          },
        ];
  });

  const pick = async (path: string, field: string, side: "ours" | "theirs") => {
    const next = { ...picked, [path]: { ...picked[path], [field]: side } };
    setPicked(next);
    if (questions.some((one) => !next[one.path]?.[one.field])) return;
    setSending(true);
    try {
      await settle(
        Object.fromEntries(
          Object.entries(next).map(([at, sides]) => [at, sides[""] ?? sides]),
        ),
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="To settle"
      className="bg-accent space-y-3 rounded-lg p-3"
      data-testid="clashes"
    >
      {questions.map(({ path, field, ask, ours, theirs }) => (
        <div key={`${path} ${field}`} className="space-y-2">
          <p className="font-semibold">{ask}</p>
          <div className="grid grid-cols-2 gap-2">
            {(["ours", "theirs"] as const).map((side) => (
              <Button
                key={side}
                type="button"
                variant={picked[path]?.[field] === side ? "default" : "outline"}
                className="h-auto min-h-11 text-base whitespace-normal"
                disabled={sending}
                aria-pressed={picked[path]?.[field] === side}
                onClick={() => void pick(path, field, side)}
              >
                {side === "ours" ? ours : theirs}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
