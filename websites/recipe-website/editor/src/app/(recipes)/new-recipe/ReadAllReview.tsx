"use client";

/**
 * The review of "Read everything": each part that would change with its
 * before and after, a tick to leave it out, and one button for all of them.
 * On a phone it fills the screen, its buttons at the bottom.
 */
import { useId, useRef } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import {
  DialogContent,
  DialogDescription,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { cn } from "@discontent/component-library/lib/utils";
import type { DiffRow } from "recipe-website-common/util/editRequest";
import type {
  PartChange,
  PartFrom,
  ReadAllReview as Review,
  ReviewPart,
} from "recipe-editor/controller/curation/readAllReview";

const FROM_WORDS: Record<PartFrom, string> = {
  page: "From the page",
  "worked-out": "Worked out",
  guess: "AI guess",
};

/** How many changed lines show before "Show all". */
const ROWS_SHOWN = 8;

export interface ReadAllReviewProps {
  open: boolean;
  review: Review;
  /** Who read it, and where: one line under the title. */
  readBy: string;
  /** "save", "create the recipe". */
  saveWords: string;
  /** The form has other changes that a save takes along. */
  unsaved: boolean;
  busy: boolean;
  problem?: string;
  onOpenChange(open: boolean): void;
  onPick(id: string, taken: boolean): void;
  onAccept(how: "save" | "form"): void;
}

export function ReadAllReview({
  open,
  review,
  readBy,
  saveWords,
  unsaved,
  busy,
  problem,
  onOpenChange,
  onPick,
  onAccept,
}: ReadAllReviewProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const adds = review.parts.filter((part) => !part.replaces);
  const replaces = review.parts.filter((part) => part.replaces);
  const taken = review.parts.filter((part) => part.taken).length;
  const all = taken === review.parts.length;
  const howMany = all && taken > 1 ? `all ${taken}` : String(taken);
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="read-all-review"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          heading.current?.focus();
        }}
        className={cn(
          "flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-2xl flex-col gap-0 p-0",
          "max-sm:top-[var(--title-bar-height,0px)] max-sm:left-0 max-sm:h-[calc(100dvh-var(--title-bar-height,0px))] max-sm:max-h-none max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0",
        )}
      >
        <div className="flex items-start gap-3 border-b border-border px-4 py-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <DialogTitle
              ref={heading}
              tabIndex={-1}
              className="font-display text-xl leading-7 font-bold outline-none"
            >
              {review.parts.length}{" "}
              {review.parts.length === 1 ? "part" : "parts"} to look over
            </DialogTitle>
            <DialogDescription>
              {readBy} Nothing is saved yet.
            </DialogDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Not now
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 sm:px-6">
          <PartList parts={adds} busy={busy} onPick={onPick} />
          {replaces.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h3 className="pt-1 font-display text-base font-semibold">
                Changes to what you have
              </h3>
              <p className="text-sm text-muted-foreground">
                Left out unless you tick them.
              </p>
              <PartList parts={replaces} busy={busy} onPick={onPick} />
            </section>
          ) : null}
          {review.failed.length > 0 ? (
            <section className="text-sm" data-testid="read-all-failed">
              <h3 className="font-semibold">Not read this time</h3>
              <ul className="flex flex-col gap-1 text-muted-foreground">
                {review.failed.map(({ title, said }) => (
                  <li key={title}>
                    {title}: {said}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          {problem ? (
            <p
              role="alert"
              className="border-l-2 border-destructive pl-2 text-sm"
            >
              {problem}
            </p>
          ) : null}
          {unsaved ? (
            <p className="text-sm text-muted-foreground">
              Your other unsaved changes are saved with them.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="h-12 flex-1 basis-56 text-base"
              disabled={busy || taken === 0}
              onClick={() => onAccept("save")}
            >
              {busy ? "Saving…" : `Accept ${howMany} and ${saveWords}`}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-12 max-sm:flex-1"
              disabled={busy || taken === 0}
              onClick={() => onAccept("form")}
            >
              Edit them first
            </Button>
          </div>
        </div>
      </DialogContent>
    </DialogRoot>
  );
}

function PartList({
  parts,
  busy,
  onPick,
}: {
  parts: readonly ReviewPart[];
  busy: boolean;
  onPick(id: string, taken: boolean): void;
}) {
  return (
    <ul className="flex flex-col gap-3">
      {parts.map((part) => (
        <Part key={part.id} part={part} busy={busy} onPick={onPick} />
      ))}
    </ul>
  );
}

function Part({
  part,
  busy,
  onPick,
}: {
  part: ReviewPart;
  busy: boolean;
  onPick(id: string, taken: boolean): void;
}) {
  const id = useId();
  return (
    <li
      className={cn(
        "rounded-lg border bg-card",
        part.taken ? "border-primary" : "border-border",
      )}
      data-testid={`read-all-part-${part.id}`}
      data-from={part.from}
    >
      <div className="flex min-h-12 items-center gap-3 px-3">
        <Checkbox
          id={id}
          checked={part.taken}
          disabled={busy}
          aria-describedby={part.note ? `${id}-note` : undefined}
          onCheckedChange={(next) => onPick(part.id, next === true)}
          className="size-6"
        />
        <label
          htmlFor={id}
          className="flex min-h-12 min-w-0 flex-1 cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
        >
          <span className="font-semibold">{part.title}</span>
          <span
            className="make-tape px-2 py-1 font-mono text-[0.75rem] leading-none"
            data-kind={part.from === "guess" ? "missing" : undefined}
          >
            {FROM_WORDS[part.from]}
          </span>
        </label>
      </div>
      <div
        className={cn(
          "flex flex-col gap-2 border-t border-border px-3 py-2 text-sm",
          !part.taken && "opacity-70",
        )}
      >
        {part.note || part.model ? (
          <p id={`${id}-note`} className="text-muted-foreground">
            {part.note}
            {part.model ? ` Read by ${part.model}.` : ""}
          </p>
        ) : null}
        {part.picture ? (
          /* The page's own address: shown as the form shows it before a save. */
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={part.picture}
            alt="From the page"
            referrerPolicy="no-referrer"
            className="max-h-48 w-auto self-start rounded-md object-contain"
          />
        ) : null}
        {part.changes ? <Changes changes={part.changes} /> : null}
        {part.rows ? <Rows rows={part.rows} /> : null}
      </div>
    </li>
  );
}

/** The changes one by one, before and after. */
function Changes({ changes }: { changes: readonly PartChange[] }) {
  const item = (change: PartChange, index: number) => (
    <li key={index} className="break-words">
      <span className="text-muted-foreground">{change.label}</span>
      {change.before ? (
        <>
          <span className="sr-only">, before: </span>
          <span className="mx-1 text-muted-foreground line-through">
            {change.before}
          </span>
        </>
      ) : null}{" "}
      <span aria-hidden>→</span>
      <span className="sr-only">, after:</span>{" "}
      <b className="font-semibold">{change.after}</b>
      {change.why ? (
        <span className="text-muted-foreground"> ({change.why})</span>
      ) : null}
    </li>
  );
  return (
    <Folded
      items={changes.map(item)}
      noun="changes"
      className="flex flex-col gap-1"
    />
  );
}

/** A diff with the lines that stay the same counted, not listed. */
function Rows({ rows }: { rows: readonly DiffRow[] }) {
  const items: React.ReactNode[] = [];
  let same = 0;
  const flush = () => {
    if (same > 0) {
      items.push(
        <li
          key={`same-${items.length}`}
          className="px-1.5 text-muted-foreground"
        >
          {same} {same === 1 ? "line stays" : "lines stay"} as{" "}
          {same === 1 ? "it is" : "they are"}
        </li>,
      );
    }
    same = 0;
  };
  for (const row of rows) {
    if (row.kind === "same") {
      same += 1;
      continue;
    }
    flush();
    items.push(
      <li
        key={items.length}
        className={cn(
          "flex gap-2 rounded-sm px-1.5",
          row.kind === "removed"
            ? "bg-destructive/10 line-through"
            : "bg-primary/10",
        )}
      >
        <span aria-hidden className="w-3 shrink-0">
          {row.kind === "removed" ? "−" : "+"}
        </span>
        <span className="sr-only">
          {row.kind === "removed" ? "Before: " : "After: "}
        </span>
        <span className="min-w-0 break-words">{row.text || "(empty)"}</span>
      </li>,
    );
  }
  flush();
  return (
    <Folded items={items} noun="lines" className="flex flex-col gap-0.5" />
  );
}

/** The first few, and the rest behind a press. */
function Folded({
  items,
  noun,
  className,
}: {
  items: React.ReactNode[];
  noun: string;
  className?: string;
}) {
  /* Two more is no reason to fold. */
  if (items.length <= ROWS_SHOWN + 2) {
    return <ol className={className}>{items}</ol>;
  }
  return (
    <>
      <ol className={className}>{items.slice(0, ROWS_SHOWN)}</ol>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-2">
          Show {items.length - ROWS_SHOWN} more {noun}
        </summary>
        <ol className={className}>{items.slice(ROWS_SHOWN)}</ol>
      </details>
    </>
  );
}
