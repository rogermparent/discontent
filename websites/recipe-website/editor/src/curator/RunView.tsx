"use client";

import Link from "next/link";
import { ChevronDown, Cloud } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import {
  changeCount,
  changesToShow,
  runChanges,
} from "recipe-editor/controller/agent/changes";
import {
  buildConversation,
  claudeModelName,
  costText,
  stopWords,
  tokenText,
  type Conversation,
} from "recipe-editor/controller/agent/conversation";
import type {
  CuratorModelOption,
  CuratorRunChanges,
} from "recipe-editor/controller/agent/curator";
import type { CuratorReview } from "recipe-editor/controller/agent/review";
import type { AgentJobResult } from "recipe-editor/controller/agent/job";
import type {
  AgentIntent,
  IntentChoice,
} from "recipe-editor/controller/agent/intents/guess";
import type { IntentOutcome } from "recipe-editor/controller/agent/intents";
import {
  currentStep,
  hasLivePlan,
  planProgress,
  type PlanStepView,
} from "recipe-editor/controller/agent/planSteps";
import {
  AUTO_IMPORTS_EXCEPT,
  askSegments,
  callCount,
  didLines,
  foundRecipes,
  importedUrls,
  segmentAnswer,
  splitHeadsUp,
  type AskSegment,
} from "recipe-editor/controller/agent/runSummary";
import { dollarText } from "recipe-editor/controller/llm/cost";
import {
  checkBuilt,
  intentFor,
  type AskSpec,
} from "recipe-editor/controller/agent/askComposer";
import { ContinueWithClaude } from "./ContinueWithClaude";
import type { TranscriptEnd } from "recipe-editor/controller/agent/transcript";
import {
  describeWaiting,
  durationText,
} from "recipe-editor/controller/jobs/timeline";
import type { JobRecord } from "recipe-editor/controller/jobs/views";
import { requestCancel } from "@/jobs/useJobPoll";
import { refreshWaitingCount } from "@/pwa/waitingCount";
import { conversationUrls } from "recipe-editor/controller/agent/nearMiss";
import { ChangesCard } from "./ChangesCard";
import { CuratorMarkdown } from "./CuratorMarkdown";
import { hostsOf, siteSlugsOf, type LinkKnown } from "./links";
import { PromptForm } from "./PromptForm";
import { IntentRow, settledLine } from "./IntentRow";
import { PlanSteps } from "./PlanSteps";
import { ReviewPanel, useReview } from "./ReviewPanel";
import {
  cardCallIds,
  ResultCards,
  type CuratorShopping,
  type Held,
} from "./ResultCards";
import {
  BudgetMeter,
  DidList,
  FoundRecipes,
  HeadsUpCallout,
  StageStrip,
  type Stage,
} from "./RunParts";
import { useHydrated, When } from "./time";
import { ToolRows } from "./ToolRows";
import { ReviewNotes } from "./ReviewNotes";
import { WishChips, type WishToSend } from "./WishChips";
import { WorkLog, type WorkTone } from "./WorkLog";
import { outcomeWishes } from "recipe-editor/controller/agent/wishes";
import type { AgentRunPoll } from "./useAgentRun";

function capitalized(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/** "3 of 40 turns · 2 tool calls · 12 s · 4.2k in, 310 out · about $0.42". */
export function runNumbers({
  turns,
  maxTurns,
  toolCalls,
  durationMs,
  end,
}: {
  turns: number;
  maxTurns?: number;
  toolCalls: number;
  durationMs?: number;
  end?: Pick<TranscriptEnd, "usage" | "costEstimate" | "maxCostUsd">;
}): string[] {
  const parts = [
    maxTurns
      ? `${turns} of ${maxTurns} turns`
      : `${turns} ${turns === 1 ? "turn" : "turns"}`,
    `${toolCalls} ${toolCalls === 1 ? "tool call" : "tool calls"}`,
  ];
  if (durationMs !== undefined) parts.push(durationText(durationMs));
  if (end) {
    const input =
      end.usage.inputTokens +
      end.usage.cacheReadTokens +
      end.usage.cacheWriteTokens;
    parts.push(
      `${tokenText(input)} tokens in, ${tokenText(end.usage.outputTokens)} out`,
    );
    if (end.costEstimate !== undefined) {
      /* 46d: beside the run's cost budget, when it had one — "about $0.42
       * (cap $1.00)": an estimate, and a turn can carry it a little past. */
      parts.push(
        end.maxCostUsd !== undefined
          ? `${costText(end.costEstimate)} (cap ${dollarText(end.maxCostUsd)})`
          : costText(end.costEstimate),
      );
    }
  }
  return parts;
}

/** The one line the status region says: it changes with the turn, not per call. */
function statusLine(
  poll: AgentRunPoll,
  conversation: Conversation,
  meta: JobRecord | undefined,
  /** 51d: an intent's plan, its step running now — said here, the page's one live line. */
  step?: PlanStepView,
): string {
  if (!poll.loaded) return "Opening the run…";
  if (poll.live) {
    if (meta?.status === "queued") {
      return meta.waiting
        ? `${capitalized(describeWaiting(meta.waiting))}.`
        : "Waiting to start…";
    }
    if (step) return `Working: ${step.title.toLowerCase()}…`;
    return conversation.turns === 0
      ? "Working: the first turn…"
      : `Working: ${conversation.turns} ${conversation.turns === 1 ? "turn" : "turns"} so far…`;
  }
  return stopWords(conversation.end, {
    status: meta?.status,
    failure: meta?.error?.message,
  });
}

/**
 * The changes route, read again whenever what the client sees written
 * changes (a new write's result arrived, a Save) and once the run ends.
 */
function useRunChanges(
  id: string | undefined,
  key: string,
  enabled: boolean,
  /** The run a follow-up continues: its card stays until the new one's lands. */
  carryFrom?: string,
): CuratorRunChanges | undefined {
  const [state, setState] = useState<{
    id: string;
    changes: CuratorRunChanges;
  }>();
  useEffect(() => {
    if (!id || !enabled) return;
    const controller = new AbortController();
    fetch(`/api/agent/${encodeURIComponent(id)}/changes`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) =>
        response.ok
          ? (response.json() as Promise<CuratorRunChanges>)
          : undefined,
      )
      .then((changes) => {
        if (changes && !controller.signal.aborted) setState({ id, changes });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [id, key, enabled]);
  return state && (state.id === id || (!!carryFrom && state.id === carryFrom))
    ? state.changes
    : undefined;
}

/** A model id as the page names it: "Claude Sonnet 5", "qwen3:8b". */
function modelName(conversation: Conversation): string {
  const start = conversation.start;
  if (!start) return "The curator";
  return start.api === "anthropic" ? claudeModelName(start.model) : start.model;
}

/** What `Segment`'s two halves share: an ask's answer, read once. */
function readAnswer(segment: AskSegment) {
  const answer = segmentAnswer(segment);
  return { answer, ...splitHeadsUp(answer) };
}

/**
 * One ask and what it came back with (variant B; 66c, the results half):
 * a follow-up's own words, the model's heads-up as a callout, its answer,
 * and — the newest ask's — the recipes it found as Import buttons. What it
 * did to get there is the work log's (`SegmentLog`), under the results.
 */
function SegmentResult({
  segment,
  first,
  newest,
  live,
  model,
  known,
  origin,
  conversation,
  onImportAll,
  following,
  cards = false,
}: {
  segment: AskSegment;
  first: boolean;
  newest: boolean;
  live: boolean;
  model: string;
  known: LinkKnown;
  origin?: string;
  conversation: Conversation;
  onImportAll: (urls: string[]) => void;
  following: boolean;
  /**
   * 51d: an intent's plan shows its result as cards: the answer in words
   * is folded away, and its heads-up and found pages are the cards' own.
   */
  cards?: boolean;
}) {
  const { answer, headsUps, rest } = readAnswer(segment);
  const found =
    newest && !cards
      ? foundRecipes(answer, {
          hosts: known.hosts,
          ...(origin ? { origin } : {}),
          imported: importedUrls(conversation),
        })
      : [];
  /* The first ask is the title (its pick-up note is a follow-up's): with
   * nothing back yet it has no item at all. */
  if (first && !rest && headsUps.length === 0 && found.length === 0) {
    return null;
  }
  return (
    <li className="flex min-w-0 flex-col gap-4" data-testid="curator-segment">
      {!first && segment.ask.pickUp && (
        /* 62i: the same ask again, picked up on Claude after a full GPU. */
        <p
          data-testid="curator-picked-up"
          className="flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <Cloud aria-hidden className="size-3.5 shrink-0" />
          Continued with {model}: the GPU had no room for the local model.
        </p>
      )}
      {!first && (
        <p
          data-testid="curator-ask"
          className="ml-auto max-w-[min(100%,36rem)] rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]"
        >
          <span className="sr-only">
            {segment.ask.pickUp ? "Asked again: " : "You followed up: "}
          </span>
          {segment.ask.text}
        </p>
      )}
      {!cards && (
        <HeadsUpCallout notes={headsUps} model={model} known={known} />
      )}
      {rest && cards && (
        <details data-testid="curator-answer-words" className="min-w-0 text-sm">
          <summary className="inline-flex min-h-6 cursor-pointer items-center text-muted-foreground underline underline-offset-2">
            The answer in words
          </summary>
          <div data-testid="curator-answer" className="mt-2 min-w-0">
            <CuratorMarkdown known={known}>{rest}</CuratorMarkdown>
          </div>
        </details>
      )}
      {rest && !cards && (
        <div data-testid="curator-answer" className="min-w-0">
          <p className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">
            {model}
          </p>
          <CuratorMarkdown known={known}>{rest}</CuratorMarkdown>
        </div>
      )}
      {found.length > 0 && !live && (
        <FoundRecipes
          found={found}
          busy={following}
          onImportAll={() => onImportAll(found.map((recipe) => recipe.url))}
        />
      )}
    </li>
  );
}

/**
 * What one ask did (variant B's "What it did"; 66c, the work log's half):
 * in plain words, with the raw calls a click away, and how it ended.
 * Headed by the ask's own words when the conversation has several.
 */
function SegmentLog({
  segment,
  newest,
  live,
  known,
  several,
}: {
  segment: AskSegment;
  newest: boolean;
  live: boolean;
  known: LinkKnown;
  /** More than one ask: each log says whose it is. */
  several: boolean;
}) {
  const [open, setOpen] = useState(false);
  const callsId = useId();
  /* 57b (Db8): a run that imports from the preferred sources itself says so. */
  const lines = didLines(segment.turns, {
    autoImports: segment.ask.autoImports === true,
  });
  const calls = callCount(segment.turns);
  let lastWithTools = -1;
  segment.turns.forEach((turn, index) => {
    if (turn.tools.length + turn.serverTools.length > 0) lastWithTools = index;
  });
  if (lines.length === 0 && calls === 0 && !segment.end) return null;
  return (
    <li
      className="flex min-w-0 flex-col gap-2"
      data-testid="curator-segment-log"
    >
      {(lines.length > 0 || calls > 0) && (
        <section
          aria-label="What it did"
          data-testid="curator-did-panel"
          className="flex min-w-0 flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold [overflow-wrap:anywhere]">
              {several ? (
                <>What it did for “{segment.ask.text}”</>
              ) : (
                "What it did"
              )}
            </h3>
            {calls > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-8"
                aria-expanded={open}
                aria-controls={callsId}
                onClick={() => setOpen((value) => !value)}
              >
                {open ? "Hide" : "Show"} the {calls}{" "}
                {calls === 1 ? "tool call" : "tool calls"}
                <ChevronDown
                  aria-hidden
                  className={cn("transition-transform", open && "rotate-180")}
                />
              </Button>
            )}
          </div>
          <DidList lines={lines} />
          <ol
            id={callsId}
            hidden={!open}
            aria-label="Tool calls"
            data-testid="curator-conversation"
            className="flex flex-col gap-3 border-t border-border pt-3"
          >
            {segment.turns.map((turn, index) => (
              <li key={turn.key} data-testid="curator-turn" className="min-w-0">
                {/* A turn's words before its calls; the last turn's words
                    are the answer, in the results. */}
                {turn.text && index < segment.turns.length - 1 ? (
                  <div className="text-sm text-muted-foreground">
                    <CuratorMarkdown known={known}>{turn.text}</CuratorMarkdown>
                  </div>
                ) : null}
                <ToolRows
                  tools={turn.tools}
                  serverTools={turn.serverTools}
                  live={live && newest && index === lastWithTools}
                />
              </li>
            ))}
          </ol>
        </section>
      )}
      {segment.end && (
        <p
          data-testid="curator-segment-end"
          className="border-t border-border pt-2 font-mono text-xs text-muted-foreground"
        >
          {[
            stopWords(segment.end.end),
            ...runNumbers({
              turns: segment.end.end.turns,
              toolCalls: segment.end.end.toolCalls,
              durationMs: segment.end.end.durationMs,
              end: segment.end.end,
            }),
          ].join(" · ")}
        </p>
      )}
    </li>
  );
}

/**
 * A run's intent (51d, D1): what it took and how that was settled, pressed
 * in the same row as the ask's. Another one asks the same again with it —
 * a new run, not a follow-up — once this one has ended.
 */
function RunIntent({
  choice,
  live,
  onPick,
  busy,
  error,
}: {
  /** Absent while the model is still deciding (`auto`, `intentPending`). */
  choice?: IntentChoice;
  live: boolean;
  onPick?: (intent: AgentIntent) => void;
  busy: boolean;
  error?: string;
}) {
  const line = choice ? (
    <>
      <span>{settledLine(choice)}</span>{" "}
      {onPick && (
        <span>
          {live
            ? "Once it ends, pick another to ask again with it."
            : busy
              ? "Starting…"
              : "Pick another to ask again with it: a new run, not a follow-up."}
        </span>
      )}
    </>
  ) : (
    <span>
      {live
        ? "Deciding what kind of ask it is…"
        : "It ended before deciding what kind of ask it was."}
    </span>
  );
  /* 57a: an ask of several lines took no one intent: none is pressed. */
  const lines = choice?.asks !== undefined && choice.by === "rules";
  return (
    <div className="flex flex-col gap-1">
      <IntentRow
        value={lines ? undefined : choice?.id}
        onPick={(intent) => {
          if (lines || intent !== choice?.id) onPick?.(intent);
        }}
        line={line}
        label="This run's kind of ask"
        disabled={!onPick || live || busy}
        testId="curator-run-intents"
      />
      {error && (
        <p role="alert" className="border-l-2 border-destructive pl-2 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * One run (44d; variant B, 48b; 66c, the wizard's Working and Review):
 * its title (the conversation's first ask) and Ask → Working → Review,
 * then **what it suggests first** — the result cards and held changes
 * with Save, Import and Before/After, the answer, what changed — then the
 * work log condensed to one readout line (how it stands, its steps, how
 * long, what it cost; Stop while it runs) with "Show steps" for the plan,
 * the budget and what each ask did, then the notes, and last, only once
 * it has ended with a conversation to carry on, the follow-up and "ask
 * again as another kind". Nothing is sticky (Roger, 2026-12-18).
 *
 * Focus (44d review): `focusOnOpen` moves it to the run's heading (a run
 * just started) or its status line (a follow-up just sent). When a run
 * ends while focus is nowhere — Stop, which had it, unmounts — or still
 * where this view put it, it moves to the start of what it suggests (66c;
 * it was the follow-up box, which now sits below the results). Never taken
 * from anything else the reader is on.
 */
export function RunView({
  id,
  poll,
  maxTurns,
  maxPrompt,
  onFollowUp,
  followError,
  following,
  carryFrom,
  focusOnOpen,
  onReask,
  reasking = false,
  reaskError,
  shopping,
  onRunAgain,
  runningAgain = false,
  runAgainError,
  onClearRunAgainError,
  onContinueWithClaude,
  continuing = false,
  continueError,
  claude,
  onRebuild,
}: {
  /**
   * 66e: "Change and run again" — the Ask step with the Build it panel set
   * to this run's own choices (`spec.built`) and, where it can, its model
   * and its "Use newer web tools". Nothing runs until Start. Shown only on
   * a finished plan or online run that was built in the panel.
   */
  onRebuild?: (
    built: AskSpec,
    model?: CuratorModelOption["id"],
    newerWebTools?: boolean,
  ) => void;
  id: string;
  /** Where focus goes when this run opens (a run or follow-up just started here). */
  focusOnOpen?: "heading" | "status";
  poll: AgentRunPoll;
  /** The run this one follows up, just started: its view stays meanwhile. */
  carryFrom?: string;
  maxTurns: number;
  maxPrompt: number;
  onFollowUp: (prompt: string) => Promise<boolean>;
  followError?: string;
  following: boolean;
  /**
   * 51d (D1): ask the same again with another intent — a new run, not a
   * follow-up. Absent: the intent row only says what the run took.
   */
  onReask?: (prompt: string, intent: AgentIntent) => Promise<boolean>;
  reasking?: boolean;
  reaskError?: string;
  /** 51d: a mine card's "Add to shopping list" (50d's picker). */
  shopping?: CuratorShopping;
  /**
   * 58d (D11): run this run's ask again with the chips' wishes — after
   * `after` (the run a follow-up followed), or as a new ask.
   */
  onRunAgain?: (
    prompt: string,
    wishes: readonly WishToSend[],
    after?: string,
    /** 58e2: a whole-day plan's chips run the plan again. */
    intent?: "online" | "plan",
  ) => Promise<boolean>;
  runningAgain?: boolean;
  runAgainError?: string;
  onClearRunAgainError?: () => void;
  /**
   * 62i: "Continue with Claude" — the same ask again on Claude, picking up
   * this run, which stopped because the GPU was full. Shown only when the
   * run's read offers it (`continueWith`); otherwise its `noContinueWhy`.
   */
  onContinueWithClaude?: () => Promise<boolean>;
  continuing?: boolean;
  continueError?: string;
  /** This editor's Claude, for the button's line (its name and cap). */
  claude?: CuratorModelOption;
}) {
  /* 62i review: a failed "Continue with Claude" click's alert, describing the button. */
  const continueErrorId = useId();
  const resultsId = useId();
  const rebuildHintId = useId();
  const { meta, live, loaded, records } = poll;
  const conversation = useMemo(
    () => buildConversation(records, { live }),
    [records, live],
  );
  const segments = useMemo(() => askSegments(conversation), [conversation]);
  const [now, setNow] = useState(() => Date.now());
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string>();
  const [followDraft, setFollowDraft] = useState("");
  /* This page's origin, once hydrated: its own links are not found recipes. */
  const hydrated = useHydrated();
  const origin = hydrated ? window.location.origin : undefined;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusOnOpen === "heading") headingRef.current?.focus();
    else if (focusOnOpen === "status") {
      statusRef.current?.focus({ preventScroll: true });
    }
  }, [focusOnOpen, id]);

  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [live]);

  /* A new run (a follow-up, another row) is not stopping. */
  const [stoppingFor, setStoppingFor] = useState(id);
  if (stoppingFor !== id) {
    setStoppingFor(id);
    setStopping(false);
    setStopError(undefined);
  }

  /* 48b: the held writes, read once the run has ended (and after a Save). */
  const heldCount = useMemo(
    () =>
      conversation.items.reduce(
        (sum, item) =>
          item.kind === "assistant"
            ? sum + item.tools.filter((row) => row.status === "held").length
            : sum,
        0,
      ),
    [conversation.items],
  );
  const ended = loaded && !live;
  const shownHere = poll.shown === id;
  const [savedTimes, setSavedTimes] = useState(0);
  /* 51d review 2: one of the cards and the panel saves at a time. */
  const [deciding, setDeciding] = useState<"cards" | "panel">();
  const reviewState = useReview(
    shownHere ? id : undefined,
    `${heldCount}:${ended}`,
    heldCount > 0 && ended,
  );
  const review = reviewState.review;

  const written = useMemo(
    () => runChanges(conversation.messages),
    [conversation.messages],
  );
  /* 46d: the hosts the conversation has seen — a link there is a real
   * page — and the slugs this site's tools answered with. */
  const known = useMemo(
    () => ({
      hosts: hostsOf(conversationUrls(conversation.messages)),
      slugs: siteSlugsOf(conversation.messages),
    }),
    [conversation.messages],
  );
  /* 62k: a queued Import that lands while the page is open counts in
   * "What changed" as it lands. */
  const appliedNow =
    review?.calls.filter((call) => call.state === "applied").length ?? 0;
  const writtenKey = `${written.commits}:${changeCount(written)}:${written.terms.length}:${live}:${savedTimes}:${appliedNow}`;
  const changes = useRunChanges(
    shownHere ? id : undefined,
    writtenKey,
    changesToShow(written) || savedTimes > 0 || heldCount > 0,
    carryFrom,
  );

  const started = meta?.startedAt ?? meta?.queuedAt;
  const durationMs =
    conversation.end?.durationMs ??
    (started === undefined
      ? undefined
      : Math.max(0, (meta?.endedAt ?? now) - started));
  const specTurns = (meta?.spec as { maxTurns?: unknown } | undefined)
    ?.maxTurns;
  const budget = typeof specTurns === "number" ? specTurns : maxTurns;
  const numbers = runNumbers({
    turns: conversation.turns,
    maxTurns: budget,
    toolCalls: conversation.toolCalls,
    durationMs,
    ...(conversation.end ? { end: conversation.end } : {}),
  });
  /* 51d (D1): the run's intent — its start record's, else its result's —
   * and, for a plan in code on a run of its own, the plan's steps. */
  const result = meta?.result as Partial<AgentJobResult> | undefined;
  const runIntent: IntentChoice | undefined =
    conversation.start?.intent ?? result?.intent;
  const specIntent = (meta?.spec as { intent?: unknown } | undefined)?.intent;
  /* 68s (f02): picked with no model — no model steps, no follow-up and no
   * other kind of ask to try (each needs a model); Change and run again
   * stays. */
  const pickerRun =
    conversation.start?.picker === true ||
    (meta?.spec as { picker?: unknown } | undefined)?.picker === true;
  /* 62i: a pick-up asks its stopped run's ask again, as that run did: a
   * follow-up only when that one was (`follows`), so a first ask's plan
   * shows its steps and cards. */
  const pickUp = (meta?.spec as { pickUp?: { follows?: unknown } } | undefined)
    ?.pickUp;
  const pickUpFollows =
    typeof pickUp?.follows === "string" ? pickUp.follows : undefined;
  const followUpRun = pickUp
    ? pickUpFollows !== undefined
    : conversation.start?.continues !== undefined || segments.length > 1;
  /* 58d: "Run again" goes after the run this one's ask followed. */
  const runAgainAfter = pickUp ? pickUpFollows : conversation.start?.continues;
  /* 57d (Dd1): a follow-up to an online run searched again — its plan's
   * steps and result cards, as a first search's. */
  const searchedAgain =
    followUpRun &&
    ((runIntent?.id === "online" && !runIntent.fellBack) ||
      /* 58e2: a follow-up to a whole-day plan planned it again — its
       * steps, chips and day grid, as a first plan's. */
      (runIntent?.id === "plan" && runIntent.by === "follow-up"));
  const plannedIntent =
    runIntent &&
    !runIntent.fellBack &&
    hasLivePlan(runIntent.id) &&
    (!followUpRun || searchedAgain)
      ? runIntent.id
      : undefined;
  /* 57a (Da13): an ask of several lines runs one part per line, so no one
   * plan's steps are its own; its outcome — the parts, or the note on the
   * line it couldn't read — is kept whatever its kind. */
  const linesRun = plannedIntent !== undefined && runIntent?.asks !== undefined;
  /* 56b: a compound ask's outcome is its parts, whatever the run's intent. */
  const outcome: IntentOutcome | undefined =
    plannedIntent &&
    ended &&
    result?.outcome &&
    (linesRun ||
      result.outcome.kind === plannedIntent ||
      result.outcome.kind === "parts")
      ? result.outcome
      : undefined;
  const steps = useMemo(
    () =>
      plannedIntent && !linesRun && !pickerRun
        ? planProgress(plannedIntent, poll.lines, {
            ended,
            done: conversation.end?.stop === "done",
          })
        : undefined,
    [
      plannedIntent,
      linesRun,
      pickerRun,
      poll.lines,
      ended,
      conversation.end?.stop,
    ],
  );
  const status = statusLine(
    poll,
    conversation,
    meta,
    steps ? currentStep(steps) : undefined,
  );
  const model = modelName(conversation);

  /* The run ended under the reader — or, started here, had ended by its
   * first read: what it suggests takes focus if nothing else has it (Stop,
   * which did, is gone) or this view put it (66c). */
  const seen = useRef<{ id: string; running: boolean; loaded: boolean }>({
    id,
    running: false,
    loaded: false,
  });
  useEffect(() => {
    const before = seen.current;
    seen.current = { id, running: loaded && live, loaded };
    if (before.id !== id || !ended) return;
    if (!before.running && (before.loaded || !focusOnOpen)) return;
    const active = document.activeElement;
    if (
      !active ||
      active === document.body ||
      active === headingRef.current ||
      active === statusRef.current
    ) {
      resultsRef.current?.focus();
    }
  }, [id, loaded, live, ended, focusOnOpen]);

  /* 66c review: a run that ends holding changes moves the bar's "Waiting
   * on you (N)" — read the count again, once per run. */
  const counted = useRef<string>(undefined);
  useEffect(() => {
    if (!ended || !shownHere || heldCount === 0 || counted.current === id) {
      return;
    }
    counted.current = id;
    void refreshWaitingCount({ force: true });
  }, [ended, shownHere, heldCount, id]);

  const stop = async () => {
    setStopping(true);
    setStopError(await requestCancel(id));
    poll.refresh();
  };

  /* 51d: a run shown from its job's spec alone (a model still deciding
   * its intent, no transcript record yet) keeps its view on a read error. */
  const shownAtAll = records.length > 0 || meta !== undefined;
  if (poll.error && !shownAtAll) {
    return (
      <section aria-labelledby="curator-run-heading">
        <h2
          id="curator-run-heading"
          ref={headingRef}
          tabIndex={-1}
          className="sr-only"
        >
          This run
        </h2>
        <p role="alert" className="border-l-2 border-destructive pl-2 text-sm">
          This run can&apos;t be read: {poll.error}
        </p>
      </section>
    );
  }

  /* Ask → Working → Review (variant B). */
  const pending = review?.pending ?? (ended ? heldCount : 0);
  const decided = review ? review.calls.length - review.pending : 0;
  /* 62k: Imports queued as jobs, not landed yet. */
  const queuedImports =
    review?.calls.filter((call) => call.state === "queued").length ?? 0;
  const firstAsk = segments[0]?.ask;
  const stages: Stage[] = [
    {
      name: "Ask",
      note: firstAsk ? (
        <>
          sent{" "}
          <span data-testid="curator-time">
            <When epoch={Date.parse(firstAsk.t)} timeOnly />
          </span>
        </>
      ) : (
        "sent"
      ),
      state: "done",
    },
    {
      name: "Working",
      note: live
        ? conversation.turns === 0
          ? "starting…"
          : `${conversation.turns} ${conversation.turns === 1 ? "turn" : "turns"} so far`
        : `${conversation.turns} ${conversation.turns === 1 ? "turn" : "turns"}${durationMs !== undefined ? ` · ${durationText(durationMs)}` : ""} · ${conversation.end?.stop === "done" ? "done" : "ended"}`,
      state: live ? "current" : "done",
    },
    {
      name: "Review",
      note: live
        ? "when it ends"
        : heldCount === 0
          ? changeCount(written) > 0
            ? "written as it ran"
            : "nothing to review"
          : pending > 0
            ? `${pending} ${pending === 1 ? "change" : "changes"} waiting for you${queuedImports > 0 ? ` · ${queuedImports} importing` : ""}`
            : queuedImports > 0
              ? `${decided} reviewed · ${queuedImports} importing`
              : `${decided} reviewed`,
      state: live ? "next" : pending > 0 ? "current" : "done",
    },
  ];
  const maxCostUsd = conversation.start?.maxCostUsd;
  const costSoFar = conversation.costSoFar ?? conversation.end?.costEstimate;
  /* 51d: the ask, before its first record (a guess still being settled). */
  const specPrompt = (meta?.spec as { prompt?: unknown } | undefined)?.prompt;
  const askText =
    firstAsk?.text ?? (typeof specPrompt === "string" ? specPrompt : undefined);
  const showIntent =
    !followUpRun &&
    !pickerRun &&
    (runIntent !== undefined || specIntent !== undefined);
  /* 66e: the panel's choices this run was started with, read back exactly
   * (never from its words): a plan's or an online search's, once it ended. */
  const runSpec = meta?.spec as
    { built?: unknown; model?: unknown; newerWebTools?: unknown } | undefined;
  const built = checkBuilt(runSpec?.built);
  const rebuildShown =
    ended &&
    shownHere &&
    !!onRebuild &&
    !!built &&
    (intentFor(built) === "plan" || intentFor(built) === "online");
  const builtModel =
    runSpec?.model === "local" ||
    runSpec?.model === "import" ||
    runSpec?.model === "claude"
      ? runSpec.model
      : undefined;
  const onReviewed = (next: CuratorReview) => {
    reviewState.set(next);
    setSavedTimes((count) => count + 1);
  };
  /* 51d review 3: a run that held nothing has no review to wait for; one
   * that didn't hold at all (the CLI's) wrote what its cards show. */
  const specHold = (meta?.spec as { hold?: unknown } | undefined)?.hold;
  const held: Held =
    ended && heldCount === 0
      ? specHold === true
        ? "none"
        : "written"
      : "held";
  /* The cards apply their own held calls; the panel keeps the rest. */
  const consumed = outcome ? cardCallIds(outcome, review) : new Set<string>();
  const panelReview =
    review && consumed.size > 0
      ? {
          ...review,
          calls: review.calls.filter((call) => !consumed.has(call.id)),
          pending: review.calls.filter(
            (call) => !consumed.has(call.id) && call.state === "pending",
          ).length,
        }
      : review;
  /* The cards' answer is this run's: the newest ask's (57d: a follow-up's). */
  const answerText =
    segments.length > 0 ? segmentAnswer(segments[segments.length - 1]) : "";
  const headsUps = outcome ? splitHeadsUp(answerText).headsUps : [];
  /* 58d (D11): an online search's wishes as chips — its ask is the newest
   * (a follow-up's own words), run again after the run it followed. */
  const newestAsk =
    segments.length > 0 ? segments[segments.length - 1].ask.text : askText;
  /* 58e2: a whole-day plan's chips (targets, meals, diet, people, days,
   * leftovers, a component) — Run again plans the same ask again. */
  const planDays =
    outcome?.kind === "plan" && "days" in outcome ? outcome.days : undefined;
  const wishChips = planDays ? (
    <WishChips
      key={id}
      mode="plan"
      wishes={outcomeWishes(planDays)}
      busy={runningAgain}
      {...(runAgainError ? { error: runAgainError } : {})}
      {...(onClearRunAgainError ? { onResetError: onClearRunAgainError } : {})}
      {...(onRunAgain && newestAsk
        ? {
            onRunAgain: (wishes: WishToSend[]) =>
              void onRunAgain(newestAsk, wishes, runAgainAfter, "plan"),
          }
        : {})}
    />
  ) : outcome?.kind === "online" ? (
    <WishChips
      key={id}
      wishes={outcomeWishes(outcome)}
      given={outcome.wishesGiven === true}
      busy={runningAgain}
      {...(runAgainError ? { error: runAgainError } : {})}
      {...(onClearRunAgainError ? { onResetError: onClearRunAgainError } : {})}
      {...(onRunAgain && newestAsk
        ? {
            onRunAgain: (wishes: WishToSend[]) =>
              void onRunAgain(newestAsk, wishes, runAgainAfter),
          }
        : {})}
    />
  ) : null;

  /* 66c: the readout's line — how far, how long, what it cost. */
  const stepsDone = steps
    ? steps.filter((step) => step.state === "done" || step.state === "skipped")
        .length
    : 0;
  const progress = linesRun
    ? `${runIntent?.asks ?? 0} ${runIntent?.asks === 1 ? "ask" : "asks"}, one per line`
    : steps
      ? live
        ? `step ${Math.min(steps.length, stepsDone + 1)} of ${steps.length}`
        : `${steps.length} ${steps.length === 1 ? "step" : "steps"}`
      : `${conversation.toolCalls} ${conversation.toolCalls === 1 ? "tool call" : "tool calls"}`;
  const facts = loaded
    ? [
        progress,
        ...(durationMs !== undefined ? [durationText(durationMs)] : []),
        costSoFar !== undefined
          ? costText(costSoFar)
          : maxCostUsd === undefined && conversation.start
            ? "free"
            : undefined,
      ].filter((fact): fact is string => !!fact)
    : [];
  const tone: WorkTone = !loaded
    ? "opening"
    : live
      ? "live"
      : conversation.end?.stop === "done"
        ? "done"
        : meta?.status === "failed" || conversation.end?.stop === "error"
          ? "failed"
          : "stopped";
  /* 66c: a follow-up applies once the run has ended with a conversation to
   * carry on (the server refuses one with no transcript: "ask again"), and
   * only on the run shown (not one carried while its follow-up opens). */
  const followApplies = ended && shownHere && records.length > 0 && !pickerRun;
  const placeholder = !outcome && (steps !== undefined || linesRun) && live;
  const continueShown =
    ended &&
    shownHere &&
    ((poll.continueWith === "claude" && !!onContinueWithClaude) ||
      !!poll.noContinueWhy);
  /* Nothing back at all (yet): said, so the results' place isn't blank. */
  const nothingYet =
    !outcome &&
    !placeholder &&
    !continueShown &&
    !(panelReview && panelReview.calls.length > 0) &&
    !(changes && changesToShow(changes)) &&
    /* Held changes whose review isn't read yet aren't "nothing". */
    (heldCount === 0 || review !== undefined) &&
    !segments.some(
      (segment, index) => index > 0 || segmentAnswer(segment).trim() !== "",
    );

  return (
    <section
      aria-labelledby="curator-run-heading"
      data-testid="curator-run"
      data-run={id}
      data-live={String(live)}
      className="flex min-w-0 flex-col gap-6"
    >
      <h2
        id="curator-run-heading"
        ref={headingRef}
        tabIndex={-1}
        className="sr-only"
      >
        This run
      </h2>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Run · {model}
            {conversation.start ? (
              <>
                {" · "}
                <span data-testid="curator-time">
                  <When epoch={Date.parse(conversation.start.t)} />
                </span>
              </>
            ) : null}
          </p>
          {askText ? (
            <p
              data-testid="curator-ask"
              className="font-display text-xl leading-snug font-semibold tracking-tight whitespace-pre-wrap [overflow-wrap:anywhere] sm:text-2xl"
            >
              <span className="sr-only">You asked: </span>
              {askText}
            </p>
          ) : null}
          {/* 57d (Dd1): the follow-up searched again; its kind isn't re-asked. */}
          {searchedAgain && runIntent && (
            <p
              data-testid="curator-searched-again"
              className="text-sm text-muted-foreground"
            >
              {settledLine(runIntent)}
            </p>
          )}
        </div>
        <StageStrip stages={stages} />
      </div>

      {/* 66c: what the run suggests leads (Roger: "suggestions first"). */}
      <section
        aria-labelledby={resultsId}
        data-testid="curator-suggestions"
        className="flex min-w-0 flex-col gap-5"
      >
        <h3
          id={resultsId}
          ref={resultsRef}
          tabIndex={-1}
          data-testid="curator-suggestions-label"
          className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground"
        >
          {live ? "What it suggests, once it ends" : "What it suggests"}
        </h3>

        {/* 62i: a run the GPU had no room for goes on with Claude. */}
        {ended &&
          shownHere &&
          poll.continueWith === "claude" &&
          onContinueWithClaude && (
            <ContinueWithClaude
              onContinue={onContinueWithClaude}
              continuing={continuing}
              {...(claude ? { claude } : {})}
              {...(poll.continueNote ? { note: poll.continueNote } : {})}
              {...(continueError ? { errorId: continueErrorId } : {})}
            />
          )}
        {ended && shownHere && poll.noContinueWhy && (
          <p
            data-testid="curator-no-continue"
            className="text-xs text-muted-foreground"
          >
            {poll.noContinueWhy}
          </p>
        )}
        {continueError && (
          <p
            id={continueErrorId}
            role="alert"
            data-testid="curator-continue-error"
            className="border-l-2 border-destructive pl-2 text-sm"
          >
            {continueError}
          </p>
        )}

        {outcome ? (
          <div className="flex min-w-0 flex-col gap-4">
            {wishChips}
            <ResultCards
              id={id}
              outcome={outcome}
              {...(review ? { review } : {})}
              cardReview={{
                onReviewed,
                onFailed: reviewState.reload,
                blocked: deciding === "panel",
                onBusy: (busy) => setDeciding(busy ? "cards" : undefined),
              }}
              held={held}
              model={model}
              live={live}
              headsUps={headsUps}
              known={known}
              {...(shopping ? { shopping } : {})}
            />
          </div>
        ) : placeholder ? (
          <p
            data-testid="curator-results-waiting"
            className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground"
          >
            The results show here as cards when it ends. Nothing is written
            until you say so
            {conversation.start?.autoImports ? `, ${AUTO_IMPORTS_EXCEPT}` : ""}.
          </p>
        ) : null}

        <ol
          aria-label="Asks"
          className="flex min-w-0 flex-col gap-6 empty:hidden"
        >
          {segments.map((segment, index) => (
            <SegmentResult
              key={segment.key}
              segment={segment}
              first={index === 0}
              newest={index === segments.length - 1}
              live={live}
              model={model}
              known={known}
              {...(origin ? { origin } : {})}
              conversation={conversation}
              following={following}
              /* Only this run's ask has the cards (57d: not the asks before). */
              cards={outcome !== undefined && index === segments.length - 1}
              onImportAll={(urls) =>
                void onFollowUp(
                  `Import these recipes:\n${urls.map((url) => `- ${url}`).join("\n")}`,
                )
              }
            />
          ))}
        </ol>

        {panelReview && panelReview.calls.length > 0 ? (
          <ReviewPanel
            id={id}
            review={panelReview}
            model={model}
            onSaved={onReviewed}
            onFailed={reviewState.reload}
            blocked={deciding === "cards"}
            onBusy={(busy) => setDeciding(busy ? "panel" : undefined)}
          />
        ) : null}

        {changes && changesToShow(changes) ? (
          <ChangesCard changes={changes} />
        ) : null}

        {nothingYet && (
          <p
            data-testid="curator-nothing"
            className="text-sm text-muted-foreground"
          >
            {live
              ? "Nothing yet: it is still working."
              : "Nothing to review from this run."}
          </p>
        )}
      </section>

      {/* 66c: the work, condensed to a line; the full log a click away. */}
      <div className="min-w-0">
        <WorkLog
          status={status}
          statusRef={statusRef}
          tone={tone}
          facts={facts}
          actions={
            live && loaded ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11 sm:min-h-8"
                disabled={stopping}
                onClick={stop}
              >
                {stopping ? "Stopping…" : "Stop"}
              </Button>
            ) : null
          }
          alerts={
            poll.error || stopError ? (
              <div className="flex flex-col gap-1 px-3 pb-2">
                {poll.error && shownAtAll && (
                  <p
                    role="alert"
                    data-testid="curator-poll-error"
                    className="border-l-2 border-destructive pl-2 text-sm"
                  >
                    Can&apos;t read this run right now: {poll.error}
                  </p>
                )}
                {stopError && (
                  <p className="border-l-2 border-destructive pl-2 text-sm">
                    {stopError}
                  </p>
                )}
              </div>
            ) : null
          }
        >
          {steps && <PlanSteps steps={steps} heading="The plan" />}
          <BudgetMeter
            {...(costSoFar !== undefined ? { costSoFar } : {})}
            {...(maxCostUsd !== undefined ? { maxCostUsd } : {})}
            turns={conversation.turns}
            maxTurns={budget}
            live={live}
          />
          <ol
            aria-label="What each ask did"
            className="flex min-w-0 flex-col gap-4"
          >
            {segments.map((segment, index) => (
              <SegmentLog
                key={segment.key}
                segment={segment}
                newest={index === segments.length - 1}
                live={live}
                known={known}
                several={segments.length > 1}
              />
            ))}
          </ol>
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span
              data-testid="curator-numbers"
              className="font-mono text-xs text-muted-foreground tabular-nums"
            >
              {numbers.join(" · ")}
            </span>
            <Link
              href={`/jobs/${id}`}
              className="ml-auto inline-flex min-h-6 items-center text-sm underline underline-offset-2"
            >
              Job details
            </Link>
          </p>
        </WorkLog>
      </div>

      <ReviewNotes
        key={id ?? "no-run"}
        notes={poll.reviewNotes}
        {...(id ? { id } : {})}
        canAdd={ended && shownHere}
      />

      {/* 66c: what next — never a fixed column or a sticky bar. */}
      {(followApplies || showIntent || rebuildShown) && (
        <section
          aria-label="What next"
          data-testid="curator-next"
          className="flex min-w-0 flex-col gap-5 border-t border-border pt-5"
        >
          {rebuildShown && built && (
            <div
              className="flex flex-wrap items-center gap-x-3 gap-y-1"
              data-testid="curator-rebuild"
            >
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                aria-describedby={rebuildHintId}
                onClick={() =>
                  onRebuild?.(
                    built,
                    builtModel,
                    runSpec?.newerWebTools === true,
                  )
                }
              >
                Change and run again
              </Button>
              <p id={rebuildHintId} className="text-sm text-muted-foreground">
                Opens the ask with this run&apos;s choices set, to change.
                Nothing runs until you press Start.
              </p>
            </div>
          )}
          {followApplies && (
            <PromptForm
              label="Follow up"
              testId="curator-follow-up"
              value={followDraft}
              onChange={setFollowDraft}
              onSubmit={() => {
                void onFollowUp(followDraft).then((ok) => {
                  if (ok) setFollowDraft("");
                });
              }}
              submitLabel="Send"
              busyLabel="Sending…"
              busy={following}
              max={maxPrompt}
              rows={2}
              placeholder="And two more like that"
              {...(followError ? { error: followError } : {})}
            />
          )}
          {showIntent && (
            <RunIntent
              choice={runIntent}
              live={live}
              {...(onReask && askText
                ? {
                    onPick: (intent: AgentIntent) =>
                      void onReask(askText, intent),
                  }
                : {})}
              busy={reasking}
              {...(reaskError ? { error: reaskError } : {})}
            />
          )}
        </section>
      )}
    </section>
  );
}
