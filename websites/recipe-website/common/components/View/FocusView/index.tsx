"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { FocusScope } from "@radix-ui/react-focus-scope";
import {
  AlarmClockPlus,
  ArrowLeft,
  ArrowRight,
  PictureInPicture2,
} from "lucide-react";
import StyledMarkdown from "@discontent/component-library/components/Markdown";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { useCloseOnBack } from "@discontent/component-library/lib/useCloseOnBack";
import { cn } from "@discontent/component-library/lib/utils";
import type {
  DrinkSpec,
  Ingredient,
  Instruction,
  InstructionEntry,
} from "../../../controller/types";
import type { StepLines } from "../../../util/stepIngredients";
import type { StepDoneWhen } from "../../../util/doneTemps";
import {
  prepElsewhere,
  prepTick,
  stepGroupsShown,
  type PrepList,
  type RecipePrep,
} from "../../../util/prepGroups";
import { markOunces } from "../../../util/barUnits";
import { stepPlainText } from "../../../util/stepPlainText";
import { COOK_VIEW_PARAM } from "../../../util/cookViewParam";
import { DrinkSpecBar } from "../DrinkSpec";
import { MultiplierInput } from "../Multiplier";
import { joinSplitNumbers } from "../../../util/writtenNumbers";
import { Multiplyable } from "../Multiplier/Multiplyable";
import { HALF_DAY_MS, useKeptState } from "../../../context/PageKeeper";
import {
  usePageAddress,
  usePane,
  type PageAddress,
} from "../../../context/PageAddress";
import { appState } from "../../../state/appState";
import {
  cookProgress,
  type CookLayout,
  type CookProgress,
} from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import { DishSwitch, useTimersOnChips } from "../../CookingNow";
import { dishQuery, moveDish } from "../../CookingNow/cookingNow";
import { PrepDone, PrepGroups, PrepToggle, usePrepList } from "../Prep";
import { AlsoCooking, ElsewhereOffer } from "../../CookingNow/Elsewhere";
import { StepText, TimerAnnouncer, TimerTray, useTimers } from "../Timers";
import { ChoicePicker, useChoices, useFillStep } from "../Choices";
import { LineSides } from "../Choices/LineSides";
import {
  ChangeableItem,
  ChangedByYou,
  ChangeLinesToggle,
  ChangeStepButton,
  type PageLine,
} from "../ChangeLines";
import { DoneWhen } from "../DoneWhen";
import { StepVideo } from "../StepVideo";
import { useSwapLines } from "../Swaps";
import { useScreenWakeLock } from "../WakeLock";
import { BigTaps, ReadAloudToggle, useReadAloud } from "./ReadAloud";
import {
  cookPicks,
  hasChoices,
  pathIngredients,
  plainChoices,
  shownPath,
  type ShownPath,
} from "../../../util/alternatives";
import {
  changeProgress,
  cookAbout,
  firstOpenStep,
  ingredientTicks,
  NO_PROGRESS,
  stepElsewhere,
  stepTicks,
  toggled,
} from "../Ticks/cookProgress";
import { markOpened } from "../Ticks/cookClock";

/**
 * Bar view / Cook view (27c; one step at a time since 42c2, canvas B): the
 * recipe as something to work from, not read.
 *
 * A full-screen overlay inside the recipe view, so it shares the page's
 * `MultiplierProvider`, `UnitProvider` and `TimersProvider` — whatever the
 * reader scaled or switched to on the page is what the big type shows, a
 * timer started on the page is still running here, and the scaler is here
 * too. Common code, so the editor and the export both have it.
 *
 * Two layouts, switched by "One step" / "All steps": one step on screen with
 * Back and Done (Done ticks the step and moves on) and the ingredient lines
 * that step names (42c1's matches, scaled); or every ingredient and step as
 * checklists, as before. The cook view opens on one step; the bar view on
 * all steps — a drink is a list to pour, two steps long (Dc2-4). The
 * ticks are the page's own (`Ticks/cookProgress.ts`), kept with the step on
 * screen and the layout.
 *
 * The screen stays on while it is open: a `screen` wake lock, feature-detected
 * (Firefox and older Safari have none, and the view works the same without
 * it), re-acquired on `visibilitychange` because the browser drops the lock
 * whenever the tab is hidden, and released on close. Esc, the close button
 * and a phone's Back exit. Hidden in print — the page underneath is what prints.
 *
 * With another dish on the go (`CookingNow`), a row under the name goes from
 * one to the other; each has its own step, ticks, scale and timers. A bar view
 * shows the row and is no dish itself: a drink is poured in two minutes.
 */
interface FocusViewProps {
  name: string;
  /** The recipe's slug: the key its ticks are kept under. */
  slug: string;
  drink?: DrinkSpec;
  ingredients?: Ingredient[];
  instructions?: InstructionEntry[];
  /** 42c1's step → ingredient-line matches, computed on the server. */
  uses?: StepLines;
  /** The steps' prep groups, when any has one. */
  prep?: RecipePrep;
  /** The step each piece of meat finishes cooking in, from the server. */
  doneWhen?: StepDoneWhen;
  /** The recipe's own notes (47j): a closed "Notes" block, not steps. */
  notes?: string[];
  /** 71f: what to offer once the last step is done (the editor's "Made it"). */
  afterCooking?: ReactNode;
}

/**
 * The recipe's notes in the cook view (47j): one closed disclosure, after
 * the ingredients (one step at a time) or the steps (all of them), so they
 * are a tap away and never in the steps' way.
 */
function CookNotes({ notes }: { notes?: string[] }) {
  if (!notes?.length) return null;
  return (
    <details
      className="rounded-md border border-border bg-card px-4 py-2"
      data-testid="cook-notes"
    >
      <summary className="-mx-4 -my-2 cursor-pointer px-4 py-3 font-medium">
        Notes ({notes.length})
      </summary>
      <ol className="list-decimal space-y-2 py-2 pl-6 text-lg sm:text-xl">
        {notes.map((note, index) => (
          <li key={index}>
            <StyledMarkdown>{note}</StyledMarkdown>
          </li>
        ))}
      </ol>
    </details>
  );
}

type FlatStep = Omit<Instruction, "uses" | "prep"> & {
  group?: string;
  /** The lines it brings in (`stepUses`), not the names it stores. */
  uses?: number[];
  /** Its entry, and its place in that. */
  at: [entry: number, step: number];
  /** Its name among the ticks (`stepTicks`). */
  tick: string;
  /** What its timers are keyed by on the page (45e): the same timer here. */
  timerKey?: number | string;
};

/**
 * Every step on the path in order, a group's steps under the group's name,
 * with what each uses (45e: the chosen option's steps only, and only the
 * lines on the path). Without alternatives, every step.
 */
function flattenSteps(
  instructions: InstructionEntry[] = [],
  uses: StepLines | undefined,
  path: ShownPath,
): FlatStep[] {
  const onPath = (lines?: number[]) =>
    lines?.filter((line) => path.lines[line] !== false);
  const ticks = stepTicks(instructions);
  return instructions.flatMap((entry, i) => {
    if (!path.entries[i]) return [];
    return "instructions" in entry
      ? (entry.instructions ?? []).map((step, j) => ({
          ...step,
          group: entry.name,
          uses: onPath(uses?.[i]?.[j]),
          at: [i, j],
          tick: ticks[i][j],
          timerKey: path.steps[i]?.[j]?.timerKey,
        }))
      : [
          {
            ...entry,
            uses: onPath(uses?.[i]?.[0]),
            at: [i, 0],
            tick: ticks[i][0],
            timerKey: path.steps[i]?.[0]?.timerKey,
          },
        ];
  });
}

/**
 * What there is to cook on the reader's path, and how far it has got: the
 * view's own, and what keeps the dish on the list (`KeptDish`).
 */
function useCook({
  slug,
  ingredients,
  instructions,
  uses,
}: Pick<FocusViewProps, "slug" | "instructions" | "uses"> & {
  ingredients: Ingredient[];
}) {
  /* 45e: one path to cook — the page's pick, an "All" read as the default
     (G2) — and the compact picker here changes it for the page too. */
  const context = useChoices();
  const choices = useMemo(
    () => context?.choices ?? plainChoices(instructions, ingredients.length),
    [context?.choices, instructions, ingredients.length],
  );
  const pagePicks = context?.picks;
  const picks = useMemo(
    () => cookPicks(choices, pagePicks),
    [choices, pagePicks],
  );
  /* 65k2: a plan row's fill-ins, in the lines and the steps. */
  const fills = context?.fills;
  const path = useMemo(
    () => shownPath(choices, picks, fills),
    [choices, picks, fills],
  );
  const steps = useMemo(
    () => flattenSteps(instructions, uses, path),
    [instructions, uses, path],
  );
  const about = cookAbout(slug, choices, picks);
  const [kept] = useAppState(cookProgress, about);
  return {
    context,
    choices,
    picks,
    path,
    steps,
    about,
    progress: kept ?? NO_PROGRESS,
  };
}

/** The places in `ticks` that are ticked. */
const ticked = (list: string[], ticks: string[]) =>
  new Set(ticks.flatMap((tick, i) => (list.includes(tick) ? [i] : [])));

/** Which steps are done, and the one the cook view is on. */
function cookPlace(progress: CookProgress, steps: FlatStep[]) {
  const done = ticked(
    progress.done,
    steps.map(({ tick }) => tick),
  );
  const current = Math.min(
    progress.step ?? firstOpenStep(done, steps.length),
    Math.max(0, steps.length - 1),
  );
  return { done, current };
}

const NO_INGREDIENTS: Ingredient[] = [];

/**
 * Keeps the recipe among the dishes on the go: from the cook view's opening
 * until its last step is done. Ticks on the page alone move it on, and never
 * put it there.
 */
function KeptDish({
  name,
  slug,
  ingredients = NO_INGREDIENTS,
  instructions,
  uses,
  open,
}: FocusViewProps & { open: boolean }) {
  const address = usePageAddress();
  const { steps, about, progress } = useCook({
    slug,
    ingredients,
    instructions,
    uses,
  });
  useEffect(() => {
    if (open) markOpened(about);
  }, [open, about]);
  useEffect(() => {
    if (steps.length === 0) return;
    /* Read now: a page the server rendered first draws with nothing kept. */
    const kept = appState().get(cookProgress, about) ?? NO_PROGRESS;
    const { done, current } = cookPlace(kept, steps);
    moveDish(
      {
        slug,
        name,
        about,
        query: dishQuery(address.read().search),
        step: current,
        of: steps.length,
        started: current > 0 || kept.done.length + kept.gathered.length > 0,
      },
      { open, finished: done.has(steps.length - 1), now: Date.now() },
    );
  }, [name, slug, about, steps, progress, open, address]);
  return null;
}

/** A step as a short line for the Done button: its title, or its words. */
function stepPreview(step: FlatStep): string {
  return step.name || stepPlainText(step.text);
}

/**
 * A step checkbox's name: its title and words as plain text, so the timer
 * buttons inside its label (their countdown changing twice a second) are not
 * part of it (42c2 review).
 */
function stepCheckboxName(step: FlatStep): string {
  const words = stepPlainText(step.text);
  return step.name ? `${step.name}. ${words}` : words;
}

const markdownComponents = { Multiplyable };

/* Done, and still there to read again ("was that 350 or 375?"): the quiet
   grey beside its tick, never faded or struck through. */
const DONE = "text-muted-foreground";

/*
 * The page's checklists, sized for a counter: a box big enough to hit with a
 * floury thumb, nudged down to sit on the first line of the big type.
 */
const focusCheckboxClassName = "mt-1 size-7 sm:mt-1.5 [&_svg]:size-5";

/** One ingredient line as a checklist row, in the view's big type. */
function IngredientCheck({
  line,
  note,
  checked,
  onToggle,
  className,
}: {
  line: string;
  /** Small words under it. */
  note?: string;
  checked: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "touch-tall flex cursor-pointer flex-row items-start gap-3 transition-colors [--touch-z:-1]",
        checked && DONE,
        className,
      )}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={onToggle}
        className={focusCheckboxClassName}
      />
      <span className="min-w-0 flex-1">
        <StyledMarkdown components={markdownComponents}>
          {markOunces(line)}
        </StyledMarkdown>
        {note && (
          <span className="block text-base text-muted-foreground">{note}</span>
        )}
      </span>
    </label>
  );
}

/** What the checklists need to lay their lines out by prep group. */
interface PrepChecks {
  list: PrepList;
  weights: RecipePrep["weights"];
  on: boolean;
  about: string;
  ticks: string[];
  ticked: (tick: string) => boolean;
  onToggle: (tick: string) => void;
}

/** Every ingredient line as a checklist, headings between. */
function IngredientChecklist({
  ingredients,
  shown,
  gathered,
  onToggle,
  prep,
  lineOf,
  className,
}: {
  ingredients: Ingredient[];
  /** A line as the recipe stores it, for "Change a line". */
  lineOf: (index: number, tick?: string) => PageLine;
  prep?: PrepChecks;
  /** Line → on the path (45e); the others are left out. */
  shown: boolean[];
  gathered: Set<number>;
  onToggle: (index: number) => void;
  className?: string;
}) {
  if (prep) {
    return (
      <div className={className}>
        <PrepToggle big />
        {prep.on ? (
          <PrepGroups
            list={prep.list}
            weights={prep.weights}
            lines={ingredients}
            ticks={prep.ticks}
            about={prep.about}
            className="mt-3 space-y-5 [&_ul]:mt-2 [&_ul]:space-y-3"
            row={(line, tick, note, weight) => (
              <ChangeableItem
                key={line}
                line={lineOf(line, tick)}
                className="pointer-coarse:isolate"
              >
                <IngredientCheck
                  line={ingredients[line].ingredient}
                  note={note}
                  checked={prep.ticked(tick)}
                  onToggle={() => prep.onToggle(tick)}
                />
                {weight}
                <LineSides line={line} className="mt-2 pl-10" />
                <ChangedByYou line={lineOf(line)} link={false} />
              </ChangeableItem>
            )}
          />
        ) : (
          <IngredientChecklist
            ingredients={ingredients}
            shown={shown}
            gathered={gathered}
            onToggle={onToggle}
            lineOf={lineOf}
            className="mt-3"
          />
        )}
      </div>
    );
  }
  return (
    <ul className={cn("space-y-3", className)}>
      {ingredients.map(({ ingredient, type }, i) =>
        shown[i] === false ? null : type === "heading" ? (
          <li
            key={i}
            className="pt-2 text-lg font-semibold text-muted-foreground"
          >
            <StyledMarkdown components={markdownComponents}>
              {joinSplitNumbers(ingredient)}
            </StyledMarkdown>
          </li>
        ) : (
          <ChangeableItem
            key={i}
            line={lineOf(i)}
            className="pointer-coarse:isolate"
          >
            <IngredientCheck
              line={ingredient}
              checked={gathered.has(i)}
              onToggle={() => onToggle(i)}
            />
            <LineSides line={i} className="mt-2 pl-10" />
            <ChangedByYou line={lineOf(i)} link={false} />
          </ChangeableItem>
        ),
      )}
    </ul>
  );
}

/**
 * The step on screen, in the small window: read, and moved with the same Back
 * and Done. The buttons stay focusable at either end, as the view's do.
 */
function SmallStep({
  name,
  step,
  number,
  of,
  text,
  lines,
  done,
  onBack,
  onDone,
}: {
  name: string;
  step: FlatStep;
  number: number;
  of: number;
  text: string;
  /** The ingredient lines it uses, as the view shows them. */
  lines: string[];
  done: boolean;
  onBack?: () => void;
  onDone?: () => void;
}) {
  return (
    <section
      aria-label={name}
      data-testid="small-step"
      /* Another window's keys: Tab there is not the cook view's focus trap's. */
      onKeyDown={(event) => event.stopPropagation()}
      className="flex flex-col gap-2"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="min-w-0 truncate font-semibold">{name}</h1>
        <p
          aria-live="polite"
          className="shrink-0 font-mono text-xs text-muted-foreground"
        >
          Step {number} of {of}
        </p>
      </div>
      <div className={cn("text-lg leading-normal", done && DONE)}>
        {step.name && <p className="font-semibold">{step.name}</p>}
        <StepText
          text={text}
          step={number}
          timerKey={step.timerKey}
          components={markdownComponents}
        />
      </div>
      {lines.length > 0 && (
        <ul
          aria-label="For this step"
          className="border-t border-border pt-2 text-sm text-muted-foreground"
        >
          {lines.map((line, index) => (
            <li key={index}>
              <StyledMarkdown components={markdownComponents}>
                {markOunces(line)}
              </StyledMarkdown>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          aria-disabled={!onBack || undefined}
          onClick={onBack}
        >
          <ArrowLeft aria-hidden="true" />
          Back
        </Button>
        <Button
          type="button"
          className="h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          aria-disabled={!onDone || undefined}
          onClick={onDone}
        >
          {!onDone
            ? "Last step done"
            : number === of
              ? "Done, last step"
              : "Done"}
        </Button>
      </div>
    </section>
  );
}

function FocusOverlay({
  name,
  slug,
  drink,
  ingredients = NO_INGREDIENTS,
  instructions,
  uses,
  prep,
  doneWhen,
  notes,
  afterCooking,
  label,
  defaultLayout,
  onClose,
}: FocusViewProps & {
  label: string;
  defaultLayout: CookLayout;
  onClose: () => void;
}) {
  const kitchen = useTimers();
  /* The window on top of other work, which this view has a step for. */
  const small = kitchen?.small;
  const holdSmall = small?.hold;
  useEffect(() => holdSmall?.(), [holdSmall]);
  const stepRef = useRef<HTMLElement>(null);
  /* Set by Done: once the next step renders, focus moves to it. */
  const focusStep = useRef(false);
  const awake = useScreenWakeLock();
  const { context, choices, picks, path, steps, about, progress } = useCook({
    slug,
    ingredients,
    instructions,
    uses,
  });
  const fillStep = useFillStep();
  /* 65k: a picked side of an "X or Y" line reads alone here too. */
  /* And what is used instead today ("Out of it?" on the page). */
  const swapLines = useSwapLines();
  const pathLines = useMemo(
    () => swapLines(pathIngredients(ingredients, path)),
    [swapLines, ingredients, path],
  );
  const lineTicks = useMemo(() => ingredientTicks(ingredients), [ingredients]);
  const { list: prepGroups, on: byGroup } = usePrepList(
    ingredients,
    prep,
    path,
  );

  /* Beside another page it covers its own side alone, and the page in front
   * goes on: Back is that one's, and so is Escape pressed there. */
  const frame = usePane()?.frame;
  useCloseOnBack(!frame, onClose);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      /* Prevented: a pop-up over the view has taken it. */
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (frame && !frame.contains(event.target as Node)) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    if (frame) return () => document.removeEventListener("keydown", onKey);
    /* The page underneath should not scroll behind the overlay. */
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose, frame]);

  const { done, current } = cookPlace(progress, steps);
  const gathered = ticked(progress.gathered, lineTicks);
  /* No steps, no step to show: the checklist alone. */
  const layout: CookLayout =
    steps.length === 0 ? "list" : (progress.layout ?? defaultLayout);
  const step = steps[current];
  const last = current === steps.length - 1;
  const next = steps[current + 1];
  /* The other dishes on the go, and the timers their row already shows. */
  const timers = kitchen?.timers ?? [];
  const now = kitchen?.now ?? 0;
  const onChips = useTimersOnChips(slug, timers, now);

  useEffect(() => {
    if (!focusStep.current) return;
    focusStep.current = false;
    stepRef.current?.focus();
  }, [current]);

  /* Ticking the one step on screen keeps it there. */
  const toggleStep = (index: number) =>
    changeProgress(about, (kept) => {
      const next = toggled(kept, "done", steps[index].tick);
      return layout === "step"
        ? { ...next, step: current }
        : stepElsewhere(next);
    });
  const toggleTick = (tick: string) =>
    changeProgress(about, (kept) => toggled(kept, "gathered", tick));
  const toggleIngredient = (index: number) => toggleTick(lineTicks[index]);
  const isGathered = (tick: string) => progress.gathered.includes(tick);
  const prepChecks: PrepChecks | undefined = prepGroups && {
    list: prepGroups,
    weights: prep?.weights,
    on: byGroup,
    about,
    ticks: lineTicks,
    ticked: isGathered,
    onToggle: toggleTick,
  };
  const setLayout = (value: CookLayout) =>
    changeProgress(about, (kept) => ({ ...kept, layout: value }));
  /*
   * Back on the first step and Done on a finished last step do nothing, but
   * stay focusable (`aria-disabled`, not `disabled`): disabling the button in
   * the reader's hand would drop focus to <body>, and the next Tab out of
   * the dialog (42c2 review).
   */
  const canGoBack = current > 0;
  const canFinish = !(last && done.has(current));
  const back = () => {
    if (!canGoBack) return;
    changeProgress(about, (kept) => ({ ...kept, step: current - 1 }));
  };
  /* Done: tick the step on screen and move to the next, focus with it. */
  const finish = () => {
    if (!canFinish) return;
    if (!last) focusStep.current = true;
    moveOn();
  };
  const moveOn = () => {
    if (!canFinish) return;
    changeProgress(about, (kept) => ({
      ...(done.has(current) ? kept : toggled(kept, "done", step.tick)),
      step: last ? current : current + 1,
    }));
  };

  const stepLines = (step?.uses ?? []).filter(
    (index) => ingredients[index] && ingredients[index].type !== "heading",
  );
  /* What the step measures out, by group; one group of them all, with no
     name, on a recipe or a step nobody grouped. */
  const stepGroups =
    step && prep && prepGroups
      ? stepGroupsShown(ingredients, prep, path, ...step.at).map((group) => ({
          ...group,
          rows: group.lines.map((line) => ({
            line,
            tick: prepTick(prepGroups, lineTicks, line, group.key),
            note: prepElsewhere(prepGroups, line, group.key),
          })),
        }))
      : [
          {
            key: "",
            name: undefined,
            note: undefined,
            rows: stepLines.map((line) => ({
              line,
              tick: lineTicks[line],
              note: undefined,
            })),
          },
        ];

  /* The lines as the recipe stores them, whatever is shown in their place. */
  const lineOf = (index: number, tick = lineTicks[index]): PageLine => ({
    place: { part: "ingredient", index },
    stored: ingredients[index].ingredient,
    about,
    tick,
  });
  const stepLine = (each: FlatStep, number: number): PageLine => ({
    place: { part: "step", entry: each.at[0], step: each.at[1] },
    stored: each.text,
    about,
    tick: each.tick,
    number,
  });

  const aloud = useReadAloud(
    layout === "step" && step
      ? {
          number: current + 1,
          of: steps.length,
          name: step.name,
          text: fillStep(step.text),
          lines: stepLines.map((index) => pathLines[index].ingredient),
        }
      : undefined,
    `${about} ${current}`,
  );

  return (
    <div
      role="dialog"
      aria-modal={frame ? undefined : "true"}
      aria-label={`${label}: ${name}`}
      data-testid="focus-view"
      data-layout={layout}
      className={cn(
        "z-50 overflow-y-auto bg-background text-foreground print:hidden",
        frame
          ? "absolute inset-0"
          : "fixed inset-0 top-[var(--title-bar-height,0px)]",
      )}
    >
      <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-4 px-4 pt-6">
        <div className="flex flex-row items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-wide text-muted-foreground">
              {label}
              {awake && (
                <span data-testid="wake-lock-status"> · screen stays on</span>
              )}
            </p>
            <h2 className="text-3xl font-bold sm:text-4xl">{name}</h2>
            <AlsoCooking />
          </div>
          <Button
            type="button"
            variant="secondary"
            className="h-11"
            onClick={onClose}
            aria-label={`Close ${label.toLowerCase()}`}
          >
            Close
          </Button>
        </div>

        <ElsewhereOffer slug={slug} />

        <DishSwitch
          slug={slug}
          name={name}
          words={
            steps.length === 0
              ? "ingredients"
              : done.has(steps.length - 1)
                ? "last step done"
                : `step ${current + 1} of ${steps.length}`
          }
          timers={timers}
          now={now}
        />

        <DrinkSpecBar drink={drink} />

        {context && hasChoices(choices) && (
          <div className="flex flex-col gap-3" data-testid="cook-choices">
            {choices.sets.map((set) => (
              <ChoicePicker
                key={set.key}
                set={set}
                value={picks[set.key]}
                onChange={(option) => context.choose(set.key, option)}
                all={false}
                compact
              />
            ))}
          </div>
        )}

        {ingredients.length > 0 && <MultiplierInput big />}

        {steps.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-row flex-wrap items-center gap-x-2 gap-y-2">
              <p
                className="font-mono text-sm text-muted-foreground"
                data-testid="cook-progress"
                aria-live={layout === "step" ? "polite" : undefined}
              >
                {layout === "step" ? (
                  <>
                    Step{" "}
                    <b className="font-semibold text-foreground">
                      {current + 1}
                    </b>{" "}
                    of {steps.length}
                  </>
                ) : (
                  `${done.size} of ${steps.length} steps done`
                )}
              </p>
              {kitchen?.newTimer && (
                <Button
                  type="button"
                  variant="ghost"
                  className="size-11 p-0"
                  aria-label="New timer"
                  title="New timer"
                  onClick={kitchen.newTimer}
                >
                  <AlarmClockPlus aria-hidden="true" className="size-5" />
                </Button>
              )}
              {layout === "step" && <ReadAloudToggle aloud={aloud} />}
              {small?.supported && (
                <Button
                  type="button"
                  variant="ghost"
                  /* A phone has none, whatever its browser says. */
                  className="size-11 p-0 aria-pressed:bg-accent aria-pressed:text-accent-foreground pointer-coarse:hidden"
                  aria-label="Small window on top"
                  aria-pressed={small.window !== null}
                  title="Keep this step and your timers in a small window on top of your other work"
                  onClick={small.window ? small.close : small.open}
                >
                  <PictureInPicture2 aria-hidden="true" className="size-5" />
                </Button>
              )}
              <div
                role="group"
                aria-label="Layout"
                className="ml-auto inline-flex rounded-md bg-muted p-0.5"
              >
                {(
                  [
                    ["step", "One step"],
                    ["list", "All steps"],
                  ] as const
                ).map(([value, text]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={layout === value}
                    onClick={() => setLayout(value)}
                    className={cn(
                      "min-h-10 rounded-sm px-3 py-1 text-sm font-medium transition-colors",
                      layout === value
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
            {layout === "step" && (
              /* Canvas B's step bar: done, the current one, the rest. */
              <div
                aria-hidden="true"
                className="grid gap-1"
                style={{
                  gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`,
                }}
              >
                {steps.map((_, i) => (
                  <span
                    key={i}
                    className={cn(
                      "h-1.5 rounded-full",
                      done.has(i)
                        ? "bg-primary"
                        : i === current
                          ? "bg-primary/40"
                          : "bg-muted",
                    )}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {small?.slot &&
          step &&
          createPortal(
            <SmallStep
              name={name}
              step={step}
              number={current + 1}
              of={steps.length}
              text={fillStep(step.text)}
              lines={stepLines.map((index) => pathLines[index].ingredient)}
              done={done.has(current)}
              onBack={canGoBack ? back : undefined}
              onDone={canFinish ? moveOn : undefined}
            />,
            small.slot,
          )}

        {/* Inside the modal, where a screen reader still hears it. */}
        <TimerAnnouncer />
        <TimerTray
          variant="inline"
          without={onChips}
          className="sticky top-0 z-10 -mx-4 bg-background px-4 py-2"
        />

        {layout === "step" && step ? (
          <section
            ref={stepRef}
            tabIndex={-1}
            aria-label={`Step ${current + 1}`}
            data-testid="cook-step"
            className="flex flex-col gap-5 rounded-md pb-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {step.group && (
              <p className="font-mono text-xs uppercase tracking-wide text-muted-foreground">
                {step.group}
              </p>
            )}
            <label
              className={cn(
                "flex cursor-pointer flex-row items-start gap-4 text-xl leading-relaxed transition-colors sm:text-2xl",
                done.has(current) && DONE,
              )}
            >
              <Checkbox
                checked={done.has(current)}
                onCheckedChange={() => toggleStep(current)}
                aria-label={stepCheckboxName(step)}
                className={focusCheckboxClassName}
              />
              <span className="min-w-0 flex-1">
                {step.name && (
                  <span className="block font-semibold">{step.name}</span>
                )}
                <StepText
                  text={fillStep(step.text)}
                  step={current + 1}
                  timerKey={step.timerKey}
                  components={markdownComponents}
                />
              </span>
            </label>
            <ChangeStepButton line={stepLine(step, current + 1)} />
            <ChangedByYou line={stepLine(step, current + 1)} link={false} />
            {stepLines.length > 0 && (
              <section
                aria-label="For this step"
                data-testid="cook-step-uses"
                className="border-t border-border pt-3"
              >
                <p className="pb-2 font-mono text-xs uppercase tracking-wide text-muted-foreground">
                  For this step
                </p>
                <div className="space-y-4">
                  {stepGroups.map(({ key, name: group, note, rows }) => (
                    <div key={key}>
                      {(group || note) && (
                        <p
                          data-testid="cook-step-prep"
                          className="flex flex-row flex-wrap items-baseline gap-x-2 pb-2 text-lg sm:text-xl"
                        >
                          {group && (
                            <span className="font-semibold">{group}</span>
                          )}
                          {note && (
                            <span className="text-muted-foreground">
                              {note}
                            </span>
                          )}
                          <PrepDone
                            done={rows.every(({ tick }) => isGathered(tick))}
                          />
                        </p>
                      )}
                      <ul
                        aria-label={group}
                        className="space-y-2 text-lg sm:text-xl"
                      >
                        {rows.map(({ line, tick, note: elsewhere }) => (
                          <ChangeableItem
                            key={line}
                            line={lineOf(line, tick)}
                            className="pointer-coarse:isolate"
                          >
                            <IngredientCheck
                              line={pathLines[line].ingredient}
                              note={elsewhere}
                              checked={isGathered(tick)}
                              onToggle={() => toggleTick(tick)}
                            />
                            <LineSides line={line} className="mt-2 pl-10" />
                            <ChangedByYou line={lineOf(line)} link={false} />
                          </ChangeableItem>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <DoneWhen done={doneWhen?.[step.at[0]]?.[step.at[1]]} />
            {/* Its own for each step: the last one's video stops. */}
            <StepVideo key={step.tick} at={step.at} number={current + 1} big />
            {ingredients.length > 0 && (
              <details className="rounded-md border border-border bg-card px-4 py-2">
                <summary className="-mx-4 -my-2 cursor-pointer px-4 py-3 font-medium">
                  All ingredients
                </summary>
                <IngredientChecklist
                  ingredients={pathLines}
                  shown={path.lines}
                  gathered={gathered}
                  onToggle={toggleIngredient}
                  prep={prepChecks}
                  lineOf={lineOf}
                  className="py-2 text-lg sm:text-xl"
                />
              </details>
            )}
            <CookNotes notes={notes} />
            <ChangeLinesToggle big />
            {last && done.has(current) && afterCooking}
          </section>
        ) : (
          <>
            {ingredients.length > 0 && (
              <section aria-label="Ingredients">
                <IngredientChecklist
                  ingredients={pathLines}
                  shown={path.lines}
                  gathered={gathered}
                  onToggle={toggleIngredient}
                  prep={prepChecks}
                  lineOf={lineOf}
                  className="text-2xl sm:text-3xl"
                />
              </section>
            )}

            {steps.length > 0 && (
              <section aria-label="Steps" className="pb-6">
                <ol className="space-y-3">
                  {steps.map((each, i) => (
                    <ChangeableItem key={i} line={stepLine(each, i + 1)}>
                      {each.group &&
                        (i === 0 || steps[i - 1].group !== each.group) && (
                          <h3 className="mb-1 mt-3 text-lg font-semibold text-muted-foreground">
                            {each.group}
                          </h3>
                        )}
                      {/*
                        The whole card is the checkbox's label, so a tap
                        anywhere on it still ticks the step off — with a
                        visible box to say so. A timer button inside it is its
                        own control (the label ignores taps on it).
                      */}
                      <label
                        className={cn(
                          "flex w-full cursor-pointer flex-row items-start gap-4 rounded-md border border-border bg-card p-4 text-left text-xl transition-colors sm:text-2xl",
                          done.has(i) && DONE,
                        )}
                      >
                        <Checkbox
                          checked={done.has(i)}
                          onCheckedChange={() => toggleStep(i)}
                          aria-label={stepCheckboxName(each)}
                          className={focusCheckboxClassName}
                        />
                        <span className="min-w-[2ch] shrink-0 font-mono tabular-nums text-muted-foreground">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          {each.name && (
                            <span className="block font-semibold">
                              {each.name}
                            </span>
                          )}
                          <StepText
                            text={fillStep(each.text)}
                            step={i + 1}
                            timerKey={each.timerKey}
                            components={markdownComponents}
                          />
                        </span>
                      </label>
                      <DoneWhen done={doneWhen?.[each.at[0]]?.[each.at[1]]} />
                      <StepVideo
                        at={each.at}
                        number={i + 1}
                        big
                        className="mt-2"
                      />
                      <ChangedByYou line={stepLine(each, i + 1)} link={false} />
                    </ChangeableItem>
                  ))}
                </ol>
              </section>
            )}
            <CookNotes notes={notes} />
            <ChangeLinesToggle big />
            {/* A list may be cooked from without a tick, so it is always there. */}
            {afterCooking && <div className="pb-6">{afterCooking}</div>}
          </>
        )}

        {layout === "step" && step && (
          <nav
            aria-label="Steps"
            className="sticky bottom-0 -mx-4 mt-auto border-t border-border bg-card px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3"
          >
            {aloud.on ? (
              <BigTaps
                text={fillStep(step.text)}
                number={current + 1}
                timerKey={step.timerKey}
                doneLabel={
                  next ? "Done, next" : canFinish ? "Done" : "Last step done"
                }
                aloud={aloud}
                onBack={canGoBack ? back : undefined}
                onDone={canFinish ? finish : undefined}
              />
            ) : (
              <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-14 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                  aria-disabled={!canGoBack || undefined}
                  onClick={back}
                >
                  <ArrowLeft aria-hidden="true" />
                  Back
                </Button>
                <Button
                  type="button"
                  className="h-14 min-w-0 justify-between gap-3 px-4 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                  aria-disabled={!canFinish || undefined}
                  onClick={finish}
                  data-testid="cook-done"
                >
                  <span className="flex min-w-0 flex-col items-start text-left leading-tight">
                    {/* Full strength: at 85% the small line missed 4.5:1 on
                        the primary fill (axe, 42c2). */}
                    <span className="text-xs">
                      {next
                        ? `Done · step ${current + 2}`
                        : done.has(current)
                          ? "Last step done"
                          : "Done · last step"}
                    </span>
                    {next && (
                      <span className="max-w-full truncate text-[0.95rem] font-semibold">
                        {stepPreview(next)}
                      </span>
                    )}
                  </span>
                  <ArrowRight aria-hidden="true" className="size-5" />
                </Button>
              </div>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}

const noSubscription = () => () => {};

function askedForCookView(address: PageAddress): boolean {
  try {
    return address.read().searchParams.get(COOK_VIEW_PARAM) === "1";
  } catch {
    return false;
  }
}

/**
 * "Bar view" on a drink, "Cook view" on everything else. A drink is a recipe
 * with a `drink` spec or the `drink` tag — a few imported drinks carry the tag
 * before anyone has filled in their spec.
 *
 * A page opened at `?cook=1` (43p1) opens the view as it hydrates — never on
 * the server, so the HTML matches — and closing it drops the parameter, so a
 * reload stays on the page.
 */
export function FocusViewButton({
  isDrink,
  ...props
}: FocusViewProps & { isDrink?: boolean }) {
  const [opened, setOpen] = useState<boolean | null>(null);
  const address = usePageAddress();
  const pane = usePane();
  const asked = useSyncExternalStore(
    noSubscription,
    () => askedForCookView(address),
    () => false,
  );
  const open = opened ?? asked;
  /* 70c: the installed app comes back to the cook view, for as long as its
   * steps are kept. */
  useKeptState(
    "cook-view",
    open || null,
    (kept) => {
      if (kept === true) setOpen(true);
    },
    { forMs: HALF_DAY_MS },
  );
  const close = useCallback(() => {
    setOpen(false);
    if (!askedForCookView(address)) return;
    try {
      const url = address.read();
      url.searchParams.delete(COOK_VIEW_PARAM);
      address.replace(url);
    } catch {
      /* Closed all the same; the address keeps its parameter. */
    }
  }, [address]);
  const bar = Boolean(isDrink || props.drink);
  const label = bar ? "Bar view" : "Cook view";
  const frame = pane?.frame;
  /* Focus starts on Close, stays in the view and goes back to where it was.
     Out of the row's flow, and `absolute`: `fixed` would hold the view's own
     z-index in, under the page's bars. */
  const view = open && (
    <FocusScope
      loop={!frame}
      trapped={!frame}
      className={frame ? "contents" : "absolute outline-none"}
    >
      <FocusOverlay
        {...props}
        label={label}
        defaultLayout={bar ? "list" : "step"}
        onClose={close}
      />
    </FocusScope>
  );
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="touch-tall print:hidden"
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {!bar && <KeptDish {...props} open={open} />}
      {view && (frame ? createPortal(view, frame) : view)}
    </>
  );
}
