"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { AlarmClock, Check, Flame } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import { readyBy } from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import {
  MINUTE,
  heatWords,
  readClock,
  shownStart,
  writeClock,
  type ClockBlock,
  type PlacedPart,
} from "../../../util/dinnerClock";
import {
  NO_TIME_MINUTES,
  type ClockPart,
  type ClockStep,
} from "../../../util/dinnerSteps";
import {
  addDays,
  dayKey,
  daysBetween,
  formatDayShort,
  localDay,
  parseDayKey,
} from "../../../util/holidays";
import { prepNote, prepWords } from "../../../util/planCalendar";
import { formatMinutes, formatSpan } from "../../../util/planTimes";
import {
  addedTo,
  nextAt,
  onDay,
  readyBlocks,
  readyKey,
  readyList,
  readyPath,
  type Longer,
  type ReadyList,
  type ReadyPlan,
  type ReadyRecipe,
  type ReadyRecipes,
} from "../../../util/readyBy";
import { useChoices } from "../Choices";
import { stepId } from "../Instructions/stepId";
import { cookAbout } from "../Ticks/cookProgress";
import { useNow } from "./useNow";

/*
 * "Ready by" on a recipe's page: pick when it should be done, and every step
 * has a time to start, overnight waits and all, counted back from there
 * (`readyBy.ts`). A step is ticked when it is started, as on a plan's "Eat at".
 *
 * A wait is never shortened. One is lengthened only when the reader takes the
 * offer, and only as far as the recipe says it can be.
 */

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const LINK = cn(
  "inline-flex min-h-6 items-center underline underline-offset-4 hover:text-foreground",
  FOCUS,
);
const alertClass =
  "flex flex-col gap-2.5 rounded-xl border border-warning/60 bg-warning/10 p-3.5 text-sm";
const FIELD =
  "h-11 rounded-md border border-input bg-background px-3 text-base";

/** How many days ahead it can be wanted for. */
const DAYS_AHEAD = 14;
/** After this it is another time's. */
const OVER = 18 * 60 * MINUTE;

const timeOf = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayOf = (ms: number) => dayKey(localDay(new Date(ms)));

/** "Today", "Tomorrow", "Sun 27 Dec". */
function dayWords(key: string, now: number): string {
  const day = parseDayKey(key);
  const ahead = daysBetween(localDay(new Date(now)), day);
  return ahead === 0 ? "Today" : ahead === 1 ? "Tomorrow" : formatDayShort(day);
}

/** "9:00 AM", "9:00 AM tomorrow", "9:00 AM on Sun 27 Dec". */
function whenWords(ms: number, now: number): string {
  const day = dayWords(dayOf(ms), now);
  return `${timeOf(ms)}${day === "Today" ? "" : day === "Tomorrow" ? " tomorrow" : ` on ${day}`}`;
}

/** "about 5:20 AM tomorrow". */
const aboutWhen = (ms: number, now: number) =>
  `about ${whenWords(shownStart({ start: ms, about: true }), now)}`;

/** "step 3", "steps 3–5", "steps 3, 5". */
function stepsWords(steps: readonly number[]): string {
  if (steps.length === 1) return `step ${steps[0]}`;
  const run = steps.at(-1)! - steps[0] === steps.length - 1;
  return run
    ? `steps ${steps[0]}–${steps.at(-1)}`
    : `steps ${steps.join(", ")}`;
}

interface Ready {
  recipe: ReadyRecipe;
  now: number;
  plan: ReadyPlan;
  list: ReadyList;
}

interface Part {
  ready: Ready;
  set: (plan: ReadyPlan) => void;
}

// --- what is wrong with the time ----------------------------------------------------

/** "Step 2 allows it: let it rest 1 h, or overnight." */
function allowance(recipe: ReadyRecipe, longer: Longer) {
  return recipe.steps.flatMap((step) =>
    step.parts.flatMap((part, index) => {
      const more = addedTo(longer, step.step, index);
      return more && part.prep
        ? [{ step: step.step, prep: part.prep, minutes: part.min + more }]
        : [];
    }),
  );
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function LateAlert({ ready, set }: Part) {
  const { plan, list, now } = ready;
  const { late, placed } = list;
  if (late.minutes === 0) return null;
  const begun = Object.keys(list.started).length > 0;
  /* A step ticked well after it was due may only have been ticked late. */
  const slow = Object.entries(plan.started ?? {})
    .filter(([, { at, due }]) => at - due > 5 * MINUTE)
    .sort(([, a], [, b]) => b.at - a.at)[0];
  return (
    <div role="status" data-testid="ready-late" className={alertClass}>
      <p>
        <b className="font-semibold">
          {begun
            ? `Running about ${formatMinutes(late.minutes)} late.`
            : plan.ready <= now
              ? "That time has gone."
              : `There isn’t time by ${whenWords(plan.ready, now)}.`}
        </b>{" "}
        The earliest is {aboutWhen(late.eat, now)}, with every wait kept whole.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className="h-auto min-h-11 whitespace-normal"
          onClick={() => set({ ...plan, ready: late.eat })}
        >
          Ready {whenWords(late.eat, now)} instead
        </Button>
        {slow && placed.length > 0 && (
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

/** Up at 3 AM, and what the recipe itself allows instead. */
function NightAlert({ ready, set }: Part) {
  const { recipe, plan, list, now } = ready;
  const { night, offer, later, late } = list;
  if (!night || late.minutes > 0) return null;
  const longer = offer ? allowance(recipe, offer.longer) : [];
  return (
    <div role="status" data-testid="ready-night" className={alertClass}>
      <p>
        <b className="font-semibold">
          That means being up at {aboutWhen(night.at, now)}
        </b>{" "}
        for step {night.step}.
      </p>
      {offer ? (
        <>
          {longer.map(({ step, prep, minutes }) => (
            <p key={step}>
              Step {step} can wait longer: {lower(prepWords(prep))}. With about{" "}
              {formatMinutes(minutes)} there, you start at{" "}
              {aboutWhen(offer.start, now)}
              {offer.night
                ? `, and are still up at ${aboutWhen(offer.night.at, now)}.`
                : " and nobody is up at night."}
            </p>
          ))}
          <Button
            type="button"
            className="h-auto min-h-11 self-start whitespace-normal"
            onClick={() => set({ ...plan, longer: true })}
          >
            Use the longer wait
          </Button>
        </>
      ) : (
        !plan.longer && <p>Its steps don’t say that a wait can be longer.</p>
      )}
      {later !== undefined && (
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 self-start text-left whitespace-normal"
          onClick={() => set({ ...plan, ready: later })}
        >
          Ready {whenWords(later, now)} instead, with no step at night
        </Button>
      )}
    </div>
  );
}

// --- the list -------------------------------------------------------------------------

function partWords(part: ClockPart): string {
  if (part.kind === "oven") {
    return part.heat === "broil"
      ? "Under the broiler"
      : part.heat
        ? `Oven ${heatWords(part.heat)}`
        : "Oven";
  }
  if (part.prep) return prepWords(part.prep);
  return part.kind === "wait" ? "Wait" : "";
}

/** Work this short has no end worth a clock time. */
const SHORT = 20;

/** "Oven 375°F, 25 min, until 8:50 AM". */
function PartLine({
  part,
  more,
  cold,
  step,
  placed,
  about,
}: {
  part: ClockPart;
  /** Minutes added to it. */
  more: number;
  cold: boolean;
  step: number;
  placed?: PlacedPart;
  about: boolean;
}) {
  const { prep, fromRecipe, max, min } = part;
  const span = fromRecipe ? formatMinutes(max ?? min) : formatSpan(part);
  const words = [
    partWords(part),
    ...(prep ? [] : [`${part.about ? "about " : ""}${span}`]),
    ...(more
      ? [
          `about ${formatMinutes(min + more)} here, ${cold ? "in the fridge " : ""}as step ${step} says`,
        ]
      : []),
    ...(fromRecipe ? ["from the recipe’s cook time"] : []),
    ...(placed && (max ?? min) >= SHORT
      ? [`until ${about || part.about ? "about " : ""}${timeOf(placed.end)}`]
      : []),
  ].filter(Boolean);
  return (
    <li className="text-sm text-muted-foreground tabular-nums">
      {words.join(", ")}
    </li>
  );
}

function StepLine({
  step,
  href,
  parts,
  about,
  recipe,
  longer,
}: {
  step: ClockStep;
  href: string;
  parts?: readonly PlacedPart[];
  about: boolean;
  recipe: ReadyRecipe;
  longer: Longer;
}) {
  return (
    <li className="flex flex-col gap-0.5">
      <p className="line-clamp-3 text-sm leading-5">
        <a href={href} className={cn(LINK, "font-mono text-xs")}>
          Step {step.step}
        </a>{" "}
        {step.text}
      </p>
      {step.parts.length > 0 && (
        <ul>
          {step.parts.map((part, index) => (
            <PartLine
              key={index}
              part={part}
              more={addedTo(longer, step.step, index)}
              cold={recipe.cold?.includes(step.step) ?? false}
              step={step.step}
              placed={parts?.[index]}
              about={about}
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
  );
}

function Row({
  time,
  about,
  now,
  done,
  mark,
  children,
}: {
  time: number;
  about?: boolean;
  /** It is time to start it. */
  now?: boolean;
  done?: boolean;
  mark?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li
      data-testid="ready-row"
      data-now={now || undefined}
      className={cn(
        "grid grid-cols-[4.75rem_minmax(0,1fr)_44px] gap-x-2.5 border-b border-border py-2.5",
        now &&
          "-mx-2 rounded-md border-transparent bg-accent px-2 text-accent-foreground [&_.text-muted-foreground]:text-accent-foreground",
      )}
    >
      <p className="flex flex-col font-mono tabular-nums">
        {(now || about || done) && (
          <span
            className={cn(
              "text-xs leading-4",
              now ? "font-semibold" : "text-muted-foreground",
            )}
          >
            {done ? "started" : now ? "start now" : "about"}
          </span>
        )}
        <span className="text-[0.9375rem] leading-6 font-semibold whitespace-nowrap">
          {timeOf(time)}
        </span>
      </p>
      <div className="min-w-0">{children}</div>
      <div className="flex justify-end">{mark}</div>
    </li>
  );
}

function StartedTick({
  done,
  label,
  onToggle,
}: {
  done: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={done}
      aria-label={label}
      onClick={onToggle}
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-md",
        FOCUS,
      )}
    >
      <span
        className={cn(
          "inline-flex size-[22px] items-center justify-center rounded-sm border-[1.5px]",
          done
            ? "border-primary bg-primary text-primary-foreground"
            : "border-input bg-background",
        )}
      >
        {done && <Check aria-hidden className="size-3.5" />}
      </span>
    </button>
  );
}

function Steps({
  ready,
  set,
  hrefOf,
}: Part & { hrefOf: (step: number) => string }) {
  const { recipe, plan, list, now } = ready;
  const { longer, started } = list;
  const start = ({ steps, start: first }: ClockBlock) => {
    const at = Date.now();
    set({
      ...plan,
      started: {
        ...plan.started,
        ...Object.fromEntries(
          steps.map((one) => [
            one.key,
            { at: at + one.start - first, due: one.start },
          ]),
        ),
      },
    });
  };
  const undo = (key: string) => {
    const { [key]: _gone, ...rest } = plan.started ?? {};
    void _gone;
    set({ ...plan, started: rest });
  };
  const byNumber = new Map(recipe.steps.map((step) => [step.step, step]));
  const line = (
    step: ClockStep,
    about: boolean,
    parts?: readonly PlacedPart[],
  ) => (
    <StepLine
      key={step.step}
      step={byNumber.get(step.step)!}
      href={hrefOf(step.step)}
      about={about}
      parts={parts}
      recipe={recipe}
      longer={longer}
    />
  );

  const rows: Array<{ at: number; row: ReactNode }> = [
    ...recipe.steps.flatMap((step) => {
      const key = readyKey(step.step);
      const at = started[key];
      return at === undefined
        ? []
        : [
            {
              at,
              row: (
                <Row
                  key={key}
                  time={at}
                  done
                  mark={
                    <StartedTick
                      done
                      label={`Not started after all: step ${step.step}`}
                      onToggle={() => undo(key)}
                    />
                  }
                >
                  <ol>{line(step, true)}</ol>
                </Row>
              ),
            },
          ];
    }),
    ...list.dials.map(({ key, start: from, heat, change }) => {
      const at = shownStart({ start: from, about: true });
      return {
        at,
        row: (
          <Row
            key={`dial ${key}`}
            time={at}
            about
            now={at <= now}
            mark={
              <Flame aria-hidden className="m-3 size-5 text-muted-foreground" />
            }
          >
            <p className="text-sm leading-6">
              {change ? "Change the oven to" : "Turn the oven on to"}{" "}
              <b className="font-semibold">{heatWords(heat)}</b>
            </p>
          </Row>
        ),
      };
    }),
    ...readyBlocks(list.placed).map((block) => {
      const at = shownStart(block);
      return {
        at,
        row: (
          <Row
            key={block.key}
            time={at}
            about={block.about}
            now={at <= now}
            mark={
              <StartedTick
                done={false}
                label={`Started: ${stepsWords(block.steps.map(({ step }) => step.step))}`}
                onToggle={() => start(block)}
              />
            }
          >
            <ol className="flex flex-col gap-1.5">
              {block.steps.map((one) => line(one.step, one.about, one.parts))}
            </ol>
          </Row>
        ),
      };
    }),
  ].sort((a, b) => a.at - b.at);
  rows.push({
    at: plan.ready,
    row: (
      <Row key="ready" time={plan.ready}>
        <p className="font-display text-lg leading-6 font-semibold tracking-[-0.02em]">
          Ready
        </p>
      </Row>
    ),
  });

  const days: Array<{ day: string; rows: ReactNode[] }> = [];
  for (const { at, row } of rows) {
    const day = dayOf(at);
    if (days.at(-1)?.day === day) days.at(-1)!.rows.push(row);
    else days.push({ day, rows: [row] });
  }
  return (
    <div data-testid="ready-list">
      {days.map(({ day, rows: own }) => (
        <div key={day}>
          <h3 className="pt-2 text-sm font-semibold">{dayWords(day, now)}</h3>
          <ol aria-label={dayWords(day, now)}>{own}</ol>
        </div>
      ))}
    </div>
  );
}

// --- what goes with it --------------------------------------------------------------------

function Notes({ ready, set }: Part) {
  const { recipe, plan, list, now } = ready;
  const first = list.placed[0];
  const longer = allowance(recipe, list.longer);
  return (
    <ul
      data-testid="ready-notes"
      className="flex flex-col gap-2 text-sm leading-6 text-muted-foreground"
    >
      {longer.length > 0 && (
        <li>
          {longer
            .map(
              ({ step, minutes }) =>
                `Step ${step} waits about ${formatMinutes(minutes)}, which it allows, so nobody is up at night.`,
            )
            .join(" ")}{" "}
          <button
            type="button"
            className={LINK}
            onClick={() => {
              const { longer: _longer, ...rest } = plan;
              void _longer;
              set(rest);
            }}
          >
            Use the shorter wait
          </button>
        </li>
      )}
      {first &&
        Object.keys(list.started).length === 0 &&
        recipe.thaw?.map((step, index) => {
          const by = dayKey(
            addDays(localDay(new Date(first.start)), -(step.days ?? 1)),
          );
          const gone =
            daysBetween(localDay(new Date(now)), parseDayKey(by)) < 0;
          return (
            <li key={index} data-testid="ready-thaw">
              {prepWords(step)} {gone ? "" : `${lower(dayWords(by, now))}, `}
              {prepNote(step)} before you start.
            </li>
          );
        })}
      {recipe.usda && first && Object.keys(list.started).length === 0 && (
        <li>
          Thawing days are the{" "}
          <a href={recipe.usda.href} className={LINK}>
            {recipe.usda.name}
          </a>
          ’s.
        </li>
      )}
      {recipe.also?.map(({ text, step }) => (
        <li key={text} data-testid="ready-also">
          Also in the {step ? `recipe, step ${step}` : "recipe’s notes"}, and
          not counted here: “{text}”
        </li>
      ))}
      {recipe.says && (
        <li>
          The recipe says {formatMinutes(recipe.says)} in all, more than its
          steps add up to. Look for a wait they don’t time.
        </li>
      )}
      {recipe.perBatch && (
        <li>The oven time is for one batch. Start earlier for more.</li>
      )}
      <li>
        “About” is a time the recipe doesn’t give exactly.
        {recipe.noTimes &&
          ` A step with no time at all is counted as ${NO_TIME_MINUTES} minutes.`}
      </li>
    </ul>
  );
}

// --- the panel -------------------------------------------------------------------------------

export function ReadyBy({
  slug,
  recipes,
}: {
  slug: string;
  /** By path (`readyPath`); nothing to offer without them. */
  recipes?: ReadyRecipes;
}) {
  const id = useId();
  const context = useChoices();
  const choices = context?.choices;
  const recipe = recipes?.[choices ? readyPath(choices, context.picks) : ""];
  const [kept, set] = useAppState(
    readyBy,
    cookAbout(slug, choices, context?.picks),
  );
  const now = useNow();
  const [open, setOpen] = useState(false);
  /* A day somebody picked, or one kept from before, stays; the one worked out
   * from the time follows it, while it is still being typed. */
  const [picked, setPicked] = useState<string>();
  const [guessed, setGuessed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  if (!recipe) return null;

  const plan =
    kept && now !== undefined && now - kept.ready < OVER ? kept : undefined;
  const list =
    plan && now !== undefined ? readyList(recipe, plan, now) : undefined;
  const ready: Ready | undefined =
    plan && list && now !== undefined ? { recipe, now, plan, list } : undefined;
  /* The button that was pressed may be gone with what it answered. */
  const answer = (next: ReadyPlan | undefined) => {
    setGuessed(false);
    set(next);
    panel.current?.focus({ preventScroll: true });
  };

  const today = now === undefined ? undefined : dayOf(now);
  const day = plan ? dayOf(plan.ready) : (picked ?? today);
  const days = today
    ? Array.from({ length: DAYS_AHEAD }, (_, n) =>
        dayKey(addDays(parseDayKey(today), n)),
      )
    : [];
  if (day && !days.includes(day)) days.push(day);
  const minutes = plan
    ? new Date(plan.ready).getHours() * 60 + new Date(plan.ready).getMinutes()
    : undefined;
  const change = (next: number) => {
    const { started, ...rest } = plan ?? {};
    /* Done, and its time gone: the next one starts with nothing ticked. */
    const over = plan && list?.placed.length === 0 && plan.ready <= now!;
    set({ ...rest, ...(started && !over ? { started } : {}), ready: next });
  };
  const first = list?.placed[0];
  const dial = list?.dials[0];
  const heat = dial && shownStart({ start: dial.start, about: true });
  /* The oven may have to be on before anything is made. */
  const next =
    first && heat !== undefined && heat < shownStart(first)
      ? { at: heat, about: true }
      : first && { at: shownStart(first), about: first.about };

  return (
    <section
      aria-label="Ready by"
      data-testid="ready-by"
      className="my-4 flex flex-col gap-3 print:hidden"
    >
      <div className="flex flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={() => setOpen((was) => !was)}
        >
          <AlarmClock aria-hidden />
          {plan && now !== undefined
            ? `Ready by ${whenWords(plan.ready, now)}`
            : "Ready by…"}
        </Button>
        {list && now !== undefined && (
          <p data-testid="ready-first" className="text-sm">
            {list.late.minutes > 0 ? (
              `Not in time: ${aboutWhen(list.late.eat, now)} is the earliest`
            ) : next ? (
              <>
                {Object.keys(list.started).length > 0 ? "Next" : "Start"}{" "}
                <b className="font-semibold">
                  {next.at <= now
                    ? "now"
                    : `${next.about ? "about " : ""}${whenWords(next.at, now)}`}
                </b>
              </>
            ) : (
              "Everything is started"
            )}
          </p>
        )}
      </div>
      <div
        ref={panel}
        id={`${id}-panel`}
        tabIndex={-1}
        hidden={!open}
        className={cn(
          "flex-col gap-4 rounded-xl border border-border bg-card p-3.5 text-card-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          open && "flex",
        )}
      >
        <div className="flex flex-wrap items-end gap-2.5">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">Ready at</span>
            <Input
              type="time"
              value={minutes === undefined ? "" : writeClock(minutes)}
              onChange={(event) => {
                const at = readClock(event.target.value);
                /* Half typed is no time: the last one stays. */
                if (at === undefined || now === undefined) return;
                if (day && (picked || (plan && !guessed))) {
                  change(onDay(day, at));
                } else {
                  setGuessed(true);
                  change(nextAt(at, now));
                }
              }}
              className="h-11 w-[9.5rem] bg-background font-mono text-lg md:text-lg"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">Day</span>
            <select
              value={day ?? ""}
              onChange={(event) => {
                setPicked(event.target.value);
                if (minutes !== undefined) {
                  change(onDay(event.target.value, minutes));
                }
              }}
              className={cn(FIELD, FOCUS)}
            >
              {now !== undefined &&
                days.map((key) => (
                  <option key={key} value={key}>
                    {dayWords(key, now)}
                  </option>
                ))}
            </select>
          </label>
          {plan && (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 px-2.5"
              onClick={() => {
                setPicked(undefined);
                answer(undefined);
              }}
            >
              Clear
            </Button>
          )}
        </div>
        {ready ? (
          <>
            <LateAlert ready={ready} set={answer} />
            <NightAlert ready={ready} set={answer} />
            <Steps
              ready={ready}
              set={set}
              hrefOf={(step) => {
                const own = context?.path.steps
                  .flat()
                  .find(({ shown, number }) => shown && number === step);
                return `#${own?.id ?? stepId(step)}`;
              }}
            />
            <Notes ready={ready} set={answer} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Pick when you want it done. You get a time to start each step,
            counted back from there, with every rise, chill and bake kept whole.
          </p>
        )}
      </div>
    </section>
  );
}
