"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import type {
  PlanOutcome,
  PlanReplaced,
} from "recipe-editor/controller/agent/intents/plan";
import {
  diffWords,
  planDiff,
  type RowChange,
} from "recipe-editor/controller/agent/intents/planDiff";
import type {
  CuratorReview,
  CuratorReviewCall,
} from "recipe-editor/controller/agent/review";
import type { LinkKnown } from "./links";
import { PlanNameSave } from "./PlanNameSave";
import { PlanDaysCard, withoutDaysNotes } from "./PlanDaysCard";
import {
  PlanToList,
  type CardReview,
  type CuratorShopping,
  type Held,
} from "./ResultCards";
import { postReview } from "./ReviewPanel";
import { CardHeading, HeadsUpCallout } from "./RunParts";

/**
 * 56c (Roger's 54 b01): "replace my Christmas plan with …" as one card —
 * the plan's dishes now (Before) and the new list (After), each row marked
 * kept, added or dropped in words, and two choices held for one change:
 * **Replace <plan>** (a `group_set_items` the plan's code built) or **Save
 * as a new plan** (the `group_create` a plan holds). Choosing one saves it
 * and skips the other in a single review; Skip skips both; the server
 * refuses both (`applyReview`). After a decision the state line takes focus
 * once it has rendered (55a: a counter and an effect, no frame). 57c: Save
 * as a new plan opens a name field pre-filled with the suggestion first
 * (`PlanNameSave`); the plan is saved under that name, and the state line
 * links to where it went (the review's `savedAs`).
 */

type OutcomeWithReplace = PlanOutcome & { replaces: PlanReplaced };

/** Whether a plan outcome is a replace ask's (56c). */
export function isReplaceOutcome(
  outcome: PlanOutcome,
): outcome is OutcomeWithReplace {
  return outcome.replaces !== undefined;
}

/** The held calls the card decides, so the review panel leaves them out. */
export function replaceCallIds(
  outcome: OutcomeWithReplace,
  review: CuratorReview | undefined,
): string[] {
  if (!review) return [];
  const own = [outcome.replaces.call, outcome.replaces.createCall];
  return review.calls
    .filter((call) => own.includes(call.id))
    .map((call) => call.id);
}

const MARK_WORDS: Readonly<Record<RowChange, string>> = {
  kept: "Kept",
  added: "Added",
  dropped: "Dropped",
};

/** A row's mark: its word is the meaning, its border only a hint. */
function Mark({ change }: { change: RowChange }) {
  return (
    <span
      data-testid="curator-replace-mark"
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 text-xs leading-5 font-semibold",
        change === "added" && "border-success",
        change === "dropped" && "border-destructive",
        change === "kept" && "border-border text-muted-foreground",
      )}
    >
      {MARK_WORDS[change]}
    </span>
  );
}

function Row({
  label,
  change,
  children,
}: {
  label?: string;
  change: RowChange;
  children: ReactNode;
}) {
  return (
    <li
      data-testid="curator-replace-row"
      data-change={change}
      className="grid grid-cols-[minmax(4.5rem,auto)_minmax(0,1fr)_auto] items-baseline gap-x-3 py-1.5 first:pt-0 last:pb-0"
    >
      <span className="font-mono text-xs leading-6 uppercase tracking-wider text-muted-foreground [overflow-wrap:anywhere]">
        {label ?? "—"}
      </span>
      <span
        className={cn(
          "min-w-0 text-sm [overflow-wrap:anywhere]",
          change === "dropped" &&
            "text-muted-foreground line-through decoration-muted-foreground/60",
        )}
      >
        {children}
      </span>
      <Mark change={change} />
    </li>
  );
}

/** How the pair stands, from both calls' states. */
function standing(
  set: CuratorReviewCall | undefined,
  create: CuratorReviewCall | undefined,
):
  "pending" | "replaced" | "saved" | "skipped" | "failed" | "expired" | "none" {
  const calls = [set, create].filter(
    (call): call is CuratorReviewCall => call !== undefined,
  );
  if (calls.length === 0) return "none";
  if (set?.state === "applied") return "replaced";
  if (create?.state === "applied") return "saved";
  if (calls.some((call) => call.state === "failed")) return "failed";
  if (calls.some((call) => call.state === "pending")) return "pending";
  if (calls.some((call) => call.state === "expired")) return "expired";
  return "skipped";
}

const CHIPS: Readonly<
  Record<ReturnType<typeof standing>, { words: string; className: string }>
> = {
  pending: { words: "Held", className: "border-success" },
  none: { words: "Not held", className: "border-border text-muted-foreground" },
  replaced: {
    words: "Replaced",
    className: "border-transparent bg-secondary text-secondary-foreground",
  },
  saved: {
    words: "Saved as a new plan",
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

export function ReplacePlanResult({
  id,
  outcome,
  review,
  cardReview,
  held,
  model,
  live,
  headsUps,
  known,
  shopping,
}: {
  id: string;
  outcome: OutcomeWithReplace;
  review?: CuratorReview;
  cardReview: CardReview;
  held: Held;
  model: string;
  live: boolean;
  headsUps: string[];
  known: LinkKnown;
  shopping?: CuratorShopping;
}) {
  const replaced = outcome.replaces;
  const stateId = useId();
  const set = review?.calls.find((call) => call.id === replaced.call);
  const create = review?.calls.find((call) => call.id === replaced.createCall);
  const now = standing(set, create);
  const decided = now !== "pending" && now !== "none";
  const [busy, setBusy] = useState<"replace" | "new" | "skip">();
  const [error, setError] = useState<string>();
  /* 55a: each answered decision counts up; the effect focuses the state
   * line once React has committed the decided words. */
  const [answered, setAnswered] = useState(0);
  const focusedFor = useRef(0);
  const lineRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (answered === 0 || answered === focusedFor.current || !decided) return;
    focusedFor.current = answered;
    lineRef.current?.focus();
  }, [answered, decided]);

  const diff = planDiff(
    replaced.before.map((row) => ({ slug: row.slug, sub: row.sub })),
    outcome.items.map((item) => ({ slug: item.slug })),
  );
  const pending = [set, create].filter(
    (call): call is CuratorReviewCall => call?.state === "pending",
  );
  const disabled = live || cardReview.blocked === true || busy !== undefined;

  const decide = async (choice: "replace" | "new" | "skip", name?: string) => {
    setBusy(choice);
    setError(undefined);
    cardReview.onBusy?.(true);
    const answer = await postReview(
      id,
      pending.map((call) => {
        const apply =
          (choice === "replace" && call.id === replaced.call) ||
          (choice === "new" && call.id === replaced.createCall);
        /* 57c: the name goes with the new plan's own decision only. */
        return {
          call: call.id,
          apply,
          ...(apply && choice === "new" && name !== undefined ? { name } : {}),
        };
      }),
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

  const planLink = (
    <Link
      href={`/group/${replaced.slug}`}
      className="font-semibold underline-offset-2 hover:underline"
    >
      {replaced.name}
    </Link>
  );
  const chip = CHIPS[now];
  /* 57c: where the new plan went, under the name the person gave. */
  const saved = create?.savedAs;
  const savedName = saved?.name ?? outcome.name;
  const savedSlug = saved?.slug ?? outcome.slug;

  if (outcome.items.length === 0) {
    return (
      <div
        className="flex min-w-0 flex-col gap-3"
        data-testid="curator-replace-result"
      >
        <CardHeading className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Nothing to put in place of “{replaced.name}”
        </CardHeading>
        <HeadsUpCallout notes={headsUps} model={model} known={known} />
      </div>
    );
  }

  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      data-testid="curator-replace-result"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CardHeading className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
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
        data-testid="curator-replace-card"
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
              chip.className,
            )}
          >
            {chip.words}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          This plan already exists
          {now === "pending" || now === "none"
            ? ", and nothing has changed yet"
            : ""}
          . Before is what it has now; After is what you asked for.
        </p>
        <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <dt className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Before · now ({replaced.before.length})
            </dt>
            <dd className="min-w-0">
              {replaced.before.length > 0 ? (
                <ol
                  data-testid="curator-replace-before"
                  aria-label={`Before: ${replaced.name} now`}
                  className="flex flex-col divide-y divide-border"
                >
                  {replaced.before.map((row, index) => (
                    <Row
                      key={`${index}:${row.slug}`}
                      change={diff.before[index]}
                      {...(row.label ? { label: row.label } : {})}
                    >
                      {row.missing ? (
                        <span>
                          {row.name}{" "}
                          <span className="text-muted-foreground">
                            (missing)
                          </span>
                        </span>
                      ) : (
                        <Link
                          href={
                            row.sub
                              ? `/group/${row.slug}`
                              : `/recipe/${row.slug}`
                          }
                          className="underline-offset-2 hover:underline"
                        >
                          {row.name}
                        </Link>
                      )}
                      {row.scale ? (
                        <span className="ml-1.5 font-mono text-xs">
                          ×{row.scale}
                        </span>
                      ) : null}
                      {row.note ? (
                        <span className="block text-xs text-muted-foreground">
                          Note: {row.note}
                        </span>
                      ) : null}
                    </Row>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted-foreground">No dishes.</p>
              )}
            </dd>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <dt className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
              After · as you asked ({outcome.items.length})
            </dt>
            <dd className="min-w-0">
              <ol
                data-testid="curator-replace-after"
                aria-label="After: the new list"
                className="flex flex-col divide-y divide-border"
              >
                {outcome.items.map((item, index) => (
                  <Row
                    key={`${index}:${item.slug}`}
                    change={diff.after[index]}
                    label={item.label}
                  >
                    <Link
                      href={`/recipe/${item.slug}`}
                      className="font-semibold underline-offset-2 hover:underline"
                    >
                      {item.name ?? item.slug}
                    </Link>
                    {item.scale ? (
                      <span className="ml-1.5 font-mono text-xs">
                        ×{item.scale}
                      </span>
                    ) : null}
                    {item.note ? (
                      <span className="block text-xs text-muted-foreground">
                        Note: {item.note}
                      </span>
                    ) : null}
                    {item.why ? (
                      <span className="block text-xs text-muted-foreground">
                        {item.why}
                      </span>
                    ) : null}
                  </Row>
                ))}
              </ol>
            </dd>
          </div>
        </dl>
        <p data-testid="curator-replace-summary" className="text-sm">
          {diffWords(diff).replace(/^./, (first) => first.toUpperCase())}.
        </p>
        {/* 58e2: a whole-day plan's follow-up: the After as its day grid. */}
        {outcome.days && <PlanDaysCard days={outcome.days} />}
        <HeadsUpCallout
          notes={withoutDaysNotes(headsUps, outcome.days)}
          model={model}
          known={known}
        />
        <p
          ref={lineRef}
          id={stateId}
          tabIndex={-1}
          data-testid="curator-replace-state"
          data-state={now}
          className="text-sm empty:hidden"
        >
          {now === "replaced" ? (
            <>
              <span className="font-semibold">Replaced.</span> {planLink} now
              has the new list; its name, date and tags are as they were.
            </>
          ) : now === "saved" ? (
            <>
              <span className="font-semibold">Saved as a new plan.</span>{" "}
              {savedSlug ? (
                <Link
                  href={`/group/${savedSlug}`}
                  className="underline underline-offset-2"
                >
                  Open “{savedName}”
                </Link>
              ) : null}
              {" · "}
              {planLink} is unchanged.
            </>
          ) : now === "skipped" ? (
            <span className="text-muted-foreground">
              Skipped by you — nothing written.
            </span>
          ) : now === "failed" ? (
            <span>
              <span className="font-semibold">Failed</span>
              {[set, create]
                .filter((call) => call?.state === "failed" && call.error)
                .map((call) => `: ${call!.error}`)
                .join("")}
            </span>
          ) : now === "expired" ? (
            <span className="text-muted-foreground">
              Expired — its run was pruned before it was reviewed; nothing
              written.
            </span>
          ) : now === "none" ? (
            <span className="text-muted-foreground">
              {live
                ? ""
                : held === "written"
                  ? "Nothing was held: replacing a plan waits for your OK on the curator page."
                  : review !== undefined || held !== "held"
                    ? "Not held for review."
                    : "Reading what it holds…"}
            </span>
          ) : (
            <span className="text-muted-foreground">
              {replaced.call ? (
                <>
                  <span className="font-semibold text-foreground">
                    Replace {replaced.name}
                  </span>{" "}
                  sets its dishes to the After list.{" "}
                </>
              ) : null}
              {replaced.createCall ? (
                <>
                  <span className="font-semibold text-foreground">
                    Save as a new plan
                  </span>{" "}
                  makes “{outcome.name}” and leaves {replaced.name} as it
                  is.{" "}
                </>
              ) : null}
              <span className="font-semibold text-foreground">Skip</span>{" "}
              changes nothing.
            </span>
          )}
        </p>
        <PlanToList
          plan={
            now === "saved" && savedSlug
              ? { slug: savedSlug, name: savedName }
              : now === "replaced"
                ? { slug: replaced.slug, name: replaced.name }
                : undefined
          }
          {...(shopping ? { shopping } : {})}
        />
        {error && (
          <p
            id={`${stateId}-error`}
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
                size="sm"
                className="min-h-9"
                disabled={disabled}
                aria-describedby={stateId}
                onClick={() => void decide("replace")}
              >
                {busy === "replace" ? "Saving…" : `Replace ${replaced.name}`}
              </Button>
            )}
            {create?.state === "pending" && (
              <PlanNameSave
                suggested={outcome.name}
                words="Save as a new plan"
                {...(set?.state === "pending"
                  ? { variant: "outline" as const }
                  : {})}
                disabled={disabled}
                busy={busy === "new"}
                describedBy={stateId}
                {...(error ? { error, errorId: `${stateId}-error` } : {})}
                onSave={(name) => decide("new", name)}
              />
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-9"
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
