"use client";

import { useId } from "react";
import {
  COUNT_BOUNDS,
  PEOPLE_BOUNDS,
  kindFits,
  type BuildChoices,
  type KindFit,
} from "recipe-editor/controller/agent/askComposer";
import {
  Pill,
  Stepper,
  eyebrow,
} from "recipe-website-common/components/SuggestControls";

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
 * A week of dinners, as choices: how many, for whom, and kinds of dinner.
 * 66b's builder, which since "Just ask" (2026-12-25) is only the no-model
 * picker's (68s, `PickerAsk`): with a model you say it, and change how it was
 * read afterwards (`Reading`).
 */
export function BuildPanel({
  choices,
  onChange,
}: {
  choices: BuildChoices;
  onChange: (next: BuildChoices) => void;
}) {
  const headingId = useId();
  const useUpId = useId();
  const { min, max } = COUNT_BOUNDS.week;
  return (
    <section
      aria-labelledby={headingId}
      data-testid="curator-build"
      className="flex min-w-0 flex-col gap-4"
    >
      <h2 id={headingId} className={eyebrow}>
        A week of dinners
      </h2>
      <div className="flex flex-wrap gap-x-8 gap-y-4">
        <Stepper
          label="Dinners"
          noun="dinners"
          value={choices.counts.week}
          min={min}
          max={max}
          onChange={(week) =>
            onChange({ ...choices, counts: { ...choices.counts, week } })
          }
          testId="curator-build-count"
        />
        <Stepper
          label="People"
          noun="people"
          value={choices.people}
          min={PEOPLE_BOUNDS.min}
          max={PEOPLE_BOUNDS.max}
          onChange={(people) => onChange({ ...choices, people })}
          testId="curator-build-people"
        />
      </div>
      <Kinds
        kinds={choices.kinds}
        dinners={choices.counts.week}
        onToggle={(kind) =>
          onChange({
            ...choices,
            kinds: choices.kinds.includes(kind)
              ? choices.kinds.filter((one) => one !== kind)
              : [...choices.kinds, kind],
          })
        }
      />
      <div className="flex flex-col items-start gap-1">
        <Pill
          pressed={choices.useUp === true}
          onClick={() => onChange({ ...choices, useUp: !choices.useUp })}
          describedBy={useUpId}
        >
          Use up what&rsquo;s on hand
        </Pill>
        <p id={useUpId} className="text-sm text-muted-foreground">
          Picks dinners that use the fresh food you have first.
        </p>
      </div>
    </section>
  );
}
