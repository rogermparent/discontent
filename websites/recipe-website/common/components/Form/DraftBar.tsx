"use client";

import type { ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type {
  DraftKeeper,
  DraftListed,
  DraftView,
} from "../../state/draftKeeper";

const DAY_MS = 24 * 60 * 60_000;

/** "10:42", "Tue 10:42": a draft is a week old at most. */
export function draftTime(at: number, now = Date.now()): string {
  const day = new Date(at).toDateString() === new Date(now).toDateString();
  return new Date(at).toLocaleString(undefined, {
    ...(day
      ? {}
      : now - at < 6 * DAY_MS
        ? { weekday: "short" }
        : { day: "numeric", month: "short" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

const When = ({ at }: { at: number }) => (
  <time dateTime={new Date(at).toISOString()}>{draftTime(at)}</time>
);

function Line({
  children,
  actions,
}: {
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className="min-w-0 flex-1 basis-56 text-sm [overflow-wrap:anywhere]">
        {children}
      </p>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

function Action({
  onClick,
  children,
  label,
}: {
  onClick(): void;
  children: ReactNode;
  label?: string;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="max-sm:h-11"
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

const fileList = (names: readonly string[]) =>
  names.map((name) => `“${name}”`).join(" and ");

/**
 * What became of a form's draft (70d): that typing was brought back, and from
 * when, with Discard; the item's other drafts; and what isn't kept. Nothing
 * at all while there is nothing to say.
 */
export function DraftBar<Held>({
  keeper,
  view,
  noun,
  several = false,
}: {
  keeper: DraftKeeper<Held>;
  view: DraftView;
  /** "recipe", "plan", "page". */
  noun: string;
  /** A form for a new item: there can be more than one on the go. */
  several?: boolean;
}) {
  const { brought, waiting, discarded, others, unkept } = view;
  if (!brought && !waiting && !discarded && !others.length && !unkept) {
    return null;
  }
  const called = ({ title }: DraftListed) =>
    title.trim() || `a ${noun} with no name yet`;
  return (
    <div
      role="status"
      data-testid="draft-bar"
      className="flex flex-col gap-2 rounded-r-md border-l-2 border-primary bg-muted px-3 py-2.5 print:hidden"
    >
      {brought ? (
        <Line
          actions={
            <>
              <Action onClick={keeper.discard}>Discard</Action>
              {several ? (
                <Action onClick={keeper.startNew}>Start a new one</Action>
              ) : null}
            </>
          }
        >
          Restored unsaved changes from <When at={brought.at} />.
          {brought.files.length > 0
            ? ` Files aren't kept: pick ${fileList(brought.files)} again.`
            : ""}
        </Line>
      ) : null}
      {discarded ? (
        <Line actions={<Action onClick={keeper.undo}>Undo</Action>}>
          Unsaved changes discarded.
        </Line>
      ) : null}
      {waiting ? (
        <Line
          actions={
            <>
              <Action onClick={() => keeper.open(waiting.about)}>
                Use mine
              </Action>
              <Action onClick={() => keeper.remove(waiting.about)}>
                Discard
              </Action>
            </>
          }
        >
          You have unsaved changes from <When at={waiting.at} />, and this{" "}
          {noun} changed since. The form shows the newer version; yours would
          replace it when you save.
        </Line>
      ) : null}
      {others.map((other) => (
        <Line
          key={other.about}
          actions={
            <Action
              label={`Open ${called(other)}`}
              onClick={() => keeper.open(other.about)}
            >
              Open
            </Action>
          }
        >
          Also unsaved: {called(other)}, <When at={other.at} />.
        </Line>
      ))}
      {unkept ? (
        <Line>
          What you type here can&apos;t be kept on this device. Save it before
          you leave.
        </Line>
      ) : null}
    </div>
  );
}

/**
 * Around the fields whose typing a draft keeps: the app's shell asks nothing
 * when a tab is switched away from them (`shell/work.ts`), except for what
 * can't be kept, a picked file or anything on a device with no room.
 */
export function DraftKept({
  view,
  children,
}: {
  view: DraftView;
  children: ReactNode;
}) {
  return (
    <div className="contents" {...draftAttributes(view)}>
      {children}
    </div>
  );
}

export function draftAttributes(view: DraftView): Record<string, string> {
  return {
    ...(view.keeping ? { "data-draft-kept": "" } : {}),
    ...(view.unkept || view.files.length > 0 ? { "data-holds-work": "" } : {}),
  };
}
