"use client";

import { createContext, useContext, type ReactNode } from "react";
import type {
  Ingredient,
  Instruction,
  InstructionEntry,
  InstructionGroup,
} from "../../../controller/types";

import { cn } from "@discontent/component-library/lib/utils";
import StyledMarkdown from "@discontent/component-library/components/Markdown";
import {
  pathIngredients,
  plainChoices,
  setStartingAt,
  shownPath,
  type PathStep,
} from "../../../util/alternatives";
import {
  ChoicePicker,
  choiceSetId,
  offPath,
  pickOf,
  useChoices,
  useFillStep,
} from "../Choices";
import { Multiplyable } from "../Multiplier/Multiplyable";
import { VideoTime } from "./VideoTime";
import { INSTRUCTIONS_ID } from "../JumpLinks";
import { IngredientLineText } from "../Ingredients";
import type { StepLines } from "../../../util/stepIngredients";
import type { RecipePrep, StepPrepGroup } from "../../../util/prepGroups";
import { stepId } from "./stepId";
import { StepText } from "../Timers";
import { stepPlainText } from "../../../util/stepPlainText";
import { joinSplitNumbers } from "../../../util/writtenNumbers";
import { linkNoteRefs } from "../../../util/recipeNotes";
import { useSwapLines } from "../Swaps";
import { TickBox, useCookAbout } from "../Ticks";
import { ClearTicks } from "../Ticks/ClearTicks";
import {
  ChangeableItem,
  ChangedByYou,
  ChangeLinesToggle,
  type PageLine,
} from "../ChangeLines";
import { DoneWhen } from "../DoneWhen";
import { StepVideo } from "../StepVideo";
import type { StepDoneWhen } from "../../../util/doneTemps";
import { stepTicks } from "../Ticks/cookProgress";

/** How many notes the recipe has (47j): a step's "(Note 2)" links to one. */
const NoteCount = createContext(0);
/** What the recipe's ticks are about (`useCookAbout`). */
const TicksAbout = createContext("");

const stepComponents = {
  Multiplyable: { component: Multiplyable },
  VideoTime: { component: VideoTime },
};

/**
 * A step's "Uses" list (42c1, canvas B): the ingredient lines it confidently
 * names (`stepUses`: D3's guess, or the list the step stores), each
 * rendered as the ingredient list
 * renders it — scaled, in the reader's unit. Smaller on a phone, where the
 * list sits a scroll away rather than beside the step.
 */
function StepUses({
  lines,
  prep = [],
  ingredients,
}: {
  lines: number[];
  /** The step's prep groups: each a list of its own, under its name. */
  prep?: StepPrepGroup[];
  ingredients: Ingredient[];
}) {
  const shown = lines.filter((index) => ingredients[index]);
  if (shown.length === 0) return null;
  if (prep.length > 0) {
    return prep.map((group, g) => {
      const own = group.lines.filter((index) => shown.includes(index));
      if (own.length === 0) return null;
      return (
        <div key={g} data-testid="step-prep" className="flex flex-col gap-1">
          {(group.name || group.note) && (
            <p className="text-sm">
              {group.name && (
                <span className="font-semibold">{group.name}</span>
              )}
              {group.name && group.note && " · "}
              {group.note && (
                <span className="text-muted-foreground">{group.note}</span>
              )}
            </p>
          )}
          <StepUses lines={own} ingredients={ingredients} />
        </div>
      );
    });
  }
  return (
    <div
      data-testid="step-uses"
      className="flex flex-row flex-wrap items-baseline gap-x-2 gap-y-1 print:hidden"
    >
      <span
        aria-hidden="true"
        className="font-mono text-[0.65rem] uppercase tracking-widest text-muted-foreground"
      >
        Uses
      </span>
      <ul aria-label="Uses" className="flex min-w-0 flex-row flex-wrap gap-1.5">
        {shown.map((index) => (
          <li
            key={index}
            data-testid="step-uses-line"
            className="inline-flex min-h-6 items-center rounded-md border border-border bg-background px-2 py-0.5 text-xs sm:text-sm"
          >
            <IngredientLineText ingredient={ingredients[index].ingredient} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * One step as a panel (canvas B): its page number, the checkbox and text, and
 * what it uses. The number sits outside the label so the checkbox's
 * accessible name stays the step text alone.
 */
function StepItem({
  step,
  number,
  id = stepId(number),
  timerKey = number,
  uses,
  prep,
  ingredients,
  inGroup = false,
  tick,
  at,
  done,
}: {
  step: Instruction;
  /** Its entry in the recipe, and its place in that. */
  at: [entry: number, step: number];
  /** The meat it finishes cooking, with the USDA's number (`doneWhen`). */
  done?: StepDoneWhen[number][number];
  /** Its name among the ticks (`stepTicks`). */
  tick: string;
  number: number;
  /** Its anchor: `stepId(number)`, or an option's (45e, G4). */
  id?: string;
  /** What its timers are keyed by (45e): the number, or an option's key. */
  timerKey?: number | string;
  uses?: number[];
  prep?: StepPrepGroup[];
  ingredients: Ingredient[];
  /** Under a group's h3, a step's own title is an h4; otherwise an h3. */
  inGroup?: boolean;
}) {
  const { name, text } = step;
  const StepHeading = inGroup ? "h4" : "h3";
  /* 47j: "(Note 2)" a link to note 2, at render time only. */
  const noteCount = useContext(NoteCount);
  /* 65k2: a plan row's fill-in, where its default's words stand. */
  const fillStep = useFillStep();
  const about = useContext(TicksAbout);
  const own: PageLine = {
    place: { part: "step", entry: at[0], step: at[1] },
    stored: text,
    about,
    tick,
    number,
  };
  return (
    <ChangeableItem
      line={own}
      id={id}
      className="flex scroll-mt-[calc(var(--sticky-chrome-offset)+1rem)] flex-row flex-nowrap gap-3 rounded-lg border border-border bg-card px-3 py-3 sm:px-4 print:border-0 print:px-0 print:py-1"
    >
      <span className="mt-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-input font-mono text-sm font-semibold tabular-nums print:border-0">
        {number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {name && (
          <StepHeading className="border-b border-border text-base font-bold">
            {name}
          </StepHeading>
        )}
        <label className="flex flex-row flex-nowrap items-center gap-2 print:h-auto">
          {/* Named by the words alone (42c2): the label also holds the
              step's timer buttons, whose countdowns change twice a second. */}
          <TickBox
            about={about}
            list="done"
            tick={tick}
            className="m-2 shrink-0"
            aria-label={stepPlainText(text)}
          />
          {/* One flex item: the timer rule splits the text into pieces,
              and markdown-to-jsx returns them unwrapped, so each would be
              its own item of this no-wrap row (sideways scroll on a phone). */}
          <span>
            <StepText
              text={linkNoteRefs(fillStep(text), noteCount)}
              step={number}
              timerKey={timerKey}
              components={stepComponents}
            />
          </span>
        </label>
        {uses && (
          <StepUses lines={uses} prep={prep} ingredients={ingredients} />
        )}
        <DoneWhen done={done} />
        <StepVideo at={at} number={number} />
        <ChangedByYou line={own} />
      </div>
    </ChangeableItem>
  );
}

const stepListStyle = "flex flex-col gap-2.5";

/** A step group: its h3 with the steps it covers, and its steps. */
function GroupItem({
  entry,
  steps,
  ticks,
  uses,
  prep,
  ingredients,
  shownLines,
  shown,
  option = false,
  index,
  done,
}: {
  entry: InstructionGroup;
  /** Its place in the recipe. */
  index: number;
  done?: StepDoneWhen[number];
  /** Each step's place on the path (45e). */
  steps: PathStep[];
  ticks: string[];
  /** On the path: false for an option not chosen (hidden on screen). */
  shown: boolean;
  /** An option of a set (45e): its yield shows beside its steps. */
  option?: boolean;
  uses?: number[][];
  prep?: StepPrepGroup[][];
  ingredients: Ingredient[];
  shownLines: boolean[];
}) {
  const items = entry.instructions ?? [];
  const first = steps[0]?.number;
  const last = steps[items.length - 1]?.number;
  const optionYield = option ? entry.recipeYield?.trim() : undefined;
  return (
    <li className="flex flex-col gap-2 pt-1" {...offPath(shown)}>
      {entry.name && (
        <h3 className="flex flex-row flex-wrap items-baseline gap-x-2.5 text-lg font-bold">
          {entry.name}
          {items.length > 0 && (
            <span className="font-mono text-xs font-medium text-muted-foreground">
              {items.length === 1 ? `step ${first}` : `steps ${first}–${last}`}
            </span>
          )}
          {/* An option's yield (45e): "makes 8 bagels". */}
          {optionYield && (
            <span
              data-testid="choice-yield"
              className="font-mono text-xs font-medium text-muted-foreground"
            >
              makes{" "}
              <StyledMarkdown forceInline className="" components={yieldParts}>
                {joinSplitNumbers(optionYield)}
              </StyledMarkdown>
            </span>
          )}
        </h3>
      )}
      <ol className={stepListStyle}>
        {items.map((step, j) => (
          <StepItem
            key={j}
            step={step}
            at={[index, j]}
            done={done?.[j]}
            tick={ticks[j]}
            number={steps[j].number}
            id={steps[j].id}
            timerKey={steps[j].timerKey}
            uses={shownUses(uses?.[j], shownLines)}
            prep={prep?.[j]}
            ingredients={ingredients}
            inGroup={Boolean(entry.name)}
          />
        ))}
      </ol>
    </li>
  );
}

const yieldParts = { Multiplyable };

/** A step's "Uses", less the lines off the reader's path (45e). */
function shownUses(
  lines: number[] | undefined,
  shown: boolean[],
): number[] | undefined {
  if (!lines) return lines;
  return lines.some((line) => shown[line] === false)
    ? lines.filter((line) => shown[line] !== false)
    : lines;
}

export function Instructions({
  slug,
  instructions,
  ingredients = [],
  uses,
  prep,
  done,
  noteCount = 0,
  className,
}: {
  /** The recipe's: what its ticks are kept under. */
  slug: string;
  instructions: InstructionEntry[] | undefined;
  /** The recipe's ingredient lines, for each step's "Uses" list (42c1). */
  ingredients?: Ingredient[];
  /** `stepUses`' answer, computed on the server. */
  uses?: StepLines;
  /** The steps' prep groups, when any has one. */
  prep?: RecipePrep;
  /** The step each piece of meat finishes cooking in, from the server. */
  done?: StepDoneWhen;
  /** How many notes the recipe has (47j): a step's "(Note 2)" links there. */
  noteCount?: number;
  /** Placement in the recipe page's grid (42c1). */
  className?: string;
}) {
  const about = useCookAbout(slug);
  const context = useChoices();
  const swapLines = useSwapLines();

  if (!instructions) return null;
  /* 45e (G4): the numbers, anchors and timer keys of the reader's path —
     for a recipe without alternatives, `stepNumbers`' own. */
  const choices =
    context?.choices ?? plainChoices(instructions, ingredients.length);
  const path = context?.path ?? shownPath(choices);
  const shownLines = path.lines;
  /* 65k: a picked side of an "X or Y" line reads alone in "Uses" too. */
  const pathLines = swapLines(pathIngredients(ingredients, path));
  const ticks = stepTicks(instructions);

  const items: ReactNode[] = [];
  for (let i = 0; i < instructions.length; i++) {
    const entry = instructions[i];
    const set = setStartingAt(choices, i);
    if (set) {
      /* A set of alternatives: its picker, then its options' groups. */
      const end = Math.max(...set.options.flatMap((o) => o.groupIndexes));
      const groups: ReactNode[] = [];
      for (let g = i; g <= end; g++) {
        groups.push(
          <GroupItem
            key={g}
            entry={instructions[g] as InstructionGroup}
            index={g}
            done={done?.[g]}
            steps={path.steps[g]}
            ticks={ticks[g]}
            shown={path.entries[g]}
            option
            uses={uses?.[g]}
            prep={prep?.groups[g]}
            ingredients={pathLines}
            shownLines={shownLines}
          />,
        );
      }
      items.push(
        <li
          key={`set-${set.key}`}
          id={choiceSetId(set.key)}
          data-testid="choice-set"
          className="flex scroll-mt-[calc(var(--sticky-chrome-offset)+1rem)] flex-col gap-2.5 pt-1"
        >
          {context && (
            <ChoicePicker
              set={set}
              value={pickOf(path, set)}
              onChange={(option) => context.choose(set.key, option)}
            />
          )}
          <ol className={stepListStyle}>{groups}</ol>
        </li>,
      );
      i = end;
      continue;
    }
    if ("instructions" in entry) {
      items.push(
        <GroupItem
          key={i}
          entry={entry}
          index={i}
          done={done?.[i]}
          steps={path.steps[i]}
          ticks={ticks[i]}
          shown={path.entries[i]}
          uses={uses?.[i]}
          prep={prep?.groups[i]}
          ingredients={pathLines}
          shownLines={shownLines}
        />,
      );
      continue;
    }
    const [step] = path.steps[i];
    items.push(
      <StepItem
        key={i}
        step={entry}
        at={[i, 0]}
        done={done?.[i]?.[0]}
        tick={ticks[i][0]}
        number={step.number}
        id={step.id}
        timerKey={step.timerKey}
        uses={shownUses(uses?.[i]?.[0], shownLines)}
        prep={prep?.groups[i]?.[0]}
        ingredients={pathLines}
      />,
    );
  }

  return (
    <section
      className={cn(
        "mx-auto mb-2 w-full max-w-xl lg:mx-0 lg:mb-0 lg:max-w-none print:w-full print:max-w-full",
        className,
      )}
    >
      {/* 39c: the jump row's target; the margin clears the masthead. */}
      <div className="mb-2 flex min-h-8 flex-row flex-wrap items-center gap-2">
        <h2
          id={INSTRUCTIONS_ID}
          className="scroll-mt-[calc(var(--sticky-chrome-offset)+1rem)] text-xl font-bold"
        >
          Instructions
        </h2>
        <ClearTicks
          about={about}
          list="done"
          ticks={ticks.flat()}
          of="steps"
          size="sm"
        />
        <ChangeLinesToggle className="ml-auto" />
      </div>
      <NoteCount.Provider value={noteCount}>
        <TicksAbout.Provider value={about}>
          <ol className={stepListStyle}>{items}</ol>
        </TicksAbout.Provider>
      </NoteCount.Provider>
    </section>
  );
}
