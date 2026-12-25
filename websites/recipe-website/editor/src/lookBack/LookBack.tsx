"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { CalendarPlusIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import { savePlanLookBack } from "recipe-editor/controller/actions/cooked";
import { useToday } from "recipe-website-common/components/Homepage/useToday";
import { lookBackDraft } from "recipe-website-common/state/kinds";
import { useAppState } from "recipe-website-common/state/useAppState";
import {
  COOKED_NOTE_MAX,
  localDay,
} from "recipe-website-common/util/cookedEntry";
import {
  LOOK_BACK_AMOUNTS,
  LOOK_BACK_ANSWERS,
  asksHowItWent,
  type DishAnswer,
  type LookBackAmount,
  type LookBackAnswer,
} from "recipe-website-common/util/planLookBack";
import { OfflineGate } from "@/pwa/OfflineGate";

const UNREACHABLE =
  "Couldn't reach the editor. Your answers are kept here. Try again.";

const ANSWER_WORDS: Record<LookBackAnswer, string> = {
  again: "Again",
  change: "Change",
  skip: "Skip",
};
const AMOUNT_WORDS: Record<LookBackAmount, string> = {
  less: "Too much",
  more: "Too little",
};
const AMOUNT_MEANS: Record<LookBackAmount, string> = {
  less: "Next time starts at half as much.",
  more: "Next time starts at half as much again.",
};

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** One cooked dish of the plan. */
export interface LookBackRow {
  row: string;
  /** With its variation where the plan has the recipe twice. */
  name: string;
  /** Ticked off, so already in the Made it log. */
  logged: boolean;
}

export interface LookBackProps {
  slug: string;
  rows: LookBackRow[];
  /** What was saved, and the notes in the log, by row. */
  answers: Record<string, DishAnswer>;
  /** The plan is a holiday's: its questions open by themselves. */
  holiday: boolean;
  /** The last day it was eaten, where the plan says. */
  over?: string;
  /** Opened by hand (`?look-back=1`). */
  opened: boolean;
  /** Saved before: what the next plan starts with, and its form. */
  saved?: { line: string; href: string; label: string };
  serverDay: string;
}

/** Again / Change / Skip, one of them pressed, or none yet. */
function AnswerSwitch({
  dish,
  value,
  onChange,
}: {
  dish: string;
  value?: LookBackAnswer;
  onChange: (answer: LookBackAnswer) => void;
}) {
  return (
    <div
      role="group"
      aria-label={dish}
      className="grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-[3px]"
    >
      {LOOK_BACK_ANSWERS.map((each) => (
        <button
          key={each}
          type="button"
          aria-pressed={value === each}
          onClick={() => onChange(each)}
          className={cn(
            "min-h-9 rounded-md px-3 text-sm",
            value === each
              ? "bg-background font-semibold text-foreground shadow-sm"
              : "font-medium text-muted-foreground hover:text-foreground",
            FOCUS,
          )}
        >
          {ANSWER_WORDS[each]}
        </button>
      ))}
    </div>
  );
}

function DishRow({
  name,
  answer,
  onChange,
}: {
  name: string;
  answer: DishAnswer;
  onChange: (answer: DishAnswer) => void;
}) {
  const id = useId();
  const cooked = answer.answer === "again" || answer.answer === "change";
  return (
    <li className="flex flex-col gap-2 py-3" data-testid="look-back-dish">
      <p className="font-semibold break-words">{name}</p>
      <AnswerSwitch
        dish={name}
        value={answer.answer}
        onChange={(next) => onChange({ ...answer, answer: next })}
      />
      {answer.answer === "change" && (
        <div className="flex flex-row flex-wrap items-center gap-2">
          {LOOK_BACK_AMOUNTS.map((amount) => (
            <Button
              key={amount}
              type="button"
              size="sm"
              variant={answer.amount === amount ? "default" : "outline"}
              aria-pressed={answer.amount === amount}
              onClick={() =>
                onChange({
                  ...answer,
                  amount: answer.amount === amount ? undefined : amount,
                })
              }
            >
              {AMOUNT_WORDS[amount]}
            </Button>
          ))}
          {answer.amount && (
            <p className="text-sm text-muted-foreground">
              {AMOUNT_MEANS[answer.amount]}
            </p>
          )}
        </div>
      )}
      {cooked && (
        <>
          <label htmlFor={id} className="sr-only">
            Note for next time: {name}
          </label>
          <Input
            id={id}
            value={answer.note ?? ""}
            maxLength={COOKED_NOTE_MAX}
            placeholder="Note for next time"
            autoComplete="off"
            onChange={(event) =>
              onChange({ ...answer, note: event.target.value })
            }
          />
        </>
      )}
    </li>
  );
}

function Card({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      data-testid="look-back"
      className="flex w-full max-w-xl flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground print:hidden"
    >
      {children}
    </section>
  );
}

/**
 * "How did it go?" on a plan that is over (72b): each dish to make again, to
 * change or to skip, with a word for next time. A holiday's plan asks from the
 * day after it, any other offers to; "Not now" is this device's. Once saved
 * it says what the next plan starts with. The plan's More menu opens it at any
 * time (`?look-back=1`).
 */
export function LookBack({
  slug,
  rows,
  answers: stored,
  holiday,
  over,
  opened,
  saved,
  serverDay,
}: LookBackProps) {
  const id = useId();
  const today = useToday(serverDay) ?? serverDay;
  const [draft, setDraft] = useAppState(lookBackDraft, slug);
  /** Opened or closed here; until then it is the plan's own call. */
  const [open, setOpen] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const asks = !saved && !draft?.later && asksHowItWent(over, today);
  const showing = open ?? (opened || (asks && holiday));
  if (!showing && !asks && !saved) return null;

  const title = (
    <h2 id={id} className="font-display text-xl font-semibold tracking-tight">
      {saved && !showing ? "Kept for next time" : "How did it go?"}
    </h2>
  );

  if (!showing) {
    return (
      <Card id={id}>
        {title}
        {saved && <p className="text-sm break-words">{saved.line}.</p>}
        <div className="flex flex-row flex-wrap gap-2">
          {saved && (
            <Button asChild size="sm">
              <Link href={saved.href}>
                <CalendarPlusIcon aria-hidden />
                {saved.label}
              </Link>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setOpen(true)}
          >
            {saved ? "Change the answers" : "Say how it went"}
          </Button>
          {!saved && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setDraft({ ...draft, later: true })}
            >
              Not now
            </Button>
          )}
        </div>
      </Card>
    );
  }

  const answers = { ...stored, ...draft?.answers };
  /** What a row was opened on: before its draft, however old, or as shown. */
  const was = (row: string): DishAnswer =>
    draft?.answers?.[row] ? (draft.was?.[row] ?? {}) : (stored[row] ?? {});
  const given = rows.flatMap(({ row, logged }) => {
    const { answer, amount, note } = answers[row] ?? {};
    if (!answer) return [];
    return [
      {
        row,
        answer,
        logged,
        ...(answer === "change" && amount ? { amount } : {}),
        ...(answer !== "skip" ? { note: note ?? "" } : {}),
        was: was(row),
      },
    ];
  });
  const logs = given.filter(
    ({ answer, logged }) => answer !== "skip" && !logged,
  ).length;

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const result = await savePlanLookBack(
      slug,
      localDay(),
      given.map(({ logged: _logged, ...dish }) => {
        void _logged;
        return dish;
      }),
    ).catch(() => ({ error: UNREACHABLE }));
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setDraft(undefined);
    setOpen(false);
  };

  return (
    <Card id={id}>
      <div className="flex flex-col gap-1">
        {title}
        <p className="text-sm text-muted-foreground">
          The next plan starts from what you say here. Only you see it.
        </p>
      </div>
      <ol className="divide-y divide-border">
        {rows.map(({ row, name }) => (
          <DishRow
            key={row}
            name={name}
            answer={answers[row] ?? {}}
            onChange={(answer) =>
              setDraft({
                answers: { ...draft?.answers, [row]: answer },
                was: { ...draft?.was, [row]: was(row) },
              })
            }
          />
        ))}
      </ol>
      {logs > 0 && (
        <p className="text-sm text-muted-foreground">
          {logs === 1 ? "One dish goes" : `${logs} dishes go`} in your Made it
          log too.
        </p>
      )}
      <div className="flex flex-col gap-2">
        <OfflineGate reason="Offline: saving how it went needs the editor. Your answers are kept here.">
          <Button
            type="button"
            className="w-full"
            disabled={busy || given.length === 0}
            onClick={() => void save()}
          >
            {busy
              ? "Saving…"
              : holiday
                ? "Save for next year"
                : "Save for next time"}
          </Button>
        </OfflineGate>
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            if (!saved && !opened) setDraft({ ...draft, later: true });
          }}
        >
          {saved || opened ? "Close" : "Not now"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </Card>
  );
}
