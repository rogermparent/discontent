"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { cn } from "@discontent/component-library/lib/utils";
import { Segmented } from "recipe-website-common/components/TagPage/parts";
import type { WaitingLine } from "recipe-editor/controller/agent/waiting";
import {
  walkOrder,
  type WalkOrder,
} from "recipe-editor/controller/agent/waitingWalk";
import {
  applyDecision,
  DecisionCard,
  skipDecisions,
  tickable,
} from "./DecisionCard";
import { heldKey, readLater, rememberLater, waitingKeys } from "./laterStore";
import type { WaitingDecision } from "./useWaiting";

function isField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    !!target.closest("input, textarea, select, [contenteditable='true']")
  );
}

/**
 * 65e, variant C "One at a time" (Roger's x01 and x04): one held decision
 * fills the screen — over B's grouped list, as a modal, so on a phone the
 * list stays a good view behind it — and walks every call still held
 * across the recent runs, oldest first or run by run (the backlog walk,
 * x04). Import (queued, 62k), Skip, or Later (left held, met again when
 * the walk comes round, and remembered in this browser for the next walk,
 * 71h); then the next. A plan takes its name first
 * (57c); a replace is compared in its run.
 *
 * Keys while focus is in the dialog and not in a field: I imports (or
 * saves), S skips, L is Later. After each, focus goes to the next card's
 * name, and where it stands is said in a live region. Nothing is written
 * but what a button or key sends, to that run's own review.
 */
export function OneAtATime({
  lines,
  open,
  onOpenChange,
  startAt,
  decide,
  onClosed,
}: {
  lines: readonly WaitingLine[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The change to open on (its `heldKey`); the first in order when unset. */
  startAt?: string;
  /** Sends one decision to a run's review: the refusal's words, or none. */
  decide: (
    run: string,
    decisions: WaitingDecision[],
  ) => Promise<string | undefined>;
  /** Focus back where the walk was opened from (it has no trigger). */
  onClosed?: () => void;
}) {
  const headingId = useId();
  const errorId = useId();
  const [order, setOrder] = useState<WalkOrder>("oldest");
  /* By `heldKey`, as two runs can number a call alike. This walk's own
   * answers: decided (gone from the list on its next read) and Later
   * (still held, met again when the walk comes round) — with what earlier
   * walks put off (71h). */
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [counts, setCounts] = useState({ taken: 0, skipped: 0 });
  const [current, setCurrent] = useState<string | undefined>(startAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [moved, setMoved] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  /* A new opening starts afresh, at the row it was opened from. */
  const [seenOpen, setSeenOpen] = useState(open);
  if (open !== seenOpen) {
    setSeenOpen(open);
    if (open) {
      setDecided(new Set());
      /* The row it was opened from shows, put off before or not. */
      setLater(new Set([...readLater()].filter((key) => key !== startAt)));
      setCounts({ taken: 0, skipped: 0 });
      setCurrent(startAt);
      setError(undefined);
    }
  }

  const all = useMemo(() => walkOrder(lines, order), [lines, order]);
  const steps = all.filter(
    (step) =>
      !decided.has(heldKey(step.item)) && step.item.call.state === "pending",
  );
  const ahead = steps.filter((step) => !later.has(heldKey(step.item)));
  /* Of the marks, only what is still held counts as put off. */
  const putOffCount = steps.length - ahead.length;
  const index = ahead.findIndex((step) => heldKey(step.item) === current);
  const step = index >= 0 ? ahead[index] : ahead[0];
  const at = step ? ahead.indexOf(step) : -1;

  useEffect(() => {
    if (moved > 0) headingRef.current?.focus();
  }, [moved]);

  /** The step after this one, as the walk stands now (none: round to
   * the first still ahead). */
  const nextAfter = (key: string) => {
    const from = ahead.findIndex((each) => heldKey(each.item) === key);
    const next = ahead[from + 1];
    return next ? heldKey(next.item) : undefined;
  };

  const send = async (decisions: WaitingDecision[]) => {
    if (!step || busy) return;
    const key = heldKey(step.item);
    setBusy(true);
    setError(undefined);
    const refused = await decide(step.line.run, decisions);
    setBusy(false);
    if (refused) {
      setError(refused);
      return;
    }
    const next = nextAfter(key);
    setDecided((before) => new Set(before).add(key));
    setCounts((before) =>
      decisions[0]?.apply
        ? { ...before, taken: before.taken + 1 }
        : { ...before, skipped: before.skipped + 1 },
    );
    setCurrent(next);
    setMoved((count) => count + 1);
  };

  const putOff = () => {
    if (!step) return;
    const key = heldKey(step.item);
    const next = nextAfter(key);
    setLater((before) => new Set(before).add(key));
    rememberLater(key, waitingKeys(lines));
    setError(undefined);
    setCurrent(next);
    setMoved((count) => count + 1);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!step || busy || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isField(event.target)) return;
    const key = event.key.toLowerCase();
    const { item, line } = step;
    if (key === "i" && tickable(line, item)) {
      event.preventDefault();
      void send([applyDecision(item)]);
    } else if (key === "s" && !line.live) {
      event.preventDefault();
      void send(skipDecisions(item));
    } else if (key === "l") {
      event.preventDefault();
      putOff();
    }
  };

  const position = step ? `Decision ${at + 1} of ${ahead.length}` : undefined;

  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="curator-walk"
        onKeyDown={onKeyDown}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          headingRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (!onClosed) return;
          event.preventDefault();
          onClosed();
        }}
        className={cn(
          "flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl flex-col gap-4 overflow-y-auto p-4 sm:p-6",
          /* A phone: the whole screen, the list behind it. */
          "max-sm:top-[var(--title-bar-height,0px)] max-sm:left-0 max-sm:h-[calc(100dvh-var(--title-bar-height,0px))] max-sm:max-h-none max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pr-0">
          <DialogTitle className="font-display text-xl font-bold">
            One at a time
          </DialogTitle>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Back to the list
          </Button>
        </div>
        <DialogDescription>
          Every change still held across your recent runs. I imports or saves, S
          skips, L leaves it for later: the next walk keeps those for last.
        </DialogDescription>
        <Segmented
          label="Walk order"
          testId="curator-walk-order"
          value={order}
          onChange={(value) => {
            setOrder(value);
            setCurrent(undefined);
          }}
          className="self-start"
          options={[
            { id: "oldest", label: "Oldest first" },
            { id: "run", label: "By run" },
          ]}
        />
        <p
          aria-live="polite"
          className="font-mono text-xs text-muted-foreground"
          data-testid="curator-walk-status"
        >
          {step
            ? `${position}${putOffCount > 0 ? ` · ${putOffCount} for later` : ""}`
            : ""}
        </p>
        {step ? (
          <DecisionCard
            key={heldKey(step.item)}
            line={step.line}
            item={step.item}
            size="walk"
            headingId={headingId}
            headingRef={headingRef}
            busy={busy}
            {...(error ? { error, errorId } : {})}
            onDecide={(decisions) => void send(decisions)}
            later={
              <Button
                type="button"
                variant="ghost"
                size="lg"
                disabled={busy}
                aria-label={`Later: ${step.item.name}`}
                onClick={putOff}
              >
                Later
              </Button>
            }
          />
        ) : (
          <div className="flex flex-col gap-3" data-testid="curator-walk-done">
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="m-0 font-display text-2xl font-bold"
            >
              {putOffCount > 0 ? "Only the later ones left" : "All caught up"}
            </h2>
            <p className="text-sm">
              {counts.taken} taken, {counts.skipped} skipped
              {putOffCount > 0 ? `, ${putOffCount} left for later` : ""}.
              Imports go on in the queue if you leave.
            </p>
            <div className="flex flex-wrap gap-2">
              {putOffCount > 0 && (
                <Button
                  type="button"
                  onClick={() => {
                    setLater(new Set());
                    setCurrent(undefined);
                    setMoved((count) => count + 1);
                  }}
                >
                  Go through the later ones
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Back to the list
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </DialogRoot>
  );
}
