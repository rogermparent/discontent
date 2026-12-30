"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@discontent/component-library/lib/utils";
import type {
  CuratorModelOption,
  CuratorSetup,
} from "recipe-editor/controller/agent/curator";
import {
  guessAsk,
  type AgentIntent,
  type AgentIntentChoice,
} from "recipe-editor/controller/agent/intents/guess";
import type { CuratorModelSetting } from "recipe-editor/controller/llm/curatorModelSetting";
import {
  choicesFrom,
  composeAsk,
  freshChoices,
  specOf,
  type AskSpec,
  type BuildChoices,
} from "recipe-editor/controller/agent/askComposer";
import { compareSetFrom } from "recipe-website-common/util/compareSetLink";
import { useKeptState } from "recipe-website-common/context/PageKeeper";
import { jobAsk, jobFor, jobFromParams, jobOf } from "./jobs";
import { readKeptAsk, type KeptAsk } from "./keptAsk";
import { JOB_HEADING_ID, JobHead, JobSwitch, PickJob } from "./PickJob";
import { PickerAsk } from "./PickerAsk";
import { ComparePicked } from "./CompareAsk";
import type { CompareStart } from "./CompareCards";
import type { CuratorShopping } from "./ResultCards";
import { PromptForm } from "./PromptForm";
import { CURATOR_TITLE_ID, CuratorBar } from "./CuratorBar";
import type { WishToSend } from "./Reading";
import { OTHER_PLACE, readAsk, readingLine, type AskReading } from "./readAsk";
import { READY_PAGES, ReadyAsks, readyAsks, type ReadyAsk } from "./ReadyAsks";
import { RunView } from "./RunView";
import { useAgentRun } from "./useAgentRun";
import { WaitingView } from "./WaitingView";
import { WhichPlace } from "./WhichPlace";
import { WhoAnswers } from "./WhoAnswers";
import { whoAnswers } from "./whoIsSet";

/** The model a run was asked for, to stay on it. */
function runsModel(spec: unknown): CuratorModelOption["id"] | undefined {
  const model = (spec as { model?: unknown } | undefined)?.model;
  return model === "local" || model === "import" || model === "claude"
    ? model
    : undefined;
}

/**
 * `POST /api/agent` (44c): the new run's id, or why it was refused (no
 * model, an ask over the cap, a run still live — the editor's own words).
 * The page's runs hold their writes for review (48b, Db1): `hold: true`.
 */
export async function startRun(
  prompt: string,
  {
    runId,
    newerWebTools,
    model,
    intent,
    wishes,
    pickUp,
    built,
    compare,
  }: {
    runId?: string;
    /** 46d: Claude's newer web tools for this run (a follow-up keeps its own). */
    newerWebTools?: boolean;
    /** 48b: who answers, where the editor has both (a follow-up keeps its own). */
    model?: CuratorModelOption["id"];
    /** 51d (D1): the intent picked, or `auto` for the guess; a follow-up none. */
    intent?: AgentIntentChoice;
    /** 58d (D11): the wishes to run with, as written (with `online`). */
    wishes?: readonly WishToSend[];
    /** 62i: pick `runId` up on Claude ("Continue with Claude"). */
    pickUp?: boolean;
    /** 66e: the choices that composed `prompt` (a ready ask's, the picker's). */
    built?: AskSpec;
    /** The recipes to compare, by slug (with `compare`). */
    compare?: readonly string[];
  } = {},
): Promise<{ job: string } | { error: string }> {
  try {
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt,
        ...(runId ? { runId } : {}),
        ...(newerWebTools ? { newerWebTools: true } : {}),
        ...(model ? { model } : {}),
        ...(intent ? { intent } : {}),
        ...(wishes ? { wishes } : {}),
        ...(pickUp ? { pickUp: true } : {}),
        ...(built ? { built } : {}),
        ...(compare ? { compare } : {}),
        hold: true,
      }),
    });
    const body = (await response.json().catch(() => undefined)) as
      { job?: string; error?: { message?: string } } | undefined;
    if (response.ok && typeof body?.job === "string") return { job: body.job };
    return {
      error: body?.error?.message ?? `The editor answered ${response.status}.`,
    };
  } catch (error) {
    return {
      error: `Couldn't reach the editor: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * The curator page (44d; one column since 66c; "Just ask", 2026-12-25).
 * Three views, one at a time, under one bar (the title, New ask, "Waiting on
 * you (N)" and History):
 *
 * - **The jobs** (`/curator`, 2026-12-26, Roger: "the first screen be that
 *   "pick a job" variant and then go into the ask screen"): what do you need?
 *   Each job opens the ask (`PickJob`, `jobs.ts`).
 * - **Ask** (`?job=<id>`): the job that is on and where it looks, one empty
 *   box, and a few of its ready asks that a tap runs. The job decides what
 *   kind of ask it is, never the words. With no job ("Something else", and an
 *   ask handed over by ⌘K or the home page), the words are read, said under
 *   the box before anything runs, and one question comes back when they could
 *   mean either place (`readAsk`, `WhichPlace`). Nothing here ever types for
 *   the person: a pick that writes the box is "not a good idea".
 * - **The run** (`?run=<id>`): how the ask was read, as parts to tap and
 *   change, then what it suggests, then one box to change it or ask for more
 *   (RunView).
 * - **Waiting on you** (`?show=waiting`, and ⌘K's `?show=review`): every
 *   held change across the runs (65e), with One at a time.
 *
 * The runs list is its own page, `/curator/history` (66c). `run` and
 * `prompt` are the URL's: a run opens from a link and Back goes back; ⌘K and
 * the home page's Ask fill `prompt` with the words the person typed there,
 * without starting it (Ed6), and since 66a `promptIntent` (`?intent=`, with
 * a prompt) is the kind the hand-off guessed, held to only while the ask is
 * the one handed off.
 */
export function CuratorApp({
  setup,
  run,
  prompt,
  promptIntent,
  view,
  maxPrompt,
  maxTurns,
  shopping,
  people = 1,
  shelf = false,
  ideas,
  whoSetting,
}: {
  /** 66e: My days' people: a ready plan's "for N", and the picker's. */
  people?: number;
  /** Settings › Tools › "Who answers the curator", when it was saved. */
  whoSetting?: CuratorModelSetting;
  /** R15: something is on hand, so a ready plan can use it up. */
  shelf?: boolean;
  /** 66e: Tonight's ideas (server-drawn), under the jobs. */
  ideas?: ReactNode;
  /**
   * The curator's models; absent with no model set up (68s, f02): the Ask
   * step is then a week of dinners, picked without a model (`PickerAsk`).
   */
  setup?: CuratorSetup;
  run?: string;
  prompt?: string;
  /** 66a: the intent the hand-off guessed for `prompt` (`?intent=`). */
  promptIntent?: AgentIntent;
  /** 66c: "Waiting on you" (`?show=waiting`) instead of the ask. */
  view?: "waiting";
  maxPrompt: number;
  maxTurns: number;
  /** 51d: a mine card's "Add to shopping list" (50d's picker, the lists). */
  shopping?: CuratorShopping;
}) {
  const router = useRouter();
  /* 68s (f02): with no model set up, the no-AI picker's choices. */
  const [choices, setChoices] = useState<BuildChoices>(() =>
    freshChoices("week", people, 0),
  );
  const [draft, setDraft] = useState(prompt ?? "");
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string>();
  /* Which screen: the address says, as it changes in place (`ScreenLink`). */
  const params = useSearchParams();
  const jobId = setup && !run && !view ? jobFromParams(params) : undefined;
  const job = jobId && jobOf(jobId);
  /* The Compare job with recipes picked already (`compareSetLink.ts`). */
  const picks = job?.id === "compare" ? compareSetFrom(params) : undefined;
  const picked = (picks?.slugs.length ?? 0) > 0;
  /* Who answers is a setting (2026-12-26), not a step of the ask. */
  const who = setup && whoAnswers(setup, whoSetting);
  const chosen = who?.option;
  const canSearch = chosen ? chosen.search : setup?.search === true;
  /* 66a review: the hand-off's guess (`?intent=`) holds only while the ask
   * is the one handed off; edited, its words decide again. */
  const [handed, setHanded] = useState(
    prompt && promptIntent ? { prompt, intent: promptIntent } : undefined,
  );
  /** The ask whose words don't say which kind it is: one question back. */
  const [unsure, setUnsure] = useState<string>();
  /** The ready ask just tapped, for its row's "Starting…". */
  const [tapped, setTapped] = useState<string>();
  const [reasking, setReasking] = useState(false);
  const [reaskError, setReaskError] = useState<string>();
  const [following, setFollowing] = useState(false);
  const [followError, setFollowError] = useState<string>();
  /* A follow-up just started from this run: keep it on screen meanwhile. */
  const [carryFrom, setCarryFrom] = useState<string>();
  /* A run started here takes focus when it opens (the box it was in is gone). */
  const [focusFor, setFocusFor] = useState<{
    id: string;
    where: "heading" | "status";
  }>();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /* "Change the words": the box takes focus once it is back (55a's rule). */
  const [backToBox, setBackToBox] = useState(0);
  useEffect(() => {
    if (backToBox > 0) inputRef.current?.focus();
  }, [backToBox]);

  /** 68s: "Change and run again" — a picker run's choices, set back exactly. */
  const rebuild = (spec: AskSpec) => {
    setChoices(choicesFrom(spec, choices.gen + 1));
    setStartError(undefined);
    router.push("/curator");
  };

  /* 70c: the installed app comes back to the ask as it was typed. */
  const keptAsk = { draft, handed, job: jobId } satisfies KeptAsk;
  useKeptState("ask", keptAsk, (kept) => {
    const back = readKeptAsk(kept);
    if (!back) return;
    setDraft(back.draft.slice(0, maxPrompt));
    setHanded(back.handed);
  });

  /* ⌘K's hand-off on this very page: a new `?prompt=` fills the box. */
  const [seenPrompt, setSeenPrompt] = useState(prompt);
  if (prompt !== seenPrompt) {
    setSeenPrompt(prompt);
    if (prompt) {
      setDraft(prompt);
      setHanded(promptIntent ? { prompt, intent: promptIntent } : undefined);
      setUnsure(undefined);
    }
  }

  /* Another job is another ask: what the last one was asking is over. What
   * is typed stays, whichever job it is for. */
  const [seenJob, setSeenJob] = useState(jobId);
  if (jobId !== seenJob) {
    setSeenJob(jobId);
    setUnsure(undefined);
    setStartError(undefined);
    setTapped(undefined);
  }

  const poll = useAgentRun(run, { carryFrom });

  /* 66c review: a change of view in the page (New ask, a run opened from
   * the waiting list, Waiting on you, a job) moves focus to it — the ask box
   * where the ask is all there is, a job's heading or the list's (its ready
   * asks are read first, and a phone's keyboard would cover them), else the
   * bar's title — unless a run started here takes it (`focusFor`). Not on the first view: the page's own load. The runs
   * list is History's now, so a run's end reads nothing again here. */
  const shownView = run
    ? `run:${run}`
    : (view ?? (setup ? `job:${jobId ?? ""}` : "ask"));
  const lastView = useRef(shownView);
  useEffect(() => {
    if (lastView.current === shownView) return;
    lastView.current = shownView;
    if (run && focusFor?.id === run) return;
    if (!run && view !== "waiting" && (jobId === "ask" || !setup)) {
      inputRef.current?.focus();
      return;
    }
    const heading = !run && view !== "waiting" ? JOB_HEADING_ID : undefined;
    document
      .getElementById(heading ?? CURATOR_TITLE_ID)
      ?.focus({ preventScroll: heading !== undefined });
  }, [shownView, run, view, focusFor, jobId, setup]);

  /* 62i: this editor's Claude, for "Continue with Claude"'s line. */
  const claudeOption = setup?.models?.find((option) => option.id === "claude");
  const begin = async (
    text: string,
    options: { intent: AgentIntentChoice; built?: AskSpec },
  ) => {
    /* The model set isn't here (said under the box): no other is asked. */
    if (who?.problem) {
      setStartError("Pick who answers in Settings first.");
      return;
    }
    setStarting(true);
    setStartError(undefined);
    const answer = await startRun(text, {
      newerWebTools: who?.newerWebTools === true,
      /* Only where there is a choice: else the editor's own model. */
      ...((setup?.models?.length ?? 0) > 1 && chosen
        ? { model: chosen.id }
        : {}),
      ...options,
    });
    setStarting(false);
    if ("error" in answer) {
      setStartError(answer.error);
      return;
    }
    setTapped(undefined);
    setUnsure(undefined);
    setFocusFor({ id: answer.job, where: "heading" });
    router.push(`/curator?run=${answer.job}`);
    return true;
  };

  /**
   * How the box's words are read with no job picked, said before they run. A
   * hand-off's kind stands while they are the ones handed over, but one that
   * is only the rules' guess is read again here, as anyone's words are.
   */
  const reading = ((): AskReading | undefined => {
    const text = draft.trim();
    if (!text) return undefined;
    if (
      handed &&
      draft === handed.prompt &&
      handed.intent !== guessAsk(text)?.id
    ) {
      return { intent: handed.intent };
    }
    return readAsk(text);
  })();

  /** Ask: the job's, or the words', or one question back. */
  const start = async () => {
    const text = draft.trim();
    setTapped(undefined);
    if (job?.intent) {
      const { prompt: asked, intent } = jobAsk(
        { ...job, intent: job.intent },
        text,
      );
      if (await begin(asked, { intent })) setDraft("");
      return;
    }
    if (!reading) {
      setStartError(undefined);
      setUnsure(text);
      return;
    }
    /* 51d: `auto` where the server's own rules read it the same, so the run
     * says the words that decided it. */
    const same = reading.intent === guessAsk(text)?.id;
    if (await begin(text, { intent: same ? "auto" : reading.intent })) {
      setDraft("");
    }
  };
  const place = async (intent: AgentIntent) => {
    if (unsure && (await begin(unsure, { intent }))) setDraft("");
  };
  /** A ready ask runs as it is; what's typed in the box is left alone. */
  const tap = (ask: ReadyAsk) => {
    setTapped(ask.words);
    void begin(ask.prompt, {
      intent: ask.intent,
      ...(ask.spec ? { built: ask.spec } : {}),
    });
  };

  /**
   * 68s (f02): "Pick dinners" with no model — the panel's week of dinners,
   * its choices sent as `built` (the server runs the picker on them only).
   */
  const startPicker = async () => {
    const spec = specOf({ ...choices, what: "week", plan: "week" });
    const { prompt: asked, intent: kind } = composeAsk(spec);
    setStarting(true);
    setStartError(undefined);
    const answer = await startRun(asked, { intent: kind, built: spec });
    setStarting(false);
    if ("error" in answer) {
      setStartError(answer.error);
      return;
    }
    setFocusFor({ id: answer.job, where: "heading" });
    router.push(`/curator?run=${answer.job}`);
  };

  const followUp = async (text: string): Promise<boolean> => {
    if (!run) return false;
    setFollowing(true);
    setFollowError(undefined);
    /* The run's own settings (newer tools, model) carry over on the server. */
    const answer = await startRun(text.trim(), { runId: run });
    setFollowing(false);
    if ("error" in answer) {
      setFollowError(answer.error);
      return false;
    }
    setCarryFrom(run);
    setFocusFor({ id: answer.job, where: "status" });
    /* The same conversation: the new run holds all of it (Ec3). */
    router.replace(`/curator?run=${answer.job}`);
    return true;
  };

  /* 51d (D1): the same ask again with another intent: a new run on the
   * same model, not a follow-up (a follow-up is the loop, 51b Db2, or after
   * an online run a new search, 57d Dd1). */
  const reask = async (text: string, next: AgentIntent): Promise<boolean> => {
    setReasking(true);
    setReaskError(undefined);
    const spec = poll.meta?.spec as
      { model?: unknown; newerWebTools?: unknown } | undefined;
    const runModel = runsModel(spec);
    const answer = await startRun(text.trim(), {
      intent: next,
      /* 51d review 4: the run's own newer web tools come along too. */
      ...(spec?.newerWebTools === true ? { newerWebTools: true } : {}),
      ...(runModel && (setup?.models?.length ?? 0) > 1
        ? { model: runModel }
        : {}),
    });
    setReasking(false);
    if ("error" in answer) {
      setReaskError(answer.error);
      return false;
    }
    setFocusFor({ id: answer.job, where: "heading" });
    router.push(`/curator?run=${answer.job}`);
    return true;
  };

  /* 58d (D11): the same ask again with the chips' wishes as written — an
   * online search, on the run's model; a follow-up's again after the run
   * it followed (so its earlier picks stay left out), not after itself. */
  /* The refusal is the run's it was asked from, not the next one's. */
  const [againError, setAgainError] = useState<{
    run: string;
    error: string;
  }>();
  const [againBusy, setAgainBusy] = useState(false);
  const runAgain = async (
    text: string,
    wishes: readonly WishToSend[],
    after?: string,
    /** 58e2: a whole-day plan's chips run the plan again. */
    intent: "online" | "plan" = "online",
  ): Promise<boolean> => {
    const from = run;
    setAgainBusy(true);
    setAgainError(undefined);
    const spec = poll.meta?.spec as
      { model?: unknown; newerWebTools?: unknown } | undefined;
    const runModel = runsModel(spec);
    const answer = await startRun(text.trim(), {
      intent,
      wishes,
      ...(after ? { runId: after } : {}),
      ...(spec?.newerWebTools === true ? { newerWebTools: true } : {}),
      ...(runModel && (setup?.models?.length ?? 0) > 1 && !after
        ? { model: runModel }
        : {}),
    });
    setAgainBusy(false);
    if ("error" in answer) {
      if (from) setAgainError({ run: from, error: answer.error });
      return false;
    }
    setFocusFor({ id: answer.job, where: "heading" });
    router.push(`/curator?run=${answer.job}`);
    return true;
  };

  /* The recipes ticked, compared: a run of its own, so Back is the set. From
   * a run it stays on that run's model; from the ask, on the one set. */
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<{
    at: string;
    error: string;
  }>();
  const compareThese = async (subject: string, slugs: readonly string[]) => {
    if (!run && who?.problem) {
      setCompareError({
        at: shownView,
        error: "Pick who answers in Settings first.",
      });
      return;
    }
    setComparing(true);
    setCompareError(undefined);
    const model = run ? runsModel(poll.meta?.spec) : chosen?.id;
    const answer = await startRun(
      subject ? `Compare ${subject}` : `Compare these ${slugs.length} recipes`,
      {
        intent: "compare",
        compare: slugs,
        ...(model && (setup?.models?.length ?? 0) > 1 ? { model } : {}),
      },
    );
    setComparing(false);
    if ("error" in answer) {
      setCompareError({ at: shownView, error: answer.error });
      return;
    }
    setFocusFor({ id: answer.job, where: "heading" });
    router.push(`/curator?run=${answer.job}`);
  };
  const compare: CompareStart = {
    start: (subject, slugs) => void compareThese(subject, slugs),
    starting: comparing,
    ...(compareError?.at === shownView ? { error: compareError.error } : {}),
  };

  /* 62i: "Continue with Claude" — the stopped run's own ask again, on
   * Claude, picking up its conversation (the server reads the ask, its
   * intent and wishes from the run; a follow-up's way of carrying on). */
  const [continuing, setContinuing] = useState(false);
  const [continueError, setContinueError] = useState<{
    run: string;
    error: string;
  }>();
  const continueWithClaude = async (): Promise<boolean> => {
    if (!run) return false;
    const from = run;
    setContinuing(true);
    setContinueError(undefined);
    const answer = await startRun("", {
      runId: from,
      model: "claude",
      pickUp: true,
    });
    setContinuing(false);
    if ("error" in answer) {
      setContinueError({ run: from, error: answer.error });
      return false;
    }
    setCarryFrom(from);
    setFocusFor({ id: answer.job, where: "status" });
    /* The same conversation, as a follow-up's (Ec3). */
    router.replace(`/curator?run=${answer.job}`);
    return true;
  };

  return (
    <div
      className={cn(
        "mx-auto flex w-full min-w-0 flex-col gap-6",
        /* 66c: one column, a reading width, centred. "Waiting on you"
         * widens from xl for 65e's picked-row pane beside its list. */
        view === "waiting" && !run ? "max-w-3xl xl:max-w-6xl" : "max-w-3xl",
      )}
    >
      <CuratorBar view={run ? "run" : view === "waiting" ? "waiting" : "ask"} />

      <div className="flex min-w-0 flex-col gap-6" data-testid="curator-main">
        {run ? (
          <RunView
            id={run}
            poll={poll}
            maxTurns={maxTurns}
            maxPrompt={maxPrompt}
            onFollowUp={followUp}
            following={following}
            {...(carryFrom ? { carryFrom } : {})}
            {...(focusFor?.id === run ? { focusOnOpen: focusFor.where } : {})}
            {...(followError ? { followError } : {})}
            onReask={reask}
            reasking={reasking}
            onRunAgain={runAgain}
            runningAgain={againBusy}
            onClearRunAgainError={() => setAgainError(undefined)}
            {...(againError && againError.run === run
              ? { runAgainError: againError.error }
              : {})}
            {...(reaskError ? { reaskError } : {})}
            {...(shopping ? { shopping } : {})}
            onContinueWithClaude={continueWithClaude}
            continuing={continuing}
            {...(continueError && continueError.run === run
              ? { continueError: continueError.error }
              : {})}
            {...(claudeOption ? { claude: claudeOption } : {})}
            {...(setup ? { compare } : { onRebuild: rebuild })}
          />
        ) : view === "waiting" ? (
          <WaitingView />
        ) : !setup ? (
          /* 68s (f02): no model — a week of dinners, picked from your
           * recipes; Tonight's ideas need no model either. */
          <>
            <PickerAsk
              choices={choices}
              onChange={setChoices}
              start={() => void startPicker()}
              starting={starting}
              {...(startError ? { startError } : {})}
            />
            {ideas}
          </>
        ) : !job ? (
          <>
            <PickJob
              {...(draft.trim()
                ? {
                    kept:
                      draft.trim().length > 80
                        ? `${draft.trim().slice(0, 79)}…`
                        : draft.trim(),
                  }
                : {})}
            />
            {ideas}
          </>
        ) : unsure !== undefined ? (
          <WhichPlace
            ask={unsure}
            onPick={(intent) => void place(intent)}
            onBack={() => {
              setUnsure(undefined);
              setStartError(undefined);
              setBackToBox((n) => n + 1);
            }}
            busy={starting}
            {...(startError ? { error: startError } : {})}
          />
        ) : (
          <>
            <JobHead job={job} />
            {!picked && (
              <section
                aria-label="Your ask"
                data-testid="curator-ask-panel"
                /* 70c keeps it (`useKeptState`), so a tab switch needn't ask. */
                data-shell-kept
              >
                <PromptForm
                  label="What are you after?"
                  testId="curator-ask-form"
                  value={draft}
                  onChange={setDraft}
                  onSubmit={() => void start()}
                  submitLabel="Ask"
                  busyLabel="Starting…"
                  busy={starting}
                  max={maxPrompt}
                  inputRef={inputRef}
                  rows={3}
                  placeholder="Say it your way"
                  linesHint={!job.intent}
                  {...(startError ? { error: startError } : {})}
                >
                  {!job.intent && reading && (
                    <div
                      className="flex flex-wrap items-center gap-x-4"
                      data-testid="curator-ask-reading"
                    >
                      <p role="status" className="py-1 text-sm">
                        {readingLine(reading)}
                      </p>
                      {!reading.asks && OTHER_PLACE[reading.intent] && (
                        <JobSwitch
                          to={jobFor(OTHER_PLACE[reading.intent]!.intent)}
                          words={OTHER_PLACE[reading.intent]!.words}
                        />
                      )}
                    </div>
                  )}
                  {!canSearch &&
                    !who?.problem &&
                    (job.intent ?? reading?.intent) === "online" && (
                      <p
                        data-testid="curator-no-search"
                        className="border-l-2 border-warning pl-2 text-sm"
                      >
                        {chosen?.name ?? setup.model} can&apos;t search the web
                        on this editor, so it can only read pages you give it.
                      </p>
                    )}
                  <WhoAnswers setup={setup} who={who!} />
                </PromptForm>
              </section>
            )}
            {picks && (
              <>
                <ComparePicked {...picks} compare={compare} />
                {picked && <WhoAnswers setup={setup} who={who!} />}
              </>
            )}
            <ReadyAsks
              asks={readyAsks(job.id, people, canSearch, shelf)}
              pages={READY_PAGES[job.id] ?? []}
              onStart={tap}
              busy={starting || who?.problem !== undefined}
              {...(starting && tapped ? { starting: tapped } : {})}
            />
          </>
        )}
      </div>
    </div>
  );
}
