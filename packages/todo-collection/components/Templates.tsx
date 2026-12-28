"use client";

import { useState } from "react";
import { Pencil, Play, Plus, Trash2 } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import { useTimers } from "@discontent/timers/client/store";
import { shortLength } from "@discontent/timers/components/LengthFields";
import { TimerLink } from "@discontent/timers/components/TimerLink";
import { tidy, timersOf } from "../controller/attached";
import {
  TITLE_LIMIT,
  type Now,
  type Template,
  type TodoButtons,
  type TodoList,
  type WithId,
} from "../controller/types";
import { AttachedFields, draftOf, fromDraft } from "./AttachedFields";
import { SHEET } from "./LifeSheet";
import type { useButtons } from "./useButtons";
import { timerOfTemplate, todoOf } from "./useTemplates";

type Typed = Omit<Template, "date"> & { id?: string };

/** To start from, for whoever has none yet. */
const IDEAS = [
  { title: "Washer", minutes: 75 },
  { title: "Dryer", minutes: 55 },
];

/** A template to tap: it says how long it takes, or how long is left. */
export function TemplateButton({
  template,
  now,
  onStart,
}: {
  template: WithId<Template>;
  now: Now;
  onStart: (template: Template) => void;
}) {
  const { timers } = useTimers();
  const { title } = template;
  const timed = timersOf(template);
  const there = todoOf(now, template);
  const timer = timerOfTemplate(timers, now, template);
  if (timer && !timer.heard) return <TimerLink timer={timer} />;
  return (
    <Button
      type="button"
      variant="outline"
      className="h-auto min-h-12 min-w-0 flex-1 justify-start gap-3 px-3 text-left text-base whitespace-normal"
      disabled={timed.length === 0 && there?.done === false}
      onClick={() => onStart(template)}
    >
      {timed.length > 0 ? <Play aria-hidden /> : <Plus aria-hidden />}
      {/* Where both don't fit beside each other, the length goes under. */}
      <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3">
        <span className="max-w-full font-semibold break-words">
          <span className="sr-only">{timed.length > 0 ? "Start" : "Add"}</span>{" "}
          {title}
        </span>
        <span>
          {timed.length > 0
            ? timed.map(({ minutes }) => shortLength(minutes)).join(" + ")
            : there?.done === false && "On the list"}
        </span>
      </span>
    </Button>
  );
}

/** Every template there is, to start and to change. */
export function Templates({
  now,
  tags,
  act,
  buttons,
  onStart,
}: {
  now: Now;
  /** The ones in use, to pick from. */
  tags: readonly string[];
  act: ReturnType<typeof useButtons>;
  buttons: TodoButtons;
  onStart: (template: Template) => void;
}) {
  const [open, setOpen] = useState<Typed>();
  const templates = now.templates.filter(({ list }) =>
    now.lists.some(({ id }) => id === list),
  );
  if (now.lists.length === 0) return null;
  const list = templates.at(-1)?.list ?? now.lists[0].id;
  return (
    <section aria-labelledby="templates" className="space-y-3">
      <h2 id="templates" className="text-lg font-bold">
        Templates
      </h2>
      {templates.length === 0 && (
        <>
          <p className="text-muted-foreground">
            For what comes round again. One tap puts it on its list and starts
            its timer.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {IDEAS.map((idea) => (
              <Button
                key={idea.title}
                type="button"
                variant="outline"
                className="h-12 text-base"
                onClick={() => setOpen({ ...idea, list })}
              >
                <Plus aria-hidden />
                {idea.title}, {shortLength(idea.minutes)}
              </Button>
            ))}
          </div>
        </>
      )}
      <ul className="space-y-2">
        {templates.map((template) => (
          <li key={template.id} className="flex items-center gap-1">
            <TemplateButton template={template} now={now} onStart={onStart} />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="-mr-2 size-11"
              aria-label={`Change the template “${template.title}”`}
              onClick={() => setOpen(template)}
            >
              <Pencil aria-hidden className="size-5" />
            </Button>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full text-base"
        onClick={() => setOpen({ title: "", list })}
      >
        <Plus aria-hidden />
        New template
      </Button>
      {open && (
        <TemplateSheet
          template={open}
          lists={now.lists}
          tags={tags}
          act={act}
          buttons={buttons}
          close={() => setOpen(undefined)}
        />
      )}
    </section>
  );
}

function TemplateSheet({
  template: { id, ...template },
  lists,
  tags,
  act: { press, pending, problem },
  buttons,
  close,
}: {
  template: Typed;
  lists: readonly WithId<TodoList>[];
  tags: readonly string[];
  act: ReturnType<typeof useButtons>;
  buttons: TodoButtons;
  close: () => void;
}) {
  const [title, setTitle] = useState(template.title);
  const [draft, setDraft] = useState(() =>
    draftOf({
      minutes: template.minutes,
      timers: template.timers,
      tags: template.tags,
      priority: template.priority,
    }),
  );
  const [list, setList] = useState(template.list);
  return (
    <DialogRoot open onOpenChange={(open) => !open && close()}>
      <DialogContent className={SHEET}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-xl leading-snug">
            {id ? "This template" : "New template"}
          </DialogTitle>
          <DialogDescription>
            One tap puts it on its list and starts its timer.
          </DialogDescription>
        </DialogHeader>
        {problem && (
          <p role="alert" className="text-destructive font-semibold">
            {problem}
          </p>
        )}
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            press(
              () =>
                buttons.saveTemplate(
                  { ...tidy(fromDraft(draft)), title, list },
                  id,
                ),
              close,
            );
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="template-title">What to do</Label>
            <Input
              id="template-title"
              className="h-11 text-base"
              required
              maxLength={TITLE_LIMIT}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <AttachedFields
            id="template"
            draft={draft}
            onChange={setDraft}
            tags={tags}
            kinds={["timers", "tags", "priority"]}
          />
          <div className="space-y-1">
            <Label htmlFor="template-list">On which list</Label>
            <select
              id="template-list"
              className="border-muted-foreground bg-background focus-visible:ring-ring h-11 w-full rounded-md border px-3 text-base outline-none focus-visible:ring-[3px]"
              value={list}
              onChange={(event) => setList(event.target.value)}
            >
              {lists.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <Button className="h-11 w-full text-base" disabled={pending}>
            Save
          </Button>
        </form>
        {id && (
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={pending}
            onClick={() => press(() => buttons.deleteTemplate(id), close)}
          >
            <Trash2 aria-hidden />
            Delete the template
          </Button>
        )}
      </DialogContent>
    </DialogRoot>
  );
}
