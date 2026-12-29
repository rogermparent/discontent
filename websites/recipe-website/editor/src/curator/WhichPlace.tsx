"use client";

import { useEffect, useId, useRef } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { AgentIntent } from "recipe-editor/controller/agent/intents/guess";

const PLACES: ReadonlyArray<{ intent: AgentIntent; words: string }> = [
  { intent: "mine", words: "My recipes" },
  { intent: "online", words: "New ones online" },
  /* The open loop (`any`), every tool to hand: neither of the two. */
  { intent: "any", words: "Something else" },
];

/**
 * One question back, when the ask's words don't say which kind it is
 * ("Just ask", 2026-12-25): "things to make in a takoyaki pan" may be a
 * search of your recipes or of the web. Asked only when the server's own
 * rules (`guessAsk`) place it nowhere, in place of the row of kinds that
 * every ask used to show — a tap starts the run. It takes focus as it opens;
 * "Change the words" goes back to the box.
 */
export function WhichPlace({
  ask,
  onPick,
  onBack,
  busy,
  error,
}: {
  ask: string;
  onPick: (intent: AgentIntent) => void;
  onBack: () => void;
  busy: boolean;
  error?: string;
}) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  return (
    <section
      aria-labelledby={headingId}
      data-testid="curator-which"
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5">
        <p className="text-sm whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
          You asked: {ask}
        </p>
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-xl leading-snug font-semibold tracking-tight outline-none sm:text-2xl"
        >
          From your own recipes, or new ones online?
        </h2>
      </div>
      <div className="flex flex-wrap gap-2">
        {PLACES.map((place) => (
          <Button
            key={place.intent}
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={busy}
            onClick={() => onPick(place.intent)}
          >
            {place.words}
          </Button>
        ))}
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          disabled={busy}
          onClick={onBack}
        >
          Change the words
        </Button>
      </div>
      {error && (
        <p role="alert" className="border-l-2 border-destructive pl-2 text-sm">
          {error}
        </p>
      )}
    </section>
  );
}
