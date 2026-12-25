"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import {
  MAIN_SHOPPING_LIST,
  shoppingListHref,
} from "recipe-website-common/util/shoppingLists";
import {
  listDiff,
  listDiffWords,
  type ListRowChange,
} from "recipe-editor/controller/agent/intents/listDiff";
import type { ListReplaced } from "recipe-editor/controller/agent/intents/listReplace";
import type { ChangesOutcome } from "recipe-editor/controller/agent/intents/lists";
import type {
  CuratorReview,
  CuratorReviewCall,
} from "recipe-editor/controller/agent/review";
import type { CardReview, Held } from "./ResultCards";
import { postReview } from "./ReviewPanel";
import { CardHeading } from "./RunParts";

/**
 * "Replace my shopping list with …" as one card: the list as it is (Before)
 * and as it would be (After), each row marked in words, and two choices for
 * one change: **Replace <list>**, or **Save as a new list**. Choosing one
 * skips the other, in one review; Skip skips both; the server refuses both.
 * A list changed since the run is left alone and the card says so. After a
 * decision the state line takes focus once it has rendered (55a: a counter
 * and an effect).
 */

export function listReplacedOf(
  outcome: ChangesOutcome,
): ListReplaced | undefined {
  return (outcome as { replacesList?: ListReplaced }).replacesList;
}

/** The held calls the card decides, so the review panel leaves them out. */
export function replaceListCallIds(
  outcome: ChangesOutcome,
  review: CuratorReview | undefined,
): string[] {
  const replaced = listReplacedOf(outcome);
  if (!replaced || !review) return [];
  const own = [replaced.call, replaced.createCall];
  return review.calls
    .filter((call) => own.includes(call.id))
    .map((call) => call.id);
}

const MARKS: Readonly<
  Record<ListRowChange, { words: string; className: string }>
> = {
  kept: { words: "Same", className: "border-border text-muted-foreground" },
  amount: { words: "Amount", className: "border-warning" },
  dropped: { words: "Gone", className: "border-destructive" },
  added: { words: "New", className: "border-success" },
};

function Rows({
  label,
  rows,
  testId,
}: {
  label: string;
  rows: ReturnType<typeof listDiff>["before"];
  testId: string;
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing.</p>;
  }
  return (
    <ul
      aria-label={label}
      data-testid={testId}
      className="flex flex-col divide-y divide-border"
    >
      {rows.map((row, index) => (
        <li
          key={`${index}:${row.key}`}
          data-change={row.change}
          className="flex items-baseline justify-between gap-3 py-1.5 first:pt-0 last:pb-0"
        >
          <span
            className={cn(
              "min-w-0 text-sm [overflow-wrap:anywhere]",
              row.change === "dropped" &&
                "text-muted-foreground line-through decoration-muted-foreground/60",
            )}
          >
            {row.text}
            {row.checked && (
              <span className="text-xs text-muted-foreground"> (ticked)</span>
            )}
          </span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center rounded-full border px-2 text-xs leading-5 font-semibold",
              MARKS[row.change].className,
            )}
          >
            {MARKS[row.change].words}
          </span>
        </li>
      ))}
    </ul>
  );
}

type Standing =
  "pending" | "replaced" | "saved" | "skipped" | "failed" | "expired" | "none";

function standing(
  set: CuratorReviewCall | undefined,
  create: CuratorReviewCall | undefined,
): Standing {
  const states = [set?.state, create?.state];
  if (!set && !create) return "none";
  if (set?.state === "applied") return "replaced";
  if (create?.state === "applied") return "saved";
  for (const state of ["failed", "pending", "expired"] as const) {
    if (states.includes(state)) return state;
  }
  return "skipped";
}

const CHIPS: Readonly<Record<Standing, { words: string; className: string }>> =
  {
    pending: { words: "Held", className: "border-success" },
    none: {
      words: "Not held",
      className: "border-border text-muted-foreground",
    },
    replaced: {
      words: "Replaced",
      className: "border-transparent bg-secondary text-secondary-foreground",
    },
    saved: {
      words: "Saved as a new list",
      className: "border-transparent bg-secondary text-secondary-foreground",
    },
    skipped: {
      words: "Skipped",
      className: "border-border text-muted-foreground",
    },
    failed: { words: "Failed", className: "border-destructive" },
    expired: {
      words: "Expired",
      className: "border-border text-muted-foreground",
    },
  };

export function ReplaceListCard({
  id,
  replaced,
  review,
  cardReview,
  held,
  model,
  live,
}: {
  id: string;
  replaced: ListReplaced;
  review?: CuratorReview;
  cardReview: CardReview;
  held: Held;
  model: string;
  live: boolean;
}) {
  const stateId = useId();
  const set = review?.calls.find((call) => call.id === replaced.call);
  const create = review?.calls.find((call) => call.id === replaced.createCall);
  const now = standing(set, create);
  const decided = now !== "pending" && now !== "none";
  const [busy, setBusy] = useState<"replace" | "new" | "skip">();
  const [error, setError] = useState<string>();
  const [answered, setAnswered] = useState(0);
  const focusedFor = useRef(0);
  const lineRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (answered === 0 || answered === focusedFor.current || !decided) return;
    focusedFor.current = answered;
    lineRef.current?.focus();
  }, [answered, decided]);

  const diff = listDiff(replaced.before, replaced.after);
  const pending = [set, create].filter(
    (call): call is CuratorReviewCall => call?.state === "pending",
  );
  const disabled = live || cardReview.blocked === true || busy !== undefined;
  const href =
    replaced.id === MAIN_SHOPPING_LIST
      ? "/shopping"
      : shoppingListHref(replaced.id);

  const decide = async (choice: "replace" | "new" | "skip") => {
    setBusy(choice);
    setError(undefined);
    cardReview.onBusy?.(true);
    const answer = await postReview(
      id,
      pending.map((call) => ({
        call: call.id,
        apply:
          (choice === "replace" && call.id === replaced.call) ||
          (choice === "new" && call.id === replaced.createCall),
      })),
    );
    setBusy(undefined);
    cardReview.onBusy?.(false);
    if ("error" in answer) {
      setError(answer.error);
      cardReview.onFailed?.();
      return;
    }
    cardReview.onReviewed(answer.review);
    setAnswered((count) => count + 1);
  };

  const heading =
    "font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground";
  const openList = (words: string) => (
    <Link href={href} className="underline underline-offset-2">
      {words}
    </Link>
  );
  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      data-testid="curator-replace-list"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CardHeading className={heading}>
          {held === "written"
            ? `Replace “${replaced.name}”? Nothing was held`
            : `Replace “${replaced.name}”, held for your OK`}
        </CardHeading>
        <span
          data-testid="curator-suggested"
          className="rounded-full bg-accent px-2 text-xs leading-6 text-accent-foreground"
        >
          suggested by {model}
        </span>
      </div>
      <article
        data-testid="curator-replace-list-card"
        data-state={now}
        aria-labelledby={`${stateId}-name`}
        className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p
            id={`${stateId}-name`}
            className="font-display text-lg font-bold [overflow-wrap:anywhere]"
          >
            {replaced.name}
          </p>
          <span
            data-testid="curator-chip"
            className={cn(
              "inline-flex shrink-0 items-center rounded-full border px-2 text-xs leading-5 font-semibold",
              CHIPS[now].className,
            )}
          >
            {CHIPS[now].words}
          </span>
        </div>
        <p className="text-sm">{listDiffWords(diff)}.</p>
        <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <dt className={heading}>Before · now ({diff.before.length})</dt>
            <dd className="min-w-0">
              <Rows
                label={`Before: ${replaced.name} now`}
                rows={diff.before}
                testId="curator-replace-list-before"
              />
            </dd>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <dt className={heading}>
              After · {replaced.from.join(", ")} ({diff.after.length})
            </dt>
            <dd className="min-w-0">
              <Rows
                label="After: the new list"
                rows={diff.after}
                testId="curator-replace-list-after"
              />
            </dd>
          </div>
        </dl>
        <p
          ref={lineRef}
          id={stateId}
          tabIndex={-1}
          data-testid="curator-replace-list-state"
          data-state={now}
          className="text-sm empty:hidden"
        >
          {now === "replaced" ? (
            <>
              <span className="font-semibold">Replaced.</span>{" "}
              {openList("Open the list")}. To get the old one back, undo it in{" "}
              <Link href="/git" className="underline underline-offset-2">
                Git
              </Link>
              .
            </>
          ) : now === "saved" ? (
            <>
              <span className="font-semibold">
                Saved as “{replaced.newName}”.
              </span>{" "}
              {replaced.name} is unchanged. {openList("Open your lists")}
            </>
          ) : now === "skipped" ? (
            <span className="text-muted-foreground">
              Skipped by you. Nothing was written.
            </span>
          ) : now === "failed" ? (
            <span>
              <span className="font-semibold">Not saved.</span>{" "}
              {[set, create]
                .flatMap((call) =>
                  call?.state === "failed" && call.error ? [call.error] : [],
                )
                .join(" ")}
            </span>
          ) : now === "expired" ? (
            <span className="text-muted-foreground">
              Expired: its run was removed before it was reviewed, and nothing
              was written.
            </span>
          ) : now === "none" ? (
            <span className="text-muted-foreground">
              {live
                ? ""
                : held === "held" && review === undefined
                  ? "Reading what it holds…"
                  : "Nothing was held: replacing a list waits for your OK on the curator page."}
            </span>
          ) : (
            <span className="text-muted-foreground">
              Nothing has changed yet. Replace takes everything off{" "}
              {replaced.name}, ticked lines too.
            </span>
          )}
        </p>
        {error && (
          <p
            role="alert"
            className="border-l-2 border-destructive pl-2 text-sm"
          >
            {error}
          </p>
        )}
        {now === "pending" && (
          <div className="flex flex-wrap gap-2 pt-1">
            {set?.state === "pending" && (
              <Button
                type="button"
                className="min-h-11"
                disabled={disabled}
                aria-describedby={stateId}
                onClick={() => void decide("replace")}
              >
                {busy === "replace" ? "Saving…" : `Replace ${replaced.name}`}
              </Button>
            )}
            {create?.state === "pending" && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={disabled}
                onClick={() => void decide("new")}
              >
                {busy === "new" ? "Saving…" : "Save as a new list"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={disabled}
              aria-label={`Skip replacing ${replaced.name}`}
              onClick={() => void decide("skip")}
            >
              Skip
            </Button>
          </div>
        )}
      </article>
    </div>
  );
}
