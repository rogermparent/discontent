"use client";

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import {
  AddPlanToList,
  AddRecipeToList,
  type AddToList,
  type CreateList,
} from "recipe-website-common/components/ShoppingPage/AddToShopping";
import {
  MAIN_SHOPPING_LIST_NAME,
  type ShoppingListSummary,
} from "recipe-website-common/util/shoppingLists";
import { siteOf } from "recipe-editor/controller/agent/conversation";
import {
  AUTO_APPROVED_WORDS,
  chosenWords,
  meetsWords,
  renamedWords,
  takenWords,
} from "recipe-editor/controller/agent/held";
import type { IntentOutcome } from "recipe-editor/controller/agent/intents";
import type {
  OutcomePart,
  PartOutcome,
  PartsOutcome,
} from "recipe-editor/controller/agent/intents/compound";
import { INTENT_LABELS } from "recipe-editor/controller/agent/intents/guess";
import type {
  ChangesOutcome,
  HeldChange,
} from "recipe-editor/controller/agent/intents/lists";
import type { MineOutcome } from "recipe-editor/controller/agent/intents/mine";
import type { OnlineOutcome } from "recipe-editor/controller/agent/intents/online";
import type { PlanOutcome } from "recipe-editor/controller/agent/intents/plan";
import type {
  ReadyOutcome,
  ReadyRecipe,
} from "recipe-editor/controller/agent/intents/ready";
import type {
  CuratorReview,
  CuratorReviewCall,
  CuratorReviewClose,
} from "recipe-editor/controller/agent/review";
import { splitHeadsUp } from "recipe-editor/controller/agent/runSummary";
import { shownKey } from "recipe-website-common/util/sourceUrlKey";
import type { LinkKnown } from "./links";
import {
  isReplaceOutcome,
  ReplacePlanResult,
  replaceCallIds,
} from "./ReplacePlanCard";
import { ImportAnyway } from "./ImportAnyway";
import {
  listReplacedOf,
  ReplaceListCard,
  replaceListCallIds,
} from "./ReplaceListCard";
import { PlanNameSave } from "./PlanNameSave";
import { queuedWords } from "./queuedWords";
import { ReadyParts } from "./ReadyCard";
import { PlanDaysCard, withoutDaysNotes } from "./PlanDaysCard";
import { detailLine, postReview } from "./ReviewPanel";
import { CardHeading, CardHeadingLevel, HeadsUpCallout } from "./RunParts";

/** What the mine cards' "Add to shopping list" needs (50d's picker). */
export interface CuratorShopping {
  add: AddToList;
  createList?: CreateList;
  lists?: ShoppingListSummary[];
  /**
   * The plans with lines on a list already, and that list's name; `null` for
   * one this run holds an add of (`withPlansOf`).
   */
  plans?: Readonly<Record<string, string | null>>;
}

/**
 * `shopping` with what this run's own adds did since the page was read: a
 * plan whose held add was saved is on the list, and one whose add still waits
 * has its own card, so neither is offered a second time.
 */
export function withPlansOf(
  shopping: CuratorShopping | undefined,
  review: CuratorReview | undefined,
): CuratorShopping | undefined {
  if (!shopping || !review) return shopping;
  const plans: Record<string, string | null> = { ...shopping.plans };
  for (const call of review.calls) {
    if (call.tool !== "shopping_add") continue;
    const input = call.input as { group?: unknown; list?: unknown } | undefined;
    const waits = call.held.afterPlan?.call;
    const slug = waits
      ? review.calls.find((each) => each.id === waits)?.savedAs?.slug
      : input?.group;
    if (typeof slug !== "string") continue;
    if (call.state === "pending") plans[slug] ??= null;
    if (call.state === "applied") {
      plans[slug] =
        shopping.lists?.find((list) => list.id === input?.list)?.name ??
        MAIN_SHOPPING_LIST_NAME;
    }
  }
  return { ...shopping, plans };
}

/** A saved plan's way onto a shopping list, under its card's state line. */
export function PlanToList({
  plan,
  shopping,
}: {
  /** The plan as saved; nothing shows until it is. */
  plan: { slug: string; name: string } | undefined;
  shopping?: CuratorShopping;
}) {
  if (!plan || !shopping) return null;
  const listed = shopping.plans?.[plan.slug];
  /* "Put them on my list" holds it already: that card's Save does it. */
  if (listed === null) return null;
  return (
    <AddPlanToList
      plan={plan.slug}
      name={plan.name}
      {...(listed ? { onList: listed } : {})}
      add={shopping.add}
      {...(shopping.lists ? { lists: shopping.lists } : {})}
      {...(shopping.createList ? { createList: shopping.createList } : {})}
    />
  );
}

/**
 * Every held import of a card's page (57d review 5), matched by its key
 * (`shownKey`), so a loop follow-up's `?utm=…` spelling of a pick belongs
 * to the pick's card, never the generic review panel. The card's own call
 * comes first — a pending one before a decided one, the card's exact URL
 * before another spelling — and the rest are its duplicates.
 */
export function importCallsFor(
  review: CuratorReview | undefined,
  url: string,
): CuratorReviewCall[] {
  const key = shownKey(url);
  const urlsOf = (call: CuratorReviewCall) => {
    const input = call.input as { url?: unknown } | undefined;
    return [call.held.url, input?.url].filter(
      (each): each is string => typeof each === "string",
    );
  };
  const calls = (review?.calls ?? []).filter(
    (call) =>
      call.tool === "recipe_import" &&
      urlsOf(call).some((each) => shownKey(each) === key),
  );
  const exact = (call: CuratorReviewCall) => urlsOf(call).includes(url);
  const pending = (call: CuratorReviewCall) => call.state === "pending";
  const own =
    calls.find((call) => pending(call) && exact(call)) ??
    calls.find(pending) ??
    calls.find(exact) ??
    calls[0];
  return own ? [own, ...calls.filter((call) => call !== own)] : [];
}

/** A set-aside page's row in the review ("Import it anyway"), as a prop. */
export function anywayFor(
  review: CuratorReview | undefined,
  url: string,
): { anyway?: CuratorReviewClose } {
  const key = shownKey(url);
  const anyway = review?.close?.find((each) => shownKey(each.url) === key);
  return anyway ? { anyway } : {};
}

/** How many pages an outcome set aside as close to yours. */
export function setAsideCount(outcome: IntentOutcome | undefined): number {
  if (outcome?.kind === "parts") {
    return outcome.parts.reduce(
      (sum, part) => sum + setAsideCount(part.outcome),
      0,
    );
  }
  return outcome?.kind === "online" && "close" in outcome
    ? (outcome.close?.length ?? 0)
    : 0;
}

/** The held call a plan card applies: the plan's create. */
function planCallFor(
  review: CuratorReview | undefined,
  outcome: PlanOutcome,
): CuratorReviewCall | undefined {
  const creates = (review?.calls ?? []).filter(
    (call) => call.tool === "group_create",
  );
  /* 58e2 review 2: a plan planned again holds its newer version under the
   * same slug — the card is the newest run's, the last one held. */
  return (
    creates.findLast((call) => {
      const input = call.input as { group?: { slug?: unknown } } | undefined;
      return input?.group?.slug === outcome.slug;
    }) ?? (creates.length === 1 ? creates[0] : undefined)
  );
}

/**
 * 56b review 5: the review as one part's cards see it — that part's own
 * calls alone, so a card can never find, show or post another part's (a
 * plan card's "the only group_create" is its own part's).
 */
export function partReview(
  review: CuratorReview | undefined,
  part: Pick<OutcomePart, "calls">,
): CuratorReview | undefined {
  if (!review) return undefined;
  const calls = review.calls.filter((call) => part.calls.includes(call.id));
  return {
    ...review,
    calls,
    pending: calls.filter((call) => call.state === "pending").length,
  };
}

/**
 * The held calls the cards apply (51d), so the run's review panel shows only
 * the others (none, for a plan's own run).
 */
export function cardCallIds(
  outcome: IntentOutcome,
  review: CuratorReview | undefined,
): Set<string> {
  const ids = new Set<string>();
  if (!review) return ids;
  if (outcome.kind === "parts") {
    /* 56b: each part's cards apply their own calls, and only those. */
    for (const part of outcome.parts) {
      for (const id of cardCallIds(part.outcome, partReview(review, part))) {
        ids.add(id);
      }
    }
  } else if (outcome.kind === "ready") {
    /* 65i2: each recipe's held update is its own card. */
    for (const recipe of outcome.recipes) {
      const call = review.calls.find((each) => each.id === recipe.call);
      if (call) ids.add(call.id);
    }
  } else if (isChanges(outcome)) {
    /* 54c: each held change is its own card (55c: a dish off a plan too). */
    for (const change of outcome.changes) {
      const call = changeCallFor(review, change);
      if (call) ids.add(call.id);
    }
    /* A list to replace: its two choices are its card's. */
    for (const id of replaceListCallIds(outcome, review)) ids.add(id);
  } else if (outcome.kind === "online") {
    /* 57d: a follow-up's cards hold the picks shown before, too. */
    for (const item of [
      ...outcome.proposed,
      ...(outcome.followUp?.shown ?? []),
    ]) {
      /* 57d review 5: every spelling of the page is the card's. */
      for (const call of importCallsFor(review, item.url)) ids.add(call.id);
    }
  } else if (outcome.kind === "plan") {
    const call = planCallFor(review, outcome);
    if (call) ids.add(call.id);
    /* 56c: Replace's held group_set_items is the card's too. */
    if (isReplaceOutcome(outcome)) {
      for (const each of replaceCallIds(outcome, review)) ids.add(each);
    }
  }
  return ids;
}

/**
 * 54c: an outcome of held changes, each a card — the homepage, what's on
 * hand, the shopping list, and (55c) the plan intent's remove path, whose
 * `kind` is "plan" like a new plan's.
 */
function isChanges(outcome: IntentOutcome): outcome is ChangesOutcome {
  return "changes" in outcome;
}

/** 54c: the held call a change's card saves, by its id in the conversation. */
function changeCallFor(
  review: CuratorReview | undefined,
  change: Pick<HeldChange, "call">,
): CuratorReviewCall | undefined {
  return review?.calls.find((call) => call.id === change.call);
}

type Tone = "good" | "warn" | "bad" | "plain" | "done";

/**
 * How a run stands on held writes, for its cards (51d review 3): `held`
 * (they wait in the review, read once it ends), `none` (it held nothing:
 * no review to wait for), `written` (`hold` off — the CLI's runs — so what
 * it proposed was written as it ran).
 */
export type Held = "held" | "none" | "written";

/** A small marked label: its colour is the border, its words the ink. */
function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      data-testid="curator-chip"
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 text-xs leading-5 font-semibold",
        tone === "good" && "border-success",
        tone === "warn" && "border-warning",
        tone === "bad" && "border-destructive",
        tone === "plain" && "border-border text-muted-foreground",
        tone === "done" &&
          "border-transparent bg-secondary text-secondary-foreground",
      )}
    >
      {children}
    </span>
  );
}

/** "suggested by qwen3.5:9b": a model's change, marked (Roger's rule). */
function SuggestedBy({ model }: { model: string }) {
  return (
    <span
      data-testid="curator-suggested"
      className="rounded-full bg-accent px-2 text-xs leading-6 text-accent-foreground"
    >
      suggested by {model}
    </span>
  );
}

function GroupHeading({ children }: { children: ReactNode }) {
  /* 56b review 6: h4 inside a part's card. */
  return (
    <CardHeading className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
      {children}
    </CardHeading>
  );
}

const card =
  "flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-card p-3.5";

/** What a card's decision tells the run view (51d review 2). */
export interface CardReview {
  onReviewed: (review: CuratorReview) => void;
  /** A decision refused: read the review again. */
  onFailed?: () => void;
  /** The review panel is saving: wait for it. */
  blocked?: boolean;
  /** A card saving, or done. */
  onBusy?: (busy: boolean) => void;
}

/**
 * One call decided at a time through the review API (48b's): apply or
 * skip, the review as it now stands handed up, and focus moved to the
 * card's state line (its buttons are gone) once the decided state has
 * rendered there — an effect in `HeldActions`, not a frame that may run
 * before the commit. A refusal says why on the card and reads the review
 * again (51d review 2).
 */
function useDecide(
  id: string,
  { onReviewed, onFailed, onBusy }: CardReview,
): {
  /** The calls whose decision is being sent (62k: several Imports at once). */
  busy: ReadonlySet<string>;
  errors: Record<string, string>;
  decide: (
    call: string,
    apply: boolean,
    focusId: string,
    /** 53b `retry` (a failed import), 54a `suffix` (a pending one), 57c
     * `name` (a new plan's, from its name field), 62k `queue` (an Import
     * queued as its own job, not waited for). */
    choice?: {
      retry?: true;
      suffix?: true;
      slug?: string;
      name?: string;
      queue?: true;
    },
    /** 57d review 5: the card's pending duplicates, skipped with it. */
    skip?: readonly string[],
  ) => Promise<void>;
  /** One decision sent as it is; answers why it was refused, if it was. */
  send: (
    decision: Parameters<typeof postReview>[1][number],
  ) => Promise<string | undefined>;
  /** The state line to focus once its call shows decided. */
  focus?: string;
  focused: () => void;
} {
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [focus, setFocus] = useState<string>();
  const focused = useCallback(() => setFocus(undefined), []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /* 62k: the run view hears busy once, however many are in flight. */
  const sending = useRef(0);
  const decide = async (
    call: string,
    apply: boolean,
    focusId: string,
    choice: {
      retry?: true;
      suffix?: true;
      slug?: string;
      name?: string;
      queue?: true;
    } = {},
    skip: readonly string[] = [],
  ) => {
    setBusy((before) => new Set(before).add(call));
    if (sending.current++ === 0) onBusy?.(true);
    setErrors(({ [call]: _gone, ...rest }) => rest);
    const answer = await postReview(id, [
      { call, apply, ...choice },
      ...skip.map((other) => ({ call: other, apply: false })),
    ]);
    setBusy((before) => {
      const next = new Set(before);
      next.delete(call);
      return next;
    });
    if (--sending.current === 0) onBusy?.(false);
    if ("error" in answer) {
      setErrors((before) => ({ ...before, [call]: answer.error }));
      onFailed?.();
      return;
    }
    onReviewed(answer.review);
    setFocus(focusId);
  };
  const send = async (decision: Parameters<typeof postReview>[1][number]) => {
    if (sending.current++ === 0) onBusy?.(true);
    const answer = await postReview(id, [decision]);
    if (--sending.current === 0) onBusy?.(false);
    if ("error" in answer) {
      onFailed?.();
      return answer.error;
    }
    onReviewed(answer.review);
    return undefined;
  };
  return {
    busy,
    errors,
    decide,
    send,
    ...(focus ? { focus } : {}),
    focused,
  };
}

/** How a held call stands, in words, on its card. */
function decidedWords(
  call: CuratorReviewCall,
  applied: string,
): { tone: Tone; words: string } | undefined {
  switch (call.state) {
    case "applied":
      return { tone: "done", words: applied };
    case "discarded":
      return { tone: "plain", words: "Skipped" };
    case "failed":
      return { tone: "bad", words: "Failed" };
    case "expired":
      return { tone: "plain", words: "Expired" };
    case "queued":
      /* 62k: its own import job, waiting its turn or importing. */
      return { tone: "warn", words: call.importing ? "Importing…" : "Queued" };
    default:
      return undefined;
  }
}

/** A card's state line and its two buttons: Import / Skip, Approve / Skip. */
function HeldActions({
  call,
  name,
  applyWords,
  appliedWords,
  opened,
  commit,
  live,
  loaded,
  written,
  blocked,
  decider,
  stateId,
  named,
  queues = false,
  waitsFor,
}: {
  call: CuratorReviewCall | undefined;
  name: string;
  applyWords: string;
  appliedWords: string;
  /** Where the applied change is ("Open it"). */
  opened?: { href: string; words: string };
  /** 53b: the commit an import the curator approved wrote (Undo in Git). */
  commit?: string;
  live: boolean;
  /** The review has been read (a card with no call then holds nothing). */
  loaded: boolean;
  /** The run held nothing (`hold` off, the CLI's): it wrote as it ran. */
  written: boolean;
  /** The review panel is saving. */
  blocked: boolean;
  decider: ReturnType<typeof useDecide>;
  stateId: string;
  /** 57c: a held new plan — the apply button opens its name field first. */
  named?: { suggested: string };
  /**
   * 62k: an Import card — its Import is queued as its own job and the
   * answer doesn't wait, so the other cards stay clickable while it is
   * sent; its state line is a polite live region (Queued → Importing… →
   * Imported, or Failed), and a failed Import has Retry.
   */
  queues?: boolean;
  /** Why it can't be saved yet: another card goes first. */
  waitsFor?: string;
}) {
  const error = call ? decider.errors[call.id] : undefined;
  const lineRef = useRef<HTMLParagraphElement>(null);
  const wanted = decider.focus === stateId;
  const decided = call !== undefined && call.state !== "pending";
  const { focused } = decider;
  useEffect(() => {
    if (!wanted || !decided) return;
    /* 62k: not when the person has gone on to another card meanwhile —
     * only when the clicked button went with its decision. */
    const active = document.activeElement;
    const line = lineRef.current;
    if (
      !active ||
      active === document.body ||
      (line && line.closest("li")?.contains(active))
    ) {
      line?.focus();
    }
    focused();
  }, [wanted, decided, focused]);
  /* 62k: an Import card waits only for its own decision; any other card
   * for every decision of its list (one at a time, as before). */
  const sending = call !== undefined && decider.busy.has(call.id);
  const waiting = blocked || (queues ? sending : decider.busy.size > 0);
  const queue = queues ? { queue: true as const } : {};
  return (
    <>
      <p
        ref={lineRef}
        id={stateId}
        tabIndex={-1}
        data-testid="curator-card-state"
        data-state={call?.state ?? (written ? "written" : "none")}
        {...(call?.state === "queued" && call.importing
          ? { "data-importing": "true" }
          : {})}
        {...(queues ? { "aria-live": "polite" as const } : {})}
        className="text-sm empty:hidden"
      >
        {call?.state === "applied" || (!call && written) ? (
          <>
            <span className="font-semibold">{appliedWords}.</span>{" "}
            {opened ? (
              <Link href={opened.href} className="underline underline-offset-2">
                {opened.words}
              </Link>
            ) : null}
            {call?.state === "applied" && commit ? (
              <>
                {" · "}
                <span className="text-muted-foreground">
                  commit{" "}
                  <code className="font-mono text-xs">
                    {commit.slice(0, 7)}
                  </code>
                </span>
                {" · "}
                <Link href="/git" className="underline underline-offset-2">
                  Undo in Git
                  <span className="sr-only">
                    : revert commit {commit.slice(0, 7)}
                  </span>
                </Link>
              </>
            ) : null}
          </>
        ) : call?.state === "queued" ? (
          <span>
            <span className="font-semibold">{queuedWords(call)}</span>
            {call.importJob ? (
              <>
                {" "}
                <Link
                  href={`/jobs/${encodeURIComponent(call.importJob)}`}
                  className="underline underline-offset-2"
                >
                  Its job
                  <span className="sr-only">: importing {name}</span>
                </Link>
              </>
            ) : null}
          </span>
        ) : call?.state === "discarded" ? (
          <span className="text-muted-foreground">
            Skipped by you — nothing written.
          </span>
        ) : call?.state === "failed" ? (
          <span>
            <span className="font-semibold">Failed</span>
            {call.error ? `: ${call.error}` : ""}
            {call.retrySlug
              ? call.taken
                ? ` — ${takenWords(call.taken.slug, call.taken)}; it can be saved as “${call.retrySlug}”.`
                : ` — another recipe has its slug; it can be saved as “${call.retrySlug}”.`
              : ""}
          </span>
        ) : call?.state === "expired" ? (
          <span className="text-muted-foreground">
            Expired — its run was pruned before it was reviewed; nothing
            written.
          </span>
        ) : !call ? (
          <span className="text-muted-foreground">
            {live
              ? ""
              : loaded
                ? "Not held for review."
                : "Reading what it holds…"}
          </span>
        ) : null}
      </p>
      {error && (
        <p
          id={`${stateId}-error`}
          role="alert"
          className="border-l-2 border-destructive pl-2 text-sm"
        >
          {error}
        </p>
      )}
      {call?.state === "failed" && call.retrySlug && (
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            className="min-h-9"
            disabled={live || waiting}
            onClick={() =>
              void decider.decide(call.id, true, stateId, {
                retry: true,
                slug: call.retrySlug,
                ...queue,
              })
            }
          >
            {sending ? "Saving…" : `Import as ${call.retrySlug}`}
            <span className="sr-only">: {name}</span>
          </Button>
        </div>
      )}
      {queues &&
        call?.state === "failed" &&
        !call.retrySlug &&
        call.tool === "recipe_import" && (
          /* 62k: an Import that failed any other way, tried again as held. */
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              className="min-h-9"
              disabled={live || waiting}
              aria-label={`Retry importing ${name}`}
              onClick={() =>
                void decider.decide(call.id, true, stateId, {
                  retry: true,
                  ...queue,
                })
              }
            >
              {sending ? "Queuing…" : "Retry"}
            </Button>
          </div>
        )}
      {call?.state === "pending" && call.offerSlug && call.taken && (
        /* 54a: a taken slug is the person's call — "Import as …" or Skip;
         * a plain Import would fail as the conflict it is. */
        <p
          id={`${stateId}-taken`}
          data-testid="curator-taken"
          className="border-l-2 border-warning pl-2 text-sm [overflow-wrap:anywhere]"
        >
          {takenWords(call.taken.slug, call.taken, call.offerSlug)}, or skipped.
        </p>
      )}
      {call?.state === "pending" && waitsFor && (
        <p
          id={`${stateId}-waits`}
          data-testid="curator-waits"
          className="border-l-2 border-border pl-2 text-sm"
        >
          {waitsFor}
        </p>
      )}
      {call?.state === "pending" && (
        <div className="flex flex-wrap gap-2 pt-1">
          {call.offerSlug && call.taken && (
            <Button
              type="button"
              size="sm"
              className="min-h-9"
              disabled={live || waiting}
              onClick={() =>
                void decider.decide(call.id, true, stateId, {
                  suffix: true,
                  slug: call.offerSlug,
                  ...queue,
                })
              }
            >
              {sending ? "Saving…" : `Import as ${call.offerSlug}`}
              <span className="sr-only">: {name}</span>
            </Button>
          )}
          {named ? (
            <PlanNameSave
              suggested={named.suggested}
              words={applyWords}
              label={`${applyWords} ${name}`}
              disabled={live || waiting}
              busy={sending}
              {...(error ? { error, errorId: `${stateId}-error` } : {})}
              onSave={(given) =>
                decider.decide(call.id, true, stateId, { name: given })
              }
            />
          ) : (
            <Button
              type="button"
              size="sm"
              className="min-h-9"
              variant={call.offerSlug && call.taken ? "outline" : undefined}
              disabled={
                live ||
                waiting ||
                waitsFor !== undefined ||
                (call.offerSlug !== undefined && call.taken !== undefined)
              }
              aria-label={`${applyWords} ${name}`}
              {...(call.offerSlug && call.taken
                ? { "aria-describedby": `${stateId}-taken` }
                : waitsFor
                  ? { "aria-describedby": `${stateId}-waits` }
                  : {})}
              onClick={() => void decider.decide(call.id, true, stateId, queue)}
            >
              {sending && !(call.offerSlug && call.taken)
                ? queues
                  ? "Queuing…"
                  : "Saving…"
                : applyWords}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-9"
            disabled={live || waiting}
            aria-label={`Skip ${name}`}
            onClick={() => void decider.decide(call.id, false, stateId)}
          >
            Skip
          </Button>
        </div>
      )}
    </>
  );
}

/** A web page as the card names it: its site and path, opening in a tab. */
function PageLink({ url, name }: { url: string; name: string }) {
  let shown = url;
  try {
    const parsed = new URL(url);
    shown = `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/$/, "")}`;
  } catch {
    /* As written. */
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex min-h-6 items-center gap-1 font-mono text-xs break-all text-muted-foreground underline-offset-2 hover:underline"
    >
      {/* The name starts with what it shows (axe's label-content-name-mismatch). */}
      {shown}
      <span className="sr-only">
        : {name}, on {siteOf(url) ?? "its site"} (opens in a new tab)
      </span>
      <ExternalLink aria-hidden className="size-3 shrink-0" />
    </a>
  );
}

function YourRecipe({ slug, name }: { slug: string; name: string }) {
  return (
    <Link href={`/recipe/${slug}`} className="underline underline-offset-2">
      {name}
    </Link>
  );
}

/**
 * 62k: what "Import all" sends — each card's own held Import still
 * pending, queued, and the card's pending duplicates skipped with it (57d
 * review 5), as the card's Import would. A card whose slug is taken is left
 * out: "Import as …" or Skip is the person's choice there (54a).
 */
export function importAllDecisions(
  urls: readonly string[],
  review: CuratorReview | undefined,
): { call: string; apply: boolean; queue?: true }[] {
  const out: { call: string; apply: boolean; queue?: true }[] = [];
  const seen = new Set<string>();
  for (const url of urls) {
    const [own, ...others] = importCallsFor(review, url);
    if (!own || own.state !== "pending" || seen.has(own.id)) continue;
    if (own.offerSlug !== undefined && own.taken !== undefined) continue;
    seen.add(own.id);
    out.push({ call: own.id, apply: true, queue: true });
    for (const other of others) {
      if (other.state !== "pending" || seen.has(other.id)) continue;
      seen.add(other.id);
      out.push({ call: other.id, apply: false });
    }
  }
  return out;
}

/**
 * 62k: "Import all" — like 56a's Save all, one review POST queuing every
 * card's Import still held (`importAllDecisions`), answered at once. Its
 * status line says how many it queued and takes focus once that has
 * rendered (a counter and an effect, as 55a's).
 */
function ImportAll({
  id,
  urls,
  review,
  cardReview,
  live,
  cardsBusy,
  onSending,
}: {
  id: string;
  urls: readonly string[];
  review: CuratorReview | undefined;
  cardReview: CardReview;
  live: boolean;
  /** A card's own decision is being sent: wait for it. */
  cardsBusy: boolean;
  /** While it sends, the cards wait. */
  onSending: (sending: boolean) => void;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [said, setSaid] = useState("");
  const [answered, setAnswered] = useState(0);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const describedBy = useId();
  useEffect(() => {
    if (answered > 0) statusRef.current?.focus();
  }, [answered]);
  const decisions = importAllDecisions(urls, review);
  const left = decisions.filter((each) => each.apply).length;
  const { onReviewed, onFailed, onBusy, blocked } = cardReview;
  const importAll = async () => {
    if (decisions.length === 0) return;
    setSending(true);
    onSending(true);
    onBusy?.(true);
    setError(undefined);
    try {
      const answer = await postReview(id, decisions);
      if ("error" in answer) {
        setError(answer.error);
        onFailed?.();
        return;
      }
      const asked = new Set(
        decisions.filter((each) => each.apply).map((each) => each.call),
      );
      const now = answer.review.calls.filter((call) => asked.has(call.id));
      const queued = now.filter((call) => call.state === "queued").length;
      const failed = now.filter((call) => call.state === "failed").length;
      setSaid(
        [
          queued
            ? `Queued ${queued} ${queued === 1 ? "import" : "imports"}`
            : "",
          failed ? `${failed} failed` : "",
        ]
          .filter(Boolean)
          .join(", ")
          .concat(queued || failed ? "." : "Nothing queued."),
      );
      setAnswered((before) => before + 1);
      onReviewed(answer.review);
    } finally {
      setSending(false);
      onSending(false);
      onBusy?.(false);
    }
  };
  if (left === 0 && !said && !error) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="curator-import-all">
      <p
        ref={statusRef}
        tabIndex={-1}
        role="status"
        data-testid="curator-import-all-status"
        className="text-sm font-semibold empty:hidden"
      >
        {said}
      </p>
      {error && (
        <p role="alert" className="border-l-2 border-destructive pl-2 text-sm">
          {error}
        </p>
      )}
      {left > 1 && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            className="min-h-11"
            disabled={live || sending || cardsBusy || blocked === true}
            aria-describedby={describedBy}
            onClick={() => void importAll()}
          >
            {sending ? "Queuing…" : "Import all"}
          </Button>
          <span
            id={describedBy}
            className="min-w-0 flex-1 basis-60 text-xs text-muted-foreground"
          >
            Queues the {left} imports still held. Each runs as its own job and
            commit, and goes on if you leave this page.
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * online (51d, D2/D3): a card per held import — New, its page, the model's
 * reason, Import / Skip — then "Close to yours" (marked, not held, not
 * counted: "Import it anyway" if you want one all the same), "Already yours" and
 * "You have". 62k: an Import is queued as its own job — click several, or
 * "Import all", and walk away.
 */
function OnlineResults({
  id,
  outcome,
  review,
  cardReview,
  held,
  model,
  live,
}: {
  id: string;
  outcome: OnlineOutcome;
  review?: CuratorReview;
  cardReview: CardReview;
  held: Held;
  model: string;
  live: boolean;
}) {
  const decider = useDecide(id, cardReview);
  /* 62k: "Import all" sending — the cards wait for it. */
  const [allSending, setAllSending] = useState(false);
  const written = held === "written";
  const prefix = useId();
  const found = outcome.proposed.map((item) =>
    importCallsFor(review, item.url),
  );
  const calls: (CuratorReviewCall | undefined)[] = found.map((each) => each[0]);
  const decided = calls.filter(
    (call) => call && call.state !== "pending",
  ).length;
  /* 53b: what the curator imported itself, from a preferred source. */
  const byCurator = calls.filter(
    (call) => call?.state === "applied" && call.auto,
  ).length;
  /* 62k: Imports queued, not landed yet. */
  const queuedCount = calls.filter((call) => call?.state === "queued").length;
  const short = outcome.proposed.length < outcome.count;
  const shown = short
    ? `${outcome.proposed.length} of ${outcome.count}`
    : `${outcome.proposed.length}`;
  /**
   * One pick's card (51d): New, its page, the reason, what it meets, and
   * Import / Skip — 57d: for this search's picks, and for those a
   * follow-up's conversation was shown before.
   */
  const cardFor = (
    item: OnlineOutcome["proposed"][number],
    matched: readonly CuratorReviewCall[],
    stateId: string,
  ) => {
    const call: CuratorReviewCall | undefined = matched[0];
    const others = matched.slice(1);
    /* 57d review 5: another spelling of the page still pending is decided
     * with the card (skipped), so it never waits unseen. */
    const skip = others
      .filter((other) => other.state === "pending")
      .map((other) => other.id);
    const cardDecider: ReturnType<typeof useDecide> =
      skip.length > 0
        ? {
            ...decider,
            decide: (callId, apply, focusId, choice) =>
              decider.decide(callId, apply, focusId, choice, skip),
          }
        : decider;
    const curator = call?.state === "applied" ? call.auto : undefined;
    /* 53b: the curator tried and the import failed: it waits. */
    const tried = outcome.auto?.find(
      (auto) =>
        auto.state === "failed" &&
        (auto.call === call?.id || auto.url === item.url),
    );
    const state = curator
      ? { tone: "done" as const, words: "Approved by the curator" }
      : call
        ? decidedWords(call, "Imported")
        : written
          ? { tone: "done" as const, words: "Imported" }
          : undefined;
    /* 53b: where it landed, if a taken slug moved it on apply. */
    const slug = call?.appliedSlug ?? call?.held.slug ?? item.slug;
    const detail = call ? detailLine(call) : undefined;
    const renamed =
      call?.state === "applied" && call.renamedFrom
        ? call.chosen && slug
          ? /* 54a (finding 4): what the person chose. */
            chosenWords(slug, call.renamedFrom, call.taken)
          : `Imported as “${slug}” (“${call.renamedFrom}” was taken by then)`
        : undefined;
    return (
      <li
        key={item.url}
        data-testid="curator-online-card"
        data-state={call?.state ?? (written ? "written" : "none")}
        {...(curator ? { "data-approved-by": "curator" } : {})}
        /* Not dimmed once decided: opacity took its muted lines
         * under AA (axe); the chip and state line say it. */
        className={card}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-display font-semibold [overflow-wrap:anywhere]">
            {item.name}
          </p>
          {state ? (
            <Chip tone={state.tone}>{state.words}</Chip>
          ) : (
            <Chip tone="good">New</Chip>
          )}
        </div>
        <PageLink url={item.url} name={item.name} />
        {item.why && (
          <p className="text-sm text-muted-foreground">{item.why}</p>
        )}
        {/* R39: found in place of a near twin the pick left out. */}
        {item.inPlaceOf && (
          <p
            data-testid="curator-in-place-of"
            className="text-sm text-muted-foreground [overflow-wrap:anywhere]"
          >
            In place of “{item.inPlaceOf.name}”, the same dish as “
            {item.inPlaceOf.like}”.
          </p>
        )}
        {/* 62j: the quota of the ask it is held for. */}
        {item.group && (
          <p
            data-testid="curator-group"
            className="text-sm text-muted-foreground"
          >
            Fits “{item.group}”.
          </p>
        )}
        {/* 53e (De4): what the pick said it meets of the ask. */}
        {meetsWords(item.meets, item.misses) && (
          <p
            data-testid="curator-meets"
            className="text-sm text-muted-foreground"
          >
            {meetsWords(item.meets, item.misses)}
          </p>
        )}
        {detail && (
          <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {detail}
          </p>
        )}
        {/* 54a: held under its own slug, taken — said on the
         * card's actions once the review is read. */}
        {item.offerSlug &&
          item.takenBy &&
          item.slug &&
          !item.renamedFrom &&
          !call && (
            <p
              data-testid="curator-taken"
              className="text-sm text-muted-foreground [overflow-wrap:anywhere]"
            >
              {takenWords(item.slug, item.takenBy, item.offerSlug)}
            </p>
          )}
        {item.renamedFrom && item.takenBy && item.slug && (
          <p
            data-testid="curator-renamed"
            className="text-sm text-muted-foreground [overflow-wrap:anywhere]"
          >
            {renamedWords(item.slug, item.renamedFrom, item.takenBy, {
              held: call?.state !== "applied" && !written,
            })}
          </p>
        )}
        {tried && call?.state === "pending" && (
          <p
            data-testid="curator-auto-failed"
            className="border-l-2 border-warning pl-2 text-sm"
          >
            The curator tried to import it from {tried.site}, a preferred
            source, and it failed
            {tried.error ? `: ${tried.error}` : ""}. It waits for you.
          </p>
        )}
        <HeldActions
          call={call}
          name={item.name}
          applyWords="Import"
          appliedWords={
            curator
              ? `${AUTO_APPROVED_WORDS}${renamed ? ` — ${renamed.replace(/^Imported/, "saved")}` : ""}`
              : (renamed ?? "Imported")
          }
          {...(slug
            ? { opened: { href: `/recipe/${slug}`, words: "Open it" } }
            : {})}
          {...(curator && call?.commit ? { commit: call.commit } : {})}
          live={live}
          loaded={review !== undefined || held !== "held"}
          written={written}
          blocked={cardReview.blocked === true || allSending}
          decider={cardDecider}
          stateId={stateId}
          queues
        />
      </li>
    );
  };
  /* 57d (Dd1): a follow-up's new search, and what it was shown before. */
  const again = outcome.followUp;
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="curator-online">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <GroupHeading>
          {again ? "Searched again · " : ""}
          {outcome.proposed.length === 0
            ? /* 53f (Df2): not "none new" when the search found nothing. */
              outcome.searchDown
              ? /* 65a (g03): failed searches say so, as the answer does
                 * (`searchDownWords`, not imported: server code). */
                outcome.searchFailed
                ? outcome.searchEmpty
                  ? "Web search failed or returned nothing"
                  : "Web search failed"
                : "Web search returned nothing"
              : /* 58g (Dg2): results that were mostly no recipe. */
                outcome.searchJunk
                ? "Web search returned no recipe pages"
                : `No new “${outcome.subject}” recipes`
            : written
              ? `Imported ${shown} new`
              : byCurator > 0
                ? `${shown} new · ${byCurator} approved by the curator · ${outcome.proposed.length - byCurator} held for your OK · ${decided - byCurator} decided${queuedCount ? ` · ${queuedCount} queued` : ""}`
                : `${shown} new, held for your OK · ${decided} decided${queuedCount ? ` · ${queuedCount} queued` : ""}`}
        </GroupHeading>
        {outcome.proposed.length > 0 && <SuggestedBy model={model} />}
      </div>
      {outcome.proposed.length > 0 && (
        <ul className="flex flex-col gap-2.5" aria-label="New recipes, held">
          {outcome.proposed.map((item, index) =>
            cardFor(item, found[index], `${prefix}-state-${index}`),
          )}
        </ul>
      )}
      {again && again.shown.length > 0 && (
        /* 57d (Dd5): left out of this search; still yours to decide. */
        <div
          className="flex flex-col gap-2.5"
          data-testid="curator-shown-before"
        >
          <GroupHeading>Shown before · left out of this search</GroupHeading>
          <ul className="flex flex-col gap-2.5" aria-label="Shown before">
            {again.shown.map((item, index) =>
              cardFor(
                item,
                importCallsFor(review, item.url),
                `${prefix}-shown-${index}`,
              ),
            )}
          </ul>
        </div>
      )}
      {!written && (
        <ImportAll
          id={id}
          urls={[
            ...outcome.proposed.map((item) => item.url),
            ...(again?.shown ?? []).map((item) => item.url),
          ]}
          review={review}
          cardReview={cardReview}
          live={live}
          cardsBusy={decider.busy.size > 0}
          onSending={setAllSending}
        />
      )}
      {outcome.close.length > 0 && (
        <>
          <GroupHeading>Close to yours · not counted</GroupHeading>
          <ul className="flex flex-col gap-2.5" aria-label="Close to yours">
            {outcome.close.slice(0, 5).map((item) => (
              <li
                key={item.url}
                data-testid="curator-close-card"
                className={card}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-display font-semibold [overflow-wrap:anywhere]">
                    {item.name}
                  </p>
                  <Chip tone="warn">Close to yours</Chip>
                </div>
                <PageLink url={item.url} name={item.name} />
                <p className="text-sm text-muted-foreground">
                  Like your <YourRecipe {...item.like} />. Not held, and not
                  counted toward the {outcome.count}.
                </p>
                <ImportAnyway
                  name={item.name}
                  url={item.url}
                  {...anywayFor(review, item.url)}
                  disabled={live || cardReview.blocked === true || allSending}
                  onDecide={(decision) => decider.send(decision)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {(outcome.alike?.length ?? 0) > 0 && (
        /* 53e (De1): pages left out as the same dish as a card above. */
        <div
          className="flex flex-col gap-1 text-sm"
          data-testid="curator-alike"
        >
          <p className="font-semibold">The same dish as one above, left out:</p>
          <ul className="flex flex-col gap-1">
            {outcome.alike?.slice(0, 5).map((item) => (
              <li key={item.url} className="[overflow-wrap:anywhere]">
                {item.name}, like “{item.like.name}” from {item.like.site}
                {item.by
                  ? `. In its place: “${item.by.name}”.`
                  : item.looked
                    ? ". I looked for another in its place and found none that fits."
                    : ""}{" "}
                <PageLink url={item.url} name={item.name} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {(outcome.offAsk?.length ?? 0) > 0 && (
        /* 63c: pages read that are not what was asked for, each with why. */
        <div
          className="flex flex-col gap-1 text-sm"
          data-testid="curator-off-ask"
        >
          <p className="font-semibold">Not what you asked for, left out:</p>
          <ul className="flex flex-col gap-1">
            {outcome.offAsk?.slice(0, 5).map((item) => (
              <li key={item.url} className="[overflow-wrap:anywhere]">
                {item.name}: {item.why}.{" "}
                <PageLink url={item.url} name={item.name} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {outcome.had.length > 0 && (
        <p className="text-sm" data-testid="curator-had">
          <span className="font-semibold">Already yours: </span>
          {outcome.had.slice(0, 5).map((item, index) => (
            <span key={item.url}>
              {index > 0 ? ", " : ""}
              <YourRecipe slug={item.slug} name={item.name ?? item.slug} />
            </span>
          ))}
          .
        </p>
      )}
      {(outcome.yours?.length ?? 0) > 0 && (
        <p className="text-sm" data-testid="curator-you-have">
          <span className="font-semibold">You have: </span>
          {outcome.yours?.slice(0, 5).map((item, index) => (
            <span key={item.slug}>
              {index > 0 ? ", " : ""}
              <YourRecipe {...item} />
            </span>
          ))}
          {(outcome.yours?.length ?? 0) > 5 ? ", …" : ""}.
        </p>
      )}
    </div>
  );
}

/** A recipe of yours as a mine card: its verdict, why, Open, Add to list. */
function MineCard({
  slug,
  name,
  why,
  tone,
  verdict,
  shopping,
}: {
  slug: string;
  name: string;
  why?: string;
  tone: Tone;
  verdict: string;
  shopping?: CuratorShopping;
}) {
  return (
    <li data-testid="curator-mine-card" data-slug={slug} className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-display font-semibold [overflow-wrap:anywhere]">
          {name}
        </p>
        <Chip tone={tone}>{verdict}</Chip>
      </div>
      {why && <p className="text-sm text-muted-foreground">{why}</p>}
      <div className="flex flex-wrap items-start gap-2 pt-1">
        <Button asChild size="sm" variant="outline" className="min-h-8">
          <Link href={`/recipe/${slug}`} aria-label={`Open ${name}`}>
            Open
          </Link>
        </Button>
        {shopping && (
          <AddRecipeToList
            recipe={slug}
            name={name}
            add={shopping.add}
            {...(shopping.createList
              ? { createList: shopping.createList }
              : {})}
            {...(shopping.lists ? { lists: shopping.lists } : {})}
            label="Add to shopping list"
          />
        )}
      </div>
    </li>
  );
}

/** How many near misses the cards show, as the answer does (51b's). */
const NEAR_MISSES = 5;

/**
 * mine (51d, D9): the judge's Fits, Maybe and "Close, but no" — each card
 * with its why, Open, and "Add to shopping list" (50d's picker). Nothing is
 * held: the run only read.
 */
function MineResults({
  outcome,
  shopping,
}: {
  outcome: MineOutcome;
  shopping?: CuratorShopping;
}) {
  const reasons = outcome.reasons ?? {};
  const cards = (slugs: string[], tone: Tone, verdict: string) =>
    slugs.map((slug) => (
      <MineCard
        key={slug}
        slug={slug}
        name={reasons[slug]?.name ?? slug}
        {...(reasons[slug]?.why ? { why: reasons[slug].why } : {})}
        tone={tone}
        verdict={verdict}
        {...(shopping ? { shopping } : {})}
      />
    ));
  const checked = outcome.checked;
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="curator-mine">
      <GroupHeading>
        {outcome.fit.length > 0
          ? `${outcome.fit.length} that fit`
          : "None clearly fits"}
        {checked !== undefined ? ` · read ${checked}` : ""}
      </GroupHeading>
      {outcome.fit.length > 0 && (
        <ul className="flex flex-col gap-2.5" aria-label="Fits">
          {cards(outcome.fit, "good", "Fits")}
        </ul>
      )}
      {outcome.maybe.length > 0 && (
        <>
          <GroupHeading>Maybe</GroupHeading>
          <ul className="flex flex-col gap-2.5" aria-label="Maybe">
            {cards(outcome.maybe, "warn", "Maybe")}
          </ul>
        </>
      )}
      {outcome.no.length > 0 && (
        <>
          <GroupHeading>Close, but no</GroupHeading>
          <ul className="flex flex-col gap-2.5" aria-label="Close, but no">
            {cards(outcome.no.slice(0, NEAR_MISSES), "bad", "No")}
          </ul>
        </>
      )}
      {outcome.unjudged.length > 0 && (
        <p className="text-sm" data-testid="curator-unjudged">
          <span className="font-semibold">Not judged: </span>
          {outcome.unjudged.slice(0, 10).map((slug, index) => (
            <span key={slug}>
              {index > 0 ? ", " : ""}
              <YourRecipe slug={slug} name={reasons[slug]?.name ?? slug} />
            </span>
          ))}
          .
        </p>
      )}
    </div>
  );
}

/** "×1/4 · 2 servings · it makes 8", or the yield that isn't servings. */
function itemNotes(item: PlanOutcome["items"][number]): string[] {
  const notes: string[] = [];
  if (item.how === "named") notes.push("named in your ask");
  if (item.servings) {
    notes.push(`${item.servings} serving${item.servings === 1 ? "" : "s"}`);
    if (item.yieldHow) {
      notes.push(
        `${item.yieldHow}${item.yieldEstimate ? " (an estimate)" : ""}`,
      );
    } else if (item.yields) notes.push(`it makes ${item.yields}`);
    else if (item.yieldText) {
      notes.push(
        `its yield, “${item.yieldText}”, isn't in servings: not scaled`,
      );
    } else if (!item.scale) notes.push("its yield doesn't say how many");
  }
  return notes;
}

/** "Thursday, November 25, 2027", from the plan's date. */
function planDate(date: string | undefined): string | undefined {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return undefined;
  const day = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  return day.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * plan (51d): the held meal plan as one card — its name, tags and date,
 * each dish with its label, scale and notes, the plan's heads-up (a dish
 * it couldn't find, one several recipes answer), and Approve / Skip.
 */
function PlanResult({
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
  outcome: PlanOutcome;
  review?: CuratorReview;
  cardReview: CardReview;
  held: Held;
  model: string;
  live: boolean;
  headsUps: string[];
  known: LinkKnown;
  shopping?: CuratorShopping;
}) {
  const decider = useDecide(id, cardReview);
  const stateId = useId();
  const written = held === "written";
  const call = planCallFor(review, outcome);
  const state = call
    ? decidedWords(call, "Saved")
    : written
      ? { tone: "done" as const, words: "Saved" }
      : undefined;
  const date = planDate(outcome.date);
  /* 57c: saved under a name the person gave, it is said by that name. */
  const saved = call?.savedAs;
  const renamed = saved !== undefined && saved.name !== outcome.name;
  if (!outcome.proposed) {
    return (
      <div
        className="flex min-w-0 flex-col gap-3"
        data-testid="curator-plan-result"
      >
        <GroupHeading>No plan to hold</GroupHeading>
        <HeadsUpCallout notes={headsUps} model={model} known={known} />
      </div>
    );
  }
  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      data-testid="curator-plan-result"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <GroupHeading>
          {written ? "Made the meal plan" : "A meal plan, held for your OK"}
        </GroupHeading>
        <SuggestedBy model={model} />
      </div>
      <article
        data-testid="curator-plan-card"
        data-state={call?.state ?? (written ? "written" : "none")}
        aria-labelledby={`${stateId}-name`}
        className={cn(card, "gap-3 p-4")}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p
            id={`${stateId}-name`}
            data-testid="curator-plan-title"
            className="font-display text-lg font-bold [overflow-wrap:anywhere]"
          >
            {saved?.name ?? outcome.name}
          </p>
          {state ? (
            <Chip tone={state.tone}>{state.words}</Chip>
          ) : (
            <Chip tone="good">Held</Chip>
          )}
        </div>
        {call?.state === "pending" && call.supersededBy && (
          /* 58e2 review 2: a follow-up planned it again; it keeps its Save,
           * and a review saves one of the two. */
          <p
            data-testid="curator-plan-superseded"
            className="border-l-2 border-border pl-2 text-sm [overflow-wrap:anywhere]"
          >
            Older version — planned again in a later follow-up. Save one of the
            two: saving both is refused.
          </p>
        )}
        {(outcome.tags.length > 0 || date) && (
          <p className="text-sm text-muted-foreground">
            {outcome.tags.length > 0 ? `Tagged ${outcome.tags.join(", ")}` : ""}
            {outcome.tags.length > 0 && date ? " · " : ""}
            {date ? `for ${date}` : ""}
          </p>
        )}
        {outcome.days ? (
          <PlanDaysCard days={outcome.days} />
        ) : (
          <ol
            className="flex flex-col divide-y divide-border"
            aria-label="Its dishes"
          >
            {outcome.items.map((item) => {
              const notes = itemNotes(item);
              return (
                <li
                  key={`${item.label}:${item.slug}`}
                  data-testid="curator-plan-item"
                  data-slug={item.slug}
                  className="grid grid-cols-[minmax(4.5rem,auto)_minmax(0,1fr)] gap-x-3 py-2 first:pt-0 last:pb-0"
                >
                  <span className="font-mono text-xs leading-6 uppercase tracking-wider text-muted-foreground">
                    {item.label}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm">
                      <Link
                        href={`/recipe/${item.slug}`}
                        className="font-semibold underline-offset-2 hover:underline"
                      >
                        {item.name ?? item.slug}
                      </Link>
                      {item.scale ? (
                        <span
                          data-testid="curator-plan-scale"
                          className="ml-1.5 font-mono text-xs"
                        >
                          ×{item.scale}
                        </span>
                      ) : null}
                    </span>
                    {notes.length > 0 && (
                      <span
                        data-testid="curator-plan-notes"
                        className="text-xs text-muted-foreground"
                      >
                        {notes.join(" · ")}
                      </span>
                    )}
                    {item.why && (
                      <span className="text-xs text-muted-foreground">
                        {item.why}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        <HeadsUpCallout
          notes={withoutDaysNotes(headsUps, outcome.days)}
          model={model}
          known={known}
        />
        <HeldActions
          call={call}
          name={outcome.name}
          applyWords="Approve"
          appliedWords={renamed ? `Saved as “${saved.name}”` : "Saved"}
          {...((saved?.slug ?? outcome.slug)
            ? {
                opened: {
                  href: `/group/${saved?.slug ?? outcome.slug}`,
                  words: "Open the plan",
                },
              }
            : {})}
          named={{ suggested: outcome.name }}
          live={live}
          loaded={review !== undefined || held !== "held"}
          written={written}
          blocked={cardReview.blocked === true}
          decider={decider}
          stateId={stateId}
        />
        <PlanToList
          plan={
            saved ??
            (written ? { slug: outcome.slug, name: outcome.name } : undefined)
          }
          {...(shopping ? { shopping } : {})}
        />
      </article>
    </div>
  );
}

/** 54c: each intent's heading, as the card group says it. */
const CHANGE_HEADINGS: Readonly<
  Record<
    ChangesOutcome["kind"],
    { held: string; written: string; none: string }
  >
> = {
  homepage: {
    held: "The homepage, held for your OK",
    written: "Changed the homepage",
    none: "Nothing to put on the homepage",
  },
  pantry: {
    held: "What's on hand, held for your OK",
    written: "Changed what's on hand",
    none: "Nothing to change on hand",
  },
  shopping: {
    held: "The shopping list, held for your OK",
    written: "Changed the shopping list",
    none: "Nothing to change on the list",
  } /* 55c: a dish off a named plan. */,
  plan: {
    held: "The meal plan, held for your OK",
    written: "Changed the meal plan",
    none: "Nothing to change on the plan",
  },
};

/** 54c: one held change as a card — its words, what it names, Save / Skip. */
function ChangeCard({
  id,
  change,
  review,
  cardReview,
  held,
  live,
}: {
  id: string;
  change: HeldChange;
  review?: CuratorReview;
  cardReview: CardReview;
  held: Held;
  live: boolean;
}) {
  const decider = useDecide(id, cardReview);
  const stateId = useId();
  const written = held === "written";
  const call = changeCallFor(review, change);
  const state = call
    ? decidedWords(call, "Saved")
    : written
      ? { tone: "done" as const, words: "Saved" }
      : undefined;
  return (
    <li
      data-testid="curator-change-card"
      data-tool={change.tool}
      data-state={call?.state ?? (written ? "written" : "none")}
      aria-labelledby={`${stateId}-words`}
      className={card}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p
          id={`${stateId}-words`}
          className="font-display font-semibold [overflow-wrap:anywhere]"
        >
          {change.words}
        </p>
        {state ? (
          <Chip tone={state.tone}>{state.words}</Chip>
        ) : (
          <Chip tone="good">Held</Chip>
        )}
      </div>
      {change.items && change.items.length > 0 && (
        <ul
          data-testid="curator-change-items"
          aria-label="What it changes"
          className="flex flex-col gap-0.5 text-sm text-muted-foreground"
        >
          {change.items.slice(0, 12).map((item, index) => (
            <li key={`${index}:${item}`} className="[overflow-wrap:anywhere]">
              {item}
            </li>
          ))}
          {change.items.length > 12 && (
            <li>and {change.items.length - 12} more</li>
          )}
        </ul>
      )}
      <HeldActions
        call={call}
        name={change.words}
        applyWords="Save"
        appliedWords="Saved"
        {...(change.href
          ? {
              opened: {
                href: change.href,
                words: change.hrefWords ?? "Open it",
              },
            }
          : {})}
        live={live}
        loaded={review !== undefined || held !== "held"}
        written={written}
        blocked={cardReview.blocked === true}
        decider={decider}
        stateId={stateId}
        {...(call?.waitsFor
          ? {
              waitsFor: `Save the plan${call.waitsFor.name ? ` “${call.waitsFor.name}”` : ""} first. This puts it on the list as you save it.`,
            }
          : {})}
      />
    </li>
  );
}

/**
 * The calls "Save all" applies (56a): each change's call still pending —
 * but never both of 56c's two choices for one change ("Replace X" or "Save
 * as a new plan"), which `applyReview` refuses whole: a call whose
 * `alternativeTo` is also in the batch is left for its row to decide.
 */
export function saveAllCalls(
  changes: readonly Pick<HeldChange, "call">[],
  review: CuratorReview | undefined,
): string[] {
  const pending = changes.flatMap((change) => {
    const call = changeCallFor(review, change);
    /* One that waits for another card's Save is saved after it. */
    return call?.state === "pending" && !call.waitsFor ? [call] : [];
  });
  const ids = new Set(pending.map((call) => call.id));
  /* 58e2 review 2: of two versions of one plan, the newer. */
  const older = new Set(
    pending.flatMap((call) =>
      call.held.supersedes ? [call.held.supersedes.call] : [],
    ),
  );
  return pending
    .filter((call) => {
      const first = call.held.alternativeTo;
      return (
        (!first || first === call.id || !ids.has(first)) && !older.has(call.id)
      );
    })
    .map((call) => call.id);
}

/**
 * 56a: "Save all" for a list of held changes — one review POST with every
 * call still pending (`applyReview` takes a subset: what a row decided
 * first is left out). While it saves the rows wait, and while a row saves
 * it waits. Its status line (`SaveAll`) says what it saved and takes focus
 * once that has rendered: a counter (`answered`) and an effect, as 55a's
 * review status does, never a frame after the await.
 */
function useSaveAll(
  id: string,
  changes: readonly Pick<HeldChange, "call">[],
  review: CuratorReview | undefined,
  cardReview: CardReview,
) {
  const [saving, setSaving] = useState(false);
  const [rowsBusy, setRowsBusy] = useState(0);
  const [error, setError] = useState<string>();
  const [said, setSaid] = useState("");
  const [answered, setAnswered] = useState(0);
  const pending = saveAllCalls(changes, review);
  const { onReviewed, onFailed, onBusy, blocked } = cardReview;
  const rowReview: CardReview = {
    onReviewed,
    ...(onFailed ? { onFailed } : {}),
    blocked: blocked === true || saving,
    onBusy: (busy) => {
      setRowsBusy((before) => Math.max(0, before + (busy ? 1 : -1)));
      onBusy?.(busy);
    },
  };
  const saveAll = async () => {
    const calls = pending;
    if (calls.length === 0) return;
    setSaving(true);
    onBusy?.(true);
    setError(undefined);
    try {
      const answer = await postReview(
        id,
        calls.map((call) => ({ call, apply: true })),
      );
      if ("error" in answer) {
        setError(answer.error);
        onFailed?.();
        return;
      }
      const decided = answer.review.calls.filter((call) =>
        calls.includes(call.id),
      );
      const count = (state: CuratorReviewCall["state"]) =>
        decided.filter((call) => call.state === state).length;
      const words = [
        count("applied") ? `Saved ${count("applied")}` : "",
        count("failed") ? `${count("failed")} failed` : "",
      ]
        .filter(Boolean)
        .join(", ");
      /* 56a review: a reply that decided none of them still says so. */
      setSaid(words ? `${words}.` : "Nothing saved.");
      setAnswered((before) => before + 1);
      onReviewed(answer.review);
    } finally {
      setSaving(false);
      onBusy?.(false);
    }
  };
  return {
    pending,
    saving,
    busy: saving || rowsBusy > 0 || blocked === true,
    error,
    said,
    answered,
    saveAll,
    rowReview,
  };
}

/** 56a: the list's "Save all" and the line that says what it saved. */
function SaveAll({
  all,
  live,
  inPart = false,
}: {
  all: ReturnType<typeof useSaveAll>;
  live: boolean;
  /** 56b: one part of a compound ask's — it saves that part's alone. */
  inPart?: boolean;
}) {
  const left = all.pending.length;
  /* 56a review: one page may show several runs' "Save all"; each says
   * which changes it saves. */
  const describedBy = useId();
  const statusRef = useRef<HTMLParagraphElement>(null);
  const { answered } = all;
  useEffect(() => {
    if (answered > 0) statusRef.current?.focus();
  }, [answered]);
  return (
    <div className="flex flex-col gap-2" data-testid="curator-save-all">
      <p
        ref={statusRef}
        tabIndex={-1}
        role="status"
        data-testid="curator-save-all-status"
        className="text-sm font-semibold empty:hidden"
      >
        {all.said}
      </p>
      {all.error && (
        <p role="alert" className="border-l-2 border-destructive pl-2 text-sm">
          {all.error}
        </p>
      )}
      {left > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
          <Button
            type="button"
            className="min-h-11"
            disabled={live || all.busy}
            aria-describedby={describedBy}
            onClick={() => void all.saveAll()}
          >
            {all.saving
              ? "Saving…"
              : inPart
                ? "Save all in this part"
                : "Save all"}
          </Button>
          <span
            id={describedBy}
            className="min-w-0 flex-1 basis-60 text-xs text-muted-foreground"
          >
            {left === 1
              ? `Saves the one change still held${inPart ? " in this part" : ""}.`
              : `Saves the ${left} changes still held${inPart ? " in this part" : ""}.`}{" "}
            Each is its own commit: undo any of them from Git.
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * 54c: the homepage, what's on hand and the shopping list — each held
 * change a card with Save / Skip, then what the run only read: "What can I
 * make?" (can make, one short, buy next) or a list as it stands.
 */
function ChangesResult({
  id,
  outcome,
  review,
  cardReview,
  held,
  model,
  live,
  inPart = false,
}: {
  id: string;
  outcome: ChangesOutcome;
  review?: CuratorReview;
  cardReview: CardReview;
  held: Held;
  model: string;
  live: boolean;
  /** 56b: one part of a compound ask's. */
  inPart?: boolean;
}) {
  const made = outcome.changes.filter((change) => change.proposed);
  const replaces = listReplacedOf(outcome);
  const headings = CHANGE_HEADINGS[outcome.kind];
  const read = outcome.makeable ?? outcome.shown;
  /* 56a: two or more held changes are one list with "Save all". */
  const all = useSaveAll(id, made, review, cardReview);
  const several = made.length >= 2 && held === "held";
  const rowReview = several ? all.rowReview : cardReview;
  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      data-testid="curator-changes"
      data-kind={outcome.kind}
    >
      {replaces && (
        <ReplaceListCard
          id={id}
          replaced={replaces}
          {...(review ? { review } : {})}
          cardReview={cardReview}
          held={held}
          model={model}
          live={live}
        />
      )}
      {(made.length > 0 || !read) && !replaces && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <GroupHeading>
            {outcome.lines !== undefined && made.length === 0
              ? "Nothing changed"
              : made.length === 0
                ? headings.none
                : held === "written"
                  ? headings.written
                  : headings.held}
          </GroupHeading>
          {made.length > 0 && <SuggestedBy model={model} />}
        </div>
      )}
      {/* 57a (Da13): an ask of several lines that held nothing says why
          here, where the cards are, not only in the folded answer. */}
      {outcome.lines !== undefined && made.length === 0 && (
        <div data-testid="curator-lines-note" className="flex flex-col gap-1">
          {outcome.notes.map((note) => (
            <p key={note} className="text-sm [overflow-wrap:anywhere]">
              {note}
            </p>
          ))}
        </div>
      )}
      {made.length > 0 && (
        <ul className="flex flex-col gap-2.5" aria-label="Changes, held">
          {made.map((change) => (
            <ChangeCard
              key={change.call}
              id={id}
              change={change}
              {...(review ? { review } : {})}
              cardReview={rowReview}
              held={held}
              live={live}
            />
          ))}
        </ul>
      )}
      {several && <SaveAll all={all} live={live} inPart={inPart} />}
      {outcome.makeable && (
        <section
          data-testid="curator-makeable"
          aria-label="What you can make"
          className={cn(card, "gap-3 p-4")}
        >
          <GroupHeading>
            {outcome.makeable.canMake.length > 0
              ? `You can make ${outcome.makeable.canMake.length}`
              : "Nothing to make yet"}
          </GroupHeading>
          {outcome.makeable.canMake.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm">
              {outcome.makeable.canMake.map((row) => (
                <li key={row.slug}>
                  <Link
                    href={`/recipe/${row.slug}`}
                    className="font-semibold underline-offset-2 hover:underline"
                  >
                    {row.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {outcome.makeable.oneAway.length > 0 && (
            <>
              <GroupHeading>One item short</GroupHeading>
              <ul className="flex flex-col gap-1 text-sm">
                {outcome.makeable.oneAway.map((row) => (
                  <li key={row.slug}>
                    <Link
                      href={`/recipe/${row.slug}`}
                      className="font-semibold underline-offset-2 hover:underline"
                    >
                      {row.name}
                    </Link>
                    {row.missing?.length ? (
                      <span className="text-muted-foreground">
                        {" "}
                        — needs {row.missing.join(", ")}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          )}
          {outcome.makeable.buyNext.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Buy next:{" "}
              {outcome.makeable.buyNext
                .map((each) => `${each.item} (${each.unlocks} more)`)
                .join(", ")}
            </p>
          )}
          <p className="text-sm">
            <Link
              href={outcome.makeable.link}
              className="underline underline-offset-2"
            >
              Open What can I make?
            </Link>
          </p>
        </section>
      )}
      {outcome.shown && (
        <section
          data-testid="curator-shown"
          aria-label={outcome.shown.title}
          className={cn(card, "gap-2 p-4")}
        >
          <GroupHeading>{outcome.shown.title}</GroupHeading>
          {outcome.shown.lines.length > 0 ? (
            <ul className="flex flex-col gap-0.5 text-sm">
              {outcome.shown.lines.map((line, index) => (
                <li
                  key={`${index}:${line}`}
                  className="[overflow-wrap:anywhere]"
                >
                  {line}
                </li>
              ))}
              {outcome.shown.more ? (
                <li className="text-muted-foreground">
                  and {outcome.shown.more} more
                </li>
              ) : null}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing yet.</p>
          )}
          <p className="text-sm">
            <Link
              href={outcome.shown.link}
              className="underline underline-offset-2"
            >
              Open{" "}
              {outcome.kind === "shopping"
                ? "the shopping list"
                : "What can I make?"}
            </Link>
          </p>
        </section>
      )}
    </div>
  );
}

/**
 * 65i2: "get the pernil ready to cook" — a card per recipe: its Before and
 * After part by part (`ReadyParts`), then Save or Skip for its one held
 * `recipe_update`; one already ready says so and holds nothing. A Save
 * after the recipe changed fails, writing nothing (`readyChanged`).
 */
function ReadyRecipeCard({
  id,
  recipe,
  review,
  cardReview,
  held,
  live,
}: {
  id: string;
  recipe: ReadyRecipe;
  review?: CuratorReview;
  cardReview: CardReview;
  held: Held;
  live: boolean;
}) {
  const decider = useDecide(id, cardReview);
  const stateId = useId();
  const call = review?.calls.find((each) => each.id === recipe.call);
  const state = recipe.already
    ? { tone: "plain" as const, words: "Already ready" }
    : call
      ? (decidedWords(call, "Saved") ?? {
          tone: "good" as const,
          words: "Held",
        })
      : { tone: "plain" as const, words: "Not held" };
  return (
    <li
      data-testid="curator-ready-card"
      data-slug={recipe.slug}
      data-state={
        recipe.already
          ? "already"
          : (call?.state ?? (held === "written" ? "unheld" : "none"))
      }
      aria-labelledby={`${stateId}-name`}
      className={cn(card, "gap-3 p-4")}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p
          id={`${stateId}-name`}
          className="font-display text-lg font-bold [overflow-wrap:anywhere]"
        >
          <Link
            href={`/recipe/${recipe.slug}`}
            className="underline-offset-2 hover:underline"
          >
            {recipe.name}
          </Link>
        </p>
        <Chip tone={state.tone}>{state.words}</Chip>
      </div>
      {(recipe.how === "words" || recipe.how === "close") && (
        <p className="text-sm text-muted-foreground">
          I took “{recipe.asked}” to be this recipe.
        </p>
      )}
      {recipe.already ? (
        <p data-testid="curator-ready-already" className="text-sm">
          Already ready to cook — nothing to change, nothing held.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          {call?.state === "applied"
            ? "Saved: the recipe now has the After below."
            : "Nothing has changed yet. Before is the recipe now; After is what Save writes."}
        </p>
      )}
      <ReadyParts recipe={recipe} />
      {!recipe.already &&
        (call || held !== "held" || review !== undefined ? (
          call ? (
            <HeldActions
              call={call}
              name={`${recipe.name}'s update`}
              applyWords="Save"
              appliedWords="Saved"
              opened={{ href: `/recipe/${recipe.slug}`, words: "Open it" }}
              live={live}
              loaded={review !== undefined || held !== "held"}
              written={false}
              blocked={cardReview.blocked === true}
              decider={decider}
              stateId={stateId}
            />
          ) : (
            <p
              id={stateId}
              data-testid="curator-card-state"
              data-state="none"
              className="text-sm text-muted-foreground"
            >
              {held === "written"
                ? "Not written: this run writes as it goes, and a recipe's update waits for your OK on the curator page."
                : recipe.error
                  ? `Not held: ${recipe.error}`
                  : "Not held for review."}
            </p>
          )
        ) : null)}
    </li>
  );
}

function ReadyResult({
  id,
  outcome,
  review,
  cardReview,
  held,
  model,
  live,
  inPart = false,
}: {
  id: string;
  outcome: ReadyOutcome;
  review?: CuratorReview;
  cardReview: CardReview;
  held: Held;
  model: string;
  live: boolean;
  /** 56b: one part of a compound ask's. */
  inPart?: boolean;
}) {
  const changing = outcome.recipes.filter((recipe) => !recipe.already);
  /* 71h (65 i2-02): two or more held updates have 56a's "Save all" too.
   * Each is still its own check and commit: one whose recipe changed since
   * the run fails alone, and its card says so. */
  const updates = outcome.recipes.flatMap(({ call }) =>
    call ? [{ call }] : [],
  );
  const all = useSaveAll(id, updates, review, cardReview);
  const several = updates.length >= 2 && held === "held";
  const rowReview = several ? all.rowReview : cardReview;
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="curator-ready">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <GroupHeading>
          {changing.length === 0
            ? outcome.recipes.length > 0
              ? "Already ready to cook"
              : "Nothing changed"
            : held === "written"
              ? "Ready to cook — not written"
              : "Ready to cook, held for your OK"}
        </GroupHeading>
        {changing.length > 0 && (
          <SuggestedBy model={changing[0].model ?? model} />
        )}
      </div>
      {outcome.recipes.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label="Recipes">
          {outcome.recipes.map((recipe) => (
            <ReadyRecipeCard
              key={recipe.slug}
              id={id}
              recipe={recipe}
              {...(review ? { review } : {})}
              cardReview={rowReview}
              held={held}
              live={live}
            />
          ))}
        </ul>
      )}
      {several && <SaveAll all={all} live={live} inPart={inPart} />}
    </div>
  );
}

/** What every result's cards take, but the outcome and its heads-ups. */
interface ResultProps {
  id: string;
  review?: CuratorReview;
  cardReview: CardReview;
  /** How the run stands on held writes (see `Held`). */
  held: Held;
  model: string;
  live: boolean;
  known: LinkKnown;
  shopping?: CuratorShopping;
}

/**
 * One intent's result as its cards (51d): online's held imports, mine's
 * judged groups, plan's held plan, a list of held changes — a run's, or
 * (56b) one part's of a compound ask.
 */
function OneResult({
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
  again,
  inPart = false,
}: ResultProps & {
  outcome: PartOutcome;
  headsUps: string[];
  /** Under the heads-up: what to do about it (`SearchAgain`). */
  again?: ReactNode;
  inPart?: boolean;
}) {
  return (
    <>
      {(outcome.kind !== "plan" || isChanges(outcome)) && (
        <HeadsUpCallout notes={headsUps} model={model} known={known} />
      )}
      {again}
      {isChanges(outcome) ? (
        <ChangesResult
          id={id}
          outcome={outcome}
          {...(review ? { review } : {})}
          cardReview={cardReview}
          held={held}
          model={model}
          live={live}
          inPart={inPart}
        />
      ) : outcome.kind === "online" ? (
        <OnlineResults
          id={id}
          outcome={outcome}
          {...(review ? { review } : {})}
          cardReview={cardReview}
          held={held}
          model={model}
          live={live}
        />
      ) : outcome.kind === "mine" ? (
        <MineResults outcome={outcome} {...(shopping ? { shopping } : {})} />
      ) : outcome.kind === "ready" ? (
        <ReadyResult
          id={id}
          outcome={outcome}
          {...(review ? { review } : {})}
          cardReview={cardReview}
          held={held}
          model={model}
          live={live}
          inPart={inPart}
        />
      ) : isReplaceOutcome(outcome) ? (
        /* 56c: "replace my X plan with …": Before/After, two choices. */
        <ReplacePlanResult
          id={id}
          outcome={outcome}
          {...(review ? { review } : {})}
          cardReview={cardReview}
          held={held}
          model={model}
          live={live}
          headsUps={headsUps}
          known={known}
          {...(shopping ? { shopping } : {})}
        />
      ) : (
        <PlanResult
          id={id}
          outcome={outcome}
          {...(review ? { review } : {})}
          cardReview={cardReview}
          held={held}
          model={model}
          live={live}
          headsUps={headsUps}
          known={known}
          {...(shopping ? { shopping } : {})}
        />
      )}
    </>
  );
}

/** "Give me a plan for 8": a part's words as its heading. */
const asHeading = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/**
 * 56b: one part of a compound ask — its number and words, what it carried
 * from an earlier part, then its own cards (`OneResult`), whose Save and
 * Skip decide its calls alone.
 */
function PartCard({
  part,
  index,
  review: whole,
  ...props
}: ResultProps & { part: OutcomePart; index: number }) {
  const headingId = useId();
  const { headsUps } = splitHeadsUp(part.text);
  /* Review 5: this part's calls alone, to show and to post. */
  const review = partReview(whole, part);
  return (
    <li
      data-testid="curator-part"
      data-part={index + 1}
      data-intent={part.intent}
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-3.5"
    >
      <h3 id={headingId} className="flex min-w-0 flex-col gap-0.5">
        <span className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Part {index + 1} · {INTENT_LABELS[part.intent]}
        </span>{" "}
        <span className="font-display text-base font-bold [overflow-wrap:anywhere]">
          {asHeading(part.ask)}
        </span>
      </h3>
      {part.carried && part.carried.length > 0 && (
        <p
          data-testid="curator-part-carried"
          className="text-sm text-muted-foreground"
        >
          From earlier in your ask: {part.carried.join("; ")}.
        </p>
      )}
      <CardHeadingLevel.Provider value="h4">
        <OneResult
          {...props}
          {...(review ? { review } : {})}
          outcome={part.outcome}
          headsUps={headsUps}
          inPart
        />
      </CardHeadingLevel.Provider>
    </li>
  );
}

/** 56b: a compound ask's parts, each its own card, in the ask's order. */
function PartsResult({
  outcome,
  ...props
}: ResultProps & { outcome: PartsOutcome }) {
  const count = outcome.parts.length;
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="curator-parts">
      <p className="text-sm">
        I read {count} things in your ask. Each is held on its own: saving or
        skipping one leaves the {count === 2 ? "other" : "others"} as{" "}
        {count === 2 ? "it is" : "they are"}.
      </p>
      <ol aria-label="The parts of your ask" className="flex flex-col gap-4">
        {outcome.parts.map((part, index) => (
          <PartCard
            key={`${index}:${part.ask}`}
            {...props}
            part={part}
            index={index}
          />
        ))}
      </ol>
    </div>
  );
}

/**
 * The result of an intent's plan as cards (51d), per outcome kind: online's
 * held imports, mine's judged groups, plan's held plan — and (56b) a
 * compound ask's parts, each its own card. Every change a card makes goes
 * through the review API, one call at a time, marked as the model's —
 * nothing applies on its own, but for the one exception Roger approved
 * (53b, w02): an online pick from a preferred source the curator imported
 * itself at the end of its run, which its card marks "Imported — preferred
 * source, approved by the curator", with its commit and Undo in Git.
 */
export function ResultCards({
  outcome,
  headsUps,
  again,
  shopping: given,
  ...rest
}: ResultProps & {
  outcome: IntentOutcome;
  /** Shown under the heads-up of a run with one ask. */
  again?: ReactNode;
  /** The answer's heads-ups (the plan's go on its card; a part's on its own). */
  headsUps: string[];
}) {
  const shopping = withPlansOf(given, rest.review);
  const props = { ...rest, ...(shopping ? { shopping } : {}) };
  return (
    <section
      aria-label="Results"
      data-testid="curator-results"
      data-kind={outcome.kind}
      className="flex min-w-0 flex-col gap-4"
    >
      {outcome.kind === "parts" ? (
        <PartsResult {...props} outcome={outcome} />
      ) : (
        <OneResult
          {...props}
          outcome={outcome}
          headsUps={headsUps}
          {...(again ? { again } : {})}
        />
      )}
    </section>
  );
}
