"use client";

import { useId } from "react";
import { PlayIcon } from "lucide-react";
import type { AskSpec } from "recipe-editor/controller/agent/askComposer";

/** A ready ask: what its row says, and the choices that compose it. */
export interface ReadyAsk {
  words: string;
  spec: AskSpec;
}

/**
 * The asks one tap starts, for a household of `people` (Settings › My days).
 * Each is a composer's `AskSpec` (66b), so its words are ones the curator's
 * code reads; what it read is then there to change ("How I read it").
 * Without web search there are no new recipes to find, so that one is left
 * out; with nothing on hand, so is the week that uses it up.
 */
export function readyAsks(
  people: number,
  search: boolean,
  /** Something is on hand: a plan can start from it. */
  shelf = false,
): ReadyAsk[] {
  const spec = (change: Partial<AskSpec> & Pick<AskSpec, "what">): AskSpec => ({
    count: 1,
    people,
    onHand: false,
    weeknight: false,
    wishes: [],
    kinds: [],
    ...change,
  });
  return [
    {
      words: `5 dinners this week for ${people}`,
      spec: spec({ what: "week", count: 5 }),
    },
    ...(shelf
      ? [
          {
            words: "5 dinners that use up what I have",
            spec: spec({ what: "week", count: 5, useUp: true }),
          },
        ]
      : []),
    ...(search
      ? [
          {
            words: "3 new weeknight recipes",
            spec: spec({ what: "dishes", count: 3, weeknight: true }),
          },
        ]
      : []),
    {
      words: "Dinner tonight from what I have",
      spec: spec({ what: "tonight", onHand: true }),
    },
    {
      words: "One dinner for 8",
      spec: spec({ what: "week", people: 8 }),
    },
  ];
}

/**
 * "Or start one with a tap" ("Just ask", 2026-12-25): a tap **runs** a ready
 * ask, and never writes it in the box (Roger: "pre filling the form with
 * text when selecting is not a good idea").
 */
export function ReadyAsks({
  asks,
  onStart,
  starting,
  busy,
}: {
  asks: readonly ReadyAsk[];
  onStart: (ask: ReadyAsk) => void;
  /** The words of the one just tapped. */
  starting?: string;
  /** An ask is being started: nothing else can be. */
  busy: boolean;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-testid="curator-ready-asks"
      className="flex min-w-0 flex-col gap-1"
    >
      <h2 id={headingId} className="text-sm font-normal text-muted-foreground">
        Or start one with a tap
      </h2>
      <ul className="divide-y divide-border border-y border-border">
        {asks.map((ask) => (
          <li key={ask.words}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onStart(ask)}
              className="flex min-h-12 w-full items-center gap-3 px-1 py-2 text-left font-semibold transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
            >
              <PlayIcon aria-hidden className="size-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">{ask.words}</span>
              {starting === ask.words && (
                <span className="text-sm font-normal text-muted-foreground">
                  Starting…
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
