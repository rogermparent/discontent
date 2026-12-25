"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import {
  USUAL_DAYS,
  USUAL_DAY_NAMES,
  USUAL_LINE_MAX,
  USUAL_SUGGESTIONS,
  parseUsualWeek,
  readUsualNight,
  usualNightWords,
  type UsualDay,
  type UsualWeek,
} from "recipe-website-common/util/usualWeek";
import { saveUsualWeekAction } from "./myDaysActions";

type Lines = Record<UsualDay, string>;
type Fits = Partial<Record<UsualDay, number>>;

const linesOf = (week: UsualWeek): Lines =>
  Object.fromEntries(USUAL_DAYS.map((day) => [day, week[day] ?? ""])) as Lines;

/** How a line is read, and once saved how many recipes fit it. */
function meaning(line: string, fits: number | undefined): string {
  if (!line.trim()) return "";
  const night = readUsualNight(line);
  if (!night) {
    return "I can't tell what dinner this is.";
  }
  const words = usualNightWords(night);
  if (night.is !== "dish") return `Read as ${words}.`;
  if (fits === undefined) return `Read as ${words}.`;
  return fits === 0
    ? `Read as ${words}. None of your recipes fits it yet.`
    : `Read as ${words}. ${fits} of your recipes fit${fits === 1 ? "s" : ""}.`;
}

/**
 * Settings › My days › Your usual week: a line for each weekday's dinner,
 * how each is read said under it, and nothing saved until Save.
 */
export function UsualWeekForm({
  initial,
  initialFits,
}: {
  initial: UsualWeek;
  initialFits: Fits;
}) {
  const prefix = useId();
  const [lines, setLines] = useState<Lines>(() => linesOf(initial));
  const [saved, setSaved] = useState<Lines>(() => linesOf(initial));
  const [fits, setFits] = useState<Fits>(initialFits);
  const [message, setMessage] = useState<{ text: string; ok: boolean }>();
  const [pending, startTransition] = useTransition();
  const changed = USUAL_DAYS.some((day) => lines[day] !== saved[day]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    try {
      parseUsualWeek(lines);
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : String(error),
        ok: false,
      });
      return;
    }
    startTransition(async () => {
      const result = await saveUsualWeekAction(lines);
      setMessage({ text: result.message, ok: result.ok });
      if (result.ok && result.week) {
        const next = linesOf(result.week);
        setLines(next);
        setSaved(next);
        setFits(result.fits ?? {});
      }
    });
  };

  return (
    <form
      className="flex flex-col gap-4"
      data-testid="usual-week-form"
      onSubmit={save}
      noValidate
    >
      <p className="text-sm text-muted-foreground">
        A kind of dish (“fish”), a dish (“tacos”), a time (“30 minutes or
        less”), “leftovers” or “eating out”. A comma asks for both (“pasta, 30
        minutes”), “or” for either.
      </p>
      <datalist id={`${prefix}-suggestions`}>
        {USUAL_SUGGESTIONS.map((each) => (
          <option key={each} value={each} />
        ))}
      </datalist>
      <div className="flex flex-col gap-3">
        {USUAL_DAYS.map((day) => {
          const said = meaning(
            lines[day],
            lines[day] === saved[day] ? fits[day] : undefined,
          );
          return (
            <div
              key={day}
              className="grid gap-x-3 gap-y-1 sm:grid-cols-[7rem_minmax(0,24rem)] sm:items-center"
            >
              <label
                htmlFor={`${prefix}-${day}`}
                className="text-sm font-semibold"
              >
                {USUAL_DAY_NAMES[day]}
              </label>
              <Input
                id={`${prefix}-${day}`}
                value={lines[day]}
                onChange={(event) => {
                  const { value } = event.target;
                  setLines((before) => ({ ...before, [day]: value }));
                }}
                list={`${prefix}-suggestions`}
                maxLength={USUAL_LINE_MAX}
                autoComplete="off"
                aria-describedby={said ? `${prefix}-${day}-said` : undefined}
              />
              {said && (
                <p
                  id={`${prefix}-${day}-said`}
                  data-testid={`usual-week-said-${day}`}
                  className="text-xs text-muted-foreground sm:col-start-2"
                >
                  {said}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !changed}>
          Save your week
        </Button>
        <p
          role="status"
          data-testid="usual-week-status"
          className={`text-sm ${message && !message.ok ? "text-destructive" : "text-success"}`}
        >
          {message?.text}
        </p>
      </div>
    </form>
  );
}
