"use client";

import type { LinkedLineMark } from "../../../util/linkedLines";
import {
  SAVE_TO_BANK_MIN_CUPS,
  holdsSave,
  linkLineMarks,
  placeGramMarks,
  type LineMark,
  type PlacedGramMark,
} from "../../../util/lineMarks";
import { gramsTableOf } from "../../../util/gramsBank";
import type { GramsSuggestion } from "../../../util/suggestGrams";
import { useHoldSave } from "../saveHold";
import { useGramsSurface } from "./gramsContext";
import { GramsPanel } from "./GramsPanel";
import { nextGramMarkId, useGramMarks } from "./gramMarks";
import { useNutrition } from "./nutritionContext";
import { NutritionAddPanel } from "./NutritionAddPanel";
import { LineMarkNote } from "./LineMarkNote";
import { CutoffNote } from "./CutoffNote";
import { FillIns } from "./FillIns";
import {
  cutoffSuggestions,
  cutoffVocabulary,
  type CutoffSuggestion,
} from "../../../util/cutoffNames";
import {
  Fragment,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useStore } from "@tanstack/react-form";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@discontent/component-library/components/Button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { Toggle } from "@discontent/component-library/components/ui/toggle";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@discontent/component-library/components/ui/popover";
import { cn } from "@discontent/component-library/lib/utils";
import { detectHeading } from "../../../util/detectHeading";
import type { Ingredient } from "../../../controller/types";
import { useRecipeForm } from "../formContext";
import { useStableKeys } from "../stableKeys";
import { GroupsMarkBar, useGroupsRevision } from "../groupsMark";
import { FormSection } from "../RecipeFormFrame";
import { SelectInput } from "@discontent/component-library/components/Form/inputs/Select";
import {
  headingTies,
  tieHeading,
  type HeadingTie,
  type TieOption,
} from "./headingTies";
import {
  ingredientFlags,
  inlineRuns,
  lineSegments,
  linesAsText,
  linesFromText,
  plainLine,
  remarkLine,
  splitLine,
} from "./ingredientRows";
import {
  lineNumbers,
  numberInContext,
  setScaling,
} from "../../../util/scalingMarks";

/*
 * Ingredients as rows (43e2, canvas B): index · the amount in a mono column
 * · the line as plain text, its asides muted · a menu. Headings are tape
 * rows. "Edit as text" shows the whole list as one text — the paste path,
 * live — and a row says when it needs a look ("The * points at a note…").
 *
 * Every line submits as it always has, a hidden `ingredients[i].ingredient`
 * holding the stored string (and `ingredients[i].type` for a heading): a row
 * nobody edits posts its markup back unchanged; an edited one is re-marked
 * by `createIngredient` (D4, `ingredientRows.ts`).
 */

/** The inline markdown of a line, as the recipe page would show it. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {inlineRuns(text).map((run, index) => {
        switch (run.type) {
          case "strong":
            return <strong key={index}>{run.text}</strong>;
          case "em":
            return <em key={index}>{run.text}</em>;
          case "link":
            return (
              <span
                key={index}
                className="underline decoration-primary/60 underline-offset-2"
                title={run.href}
              >
                {run.text}
              </span>
            );
          default:
            return <Fragment key={index}>{run.text}</Fragment>;
        }
      })}
    </>
  );
}

/** The rest of a line, its asides muted. */
function LineText({ rest }: { rest: string }) {
  return (
    <>
      {lineSegments(rest).map((segment, index) =>
        segment.aside ? (
          <span key={index} className="text-xs text-muted-foreground">
            <Inline text={segment.text} />
          </span>
        ) : (
          <Inline key={index} text={segment.text} />
        ),
      )}
    </>
  );
}

const MENU_ITEM =
  "flex min-h-9 w-full items-center rounded-sm px-2 text-left text-sm hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50";

/**
 * A row open for typing: the line as plain text. Mounted fresh each time a
 * row opens, so its draft starts from the line and `before` holds what the
 * row stored when it opened — typing back to that restores it exactly.
 */
function RowField({
  number,
  index,
  stored,
  heading,
  onChange,
  onDone,
}: {
  number: number;
  index: number;
  stored: string;
  /** A heading row stores its text as typed, never marked (De2-9). */
  heading: boolean;
  onChange: (stored: string) => void;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(() => plainLine(stored));
  const [before] = useState(stored);
  return (
    <Input
      autoFocus
      aria-label={`Ingredient ${number}`}
      id={`recipe-form-ingredients[${index}].ingredient`}
      className="h-9 w-full max-sm:h-11"
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(remarkLine(before, event.target.value, heading));
      }}
      onBlur={onDone}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          onDone();
        }
      }}
    />
  );
}

const NO_TIE = "";

/**
 * Under a heading, when the recipe has sets (45e2): which option its lines
 * belong to — "Then make › Bagels" — and, when its name meets an option's
 * and it has no tie yet, that tie offered in one click (never made by
 * itself).
 */
function HeadingTieRow({
  number,
  tie,
  options,
  renamed,
  onTie,
}: {
  number: number;
  tie?: HeadingTie;
  options: TieOption[];
  renamed?: string;
  onTie?: (option: TieOption | undefined) => void;
}) {
  const selectId = useId();
  return (
    <div
      className="mt-1.5 flex flex-col gap-1.5 text-sm sm:ml-[1.875rem]"
      data-testid="heading-tie"
    >
      <div className="flex flex-wrap items-end gap-2">
        <SelectInput
          id={selectId}
          label={`Ingredient ${number} option`}
          className="min-w-56"
          value={tie?.tied?.value ?? NO_TIE}
          options={[
            { value: NO_TIE, label: "For every option" },
            ...options.map((option) => ({
              value: option.value,
              label: option.label,
            })),
          ]}
          onValueChange={(value) =>
            onTie?.(options.find((option) => option.value === value))
          }
        />
        {tie?.suggestion ? (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            onClick={() => onTie?.(tie.suggestion)}
          >
            Tie it to {tie.suggestion.label}
          </Button>
        ) : null}
      </div>
      {tie?.suggestion ? (
        <p className="text-muted-foreground">
          Its name matches the option “{tie.suggestion.optionLabel}”: tied, its
          lines show only when a reader picks it.
        </p>
      ) : null}
      {tie?.dangling ? (
        <p className="border-l-2 border-warning pl-2">
          Tied to the choice “{tie.dangling}”, but no option there has this
          heading&apos;s name. Pick one above, or “For every option”.
        </p>
      ) : null}
      {renamed && tie?.tied ? (
        <p className="text-muted-foreground">
          Renamed from “{renamed}”: a heading pairs with its option by name.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Scale tags: which of a line's numbers scale with the recipe, one checkbox each.
 * The automatic tags are only a first reading ("2 lb pork, cut into 2 inch
 * pieces" scales the 2 lb, not the 2 inch); what is set here is stored in
 * the line and kept when the line is edited later.
 */
function ScalingChoices({
  number,
  stored,
  onChange,
}: {
  number: number;
  stored: string;
  onChange: (stored: string) => void;
}) {
  const read = lineNumbers(stored);
  const id = useId();
  if (!read.numbers.length) return null;
  return (
    <fieldset
      className="mt-1 border-t border-border px-2 pt-2 pb-1"
      aria-label={`Ingredient ${number}: which numbers scale`}
    >
      <legend className="sr-only">
        Ingredient {number}: which numbers scale
      </legend>
      <p aria-hidden className="pb-1 text-xs font-medium text-muted-foreground">
        Scales with the recipe
      </p>
      {read.numbers.map((one, at) => {
        const label = numberInContext(read.plain, one);
        return (
          <label
            key={`${at}-${one.start}`}
            htmlFor={`${id}-${at}`}
            className="flex min-h-8 cursor-pointer items-center gap-2 text-sm max-sm:min-h-11"
          >
            <input
              id={`${id}-${at}`}
              type="checkbox"
              className="size-4 accent-primary"
              checked={one.scales}
              onChange={(event) =>
                onChange(setScaling(stored, at, event.target.checked))
              }
            />
            <span className="font-mono">{label}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** One row: display, or the field while it is being edited. */
function IngredientRow({
  index,
  count,
  line,
  sourceUrl,
  editing,
  onEdit,
  onEdited,
  onChange,
  onType,
  onInsert,
  onMove,
  onRemove,
  onFills,
  tie,
  tieChoices = [],
  renamed,
  onTie,
  mark,
  onKeepMark,
  onUndoMark,
  onSaveToBank,
  cutoff,
}: {
  index: number;
  count: number;
  line: Ingredient;
  sourceUrl?: string;
  /**
   * The form changed this line for a look (51f's `LineMark`): 50e's link
   * to a recipe the import's page links, or a gram from "Add grams".
   */
  mark?: LineMark;
  onKeepMark?: () => void;
  onUndoMark?: () => void;
  /** 51f: "Save to the bank", for a pasted or model gram on a measured line. */
  onSaveToBank?: () => Promise<string>;
  /** 53c: a cut-off name's completion from the recipe's words, offered or accepted. */
  cutoff?: ReactNode;
  /** A heading's tie to an option of a set (45e2), when the recipe has sets. */
  tie?: HeadingTie;
  tieChoices?: TieOption[];
  /** The tie renamed this heading to its option's name. */
  renamed?: string;
  onTie?: (option: TieOption | undefined) => void;
  /** This row is open for typing (one at a time, the section says which). */
  editing: boolean;
  onEdit: () => void;
  onEdited: () => void;
  onChange: (stored: string) => void;
  onType: (heading: boolean) => void;
  onInsert: () => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  /** 65k2: the line's fill-ins changed. */
  onFills?: (fills: NonNullable<Ingredient["fills"]>) => void;
}) {
  const number = index + 1;
  const heading = line.type === "heading";
  /* 65k2: "Make a fill-in" open, and what was selected in the line. */
  const [makingFill, setMakingFill] = useState(false);
  const [selected, setSelected] = useState("");
  const stored = line.ingredient ?? "";
  const plain = plainLine(stored);
  const [menuOpen, setMenuOpen] = useState(false);
  /* The menu's choice opens this row's field (Edit, Insert a line above):
   * the closing popover must not hand focus back to its trigger, or the
   * field it just opened blurs and closes. */
  const opensField = useRef(false);
  const startEditing = onEdit;
  const { amount, rest } = heading
    ? { amount: "", rest: plain }
    : splitLine(plain);
  const flags = heading ? [] : ingredientFlags(plain);
  /* Scale tags: the numbers that do not scale, said under the row, so an
   * automatic reading (or a wrong one) is in view. */
  const read = heading ? undefined : lineNumbers(stored);
  const fixed = read
    ? read.numbers
        .filter((one) => !one.scales)
        .map((one) => numberInContext(read.plain, one))
    : [];
  /* The row's name is its visible text (WCAG 2.5.3, axe's
   * label-content-name-mismatch): the amount column as shown ("2 cups ·
   * 250g"), then the rest as read, markdown undone. */
  const asRead = (text: string) =>
    inlineRuns(text)
      .map((run) => run.text)
      .join("")
      .trim();
  const readable = [amount, asRead(rest)].filter(Boolean).join(" ");
  const id = useId();

  const field = (
    <RowField
      number={number}
      index={index}
      stored={stored}
      heading={heading}
      onChange={onChange}
      onDone={onEdited}
    />
  );

  const menu = (
    <Popover open={menuOpen} onOpenChange={setMenuOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onPointerDown={(event) => {
            /* 65k2: words selected in this line become a fill-in's. */
            const selection = window.getSelection();
            const row = event.currentTarget.closest("li");
            setSelected(
              selection &&
                row &&
                selection.anchorNode &&
                row.contains(selection.anchorNode)
                ? selection.toString()
                : "",
            );
          }}
          aria-label={`Ingredient ${number} actions`}
          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:size-11"
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-52 p-1"
        onCloseAutoFocus={(event) => {
          if (!opensField.current) return;
          opensField.current = false;
          event.preventDefault();
          document
            .getElementById(`recipe-form-ingredients[${index}].ingredient`)
            ?.focus();
        }}
      >
        <div role="group" aria-label={`Ingredient ${number} actions`}>
          {[
            { label: "Edit", act: startEditing, opens: true },
            {
              label: heading ? "Make it an ingredient" : "Make it a heading",
              act: () => onType(!heading),
            },
            { label: "Insert a line above", act: onInsert, opens: true },
            {
              label: "Move up",
              act: () => onMove(index - 1),
              disabled: index === 0,
            },
            {
              label: "Move down",
              act: () => onMove(index + 1),
              disabled: index === count - 1,
            },
            { label: "Remove", act: onRemove },
            ...(heading || !onFills
              ? []
              : [
                  {
                    label: "Make a fill-in",
                    act: () => setMakingFill(true),
                  },
                ]),
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              className={MENU_ITEM}
              disabled={item.disabled}
              onClick={() => {
                opensField.current = Boolean(item.opens);
                setMenuOpen(false);
                item.act();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        {heading ? null : (
          <ScalingChoices number={number} stored={stored} onChange={onChange} />
        )}
      </PopoverContent>
    </Popover>
  );

  return (
    <li
      className={cn(
        "border-b border-border",
        heading ? "pt-3 pb-1.5" : "",
        flags.length || mark || cutoff || fixed.length ? "pb-2.5" : "",
      )}
      data-testid="ingredient-row"
      data-heading={heading ? "true" : undefined}
    >
      <input
        type="hidden"
        name={`ingredients[${index}].ingredient`}
        value={stored}
      />
      {heading ? (
        <input
          type="hidden"
          name={`ingredients[${index}].type`}
          value="heading"
        />
      ) : null}
      {/* 45e: a heading's option, which the tie row below edits (45e2). */}
      {heading && line.choice ? (
        <input
          type="hidden"
          name={`ingredients[${index}].choice`}
          value={line.choice}
        />
      ) : null}
      <div className="grid min-h-10 grid-cols-[1.25rem_minmax(0,1fr)_2rem] items-center gap-x-2.5 text-[0.9375rem] leading-[1.375rem] max-sm:min-h-[3.25rem] max-sm:grid-cols-[minmax(0,1fr)_2.75rem] sm:grid-cols-[1.25rem_9.375rem_minmax(0,1fr)_2rem]">
        <span
          className="font-mono text-xs text-muted-foreground tabular-nums max-sm:hidden"
          aria-hidden
        >
          {number}
        </span>
        {editing ? (
          <div className="col-span-1 sm:col-span-2">{field}</div>
        ) : heading ? (
          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={startEditing}
              className="make-tape cursor-text text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-label={`Ingredient ${number}, a heading: ${asRead(plain)}. Edit`}
            >
              <span className="px-2.5 py-1 font-mono text-xs font-semibold tracking-[0.06em] uppercase">
                <Inline text={plain} />
              </span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={startEditing}
            aria-describedby={flags.length ? `${id}-flag` : undefined}
            data-ingredient-line=""
            /* Named with its number and the line as read: the columns'
             * text runs together in an accessible name otherwise. */
            aria-label={`Ingredient ${number}: ${readable || "empty"}`}
            className="col-span-1 grid cursor-text grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-2.5 rounded-sm py-2 text-left outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:col-span-2 sm:grid-cols-[9.375rem_minmax(0,1fr)]"
          >
            <span className="font-mono text-[0.8125rem] leading-5 font-medium tabular-nums max-sm:text-[0.9375rem] max-sm:font-semibold max-sm:text-primary">
              {/* The trailing space keeps the visible text "2 oz white
               * rum", as the name says, not "2 ozwhite rum". */}
              {amount ? `${amount} ` : null}
            </span>
            <span className="min-w-0 break-words">
              {rest ? (
                <LineText rest={rest} />
              ) : (
                <span className="text-muted-foreground">
                  (empty — type the line)
                </span>
              )}
            </span>
          </button>
        )}
        {menu}
      </div>
      {heading && tieChoices.length ? (
        <HeadingTieRow
          number={number}
          tie={tie}
          options={tieChoices}
          renamed={renamed}
          onTie={onTie}
        />
      ) : null}
      {mark ? (
        <LineMarkNote
          number={number}
          mark={mark}
          onKeep={() => onKeepMark?.()}
          onUndo={() => onUndoMark?.()}
          onSaveToBank={onSaveToBank}
        />
      ) : null}
      {cutoff}
      {heading ? null : (
        <FillIns
          key={makingFill ? `making-${selected}` : "shown"}
          number={number}
          index={index}
          stored={stored}
          plain={plain}
          fills={line.fills ?? []}
          making={makingFill}
          selected={selected}
          onFills={(fills) => onFills?.(fills)}
          onDone={() => setMakingFill(false)}
        />
      )}
      {fixed.length ? (
        <p
          className="mt-0.5 text-xs text-muted-foreground sm:ml-[11.875rem]"
          data-testid="ingredient-fixed-numbers"
        >
          Stays the same when scaled: {fixed.join(", ")}
        </p>
      ) : null}
      {flags.includes("note-mark") ? (
        <p
          id={`${id}-flag`}
          className="mt-1 border-l-2 border-warning pl-2 text-sm sm:ml-[1.875rem]"
        >
          The <b>*</b> points at a note on the page that did not come in. Add it
          to the step, or drop the mark.
          {sourceUrl ? (
            <>
              {" "}
              <a href={sourceUrl} target="_blank" rel="noreferrer">
                Open the page
              </a>
            </>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * "Edit as text": the list as one text, live — every edit is the list (a
 * line that reads as before keeps its markup) — with the paste path's Find /
 * Replace and its review of which lines are headings.
 */
function IngredientsText({
  lines,
  onLines,
}: {
  lines: Ingredient[];
  onLines: (lines: Ingredient[]) => void;
}) {
  const [text, setText] = useState(() => linesAsText(lines));
  /* The list as it was when the text opened: a line cut and pasted back
   * matches it and keeps its markup (the current list comes first, so a
   * heading toggled since is kept). */
  const [opened] = useState(lines);
  const find = useRef<HTMLInputElement>(null);
  const replace = useRef<HTMLInputElement>(null);
  const update = (next: string) => {
    setText(next);
    onLines(linesFromText(next, [...lines, ...opened]));
  };
  return (
    <div className="flex flex-col gap-2" data-testid="ingredients-text">
      <Textarea
        title="Ingredients Paste Area"
        id="ingredients-paste-area"
        className="min-h-48 w-full font-mono text-sm"
        value={text}
        onChange={(event) => update(event.target.value)}
      />
      <div className="flex flex-row flex-wrap items-center gap-2">
        <label className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground">Find:</span>
          <Input
            ref={find}
            type="text"
            title="Find text"
            className="h-8 w-32 py-0.5 text-sm"
          />
        </label>
        <label className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground">Replace with:</span>
          <Input
            ref={replace}
            type="text"
            title="Replace with"
            className="h-8 w-32 py-0.5 text-sm"
          />
        </label>
        <Button
          variant="outline"
          className="h-8 px-2 text-sm"
          onClick={() => {
            const search = find.current?.value;
            if (!search) return;
            update(
              text.replace(
                new RegExp(escapeRegExp(search), "gi"),
                replace.current?.value ?? "",
              ),
            );
          }}
        >
          Replace All
        </Button>
      </div>
      {lines.length > 0 ? (
        <ul className="flex flex-col gap-0.5" aria-label="Ingredients Review">
          {lines.map((line, index) => {
            const heading = line.type === "heading";
            return (
              <li
                key={index}
                className={cn(
                  "flex flex-row items-center gap-2 rounded-xs border px-2 py-1",
                  heading
                    ? "border-border bg-card font-semibold"
                    : "border-transparent bg-background",
                )}
              >
                <span
                  title={`Ingredients Review Line ${index + 1}`}
                  className="grow text-sm break-words"
                >
                  {plainLine(line.ingredient)}
                </span>
                <Toggle
                  size="sm"
                  pressed={heading}
                  onPressedChange={() =>
                    onLines(
                      lines.map((other, i) =>
                        i === index
                          ? {
                              ingredient: other.ingredient,
                              ...(heading ? {} : { type: "heading" as const }),
                            }
                          : other,
                      ),
                    )
                  }
                  aria-label={`Toggle Heading Line ${index + 1}`}
                  title={`Toggle Heading Line ${index + 1}`}
                  className="shrink-0 text-xs"
                >
                  {heading ? "Heading" : "Item"}
                </Toggle>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/** The section's heading toggle: one list, two ways to look at it. */
function ModeSwitch({
  mode,
  onMode,
}: {
  mode: "rows" | "text";
  onMode: (mode: "rows" | "text") => void;
}) {
  return (
    <div
      role="group"
      aria-label="Ingredients view"
      className="inline-flex gap-0.5 rounded-lg bg-muted p-[3px]"
    >
      {(
        [
          ["rows", "Rows"],
          ["text", "Edit as text"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          onClick={() => onMode(value)}
          className={cn(
            "inline-flex min-h-7 items-center rounded-md px-3 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:min-h-9",
            mode === value && "bg-background text-foreground shadow-sm",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * The Ingredients section: its heading (the count, the view switch), the
 * rows or the text, and the add buttons.
 */
export function IngredientsSection({
  from,
  sourceUrl,
  errors,
  linked = [],
}: {
  /** "from the page", after an import. */
  from?: string;
  /** The recipe's source link, for a flag's "Open the page". */
  sourceUrl?: string;
  /** A refused save's problems with the list (45d). */
  errors?: string[];
  /**
   * 50e: lines the import rewrote to link a recipe its page links — each
   * marked until it is kept or undone (an import's change is looked at
   * before Save).
   */
  linked?: readonly LinkedLineMark[];
}) {
  const form = useRecipeForm();
  const lines = useStore(form.store, (state) => state.values.ingredients);
  const [mode, setMode] = useState<"rows" | "text">("rows");
  const groupsRevision = useGroupsRevision();
  /* The row open for typing — one at a time; a row just added opens. */
  const [editing, setEditing] = useState<number>();
  const count = lines.filter(
    (line) =>
      line.type !== "heading" &&
      line.ingredient?.trim() &&
      !detectHeading(plainLine(line.ingredient)),
  ).length;
  const setLines = (next: Ingredient[]) =>
    form.setFieldValue("ingredients", next);
  const setLine = (index: number, patch: (line: Ingredient) => Ingredient) =>
    setLines(lines.map((line, i) => (i === index ? patch(line) : line)));
  /* 45e2: headings tied to an option of a set, when the steps have sets. */
  const instructions = useStore(
    form.store,
    (state) => state.values.instructions,
  );
  const { options: tieChoices, ties } = useMemo(
    () => headingTies(lines, instructions),
    [lines, instructions],
  );
  /* A tie that renamed its heading says so, keyed by the row (not its
   * place), and keeps the old name for an untie to give back. */
  const { keys: rowKeys } = useStableKeys(lines, "ingredient");
  const [renamed, setRenamed] = useState<
    Record<string, { from: string; to: string }>
  >({});
  /* The name a tie gave this row's heading came from — while it still has
   * the name the tie gave it (an edit since is the person's own). */
  const renamedFrom = (index: number): string | undefined => {
    const rename = renamed[rowKeys[index]];
    return rename && lines[index]?.ingredient === rename.to
      ? rename.from
      : undefined;
  };
  const renamedNote = (index: number): string | undefined => {
    const from = renamedFrom(index);
    return from === undefined ? undefined : plainLine(from);
  };
  /* 50e: a linked line stays marked while it holds what the import wrote
   * and nobody kept it; an edit, Keep or Undo takes the mark away. */
  const [keptLinks, setKeptLinks] = useState<readonly string[]>([]);
  const linkMarks = useMemo(() => linkLineMarks(linked), [linked]);
  const linkMarkOf = (index: number): LineMark | undefined => {
    const stored = lines[index]?.ingredient;
    return linkMarks.find(
      (mark) => mark.after === stored && !keptLinks.includes(mark.after),
    );
  };

  /* 51f: "Add grams" (the edit page's surface) and the lines it marked. A
   * gram mark shows while its row holds what it wrote; Keep quiets it, Undo
   * puts the line back (and that step won't propose it again). The marks
   * are the page's, above the form's keyed shell (`GramMarksProvider`), so
   * a remount keeps them and Save's hold (review finding 2); each has its
   * own id, so identical lines keep their own (finding 3). */
  const gramsSurface = useGramsSurface();
  /* 58b: "Add nutrition" (the edit page's), beside Add grams. */
  const nutrition = useNutrition();
  const {
    marks: gramMarks,
    setMarks: setGramMarks,
    undone: undoneGrams,
    setUndone: setUndoneGrams,
    saved: savedEntries,
    setSaved: setSavedEntries,
    open: gramsOpen,
    setOpen: setGramsOpen,
  } = useGramMarks();
  const bankEntries = gramsSurface?.entries;
  const gramsTable = useMemo(
    () => gramsTableOf([...(bankEntries ?? []), ...savedEntries]),
    [bankEntries, savedEntries],
  );
  const placedGrams = useMemo(
    () => placeGramMarks(gramMarks, lines),
    [gramMarks, lines],
  );
  const gramMarkOf = (index: number): PlacedGramMark | undefined =>
    placedGrams[index];
  const liveGramMarks = placedGrams.filter(
    (mark): mark is PlacedGramMark => mark !== undefined,
  );
  const pendingGrams = liveGramMarks.filter(holdsSave).length;
  useHoldSave(
    "grams",
    pendingGrams
      ? `Keep or undo the ${pendingGrams} marked gram line${pendingGrams === 1 ? "" : "s"} before saving.`
      : undefined,
  );
  const applyGrams = (suggestions: GramsSuggestion[]): number => {
    const next = [...form.state.values.ingredients];
    const marks: PlacedGramMark[] = [];
    for (const suggestion of suggestions) {
      if (next[suggestion.line]?.ingredient !== suggestion.before) continue;
      if (undoneGrams.has(`${suggestion.source}|${suggestion.before}`)) {
        continue;
      }
      next[suggestion.line] = {
        ...next[suggestion.line],
        ingredient: suggestion.after,
      };
      marks.push({
        id: nextGramMarkId(),
        at: suggestion.line,
        source: suggestion.source,
        before: suggestion.before,
        after: suggestion.after,
        grams: suggestion.grams,
        why: suggestion.why,
        ...(suggestion.gramsPerCup !== undefined
          ? { gramsPerCup: suggestion.gramsPerCup }
          : {}),
        ...(suggestion.key ? { key: suggestion.key } : {}),
      });
    }
    if (marks.length > 0) {
      setLines(next);
      /* The marks still on a row stay; one whose row has gone goes. */
      setGramMarks((old) => {
        const still = new Set(
          placeGramMarks(old, next).flatMap((mark) => (mark ? [mark.id] : [])),
        );
        return [...old.filter((mark) => still.has(mark.id)), ...marks];
      });
    }
    return marks.length;
  };
  const markOf = (index: number): LineMark | undefined =>
    gramMarkOf(index) ?? linkMarkOf(index);

  /* 53c: a cut-off name ("butterm") completed from the recipe's own steps,
   * notes or other lines — offered under its row, never applied by itself.
   * Known names are the built-in vocabulary and the bank's. An accepted one
   * says what the row was, with Undo, while the row holds what it wrote. */
  const notes = useStore(form.store, (state) => state.values.notes);
  const known = useMemo(
    () =>
      cutoffVocabulary(
        [...(bankEntries ?? []), ...savedEntries].map((entry) => entry.key),
      ),
    [bankEntries, savedEntries],
  );
  const cutoffs = useMemo(
    () =>
      new Map(
        cutoffSuggestions(
          { ingredients: lines, instructions, notes },
          { known },
        ).map((each) => [each.index, each]),
      ),
    [lines, instructions, notes, known],
  );
  /* Keyed by the row (`rowKeys`), not its text: another row that already
   * reads "1/4 cup buttermilk" is not the accepted one (53c review
   * finding 4), and a moved row keeps its note. */
  const [dismissedCutoffs, setDismissedCutoffs] = useState<readonly string[]>(
    [],
  );
  const [acceptedCutoffs, setAcceptedCutoffs] = useState<
    Readonly<Record<string, CutoffSuggestion & { after: string }>>
  >({});
  const cutoffKey = (row: string, each: { before: string; text: string }) =>
    `${row}\u0000${each.before}\u0000${each.text}`;
  const cutoffOf = (index: number): ReactNode => {
    if (editing === index) return null;
    const row = rowKeys[index];
    const stored = lines[index]?.ingredient ?? "";
    const held = row === undefined ? undefined : acceptedCutoffs[row];
    const accepted = held && held.after === stored ? held : undefined;
    const offered = accepted ? undefined : cutoffs.get(index);
    const shown =
      accepted ??
      (offered && !dismissedCutoffs.includes(cutoffKey(row, offered))
        ? offered
        : undefined);
    if (!shown || row === undefined) return null;
    return (
      <CutoffNote
        number={index + 1}
        offer={{
          status: accepted ? "accepted" : "offered",
          word: shown.word,
          completion: shown.completion,
          where: shown.where,
          reason: shown.reason,
        }}
        onAccept={() => {
          if (!offered || lines[index]?.ingredient !== offered.before) return;
          setLine(index, (old) => ({ ...old, ingredient: offered.text }));
          setAcceptedCutoffs((old) => ({
            ...old,
            [row]: { ...offered, after: offered.text },
          }));
        }}
        onDismiss={() => {
          if (offered) {
            setDismissedCutoffs((old) => [...old, cutoffKey(row, offered)]);
          }
        }}
        onUndo={() => {
          if (!accepted) return;
          setLine(index, (old) => ({ ...old, ingredient: accepted.before }));
          setAcceptedCutoffs((old) => {
            const rest = { ...old };
            delete rest[row];
            return rest;
          });
        }}
      />
    );
  };
  const saveToBankOf = (mark: LineMark | undefined) => {
    const save = gramsSurface?.saveToBank;
    if (
      !save ||
      !mark ||
      mark.source === "link" ||
      mark.source === "bank" ||
      !mark.key ||
      !mark.gramsPerCup ||
      /* A teaspoon's rounding, times 48, is no cup's weight (finding 7). */
      mark.grams / mark.gramsPerCup < SAVE_TO_BANK_MIN_CUPS
    ) {
      return undefined;
    }
    const { key, gramsPerCup } = mark;
    return async () => {
      const saved = await save({ name: key, gramsPerCup });
      if (!saved.entry) return saved.message ?? "Not saved.";
      const entry = saved.entry;
      setSavedEntries((old) => [
        ...old.filter((each) => each.key !== entry.key),
        entry,
      ]);
      return `Saved: ${entry.key}, ${Math.round(entry.gramsPerCup * 10) / 10} g a cup.`;
    };
  };

  const aside: ReactNode = (
    <>
      {count ? (
        <span className="font-mono text-sm text-muted-foreground tabular-nums">
          {count}
        </span>
      ) : null}
      <ModeSwitch mode={mode} onMode={setMode} />
    </>
  );

  return (
    <FormSection
      id="ingredients"
      title="Ingredients"
      from={from}
      aside={aside}
      errors={errors}
    >
      {/* 62n: groups added from the source, until kept or undone. */}
      <GroupsMarkBar part="ingredients" />
      {mode === "text" ? (
        <>
          {/* Its text is its own copy of the list: a grouping set since
           * (62n) starts it again from the list, or the next keystroke
           * would put the list back as the text had it. */}
          <IngredientsText
            key={groupsRevision}
            lines={lines}
            onLines={setLines}
          />
          {/* The list still submits from here while it is text. */}
          {lines.map((line, index) => (
            <Fragment key={index}>
              <input
                type="hidden"
                name={`ingredients[${index}].ingredient`}
                value={line.ingredient}
              />
              {line.type === "heading" ? (
                <input
                  type="hidden"
                  name={`ingredients[${index}].type`}
                  value="heading"
                />
              ) : null}
              {line.type === "heading" && line.choice ? (
                <input
                  type="hidden"
                  name={`ingredients[${index}].choice`}
                  value={line.choice}
                />
              ) : null}
            </Fragment>
          ))}
        </>
      ) : (
        <>
          {lines.length ? (
            <ul aria-label="Ingredients" id="recipe-form-ingredients">
              {lines.map((line, index) => (
                <IngredientRow
                  /* By place: a row's own state is only its draft while it is
                     being typed in, and editing starts from the line itself. */
                  key={index}
                  index={index}
                  count={lines.length}
                  line={line}
                  sourceUrl={sourceUrl}
                  editing={editing === index}
                  onEdit={() => setEditing(index)}
                  onEdited={() => setEditing(undefined)}
                  onChange={(stored) =>
                    setLine(index, (old) => ({ ...old, ingredient: stored }))
                  }
                  onFills={(fills) =>
                    setLine(index, (old) => {
                      const { fills: _old, ...rest } = old;
                      void _old;
                      return fills.length ? { ...rest, fills } : rest;
                    })
                  }
                  onType={(heading) =>
                    setLine(index, (old) =>
                      heading
                        ? { ingredient: old.ingredient, type: "heading" }
                        : { ingredient: old.ingredient },
                    )
                  }
                  onInsert={() => {
                    setLines([
                      ...lines.slice(0, index),
                      { ingredient: "" },
                      ...lines.slice(index),
                    ]);
                    setEditing(index);
                  }}
                  onMove={(to) => {
                    if (to < 0 || to >= lines.length) return;
                    const next = [...lines];
                    const [moved] = next.splice(index, 1);
                    next.splice(to, 0, moved);
                    setLines(next);
                  }}
                  onRemove={() => setLines(lines.filter((_, i) => i !== index))}
                  mark={markOf(index)}
                  onKeepMark={() => {
                    const gram = gramMarkOf(index);
                    if (gram) {
                      setGramMarks((old) =>
                        old.map((each) =>
                          each.id === gram.id
                            ? { ...each, kept: true, at: index }
                            : each,
                        ),
                      );
                      return;
                    }
                    const mark = linkMarkOf(index);
                    if (mark) setKeptLinks((old) => [...old, mark.after]);
                  }}
                  onUndoMark={() => {
                    const mark = markOf(index);
                    if (!mark) return;
                    setLine(index, (old) => ({
                      ...old,
                      ingredient: mark.before,
                    }));
                    const gram = gramMarkOf(index);
                    if (gram) {
                      setGramMarks((old) =>
                        old.filter((each) => each.id !== gram.id),
                      );
                      setUndoneGrams(
                        (old) =>
                          new Set([...old, `${mark.source}|${mark.before}`]),
                      );
                    }
                  }}
                  onSaveToBank={saveToBankOf(markOf(index))}
                  cutoff={cutoffOf(index)}
                  tie={ties.get(index)}
                  tieChoices={tieChoices}
                  renamed={renamedNote(index)}
                  onTie={(option) => {
                    const key = rowKeys[index];
                    const next = tieHeading(
                      lines,
                      index,
                      option,
                      renamedFrom(index),
                    );
                    setLines(next.ingredients);
                    setRenamed((old) => {
                      const { [key]: _gone, ...rest } = old;
                      void _gone;
                      return next.renamed !== undefined
                        ? {
                            ...rest,
                            [key]: {
                              from: next.renamed,
                              to: next.ingredients[index].ingredient,
                            },
                          }
                        : rest;
                    });
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No ingredients yet. Add them a line at a time, or paste the list
              with Edit as text.
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            Amounts are read from the line as you type: “3/4 cup (170g) butter”
            scales without any markup. Click a row to edit it.
          </p>
          {gramsSurface && gramsOpen ? (
            <div id="recipe-form-grams">
              <GramsPanel
                surface={gramsSurface}
                table={gramsTable}
                lines={lines}
                currentLines={() => form.state.values.ingredients}
                apply={applyGrams}
                marked={pendingGrams}
                kept={liveGramMarks.length - pendingGrams}
                onKeepAll={() =>
                  setGramMarks((old) =>
                    old.map((mark) => ({ ...mark, kept: true })),
                  )
                }
              />
            </div>
          ) : null}
          {nutrition?.open ? (
            <div id="recipe-form-nutrition">
              <NutritionAddPanel state={nutrition} />
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              className="max-sm:h-11"
              onClick={() => {
                setEditing(lines.length);
                setLines([...lines, { ingredient: "" }]);
              }}
            >
              Add ingredient
            </Button>
            <Button
              variant="ghost"
              className="max-sm:h-11"
              onClick={() => {
                setEditing(lines.length);
                setLines([...lines, { ingredient: "", type: "heading" }]);
              }}
            >
              Add a heading
            </Button>
            {gramsSurface ? (
              <Button
                variant="ghost"
                className="max-sm:h-11"
                aria-expanded={gramsOpen}
                aria-controls={gramsOpen ? "recipe-form-grams" : undefined}
                onClick={() => setGramsOpen((open) => !open)}
              >
                {gramsOpen ? "Hide Add grams" : "Add grams"}
              </Button>
            ) : null}
            {nutrition ? (
              <Button
                variant="ghost"
                className="max-sm:h-11"
                aria-expanded={nutrition.open}
                aria-controls={
                  nutrition.open ? "recipe-form-nutrition" : undefined
                }
                onClick={() => nutrition.setOpen((open) => !open)}
              >
                {nutrition.open ? "Hide Add nutrition" : "Add nutrition"}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </FormSection>
  );
}
