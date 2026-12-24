"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { cn } from "@discontent/component-library/lib/utils";
import type {
  CuratorModelOption,
  CuratorSetup,
} from "recipe-editor/controller/agent/curator";
import {
  guessAsk,
  PLANNED_INTENTS,
  type AgentIntent,
  type AgentIntentChoice,
} from "recipe-editor/controller/agent/intents/guess";
import { planPreview } from "recipe-editor/controller/agent/planSteps";
import {
  BUILD_OPENS,
  buildGroup,
  choicesFrom,
  composeAsk,
  freshChoices,
  specOf,
  type AskSpec,
  type BuildChoices,
  type SuggestWhat,
} from "recipe-editor/controller/agent/askComposer";
import { useKeptState } from "recipe-website-common/context/PageKeeper";
import { BuildPanel, buildGroupName } from "./BuildPanel";
import { IntentName, IntentRow } from "./IntentRow";
import { readKeptAsk, type KeptAsk } from "./keptAsk";
import { ModelChoice } from "./ModelChoice";
import { PickerAsk } from "./PickerAsk";
import { PlanSteps } from "./PlanSteps";
import type { CuratorShopping } from "./ResultCards";
import { PromptForm } from "./PromptForm";
import { CURATOR_TITLE_ID, CuratorBar } from "./CuratorBar";
import { RunView } from "./RunView";
import { StageStrip, type Stage } from "./RunParts";
import { useAgentRun } from "./useAgentRun";
import { WaitingView } from "./WaitingView";
import type { WishToSend } from "./WishChips";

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
    /** 66e: the Build it panel's choices that wrote `prompt`, kept with the run. */
    built?: AskSpec;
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
 * The line under the intent row (51d, D1; the mock-up's): the guess from
 * the words and why, or the person's pick beside the guess, with a way
 * back to the guess. Read from `guess.ts`, the server's own rules, so the
 * page and the run never disagree; nothing is stored (no `localStorage`).
 */
function guessLine(
  picked: AgentIntent | undefined,
  guess: { id: AgentIntent; why: string; asks?: number } | undefined,
  onUseGuess: () => void,
  typed: boolean,
): { line: ReactNode; action?: ReactNode } {
  /* Beside the line, not in the group's description (51d review 6). */
  const back = (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="h-auto min-h-6 px-0"
      onClick={onUseGuess}
    >
      {guess ? "Use the guess" : "Let it guess"}
    </Button>
  );
  /* 57a: one ask per line — the same line rule the server splits by. */
  if (guess?.asks) {
    const asks = (
      <strong className="font-semibold text-foreground">
        {guess.asks} asks
      </strong>
    );
    if (!picked) {
      return {
        line: (
          <>
            Looks like {asks}, one per line: each runs on its own, read by its
            own words.
          </>
        ),
      };
    }
    return {
      line: PLANNED_INTENTS.has(picked) ? (
        <>
          You picked <IntentName id={picked} />. Your lines still run as {asks},
          each read by its own words.
        </>
      ) : (
        <>
          You picked <IntentName id={picked} />: the open loop reads all{" "}
          {guess.asks} lines as one ask.
        </>
      ),
      action: back,
    };
  }
  if (picked) {
    return guess && guess.id !== picked
      ? {
          line: (
            <>
              You picked <IntentName id={picked} />. The guess was{" "}
              <IntentName id={guess.id} />: {guess.why}.
            </>
          ),
          action: back,
        }
      : {
          line: (
            <>
              You picked <IntentName id={picked} />.
            </>
          ),
          ...(guess ? {} : { action: back }),
        };
  }
  if (guess) {
    return {
      line: (
        <>
          Looks like <IntentName id={guess.id} />, guessed from your words:{" "}
          {guess.why}. Pick another to change it.
        </>
      ),
    };
  }
  return {
    line: typed
      ? "No guess from these words: the model decides when you ask, or pick one."
      : "Pick what kind of ask it is, or just ask: it guesses from your words.",
  };
}

/** The ask's box with who answers and the newer-tools toggle. */
function AskPanel({
  setup,
  draft,
  setDraft,
  start,
  starting,
  startError,
  model,
  setModel,
  newerWebTools,
  setNewerWebTools,
  maxPrompt,
  inputRef,
  intent,
  onPickIntent,
  onUseGuess,
  build,
}: {
  /** 66e: the Build it panel, under the box. */
  build?: ReactNode;
  setup: CuratorSetup;
  draft: string;
  setDraft: (value: string) => void;
  start: () => void;
  starting: boolean;
  startError?: string;
  model: CuratorModelOption["id"] | undefined;
  setModel: (id: CuratorModelOption["id"]) => void;
  newerWebTools: boolean;
  setNewerWebTools: (value: boolean) => void;
  maxPrompt: number;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** 51d: the intent the person picked; none, the guess from the words. */
  intent: AgentIntent | undefined;
  onPickIntent: (intent: AgentIntent) => void;
  onUseGuess: () => void;
}) {
  const chosen =
    setup.models?.find((option) => option.id === model) ?? setup.models?.[0];
  const newer = chosen ? chosen.newerWebTools : setup.newerWebTools;
  const guess = draft.trim() ? guessAsk(draft) : undefined;
  return (
    <section
      aria-label="Your ask"
      /* 66c: the wizard's first step, framed, in the one column. */
      className="rounded-lg border border-border bg-card p-3 sm:p-4"
      data-testid="curator-ask-panel"
      /* 70c keeps it (`useKeptState`), so a tab switch needn't ask. */
      data-shell-kept
    >
      <PromptForm
        label="What should the curator do?"
        testId="curator-ask-form"
        value={draft}
        onChange={setDraft}
        onSubmit={start}
        submitLabel="Start"
        busyLabel="Starting…"
        busy={starting}
        max={maxPrompt}
        inputRef={inputRef}
        rows={4}
        placeholder="Find, fetch, import, tag — in plain words"
        linesHint
        {...(startError ? { error: startError } : {})}
        beforeForm={
          <IntentRow
            value={intent ?? (guess?.asks ? undefined : guess?.id)}
            onPick={onPickIntent}
            {...guessLine(intent, guess, onUseGuess, draft.trim() !== "")}
            testId="curator-intents"
          />
        }
        beforeSubmit={
          /* 66e: the panel and the model sit inside the ask's form, and a
           * native checkbox or radio submits it on Enter: here only Start
           * (or Ctrl+Enter in the box) does. */
          <div
            className="contents"
            onKeyDown={(event) => {
              const target = event.target;
              if (
                event.key === "Enter" &&
                target instanceof HTMLInputElement &&
                (target.type === "checkbox" || target.type === "radio")
              ) {
                event.preventDefault();
              }
            }}
          >
            {build}
            <ModelChoice setup={setup} value={model} onChange={setModel} />
          </div>
        }
      >
        {newer && (
          <div
            className="flex items-start gap-2"
            data-testid="curator-newer-web-tools"
          >
            <Checkbox
              id="curator-newer-web-tools"
              className="mt-0.5"
              checked={newerWebTools}
              onCheckedChange={(value) => setNewerWebTools(value === true)}
              aria-describedby="curator-newer-web-tools-hint"
            />
            <div className="flex flex-col gap-0.5">
              <label htmlFor="curator-newer-web-tools" className="text-sm">
                Use newer web tools
              </label>
              <p
                id="curator-newer-web-tools-hint"
                className="text-xs text-muted-foreground"
              >
                Claude&apos;s web search with dynamic filtering: fewer tokens on
                a search-heavy ask. Its follow-ups keep it.
              </p>
            </div>
          </div>
        )}
      </PromptForm>
    </section>
  );
}

/**
 * The curator page (44d; variant B "Ask, watch, approve", 48b; 66c, a
 * wizard in one column). Three views, one at a time, under one bar (the
 * title, New ask, "Waiting on you (N)" and History):
 *
 * - **Ask** (`/curator`): the ask — its kind, who answers, at what cost —
 *   with what it will do or the examples under it.
 * - **The run** (`?run=<id>`): Ask → Working → Review, what it suggests
 *   first, the work log condensed under it, the follow-up last (RunView).
 * - **Waiting on you** (`?show=waiting`, and ⌘K's `?show=review`): every
 *   held change across the runs (65e), with One at a time.
 *
 * The runs list is its own page, `/curator/history` (66c). `run` and
 * `prompt` are the URL's: a run opens from a link and Back goes back; ⌘K
 * fills `prompt` without starting it (Ed6), and since 66a `promptIntent`
 * (`?intent=`, with a prompt) picks the intent its hand-off guessed, only
 * while the ask is the one handed off — never started.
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
  build: buildWhat,
  people = 1,
  meals = [],
  ideas,
}: {
  /** 66e: `?build=` — the Build it panel opened on this choice. */
  build?: SuggestWhat;
  /** 66e: My days' people, the panel's starting "for N". */
  people?: number;
  /** 66e: My days' meals, named under Whole days. */
  meals?: readonly string[];
  /** 66e: Tonight's ideas (server-drawn), shown while the box is empty. */
  ideas?: ReactNode;
  /**
   * The curator's models; absent with no model set up (68s, f02): the Ask
   * step is then the Build it panel's week of dinners, picked without a
   * model (`PickerAsk`).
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
  /* 68s (f02): no model set up — the no-AI picker answers the panel. */
  const picker = setup === undefined;
  /* 66e: the Build it panel's choices, kept while it is closed (× or
   * another kind) so it opens again on them; `buildOpen`, whether it
   * shows. The box is paused while it says other than they compose (typed
   * over). With `?build=` and no ask handed, they write the box from the
   * start. */
  const [choices, setChoices] = useState<BuildChoices | undefined>(() =>
    picker
      ? freshChoices("week", people, 0)
      : buildWhat
        ? freshChoices(buildWhat, people, 0)
        : undefined,
  );
  const [buildOpen, setBuildOpen] = useState(buildWhat !== undefined);
  const build = buildOpen ? choices : undefined;
  const [draft, setDraft] = useState(
    () => prompt ?? (choices ? composeAsk(specOf(choices)).prompt : ""),
  );
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string>();
  /* 46d: Claude's newer web tools, off by default (Ea3), per run. */
  const [newerWebTools, setNewerWebTools] = useState(false);
  /* 48b (Db5): who answers this ask: the editor's own model by default. */
  const [model, setModel] = useState<CuratorModelOption["id"] | undefined>(
    setup?.models?.[0]?.id,
  );
  /* 51d (D1): the intent picked for the next ask; none, the guess (`auto`). */
  const [intent, setIntent] = useState<AgentIntent | undefined>(() =>
    choices && !prompt ? composeAsk(specOf(choices)).intent : undefined,
  );
  /* 66a review: the hand-off's guess (`?intent=`) is pressed only while
   * the ask is the one handed off; edited, the guess is the page's again. */
  const [handed, setHanded] = useState(
    prompt && promptIntent ? { prompt, intent: promptIntent } : undefined,
  );
  const picked =
    intent ?? (handed && draft === handed.prompt ? handed.intent : undefined);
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

  const [buildGen, setBuildGen] = useState(1);
  /** "Use my choices again" set this typed ask aside, to go back to. */
  const [setAside, setSetAside] = useState<string | null>(null);
  /** The open panel's ask; `lastComposed`, the choices' ask, open or not. */
  const composed = build ? composeAsk(specOf(build)) : undefined;
  const lastComposed = choices ? composeAsk(specOf(choices)) : undefined;
  /** The box says `ask` — one test for paused, for writing and for Start. */
  const says = (ask: { prompt: string } | undefined) =>
    ask !== undefined && draft.trim() === ask.prompt;
  const buildPaused = composed !== undefined && !says(composed);
  const nextGen = () => {
    setBuildGen((n) => n + 1);
    return buildGen + 1;
  };
  /** The panel's choices changed: they write the box unless it's paused. */
  const applyBuild = (next: BuildChoices) => {
    setChoices(next);
    if (says(composed)) {
      const now = composeAsk(specOf(next));
      setDraft(now.prompt);
      setIntent(now.intent);
    }
  };
  /**
   * Open the panel on `what` (a chip, or `?build=`), on the choices it had
   * — open now, or closed by × or another kind — else fresh ones.
   */
  const openBuild = (opens: SuggestWhat) => {
    /* Plan meals opens on its last choice (a week, or whole days). */
    const what = choices && opens === "week" ? choices.plan : opens;
    const next = choices
      ? { ...choices, what, ...(what === "tonight" ? { onHand: true } : {}) }
      : freshChoices(what, people, nextGen());
    const now = composeAsk(specOf(next));
    setChoices(next);
    setBuildOpen(true);
    setSetAside(null);
    /* An empty box, or one the choices wrote (open or closed since): they
     * write it. Typed over, the panel opens paused, the person's text kept. */
    if (draft.trim() === "" || says(lastComposed)) setDraft(now.prompt);
    return now;
  };
  /**
   * Close the panel, keeping its choices; and take `?build=` off the
   * address, so the Suggestions link (the same address) opens it again.
   */
  const closeBuild = () => {
    setBuildOpen(false);
    setSetAside(null);
    if (buildWhat) {
      const params = new URLSearchParams(window.location.search);
      params.delete("build");
      const query = params.toString();
      router.replace(query ? `/curator?${query}` : "/curator", {
        scroll: false,
      });
    }
  };
  /** 66e: a chip pressed — Plan meals, Find online, What's on hand open it. */
  const pickIntent = (next: AgentIntent) => {
    const opens = BUILD_OPENS[next];
    if (opens) {
      if (!build || buildGroup(build.what) !== buildGroup(opens)) {
        openBuild(opens);
      } else if (opens === "tonight" && !build.onHand) {
        applyBuild({ ...build, onHand: true });
      } else if (draft.trim() === "" && composed) {
        /* The box emptied with the panel open: the chip fills it again. */
        setDraft(composed.prompt);
      }
    } else if (next === "mine" && build?.what === "tonight") {
      /* Tonight from my recipes: the same panel, a search of mine. */
      if (build.onHand) applyBuild({ ...build, onHand: false });
    } else if (build) {
      closeBuild();
    }
    setIntent(next);
  };
  /** 66e: "Change and run again" — a run's choices, set back exactly. */
  const rebuild = (
    spec: AskSpec,
    runModel?: CuratorModelOption["id"],
    runNewerWebTools?: boolean,
  ) => {
    const now = composeAsk(spec);
    setChoices(choicesFrom(spec, nextGen()));
    setBuildOpen(true);
    setSetAside(null);
    setNewerWebTools(runNewerWebTools === true);
    setDraft(now.prompt);
    setIntent(now.intent);
    setHanded(undefined);
    setStartError(undefined);
    if (runModel && setup?.models?.some((option) => option.id === runModel)) {
      setModel(runModel);
    }
    router.push("/curator");
  };

  /* 70c: the installed app comes back to the ask as it was: what was typed,
   * the panel's choices and what was picked for it. */
  useKeptState(
    "ask",
    {
      draft,
      choices,
      buildOpen,
      setAside,
      intent,
      handed,
      model,
      newerWebTools,
    } satisfies KeptAsk,
    (kept) => {
      const back = readKeptAsk(kept);
      if (!back) return;
      setDraft(back.draft.slice(0, maxPrompt));
      if (back.choices) setChoices({ ...back.choices, gen: nextGen() });
      setBuildOpen(back.buildOpen && !!(back.choices ?? choices));
      setSetAside(back.setAside);
      setIntent(back.intent);
      setHanded(back.handed);
      setNewerWebTools(back.newerWebTools);
      if (setup?.models?.some((option) => option.id === back.model)) {
        setModel(back.model);
      }
    },
  );

  /* ⌘K's hand-off on this very page: a new `?prompt=` fills the box. */
  const [seenPrompt, setSeenPrompt] = useState(prompt);
  if (prompt !== seenPrompt) {
    setSeenPrompt(prompt);
    if (prompt) {
      setDraft(prompt);
      setIntent(undefined);
      setHanded(promptIntent ? { prompt, intent: promptIntent } : undefined);
      setBuildOpen(false);
      setSetAside(null);
    }
  }
  /* 66e: a new `?build=` on this very page opens the panel on it, by the
   * chip's rule: the box is rewritten when it is empty or says the
   * choices' ask, and the kind is pressed as the chip would press it. */
  const [seenBuild, setSeenBuild] = useState(buildWhat);
  if (buildWhat !== seenBuild) {
    setSeenBuild(buildWhat);
    if (buildWhat) setIntent(openBuild(buildWhat).intent);
  }

  const poll = useAgentRun(run, { carryFrom });

  /* 66c review: a change of view in the page (New ask, a run opened from
   * the waiting list, Waiting on you) moves focus to it — the ask box on
   * the ask, else the bar's title — unless a run started here takes it
   * (`focusFor`). Not on the first view: the page's own load. The runs
   * list is History's now, so a run's end reads nothing again here. */
  const shownView = run ? `run:${run}` : (view ?? "ask");
  const lastView = useRef(shownView);
  useEffect(() => {
    if (lastView.current === shownView) return;
    lastView.current = shownView;
    if (run && focusFor?.id === run) return;
    if (!run && view !== "waiting") inputRef.current?.focus();
    else document.getElementById(CURATOR_TITLE_ID)?.focus();
  }, [shownView, run, view, focusFor]);

  const chosen =
    setup?.models?.find((option) => option.id === model) ?? setup?.models?.[0];
  /* 62i: this editor's Claude, for "Continue with Claude"'s line. */
  const claudeOption = setup?.models?.find((option) => option.id === "claude");
  const start = async () => {
    setStarting(true);
    setStartError(undefined);
    const answer = await startRun(draft.trim(), {
      newerWebTools:
        (chosen ? chosen.newerWebTools : setup?.newerWebTools === true) &&
        newerWebTools,
      /* Only where there is a choice: else the editor's own model. */
      ...((setup?.models?.length ?? 0) > 1 && model ? { model } : {}),
      /* 51d: the pick, else the guess: `auto`, so the server's rules (the
       * same `guess.ts`) or its model decide, never a second copy here. */
      intent: picked ?? "auto",
      /* 66e: the panel's choices go with the run only when they wrote
       * exactly this ask, as this kind: "Change and run again" sets them
       * back. Typed over, the ask is the person's own. */
      ...(build && composed && says(composed) && picked === composed.intent
        ? { built: specOf(build) }
        : {}),
    });
    setStarting(false);
    if ("error" in answer) {
      setStartError(answer.error);
      return;
    }
    setDraft("");
    setIntent(undefined);
    setBuildOpen(false);
    setSetAside(null);
    setFocusFor({ id: answer.job, where: "heading" });
    router.push(`/curator?run=${answer.job}`);
  };

  /**
   * 68s (f02): "Pick dinners" with no model — the panel's week of dinners,
   * its choices sent as `built` (the server runs the picker on them only).
   */
  const startPicker = async () => {
    if (!choices) return;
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
    const runModel =
      spec?.model === "local" ||
      spec?.model === "import" ||
      spec?.model === "claude"
        ? spec.model
        : undefined;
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
    const runModel =
      spec?.model === "local" ||
      spec?.model === "import" ||
      spec?.model === "claude"
        ? spec.model
        : undefined;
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
            onRebuild={rebuild}
          />
        ) : view === "waiting" ? (
          <WaitingView />
        ) : !setup ? (
          /* 68s (f02): no model — the panel's week of dinners, picked from
           * your recipes (whatever choice a link opened it on); Tonight's
           * ideas need no model either. */
          <>
            {choices && (
              <PickerAsk
                choices={{ ...choices, what: "week", plan: "week" }}
                onChange={setChoices}
                meals={meals}
                start={() => void startPicker()}
                starting={starting}
                {...(startError ? { startError } : {})}
              />
            )}
            {ideas}
          </>
        ) : (
          <>
            <p className="max-w-prose text-sm text-muted-foreground">
              Finds, fetches and imports recipes with the same tools Claude Code
              uses — and holds every change for you to approve.
            </p>
            <StageStrip stages={ASK_STAGES} label="How a run goes" />
            {/* 66e: the panel opening (or turning to another kind) is said. */}
            <p
              className="sr-only"
              aria-live="polite"
              data-testid="curator-build-said"
            >
              {build
                ? `Build it: ${buildGroupName(build.what)}, under the box.`
                : ""}
            </p>
            <AskPanel
              setup={setup}
              draft={draft}
              setDraft={(value) => {
                setDraft(value);
                setSetAside(null);
              }}
              start={() => void start()}
              starting={starting}
              {...(startError ? { startError } : {})}
              model={model}
              setModel={setModel}
              newerWebTools={newerWebTools}
              setNewerWebTools={setNewerWebTools}
              maxPrompt={maxPrompt}
              inputRef={inputRef}
              intent={picked}
              onPickIntent={pickIntent}
              onUseGuess={() => {
                setIntent(undefined);
                setHanded(undefined);
                if (build) closeBuild();
              }}
              {...(build
                ? {
                    build: (
                      <BuildPanel
                        choices={build}
                        onChange={applyBuild}
                        meals={meals}
                        paused={buildPaused}
                        setAside={setAside !== null}
                        onResume={() => {
                          if (!composed) return;
                          setSetAside(draft);
                          setDraft(composed.prompt);
                          setIntent(composed.intent);
                        }}
                        onBackToText={() => {
                          if (setAside === null) return;
                          setDraft(setAside);
                          setSetAside(null);
                        }}
                        onClose={() => {
                          closeBuild();
                          inputRef.current?.focus();
                        }}
                      />
                    ),
                  }
                : {})}
            />
            {draft.trim() !== "" || picked !== undefined ? (
              <PlanSteps
                steps={planPreview(
                  picked ??
                    (draft.trim() ? guessAsk(draft)?.id : undefined) ??
                    "any",
                )}
                heading="What it will do"
                headingLevel={2}
                preview
              />
            ) : (
              /* 66e: an empty ask: tonight's ideas, in place of 51d's
               * generic examples. */
              ideas
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The Ask step's strip: where a run goes from here (66c). */
const ASK_STAGES: Stage[] = [
  { name: "Ask", note: "say what you want", state: "current" },
  { name: "Working", note: "it reads and searches", state: "next" },
  { name: "Review", note: "you OK each change", state: "next" },
];
