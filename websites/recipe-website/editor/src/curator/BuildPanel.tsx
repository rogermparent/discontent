"use client";

import Link from "next/link";
import { useCallback, useId, type ReactNode } from "react";
import { XIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import {
  BUILD_WISH_TEXT_MAX,
  BUILD_WISHES_MAX,
  COUNT_BOUNDS,
  PEOPLE_BOUNDS,
  buildGroup,
  composeAsk,
  kindFits,
  specOf,
  wishReads,
  type BuildChoices,
  type KindFit,
  type SuggestWhat,
} from "recipe-editor/controller/agent/askComposer";
import type { Wish } from "recipe-editor/controller/agent/wishes";
import {
  Check,
  Pill,
  Stepper,
  eyebrow,
} from "recipe-website-common/components/SuggestControls";
import { WishChips } from "./WishChips";

/** The panel's name for each group (its eyebrow). */
const GROUP_NAMES = {
  plan: "Plan meals",
  online: "A few new dishes",
  tonight: "Tonight",
} as const;

/** The panel's name for a choice's group: its eyebrow, and what is said. */
export function buildGroupName(what: SuggestWhat): string {
  return GROUP_NAMES[buildGroup(what)];
}

/** Plan meals' two choices, each with what it reaches for (66b's notes). */
const PLAN_WHATS: ReadonlyArray<{
  value: "week" | "days";
  name: string;
  note: string;
}> = [
  { value: "week", name: "A week of dinners", note: "dinner only" },
  { value: "days", name: "Whole days", note: "every meal" },
];

function Kinds({
  kinds,
  dinners,
  onToggle,
}: {
  kinds: readonly string[];
  /** The plan's dinners: a kind that needs more is left out. */
  dinners: number;
  onToggle: (kind: string) => void;
}) {
  const id = useId();
  const { fits, total } = kindFits(kinds, dinners);
  const noteOf = (fit: KindFit) =>
    fit.over
      ? `Needs ${fit.needs} dinners; left out.`
      : fit.diet && kinds.includes(fit.kind)
        ? `Every dinner: the whole plan goes vegetarian.`
        : undefined;
  return (
    <div className="flex flex-col gap-2">
      <span id={id} className="text-sm font-semibold">
        Kinds of dinner
      </span>
      <div
        role="group"
        aria-labelledby={id}
        className="flex flex-wrap gap-2"
        data-testid="curator-build-kinds"
      >
        {fits.map((fit, index) => {
          const note = noteOf(fit);
          /* By place: a kind's words have spaces, no use in an id. */
          const noteId = `${id}-note-${index}`;
          return (
            <span key={fit.kind} className="inline-flex flex-col gap-0.5">
              <Pill
                pressed={kinds.includes(fit.kind)}
                off={fit.over}
                onClick={() => onToggle(fit.kind)}
                {...(note ? { describedBy: noteId } : {})}
              >
                {fit.kind}
              </Pill>
              {note && (
                <span
                  id={noteId}
                  className="px-1 text-xs text-muted-foreground"
                  data-testid="curator-build-kind-note"
                >
                  {note}
                </span>
              )}
            </span>
          );
        })}
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {total > dinners
          ? `These kinds need ${total} dinners and the plan has ${dinners}: the planner says which fall short.`
          : "A count (“fish twice”) is held to; “lots of greens” is weighed."}
      </p>
    </div>
  );
}

/**
 * The Build it panel (66e; 66b's Suggestions builder, moved into the ask):
 * pressing Plan meals, Find new recipes online or What's on hand opens it
 * under the ask box, with only that kind's controls — how many and for
 * whom, kinds of dinner, weeknight, wishes with Must — and every change
 * writes the box above, word for word (`composeAsk`). The box stays the
 * person's: typed over, the choices are paused (`paused`: the rule goes
 * dashed, a tag and a note say so; never dimmed, they still work) until
 * "Use my choices again", and "Back to my text" undoes that.
 *
 * Docked to the box by a rule in the primary colour: the box is what it
 * writes. Nothing here starts a run; Start does.
 */
export function BuildPanel({
  choices,
  onChange,
  meals,
  paused,
  setAside,
  onResume,
  onBackToText,
  onClose,
  picker = false,
}: {
  /**
   * 68s (f02): no model is set up — the panel is the whole ask: A week of
   * dinners only (the picker's), with no box to pause over and nothing to
   * close.
   */
  picker?: boolean;
  choices: BuildChoices;
  onChange: (next: BuildChoices) => void;
  /** My days' meals, named under Whole days. */
  meals: readonly string[];
  /** The box was typed over: the choices don't write it. */
  paused: boolean;
  /** "Use my choices again" set the typed ask aside: offer it back. */
  setAside: boolean;
  onResume: () => void;
  onBackToText: () => void;
  onClose: () => void;
}) {
  const headingId = useId();
  const pausedId = useId();
  const group = buildGroup(choices.what);
  const spec = specOf(choices);
  const composed = composeAsk(spec);
  /* 66b review: a must the curator won't hold is shown as read nice. */
  const held = new Map(
    wishReads(spec, composed.prompt).map((wish) => [wish.text, wish.held]),
  );
  const what = choices.what;
  const setCount = (value: number) => {
    if (what === "tonight") return;
    onChange({ ...choices, counts: { ...choices.counts, [what]: value } });
  };
  const toggleKind = (kind: string) =>
    onChange({
      ...choices,
      kinds: choices.kinds.includes(kind)
        ? choices.kinds.filter((one) => one !== kind)
        : [...choices.kinds, kind],
    });
  /* Stable for the chips' effect; reads the choices it was made with. */
  const setWishes = useCallback(
    (wishes: Wish[]) => onChange({ ...choices, wishes }),
    [choices, onChange],
  );
  const note = (wish: Wish): ReactNode =>
    wish.kind === "must" && held.get(wish.text) === false ? (
      <span
        className="text-xs text-muted-foreground"
        data-testid="curator-build-wish-nice"
        title="Said as a clause, not a thing the dish is made with, so the curator weighs it rather than holding every pick to it. Name the food or thing instead."
      >
        read as nice to have
        <span className="sr-only">
          : said as a clause, not a thing the dish is made with
        </span>
      </span>
    ) : undefined;
  const pausedProps = paused ? { "aria-describedby": pausedId } : {};

  return (
    <section
      aria-labelledby={headingId}
      data-testid="curator-build"
      data-what={what}
      data-paused={paused || undefined}
      /* Docked to the box by a primary rule; paused, the rule goes dashed
       * and muted — let go of the box — with the tag and the note. Never
       * dimmed: the choices still work, so they keep their contrast. */
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-r-lg border-l-2 bg-muted/50 py-3 pr-3 pl-4 sm:pr-4",
        paused ? "border-dashed border-muted-foreground" : "border-primary",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={headingId} className={eyebrow}>
          Build it · {picker ? "A week of dinners" : GROUP_NAMES[group]}
          {paused && (
            <span
              className="ml-2 rounded-full bg-background px-2 py-0.5 tracking-normal normal-case"
              data-testid="curator-build-paused-tag"
            >
              paused
            </span>
          )}
        </h2>
        {!picker && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-my-2 size-11 shrink-0"
            onClick={onClose}
          >
            <XIcon aria-hidden />
            <span className="sr-only">Close Build it</span>
          </Button>
        )}
      </div>

      <div
        className="flex flex-col gap-4"
        data-testid="curator-build-choices"
        {...pausedProps}
      >
        {group === "plan" && !picker && (
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">What to plan</legend>
            <div
              className="grid grid-cols-2 gap-2"
              data-testid="curator-build-plan"
            >
              {PLAN_WHATS.map((option) => (
                <label
                  key={option.value}
                  className={cn(
                    "flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 rounded-lg border border-border bg-background px-3 py-2 transition-colors hover:bg-accent/60",
                    "has-[:checked]:border-primary has-[:checked]:bg-accent has-[:checked]:text-accent-foreground",
                    "has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                  )}
                >
                  <input
                    type="radio"
                    name={`${headingId}-plan`}
                    value={option.value}
                    checked={what === option.value}
                    onChange={() =>
                      onChange({
                        ...choices,
                        what: option.value,
                        plan: option.value,
                      })
                    }
                    className="sr-only"
                  />
                  <span className="font-display text-base leading-tight font-semibold">
                    {option.name}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {option.note}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {what === "tonight" && (
          <Check
            checked={choices.onHand}
            onChange={(onHand) => onChange({ ...choices, onHand })}
            testId="curator-build-on-hand"
            note={
              choices.onHand
                ? "From the list of what's on hand."
                : "From your recipes, without checking what's on hand: a search of my recipes."
            }
          >
            Use what I have
          </Check>
        )}
        {what !== "tonight" && (
          <div className="flex flex-wrap gap-x-8 gap-y-4">
            <Stepper
              label={
                what === "dishes"
                  ? "How many"
                  : what === "week"
                    ? "Dinners"
                    : "Days"
              }
              noun={
                what === "dishes"
                  ? "dishes"
                  : what === "week"
                    ? "dinners"
                    : "days"
              }
              value={choices.counts[what]}
              min={COUNT_BOUNDS[what].min}
              max={COUNT_BOUNDS[what].max}
              onChange={setCount}
              testId="curator-build-count"
            />
            {what !== "dishes" && (
              <Stepper
                label="People"
                noun="people"
                value={choices.people}
                min={PEOPLE_BOUNDS.min}
                max={PEOPLE_BOUNDS.max}
                onChange={(people) => onChange({ ...choices, people })}
                testId="curator-build-people"
              />
            )}
          </div>
        )}
        {what === "days" && meals.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Meals: {meals.join(", ")}, from{" "}
            <Link
              href="/settings/my-days"
              className="inline-flex min-h-11 items-center text-primary underline underline-offset-4"
            >
              My days
            </Link>
            .
          </p>
        )}
        {what === "dishes" && (
          <>
            <Check
              checked={choices.weeknight}
              onChange={(weeknight) => onChange({ ...choices, weeknight })}
              testId="curator-build-weeknight"
              note="45 minutes or less, by the page's times."
            >
              Weeknight
            </Check>
            <WishChips
              key={choices.gen}
              wishes={choices.wishes}
              onChange={setWishes}
              note={note}
              max={BUILD_WISHES_MAX}
              textMax={BUILD_WISH_TEXT_MAX}
            />
          </>
        )}
        {(what === "week" || what === "days") && (
          <Kinds
            kinds={choices.kinds}
            dinners={choices.counts[what]}
            onToggle={toggleKind}
          />
        )}
      </div>

      {/* Always there, so a screen reader hears it change (66b review). */}
      <div
        aria-live="polite"
        id={pausedId}
        data-testid="curator-build-pause"
        className="text-sm text-muted-foreground empty:hidden"
      >
        {paused ? (
          <p className="flex flex-wrap items-center gap-x-2">
            The choices are paused: your text in the box is the ask.
            <Button
              type="button"
              variant="link"
              className="min-h-11 px-0"
              onClick={onResume}
            >
              Use my choices again
            </Button>
          </p>
        ) : setAside ? (
          <p className="flex flex-wrap items-center gap-x-2">
            The choices write the ask again.
            <Button
              type="button"
              variant="link"
              className="min-h-11 px-0"
              onClick={onBackToText}
            >
              Back to my text
            </Button>
          </p>
        ) : null}
      </div>
    </section>
  );
}
