"use client";

import Link from "next/link";
import { useId } from "react";
import { ArrowRightIcon, PlayIcon } from "lucide-react";
import {
  composeAsk,
  type AskSpec,
} from "recipe-editor/controller/agent/askComposer";
import type { AgentIntent } from "recipe-editor/controller/agent/intents/guess";
import type { JobId } from "./jobs";

/** A ready ask: what its row says, and what it sends. */
export interface ReadyAsk {
  words: string;
  /** What the run is asked, and the kind it runs as. */
  prompt: string;
  intent: AgentIntent;
  /** The choices that composed it, where a composer's `AskSpec` did (66b). */
  spec?: AskSpec;
}

/** A page of the app that does part of a job without the curator. */
export interface ReadyPage {
  words: string;
  href: string;
}

/**
 * The asks one tap starts, for each job, for a household of `people`
 * (Settings › My days). A composer's `AskSpec` says most of them, so their
 * words are ones the curator's code reads. Where nothing here can search the
 * web there are no new recipes to find, so those are left out.
 * With nothing on hand, the week that uses it up is left out too.
 */
export function readyAsks(
  job: JobId,
  people: number,
  search: boolean,
  /** Something is on hand: a plan can start from it. */
  shelf = false,
): ReadyAsk[] {
  const spec = (
    words: string,
    change: Partial<AskSpec> & Pick<AskSpec, "what">,
  ): ReadyAsk => {
    const composed: AskSpec = {
      count: 1,
      people,
      onHand: false,
      weeknight: false,
      wishes: [],
      kinds: [],
      ...change,
    };
    return { words, ...composeAsk(composed), spec: composed };
  };
  const madeWith = (text: string) =>
    spec(`3 new recipes with ${text}`, {
      what: "dishes",
      count: 3,
      wishes: [{ text, must: true }],
    });
  const week = spec(`5 dinners this week for ${people}`, {
    what: "week",
    count: 5,
  });
  const weeknight = spec("3 new weeknight recipes", {
    what: "dishes",
    count: 3,
    weeknight: true,
  });
  const onHand = spec("Dinner tonight from what I have", {
    what: "tonight",
    onHand: true,
  });
  const useUp = shelf
    ? [
        spec("5 dinners that use up what I have", {
          what: "week",
          count: 5,
          useUp: true,
        }),
      ]
    : [];
  const party = spec("One dinner for 8", { what: "week", people: 8 });
  switch (job) {
    case "find":
      return search ? [weeknight, madeWith("beans"), madeWith("fish")] : [];
    case "mine":
      return [
        spec("Something of mine for dinner tonight", { what: "tonight" }),
        {
          words: "My quickest weeknight dinners",
          prompt: "Which of my recipes are quick weeknight dinners?",
          intent: "mine",
        },
        {
          words: "Ones of mine that feed a crowd",
          prompt: "Which of my recipes work well for feeding a crowd?",
          intent: "mine",
        },
      ];
    case "plan":
      return [
        week,
        ...useUp,
        spec(`5 dinners for ${people}, a couple of them meatless`, {
          what: "week",
          count: 5,
          kinds: ["a couple of meatless nights"],
        }),
        party,
        spec(`Every meal for 5 days, for ${people}`, {
          what: "days",
          count: 5,
        }),
      ];
    case "have":
      return [
        onHand,
        {
          words: "Drinks from what I have",
          prompt: "What can I make for drinks tonight?",
          intent: "pantry",
        },
      ];
    case "compare":
    case "tidy":
      return [];
    case "ask":
      return [week, ...useUp, ...(search ? [weeknight] : []), onHand, party];
  }
}

/** Pages that do part of a job themselves, for no model and no waiting. */
export const READY_PAGES: Readonly<
  Partial<Record<JobId, readonly ReadyPage[]>>
> = {
  have: [{ words: "See everything I can make", href: "/make" }],
  tidy: [
    { words: "Find recipes I have twice", href: "/duplicates" },
    { words: "Look over my tags", href: "/tags" },
  ],
};

const rowClass =
  "flex min-h-12 w-full items-center gap-3 px-1 py-2 text-left font-semibold transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60";

/**
 * "Or start one with a tap" ("Just ask", 2026-12-25): a tap **runs** a ready
 * ask, and never writes it in the box (Roger: "pre filling the form with
 * text when selecting is not a good idea"). A job's pages follow its asks.
 */
export function ReadyAsks({
  asks,
  pages = [],
  onStart,
  starting,
  busy,
}: {
  asks: readonly ReadyAsk[];
  pages?: readonly ReadyPage[];
  onStart: (ask: ReadyAsk) => void;
  /** The words of the one just tapped. */
  starting?: string;
  /** An ask is being started: nothing else can be. */
  busy: boolean;
}) {
  const headingId = useId();
  if (asks.length === 0 && pages.length === 0) return null;
  return (
    <section
      aria-labelledby={headingId}
      data-testid="curator-ready-asks"
      className="flex min-w-0 flex-col gap-1"
    >
      <h3 id={headingId} className="text-sm font-normal text-muted-foreground">
        {asks.length > 0 ? "Or start one with a tap" : "Or go straight to"}
      </h3>
      <ul className="divide-y divide-border border-y border-border">
        {asks.map((ask) => (
          <li key={ask.words}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onStart(ask)}
              className={rowClass}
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
        {pages.map((page) => (
          <li key={page.href}>
            <Link href={page.href} prefetch={false} className={rowClass}>
              <ArrowRightIcon
                aria-hidden
                className="size-4 shrink-0 text-primary"
              />
              <span className="min-w-0 flex-1">{page.words}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
