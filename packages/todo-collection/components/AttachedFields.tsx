"use client";

import { useState, type ReactNode } from "react";
import {
  CalendarDays,
  Flag,
  Hash,
  Plus,
  SignalHigh,
  Timer as TimerIcon,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import { LengthFields } from "@discontent/timers/components/LengthFields";
import {
  keptTimers,
  PRIORITIES,
  tagOf,
  timersOf,
  type Attached,
  type Attaching,
  type TodoTimer,
} from "../controller/attached";
import {
  dayHere,
  dayOf,
  repeatOf,
  repeatParts,
  stampOf,
  timeOf,
  UNITS,
  type Unit,
} from "../controller/dates";
import { TIMER_NAME_LIMIT, TIMERS_LIMIT } from "../controller/types";

/** The fields as they are typed: a timer of no length yet is one here. */
export interface AttachedDraft extends Omit<Attaching, "minutes" | "timers"> {
  timers: TodoTimer[];
  /** A tag that is still being typed: it counts when it is saved. */
  tagText?: string;
}

const tagsIn = (typed: string) =>
  typed
    .split(/[\s,]+/)
    .map(tagOf)
    .filter(Boolean);
const withTags = (tags: readonly string[] = [], typed = "") => [
  ...new Set([...tags, ...tagsIn(typed)]),
];

export const draftOf = ({
  minutes,
  timers,
  ...rest
}: Attached): AttachedDraft => ({
  ...rest,
  timers: timersOf({ minutes, timers }),
});
export const fromDraft = ({
  timers,
  tags,
  tagText,
  ...rest
}: AttachedDraft): Attaching => ({
  ...rest,
  tags: withTags(tags, tagText),
  ...keptTimers(timers),
});

export type AttachedKind =
  "timers" | "deadline" | "scheduled" | "tags" | "priority";

const KINDS: Record<AttachedKind, { name: string; Icon: LucideIcon }> = {
  timers: { name: "Timer", Icon: TimerIcon },
  deadline: { name: "Deadline", Icon: Flag },
  scheduled: { name: "Scheduled", Icon: CalendarDays },
  tags: { name: "Tags", Icon: Hash },
  priority: { name: "Priority", Icon: SignalHigh },
};

const FIELD =
  "border-muted-foreground bg-background focus-visible:ring-ring h-11 rounded-md border px-3 text-base outline-none focus-visible:ring-[3px]";

const hasKind = (draft: AttachedDraft, kind: AttachedKind) => {
  const value = draft[kind];
  return Array.isArray(value) ? value.length > 0 : !!value;
};

/**
 * What a todo carries: only what it has is shown, and a button for each of the
 * rest puts it there.
 */
export function AttachedFields({
  id,
  draft,
  onChange,
  tags: known,
  kinds = ["timers", "deadline", "scheduled", "tags", "priority"],
}: {
  /** The start of each field's own id. */
  id: string;
  draft: AttachedDraft;
  onChange: (draft: AttachedDraft) => void;
  /** Tags that are in use already, to tap. */
  tags: readonly string[];
  kinds?: readonly AttachedKind[];
}) {
  /* One that was just added, or emptied while typing, stays in sight. */
  const [opened, setOpened] = useState<AttachedKind[]>([]);
  const shown = kinds.filter(
    (kind) => opened.includes(kind) || hasKind(draft, kind),
  );
  const change = (change: Partial<AttachedDraft>) =>
    onChange({ ...draft, ...change });
  const open = (kind: AttachedKind) => {
    setOpened([...opened, kind]);
    if (kind === "timers") change({ timers: [newTimer([])] });
    if (kind === "deadline" || kind === "scheduled") {
      change({ [kind]: dayHere() });
    }
    if (kind === "priority") change({ priority: "A" });
  };
  const takeOff = (kind: AttachedKind) => {
    setOpened(opened.filter((one) => one !== kind));
    if (kind === "tags") change({ tags: [], tagText: "" });
    else change({ [kind]: kind === "timers" ? [] : "" });
  };
  const dated = draft.deadline || draft.scheduled;
  return (
    <div className="space-y-3">
      {shown.map((kind) => {
        const { name } = KINDS[kind];
        const off = () => takeOff(kind);
        switch (kind) {
          case "timers":
            return (
              <TimersField
                key={kind}
                id={id}
                timers={draft.timers}
                onChange={(timers) =>
                  timers.length === 0 ? off() : change({ timers })
                }
              />
            );
          case "tags":
            return (
              <Field key={kind} name={name} onOff={off}>
                <TagsField
                  id={id}
                  tags={draft.tags ?? []}
                  text={draft.tagText ?? ""}
                  known={known}
                  onChange={(tags, tagText) => change({ tags, tagText })}
                />
              </Field>
            );
          case "priority":
            return (
              <Field key={kind} name={name} onOff={off}>
                <div className="grid grid-cols-3 gap-2">
                  {PRIORITIES.map((priority) => (
                    <Button
                      key={priority}
                      type="button"
                      variant={
                        draft.priority === priority ? "default" : "outline"
                      }
                      className="h-11 text-base"
                      aria-pressed={draft.priority === priority}
                      onClick={() => change({ priority })}
                    >
                      {priority}
                    </Button>
                  ))}
                </div>
              </Field>
            );
          default:
            return (
              <Field key={kind} name={name} onOff={off}>
                <div className="grid grid-cols-[3fr_2fr] gap-2">
                  <Input
                    type="date"
                    aria-label={`${name}, the day`}
                    className="h-11 text-base"
                    value={dayOf(draft[kind] ?? "")}
                    onChange={(event) =>
                      change({
                        [kind]: stampOf(
                          event.target.value,
                          timeOf(draft[kind] ?? ""),
                        ),
                      })
                    }
                  />
                  <Input
                    type="time"
                    aria-label={`${name}, the time`}
                    className="h-11 text-base"
                    disabled={!draft[kind]}
                    value={timeOf(draft[kind] ?? "")}
                    onChange={(event) =>
                      change({
                        [kind]: stampOf(
                          dayOf(draft[kind] ?? ""),
                          event.target.value,
                        ),
                      })
                    }
                  />
                </div>
              </Field>
            );
        }
      })}
      {dated && (
        <RepeatField
          id={id}
          repeat={draft.repeat}
          onChange={(repeat) => change({ repeat })}
        />
      )}
      {shown.length < kinds.length && (
        <div role="group" aria-label="Attach" className="flex flex-wrap gap-2">
          {kinds
            .filter((kind) => !shown.includes(kind))
            .map((kind) => {
              const { name, Icon } = KINDS[kind];
              return (
                <Button
                  key={kind}
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => open(kind)}
                >
                  <Icon aria-hidden />
                  {name}
                </Button>
              );
            })}
        </div>
      )}
    </div>
  );
}

function Field({
  name,
  onOff,
  children,
}: {
  name: string;
  onOff: () => void;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={name}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{name}</span>
        <TakeOff name={name} onOff={onOff} />
      </div>
      {children}
    </div>
  );
}

function TakeOff({ name, onOff }: { name: string; onOff: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-11 shrink-0"
      aria-label={`Take off: ${name}`}
      onClick={onOff}
    >
      <X aria-hidden />
    </Button>
  );
}

function newTimer(timers: readonly TodoTimer[]): TodoTimer {
  /* The first is the todo's own; the others are told apart by their ids. */
  const taken = timers.map(({ id }) => id);
  let id = taken.includes("") || taken.length > 0 ? "2" : "";
  while (taken.includes(id)) id = String(Number(id) + 1);
  return { id, name: "", minutes: 0 };
}

function TimersField({
  id,
  timers,
  onChange,
}: {
  id: string;
  timers: TodoTimer[];
  onChange: (timers: TodoTimer[]) => void;
}) {
  const set = (at: TodoTimer, change: Partial<TodoTimer>) =>
    onChange(timers.map((one) => (one === at ? { ...one, ...change } : one)));
  return (
    <div className="space-y-2">
      {timers.map((timer, index) => {
        const nth = timers.length > 1 ? `Timer ${index + 1}` : "Timer";
        return (
          <div
            key={timer.id}
            role="group"
            aria-label={nth}
            className="space-y-2 rounded-lg border p-3"
          >
            <div className="flex gap-1">
              <Input
                aria-label={`${nth}, what for`}
                placeholder="Timer, or what for: Washer"
                className="h-11 text-base"
                maxLength={TIMER_NAME_LIMIT}
                value={timer.name}
                onChange={(event) => set(timer, { name: event.target.value })}
              />
              <TakeOff
                name={timer.name || nth}
                onOff={() => onChange(timers.filter((one) => one !== timer))}
              />
            </div>
            <LengthFields
              id={index === 0 ? id : `${id}-${timer.id}`}
              legend="How long"
              minutes={timer.minutes}
              onChange={(minutes) => set(timer, { minutes })}
            />
          </div>
        );
      })}
      {timers.length < TIMERS_LIMIT && (
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={() => onChange([...timers, newTimer(timers)])}
        >
          <Plus aria-hidden />
          Another timer
        </Button>
      )}
    </div>
  );
}

function RepeatField({
  id,
  repeat,
  onChange,
}: {
  id: string;
  repeat?: string;
  onChange: (repeat: string) => void;
}) {
  const parts = repeatParts(repeat);
  const { every, unit, fromDone } = parts ?? {
    every: 1,
    unit: "w",
    fromDone: false,
  };
  const set = (change: Partial<typeof parts & object>) =>
    onChange(repeatOf({ every, unit, fromDone, ...change }));
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Repeats</legend>
      <div className="flex gap-2">
        {parts && (
          <Input
            type="number"
            inputMode="numeric"
            aria-label="Every how many"
            className="h-11 w-20 text-base"
            min={1}
            max={999}
            value={every}
            onChange={(event) =>
              set({
                every: Math.min(
                  999,
                  Math.max(1, Math.trunc(Number(event.target.value)) || 1),
                ),
              })
            }
          />
        )}
        <select
          id={`${id}-repeat`}
          aria-label="Repeats"
          className={cn(FIELD, "min-w-0 flex-1")}
          value={parts ? unit : ""}
          onChange={({ target: { value } }) =>
            value ? set({ unit: value as Unit }) : onChange("")
          }
        >
          <option value="">Doesn’t repeat</option>
          {Object.entries(UNITS).map(([value, name]) => (
            <option key={value} value={value}>
              {every === 1 ? `Every ${name}` : `${name}s`}
            </option>
          ))}
        </select>
      </div>
      {parts && (
        <select
          aria-label="Counted from"
          className={cn(FIELD, "w-full")}
          value={fromDone ? "done" : "date"}
          onChange={({ target: { value } }) =>
            set({ fromDone: value === "done" })
          }
        >
          <option value="date">Counted from its date</option>
          <option value="done">Counted from the day it’s done</option>
        </select>
      )}
    </fieldset>
  );
}

function TagsField({
  id,
  tags,
  text,
  known,
  onChange,
}: {
  id: string;
  tags: string[];
  /** The one being typed. */
  text: string;
  known: readonly string[];
  onChange: (tags: string[], text: string) => void;
}) {
  const others = known.filter((tag) => !tags.includes(tag)).slice(0, 12);
  return (
    <div className="space-y-2">
      <Input
        id={`${id}-tags`}
        aria-label="Add a tag"
        className="h-11 text-base"
        placeholder="home, errand"
        autoCapitalize="none"
        enterKeyHint="done"
        value={text}
        onChange={({ target: { value } }) => {
          /* A space or a comma ends one. */
          const [, ended = "", rest] = /^(.*[\s,])?(.*)$/.exec(value)!;
          onChange(withTags(tags, ended), rest);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !text.trim()) return;
          event.preventDefault();
          onChange(withTags(tags, text), "");
        }}
      />
      {(tags.length > 0 || others.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {[...tags, ...others].map((tag) => {
            const on = tags.includes(tag);
            return (
              <Button
                key={tag}
                type="button"
                variant={on ? "default" : "outline"}
                aria-pressed={on}
                className="h-11"
                onClick={() =>
                  onChange(
                    on ? tags.filter((one) => one !== tag) : [...tags, tag],
                    text,
                  )
                }
              >
                #{tag}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
