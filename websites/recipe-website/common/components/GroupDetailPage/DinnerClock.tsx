"use client";

import Link from "next/link";
import { useId, type ReactNode } from "react";
import { AlarmClock, Flame, TriangleAlert } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import type { DinnerPlan } from "../../state/kinds";
import {
  EARLY_MOST,
  MINUTE,
  clockBlocks,
  heatWords,
  readClock,
  shownStart,
  splitAhead,
  stepKey,
  stepMinutes,
  writeClock,
  type ClockBlock,
  type OvenClash,
  type PlacedPart,
} from "../../util/dinnerClock";
import {
  NO_TIME_MINUTES,
  type ClockPart,
  type ClockStep,
} from "../../util/dinnerSteps";
import type { Meal, MealDish } from "../../util/dinnerMeal";
import {
  dayKey,
  formatDayShort,
  localDay,
  parseDayKey,
} from "../../util/holidays";
import { stepTimerId } from "../../util/kitchenTimers";
import { prepWords } from "../../util/planCalendar";
import { formatMinutes, formatSpan } from "../../util/planTimes";
import { TimerButton, TimersProvider } from "../View/Timers";
import { Tick, cookViewHref } from "./CookList";
import type { DinnerClock } from "./dinnerClockState";

/*
 * "Eat at" (Cook mode, and a short panel in Plan's rail): a time for the meal
 * makes one list of every dish's steps, each with when to start it, counted
 * back from the table (`dinnerClock.ts`).
 *
 * A step is ticked when it is started, which is what tells the list that
 * dinner is running late: it then offers a later time and moves everything
 * not started yet. It never shortens a step, and says "about" wherever the
 * recipe gives no exact time.
 */

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const LINK = cn(
  "inline-flex min-h-6 items-center underline underline-offset-4 hover:text-foreground",
  FOCUS,
);
const headingClass =
  "flex items-center gap-2 font-display text-lg font-semibold tracking-[-0.02em]";
const smallHeading =
  "font-mono text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground";
const alertClass =
  "flex flex-col gap-2.5 rounded-xl border border-warning/60 bg-warning/10 p-3.5 text-sm";

/** "6:30 PM", on the reader's own clock. */
function timeOf(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

const dayOf = (ms: number) => dayKey(localDay(new Date(ms)));
const dayWords = (key: string) => formatDayShort(parseDayKey(key));

/** "about 4:10 PM". */
function aboutTime(ms: number, about: boolean): string {
  return `${about ? "about " : ""}${timeOf(ms)}`;
}

/** "in 2 h 5 min", or nothing once it is here. */
function untilWords(ms: number): string {
  const minutes = Math.round(ms / MINUTE);
  return minutes < 1
    ? "now"
    : minutes < 24 * 60
      ? `in ${formatMinutes(minutes)}`
      : `in ${formatMinutes(Math.round(minutes / 60) * 60)}`;
}

/** "step 3", "steps 3–5", "steps 3, 5". */
function stepsWords(steps: readonly ClockStep[]): string {
  const numbers = steps.map(({ step }) => step);
  if (numbers.length === 1) return `step ${numbers[0]}`;
  const run = numbers.at(-1)! - numbers[0] === numbers.length - 1;
  return run
    ? `steps ${numbers[0]}–${numbers.at(-1)}`
    : `steps ${numbers.join(", ")}`;
}

// --- the time ------------------------------------------------------------------

function EatAt({
  clock,
  children,
}: {
  clock: DinnerClock;
  children?: ReactNode;
}) {
  const id = useId();
  const { meals, meal, pick, plan, set, setTime } = clock;
  return (
    <div className="flex flex-col gap-3">
      {meals.length > 1 && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Which meal</span>
          <select
            value={meal.key}
            onChange={(event) => pick(event.target.value)}
            className={cn(
              "h-11 w-full rounded-md border border-input bg-background px-3 text-base",
              FOCUS,
            )}
          >
            {meals.map(({ key, label }) => (
              <option key={key} value={key}>
                {label || "The rest of the plan"}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2.5">
        <label htmlFor={id} className={headingClass}>
          <AlarmClock aria-hidden className="size-5" />
          Eat at
        </label>
        <Input
          id={id}
          type="time"
          value={plan ? writeClock(plan.at) : ""}
          onChange={(event) => {
            const at = readClock(event.target.value);
            /* Half typed is no time: the last one stays. */
            if (at !== undefined) setTime(at);
          }}
          className="h-11 w-[9.5rem] bg-background font-mono text-lg md:text-lg"
        />
        {plan && (
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 px-2.5"
            onClick={() => set(undefined)}
          >
            Clear
          </Button>
        )}
        {children}
      </div>
      <AlertsLine clock={clock} />
    </div>
  );
}

/** Whether this device says when to start each step, and the way to change it. */
function AlertsLine({ clock: { alerts } }: { clock: DinnerClock }) {
  if (!alerts) return null;
  const { on, state, turn } = alerts;
  return (
    <p
      data-testid="dinner-alerts"
      /* Its line is there before the editor answers. */
      className="min-h-6 text-sm text-muted-foreground"
    >
      {!on ? (
        <button type="button" className={LINK} onClick={() => turn(true)}>
          Alert me when to start each step
        </button>
      ) : state === "set" ? (
        <>
          This device tells you when to start each step.{" "}
          <button type="button" className={LINK} onClick={() => turn(false)}>
            Don&rsquo;t
          </button>
        </>
      ) : state === "off" ? (
        <>
          <Link href="/settings/notifications" className={LINK}>
            Turn on notifications
          </Link>{" "}
          with Timers, and this device tells you when to start each step.
        </>
      ) : state === "lost" ? (
        "No alerts yet: the editor can’t be reached. It is asked again while this is open."
      ) : null}
    </p>
  );
}

// --- running late, and the oven --------------------------------------------------

/** What is wrong with the time as it stands, with one tap to put it right. */
function LateAlert({ clock }: { clock: DinnerClock }) {
  const { plan, set, timed } = clock;
  if (!plan || !timed || timed.late.minutes === 0) return null;
  const { late, eat, started, dishes } = timed;
  const anyStarted = dishes.some(({ key, steps }) =>
    steps.some(({ step }) => started[stepKey(key, step)]),
  );
  const name = late.dish?.name;
  /* A step ticked well after it was due may only have been ticked late. */
  const slow = Object.entries(started)
    .filter(
      ([key, { at, due }]) =>
        late.dish &&
        key.startsWith(`${late.dish.key}/`) &&
        at - due > 5 * MINUTE,
    )
    .sort(([, a], [, b]) => b.at - a.at)[0];
  const move = () =>
    set({ ...plan, at: plan.at + Math.round((late.eat - eat) / MINUTE) });
  return (
    <div role="status" data-testid="dinner-late" className={alertClass}>
      <p>
        <b className="font-semibold">
          {anyStarted
            ? `Running about ${formatMinutes(late.minutes)} late.`
            : `${timeOf(eat)} is too soon.`}
        </b>{" "}
        {name &&
          (anyStarted ? `${name} is behind. ` : `${name} takes longer. `)}
        The earliest is about {timeOf(late.eat)}, with every cooking and resting
        time kept whole.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11" onClick={move}>
          Move dinner to {timeOf(late.eat)}
        </Button>
        {slow && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() =>
              set({
                ...plan,
                started: {
                  ...plan.started,
                  [slow[0]]: { at: slow[1].due, due: slow[1].due },
                },
              })
            }
          >
            It started on time
          </Button>
        )}
      </div>
    </div>
  );
}

/** "325°F from about 3:40 PM to 5:55 PM". */
function ovenWords({ heat, start, end, about }: OvenClash["a"]): string {
  return `${heat ? heatWords(heat) : "a heat its steps don’t say"}, ${about ? "about " : ""}${timeOf(start)} to ${timeOf(end)}`;
}

function OvenAlerts({ clock }: { clock: DinnerClock }) {
  const { plan, set, timed } = clock;
  if (!plan || !timed || timed.clashes.length === 0) return null;
  return (
    <>
      {timed.clashes.map(({ a, b, why, fix }) => (
        <div
          key={`${a.dish.key} ${b.dish.key}`}
          role="status"
          data-testid="dinner-oven-clash"
          className={alertClass}
        >
          <p className="flex items-start gap-2 font-semibold">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {why === "heat"
              ? "Two dishes want the oven at different heats."
              : "Two dishes need the oven at once, and one doesn’t say its heat."}
          </p>
          <ul className="flex flex-col gap-1">
            {[a, b].map((each) => (
              <li key={each.dish.key}>
                <b className="font-semibold">{each.dish.name}:</b>{" "}
                {ovenWords(each)}
              </li>
            ))}
          </ul>
          {fix ? (
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-11 self-start text-left whitespace-normal"
              onClick={() =>
                set({
                  ...plan,
                  shifts: { ...plan.shifts, [fix.dish.key]: fix.shift },
                })
              }
            >
              Have {fix.dish.name} ready {-fix.shift} min early
            </Button>
          ) : timed.late.minutes > 0 ? (
            <p>Move dinner first: the later time may settle it.</p>
          ) : (
            <p>
              Finishing one up to {EARLY_MOST} minutes early doesn&rsquo;t free
              the oven. It takes a second oven, or a time of its own for one of
              them under Dishes.
            </p>
          )}
        </div>
      ))}
    </>
  );
}

// --- the list --------------------------------------------------------------------

const KIND_WORDS: Record<ClockPart["kind"], string> = {
  hands: "Hands-on",
  oven: "Oven",
  stove: "On the stove",
  wait: "Wait",
};

function partLabel({ kind, heat, prep }: ClockPart): string {
  if (kind === "oven") {
    return heat === "broil"
      ? "Under the broiler"
      : heat
        ? `Oven ${heatWords(heat)}`
        : "Oven";
  }
  return prep ? prepWords(prep) : KIND_WORDS[kind];
}

/** A timed stretch: what it is, and its minutes as a timer to start. */
function PartChip({
  part,
  step,
  onTimer,
}: {
  part: ClockPart;
  step: ClockStep;
  /** Told as an idle timer is started. */
  onTimer: () => void;
}) {
  const { timer, about, fromRecipe } = part;
  const span = fromRecipe
    ? formatMinutes(part.max ?? part.min)
    : formatSpan(part);
  return (
    <li className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
      <span className="text-muted-foreground">{partLabel(part)}</span>
      {timer && !fromRecipe ? (
        <span
          onClickCapture={(event) => {
            const button = (event.target as HTMLElement).closest("button");
            if (button?.dataset.timerStatus === "idle") onTimer();
          }}
        >
          <TimerButton
            id={stepTimerId(step.timerKey ?? step.step, timer.index)}
            step={step.step}
            text={timer.text}
            seconds={timer.seconds}
            {...(part.max ? { maxSeconds: part.max * 60 } : {})}
          />
        </span>
      ) : part.prep ? null : (
        <span className="font-mono text-[0.92em] tabular-nums">
          {about ? "about " : ""}
          {span}
        </span>
      )}
      {fromRecipe && (
        <span className="text-xs text-muted-foreground">
          from the recipe&rsquo;s cook time
        </span>
      )}
    </li>
  );
}

function StepLines({
  steps,
  onTimer,
}: {
  steps: ReadonlyArray<{ step: ClockStep; parts?: readonly PlacedPart[] }>;
  onTimer: (step: ClockStep, part: ClockPart) => void;
}) {
  return (
    <ol className="flex flex-col gap-1.5">
      {steps.map(({ step }) => (
        <li key={step.step} className="flex flex-col gap-1">
          <p className="line-clamp-3 text-sm leading-5">
            <span className="font-mono text-xs text-muted-foreground">
              {step.step}.
            </span>{" "}
            {step.text}
          </p>
          {step.parts.length > 0 && (
            <ul className="flex flex-col gap-1">
              {step.parts.map((part, index) => (
                <PartChip
                  key={index}
                  part={part}
                  step={step}
                  onTimer={() => onTimer(step, part)}
                />
              ))}
            </ul>
          )}
          {step.until && (
            <p className="text-xs leading-5 text-muted-foreground">
              Go by the thermometer, {step.until}, not the clock.
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

/** A dish's name, to its cook view, with its timers' home around it. */
function DishLine({
  dish,
  steps,
  aside,
}: {
  dish: MealDish;
  steps: readonly ClockStep[];
  aside?: ReactNode;
}) {
  const { row } = dish;
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <Link
        href={cookViewHref(
          row.recipe!.slug,
          row.item.scale,
          row.variation?.query,
        )}
        className={cn(
          "inline-flex min-h-6 items-center font-display text-[0.9375rem] leading-5 font-semibold tracking-[-0.01em] underline-offset-4 hover:underline",
          FOCUS,
        )}
      >
        {dish.dish.name}
      </Link>
      <span className="font-mono text-xs text-muted-foreground">
        {stepsWords(steps)}
      </span>
      {aside}
    </p>
  );
}

function RowFrame({
  time,
  about,
  mark,
  children,
  testId,
  now,
}: {
  time: number;
  about?: boolean;
  /** The tick, or an icon. */
  mark: ReactNode;
  children: ReactNode;
  testId: string;
  now?: boolean;
}) {
  return (
    <li
      data-testid={testId}
      data-now={now || undefined}
      className={cn(
        "grid grid-cols-[4.75rem_minmax(0,1fr)_44px] gap-x-2.5 border-b border-border py-2.5",
        now &&
          "-mx-2 rounded-md border-transparent bg-accent px-2 text-accent-foreground [&_.text-muted-foreground]:text-accent-foreground",
      )}
    >
      <p className="flex flex-col font-mono tabular-nums">
        {(now || about) && (
          <span
            className={cn(
              "text-xs leading-4",
              now ? "font-semibold" : "text-muted-foreground",
            )}
          >
            {now ? "start now" : "about"}
          </span>
        )}
        <span className="text-[0.9375rem] leading-6 font-semibold whitespace-nowrap">
          {timeOf(time)}
        </span>
      </p>
      <div className="flex min-w-0 flex-col gap-1.5">{children}</div>
      <div className="flex justify-end">{mark}</div>
    </li>
  );
}

interface Actions {
  /** Started: these steps, the first of them now. */
  start: (block: ClockBlock) => void;
  /** The timer of one part was started: its step began that much before. */
  timer: (dish: MealDish, step: ClockStep, part: ClockPart) => void;
  undo: (keys: readonly string[]) => void;
}

function useActions(clock: DinnerClock): Actions {
  const { plan, set, timed } = clock;
  const write = (add: NonNullable<DinnerPlan["started"]>) => {
    if (plan) set({ ...plan, started: { ...timed?.started, ...add } });
  };
  return {
    start: ({ steps, start }) => {
      const at = Date.now();
      write(
        Object.fromEntries(
          steps.map((one) => [
            one.key,
            { at: at + one.start - start, due: one.start },
          ]),
        ),
      );
    },
    timer: ({ key }, step, part) => {
      const at = Date.now();
      const id = stepKey(key, step.step);
      const placed = timed?.placed.find((one) => one.key === id);
      let before = step.guess?.before ?? 0;
      for (const each of step.parts) {
        if (each === part) break;
        before += each.max ?? each.min;
      }
      write({
        [id]: {
          at: at - before * MINUTE,
          due: placed?.start ?? timed?.started[id]?.due ?? at,
        },
      });
    },
    undo: (keys) => {
      if (!plan) return;
      set({
        ...plan,
        started: Object.fromEntries(
          Object.entries(plan.started ?? {}).filter(
            ([key]) => !keys.includes(key),
          ),
        ),
      });
    },
  };
}

/** Each dish's timers are its recipe's, the same ones its cook view shows. */
function DishTimers({
  dish,
  children,
}: {
  dish: MealDish;
  children: ReactNode;
}) {
  return (
    <TimersProvider
      page={`/recipe/${dish.row.recipe!.slug}`}
      recipe={dish.dish.name}
    >
      {children}
    </TimersProvider>
  );
}

function ClockList({ clock }: { clock: DinnerClock }) {
  const actions = useActions(clock);
  const { meal, timed, now } = clock;
  if (!timed) return null;
  const { eat, placed, dials, started, dishes } = timed;
  const byKey = new Map(meal.dishes.map((each) => [each.key, each]));
  const blocks = clockBlocks(placed);

  const begun = dishes.flatMap((dish) =>
    splitAhead(dish).steps.flatMap((step) => {
      const key = stepKey(dish.key, step.step);
      const at = started[key]?.at;
      return at === undefined
        ? []
        : [
            {
              key,
              dish: byKey.get(dish.key)!,
              step,
              at,
              end: at + stepMinutes(step) * MINUTE,
            },
          ];
    }),
  );
  const going = begun
    .filter(({ end }) => end > now)
    .sort((a, b) => a.end - b.end);
  const done = begun
    .filter(({ end }) => end <= now)
    .sort((a, b) => a.at - b.at);

  type Line =
    | { at: number; block: ClockBlock }
    | { at: number; dial: (typeof dials)[number] }
    | { at: number; eat: true };
  const lines: Line[] = [
    /* First where the times are the same: the oven is on before the food. */
    ...dials.map((dial) => ({
      at: shownStart({ start: dial.start, about: true }),
      dial,
    })),
    ...blocks.map((block) => ({ at: shownStart(block), block })),
  ].sort((a, b) => a.at - b.at);
  const after = lines.findIndex(({ at }) => at >= eat);
  lines.splice(after < 0 ? lines.length : after, 0, { at: eat, eat: true });

  const today = dayOf(now);
  const days: Array<{ day: string; lines: Line[] }> = [];
  for (const line of lines) {
    const day = dayOf(line.at);
    const last = days.at(-1);
    if (last?.day === day) last.lines.push(line);
    else days.push({ day, lines: [line] });
  }
  const showDays = days.some(({ day }) => day !== today);

  return (
    <div className="flex flex-col gap-4">
      {going.length > 0 && (
        <section aria-label="On the go" className="flex flex-col">
          <h3 className={cn(smallHeading, "pb-1")}>On the go</h3>
          <ul>
            {going.map(({ key, dish, step, end }) => (
              <li
                key={key}
                data-testid="dinner-going"
                className="grid grid-cols-[minmax(0,1fr)_44px] gap-x-2.5 border-b border-border py-2.5"
              >
                <div className="flex min-w-0 flex-col gap-1.5">
                  <DishTimers dish={dish}>
                    <DishLine
                      dish={dish}
                      steps={[step]}
                      aside={
                        <span className="text-sm">
                          until about {timeOf(end)}
                        </span>
                      }
                    />
                    <StepLines
                      steps={[{ step }]}
                      onTimer={(each, part) => actions.timer(dish, each, part)}
                    />
                  </DishTimers>
                </div>
                <Tick
                  done
                  name={dish.dish.name}
                  unmark={`Not started after all: ${dish.dish.name}, step ${step.step}`}
                  onToggle={() => actions.undo([key])}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-label="What to start, and when" className="flex flex-col">
        <h3 className={cn(smallHeading, "pb-1")}>
          {going.length > 0 || done.length > 0
            ? "Next"
            : "What to start, and when"}
        </h3>
        {days.map(({ day, lines: own }) => (
          <div key={day}>
            {showDays && (
              <h4 className="pt-2 pb-1 text-sm font-semibold">
                {dayWords(day)}
                {day === today && (
                  <span className="font-normal text-primary"> · today</span>
                )}
              </h4>
            )}
            <ol data-testid="dinner-list">
              {own.map((line) => {
                if ("eat" in line) {
                  return (
                    <RowFrame
                      key="eat"
                      testId="dinner-eat"
                      time={line.at}
                      mark={null}
                    >
                      <p className="font-display text-lg leading-6 font-semibold tracking-[-0.02em]">
                        Eat
                      </p>
                    </RowFrame>
                  );
                }
                if ("dial" in line) {
                  const { heat, dish, change, key } = line.dial;
                  return (
                    <RowFrame
                      key={`dial ${key}`}
                      testId="dinner-dial"
                      time={line.at}
                      about
                      now={line.at <= now}
                      mark={
                        <Flame
                          aria-hidden
                          className="m-3 size-5 text-muted-foreground"
                        />
                      }
                    >
                      <p className="text-sm leading-6">
                        {change ? "Change the oven to" : "Turn the oven on to"}{" "}
                        <b className="font-semibold">{heatWords(heat)}</b> for{" "}
                        {dish.name}
                      </p>
                    </RowFrame>
                  );
                }
                const { block } = line;
                const dish = byKey.get(block.dish.key)!;
                const steps = block.steps.map(({ step }) => step);
                return (
                  <RowFrame
                    key={block.key}
                    testId="dinner-row"
                    time={line.at}
                    about={block.about}
                    now={line.at <= now}
                    mark={
                      <Tick
                        done={false}
                        name={dish.dish.name}
                        mark={`Started: ${dish.dish.name}, ${stepsWords(steps)}`}
                        onToggle={() => actions.start(block)}
                      />
                    }
                  >
                    <DishTimers dish={dish}>
                      <DishLine dish={dish} steps={steps} />
                      <StepLines
                        steps={block.steps}
                        onTimer={(step, part) =>
                          actions.timer(dish, step, part)
                        }
                      />
                    </DishTimers>
                  </RowFrame>
                );
              })}
            </ol>
          </div>
        ))}
      </section>
      {done.length > 0 && (
        <details className="group/done">
          <summary
            className={cn(
              "min-h-11 cursor-pointer content-center text-sm font-medium",
              FOCUS,
            )}
          >
            {done.length} {done.length === 1 ? "step" : "steps"} done
          </summary>
          <ul>
            {done.map(({ key, dish, step }) => (
              <li
                key={key}
                className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-1 border-b border-border"
              >
                <Tick
                  done
                  name={dish.dish.name}
                  unmark={`Not started after all: ${dish.dish.name}, step ${step.step}`}
                  onToggle={() => actions.undo([key])}
                />
                <p className="truncate text-sm text-muted-foreground">
                  {dish.dish.name}: {step.text}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// --- the dishes ---------------------------------------------------------------------

const SHIFTS = [-60, -45, -30, -15, 0, 15, 30, 45, 60, 90, 120];

function shiftWords(minutes: number): string {
  if (minutes === 0) return "With the meal";
  const size = formatMinutes(Math.abs(minutes));
  return minutes < 0 ? `${size} before` : `${size} after`;
}

/** When each dish is eaten, or that it isn't on the list. */
function Dishes({ clock }: { clock: DinnerClock }) {
  const { meal, plan, set } = clock;
  if (!plan) return null;
  const choose = (key: string, value: string) => {
    const { [key]: _old, ...rest } = plan.shifts ?? {};
    void _old;
    const shift = value === "out" ? ("out" as const) : Number(value);
    set({ ...plan, shifts: shift === 0 ? rest : { ...rest, [key]: shift } });
  };
  return (
    <details>
      <summary
        className={cn(
          "min-h-11 cursor-pointer content-center text-sm font-medium",
          FOCUS,
        )}
      >
        Dishes
      </summary>
      <ul className="flex flex-col gap-2 pb-2">
        {meal.dishes.map(({ key, dish }) => {
          const shift = plan.shifts?.[key] ?? 0;
          const options =
            typeof shift === "number" && !SHIFTS.includes(shift)
              ? [...SHIFTS, shift].sort((a, b) => a - b)
              : SHIFTS;
          return (
            <li key={key}>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0">{dish.name}</span>
                <select
                  value={String(shift)}
                  onChange={(event) => choose(key, event.target.value)}
                  className={cn(
                    "h-11 w-40 shrink-0 rounded-md border border-input bg-background px-2 text-base md:text-sm",
                    FOCUS,
                  )}
                >
                  {options.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {shiftWords(minutes)}
                    </option>
                  ))}
                  <option value="out">Leave it out</option>
                </select>
              </label>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** What the list leaves out or can't know, each said once. */
function Notes({ clock }: { clock: DinnerClock }) {
  const { meal, plan, set, timed } = clock;
  if (!plan || !timed) return null;
  const on = timed.dishes.flatMap((dish) => {
    const own = meal.dishes.find(({ key }) => key === dish.key)!;
    return [{ dish, own, ahead: splitAhead(dish) }];
  });
  const again = meal.dishes.filter(({ key }) => plan.today?.includes(key));
  const batches = on.filter(
    ({ own }) => own.row.recipe?.times.bake?.value.perBatch,
  );
  const noTimes = on.some(({ own }) => own.recipe.guess === "none");
  const toggle = (key: string) =>
    set({
      ...plan,
      today: plan.today?.includes(key)
        ? plan.today.filter((each) => each !== key)
        : [...(plan.today ?? []), key],
    });
  return (
    <ul
      data-testid="dinner-notes"
      className="flex flex-col gap-2 text-sm leading-6 text-muted-foreground"
    >
      {on.map(({ dish, ahead }) =>
        ahead.ahead.length === 0 ? null : (
          <li key={`ahead ${dish.key}`} data-testid="dinner-ahead">
            <b className="font-semibold text-foreground">{dish.name}:</b>{" "}
            {stepsWords(ahead.ahead)} {ahead.ahead.length === 1 ? "is" : "are"}{" "}
            done before the day:{" "}
            {ahead.waits.map((wait) => lower(prepWords(wait))).join(", ")}.{" "}
            {ahead.easy && (
              <button
                type="button"
                className={LINK}
                onClick={() => toggle(dish.key)}
              >
                Put {ahead.ahead.length === 1 ? "it" : "them"} on today&rsquo;s
                list
              </button>
            )}
          </li>
        ),
      )}
      {again.map(({ key, dish }) => (
        <li key={`today ${key}`}>
          <b className="font-semibold text-foreground">{dish.name}:</b> the
          make-ahead steps are on today&rsquo;s list.{" "}
          <button type="button" className={LINK} onClick={() => toggle(key)}>
            They&rsquo;re done already
          </button>
        </li>
      ))}
      {meal.untimed.map(({ row, why, step }, index) => (
        <li key={`untimed ${index}`} data-testid="dinner-untimed">
          <b className="font-semibold text-foreground">
            {row.recipe?.name ?? row.group?.name}
          </b>{" "}
          {why === "plan" ? (
            <>
              is a plan of its own.{" "}
              <Link
                href={`/group/${row.group!.slug}?mode=cook`}
                className={LINK}
              >
                Open it
              </Link>
            </>
          ) : why === "steps" ? (
            "isn’t on the list: its recipe has no steps."
          ) : why === "weight" ? (
            `isn’t on the list: step ${step} cooks by the pound, and the recipe gives no cook time. Work it out from the weight.`
          ) : (
            `isn’t on the list: step ${step} says when it is done, not how long it takes, and the recipe gives no cook time.`
          )}
        </li>
      ))}
      {on.map(({ dish, own }) =>
        own.recipe.says ? (
          <li key={`says ${dish.key}`}>
            <b className="font-semibold text-foreground">{dish.name}:</b> its
            recipe says {formatMinutes(own.recipe.says)} in all, more than its
            steps add up to. Look for a wait they don&rsquo;t time.
          </li>
        ) : null,
      )}
      {batches.length > 0 && (
        <li>
          {batches.map(({ dish }) => dish.name).join(" and ")}: the oven time is
          for one batch. Start earlier for more.
        </li>
      )}
      <li>
        &ldquo;About&rdquo; is a time the recipe doesn&rsquo;t give exactly.
        {noTimes &&
          ` A step with no time at all is counted as ${NO_TIME_MINUTES} minutes.`}{" "}
        One person cooks, so hands-on steps never overlap.
      </li>
    </ul>
  );
}

// --- the two places it shows -------------------------------------------------------

/** The first thing to do, the oven's dial included. */
function firstStart({ timed }: DinnerClock) {
  const first = timed?.placed[0];
  if (!timed || !first) return undefined;
  const at = shownStart(first);
  const dial = timed.dials[0];
  const heat = dial && shownStart({ start: dial.start, about: true });
  return heat !== undefined && heat < at
    ? { at: heat, about: true }
    : { at, about: first.about };
}

function startWords(clock: DinnerClock): string | undefined {
  const first = firstStart(clock);
  if (!first) return undefined;
  const day = dayOf(first.at);
  return `${aboutTime(first.at, first.about)}${day === dayOf(clock.now) ? "" : `, ${dayWords(day)}`}`;
}

const dishCount = (meal: Meal) =>
  `${meal.dishes.length} ${meal.dishes.length === 1 ? "dish" : "dishes"}`;

/** Cook mode's: the time, and the whole list under it. */
export function DinnerClockList({ clock }: { clock: DinnerClock }) {
  const { timed, meal, now } = clock;
  const first = firstStart(clock);
  return (
    <section
      aria-label="Eat at"
      data-testid="dinner-clock"
      className="flex flex-col gap-4 rounded-xl border border-border bg-card p-3.5 text-card-foreground"
    >
      <EatAt clock={clock} />
      {!timed ? (
        <p className="text-sm text-muted-foreground">
          Set a time for one list of{" "}
          {meal.dishes.length === 1 ? "its" : `all ${dishCount(meal)}’`} steps,
          with when to start each.
        </p>
      ) : (
        <>
          <p className="text-sm" data-testid="dinner-first">
            {first ? (
              <>
                {Object.keys(timed.started).length > 0 ? "Next" : "Start"} at{" "}
                <b className="font-semibold">{startWords(clock)}</b>
                {first.at > now && `, ${untilWords(first.at - now)}`}. Tick a
                step when you start it.
              </>
            ) : timed.dishes.length === 0 ? (
              "Every dish is left out."
            ) : (
              "Everything is started."
            )}
          </p>
          <LateAlert clock={clock} />
          <OvenAlerts clock={clock} />
          <ClockList clock={clock} />
          <Dishes clock={clock} />
          <Notes clock={clock} />
        </>
      )}
    </section>
  );
}

/** Plan's rail: the time, when that means starting, and the way to the list. */
export function DinnerClockPanel({
  clock,
  onOpen,
  className,
}: {
  clock: DinnerClock;
  onOpen: () => void;
  className?: string;
}) {
  const { timed, meal } = clock;
  return (
    <section
      aria-label="Eat at"
      data-testid="dinner-clock"
      className={className}
    >
      <EatAt clock={clock} />
      {!timed ? (
        <p className="text-sm text-muted-foreground">
          Set a time to see when to start {dishCount(meal)}.
        </p>
      ) : (
        <>
          <p className="text-sm" data-testid="dinner-first">
            {timed.late.minutes > 0 ? (
              <>
                The earliest is now about{" "}
                <b className="font-semibold">{timeOf(timed.late.eat)}</b>.
              </>
            ) : timed.placed.length > 0 ? (
              <>
                Start at <b className="font-semibold">{startWords(clock)}</b>.
              </>
            ) : (
              "Everything is started."
            )}
            {timed.clashes.length > 0 &&
              " Two dishes need the oven in different ways."}
          </p>
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={onOpen}
          >
            See the list
          </Button>
        </>
      )}
    </section>
  );
}
