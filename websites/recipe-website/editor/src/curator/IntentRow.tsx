"use client";

import { useId, type ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  AGENT_INTENTS,
  INTENT_LABELS,
  type AgentIntent,
  type IntentChoice,
} from "recipe-editor/controller/agent/intents/guess";

/** Each kind on its tile ("How I read it"): what it is, in a word or two. */
export const KIND_TILES: Readonly<Record<AgentIntent, string>> = {
  online: "New ones online",
  mine: "My recipes",
  plan: "A meal plan",
  organize: "Tags and groups",
  homepage: "The homepage",
  pantry: "What I have",
  shopping: "Shopping list",
  ready: "Get ready to cook",
  compare: "Compare recipes",
  any: "Anything",
};

/**
 * What kind of ask it is (51d, D1): a button per intent in one labelled
 * group, the one in force pressed (`aria-pressed`), and a line under it
 * saying how it was settled. Since "Just ask" (2026-12-25) it is only an
 * open run's, in its kind tile's panel: the ask itself has no kinds to pick.
 * `disabled` keeps the row in view without letting it start anything (a run
 * still working).
 */
export function IntentRow({
  value,
  onPick,
  line,
  label,
  disabled,
  testId,
}: {
  /** The intent shown pressed; none while nothing decides it yet. */
  value: AgentIntent | undefined;
  onPick: (intent: AgentIntent) => void;
  /** The line under the row: why this one. */
  line: ReactNode;
  /** The group's name. */
  label: string;
  disabled?: boolean;
  testId: string;
}) {
  const labelId = useId();
  const lineId = useId();
  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      <p id={labelId} className="text-sm font-semibold">
        {label}
      </p>
      <div
        role="group"
        aria-labelledby={labelId}
        aria-describedby={lineId}
        className="flex flex-wrap gap-2"
      >
        {AGENT_INTENTS.map((intent) => {
          const pressed = value === intent;
          return (
            <Button
              key={intent}
              type="button"
              size="sm"
              variant={pressed ? "default" : "outline"}
              aria-pressed={pressed}
              data-intent={intent}
              disabled={disabled}
              className="min-h-11 rounded-full px-3.5"
              onClick={() => onPick(intent)}
            >
              {INTENT_LABELS[intent]}
            </Button>
          );
        })}
      </div>
      <p
        id={lineId}
        data-testid={`${testId}-why`}
        className="text-sm text-muted-foreground"
      >
        {line}
      </p>
    </div>
  );
}

/** "Find new recipes online", bold, for the lines below. */
export function IntentName({ id }: { id: AgentIntent }) {
  return (
    <strong className="font-semibold text-foreground">
      {INTENT_LABELS[id]}
    </strong>
  );
}

/**
 * How a run's intent was settled, in a line (51b's `IntentChoice`): picked,
 * guessed by the rules or the model, the default, or a plan that fell back
 * to the open loop — or (57a) an ask of several lines, one ask per line.
 */
export function settledLine(choice: IntentChoice): ReactNode {
  const name = <IntentName id={choice.id} />;
  const base =
    choice.asks && choice.by === "rules" ? (
      /* 57a: one ask per line, each read by its own words. */
      <>
        <strong className="font-semibold text-foreground">
          {choice.asks} asks
        </strong>
        , one per line, each read by its own words.
      </>
    ) : choice.by === "asked" ? (
      choice.asks ? (
        /* Da11: a plan's intent picked still runs one part per line. */
        <>
          You picked {name}. Your lines run as{" "}
          <strong className="font-semibold text-foreground">
            {choice.asks} asks
          </strong>
          , each read by its own words.
        </>
      ) : (
        <>You picked {name}.</>
      )
    ) : choice.by === "rules" ? (
      <>
        {name}, guessed from your words{choice.why ? `: ${choice.why}` : ""}.
      </>
    ) : choice.by === "model" ? (
      <>
        {name}, picked by the model{choice.why ? `: ${choice.why}` : ""}.
      </>
    ) : choice.by === "follow-up" && choice.id === "plan" ? (
      /* 58e2: a follow-up to a whole-day plan. */
      <>Planned again: {name}, with your follow-up&apos;s changes.</>
    ) : choice.by === "follow-up" ? (
      /* 57d (Dd1): a follow-up to an online run. */
      <>Searched again: {name}, a new selection for your follow-up.</>
    ) : (
      <>
        {name}: {choice.why ?? "nothing in it narrowed it down"}.
      </>
    );
  return choice.fellBack ? (
    <>
      {base} The open loop ran instead: {fellBackWords(choice.fellBack)}.
    </>
  ) : (
    base
  );
}

/** 51b's `ONLINE_NO_SEARCH` and the like, without the trailing clause. */
function fellBackWords(text: string): string {
  return text.replace(/: the open loop runs instead$/, "");
}
