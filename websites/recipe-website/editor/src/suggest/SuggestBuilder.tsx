"use client";

import Link from "next/link";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { BotIcon, MinusIcon, PlusIcon, XIcon } from "lucide-react";
import {
  Button,
  buttonVariants,
} from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { cn } from "@discontent/component-library/lib/utils";
import { curatorIntent } from "recipe-editor/controller/agent/handoff";
import { INTENT_LABELS } from "recipe-editor/controller/agent/intents/guess";
import {
  COUNT_BOUNDS,
  PEOPLE_BOUNDS,
  composeAsk,
  kindFits,
  startingSpec,
  suggestHref,
  wishReads,
  wishWords,
  type KindFit,
  type SuggestWhat,
  type SuggestWish,
} from "recipe-editor/controller/suggest/askComposer";

/** The four kinds of suggestion, each with what it reaches for. */
const WHATS: ReadonlyArray<{ value: SuggestWhat; name: string; note: string }> =
  [
    { value: "tonight", name: "Tonight", note: "one dinner" },
    { value: "dishes", name: "A few new dishes", note: "from the web" },
    { value: "week", name: "A week of dinners", note: "a plan" },
    { value: "days", name: "Whole days", note: "every meal" },
  ];

/** A wish list's cap: as many as the curator's chips take. */
const WISHES_MAX = 8;

const eyebrow =
  "font-mono text-xs leading-4 font-medium tracking-[0.08em] text-muted-foreground uppercase";

/** − n + : two 44 px buttons and the number between them. */
function Stepper({
  label,
  noun,
  value,
  min,
  max,
  onChange,
  testId,
}: {
  label: string;
  /** What it counts, for the buttons' names: "Fewer dinners", "More people". */
  noun: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  testId: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <span id={id} className="text-sm font-semibold">
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="flex items-center">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 rounded-r-none aria-disabled:opacity-50"
          /* aria-disabled, not disabled: at its bound the button keeps the
           * focus a keyboard put there (66b review). */
          aria-disabled={value <= min}
          onClick={() => {
            if (value > min) onChange(value - 1);
          }}
        >
          <MinusIcon aria-hidden />
          <span className="sr-only">Fewer {noun}</span>
        </Button>
        <output
          aria-live="polite"
          className="flex h-11 min-w-12 items-center justify-center border-y border-input px-2 font-mono text-base tabular-nums"
        >
          {value}
        </output>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 rounded-l-none aria-disabled:opacity-50"
          aria-disabled={value >= max}
          onClick={() => {
            if (value < max) onChange(value + 1);
          }}
        >
          <PlusIcon aria-hidden />
          <span className="sr-only">More {noun}</span>
        </Button>
      </div>
    </div>
  );
}

/** A labelled checkbox, the whole row the target. */
function Check({
  checked,
  onChange,
  children,
  note,
  testId,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  note?: string;
  testId: string;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        data-testid={testId}
        className="mt-0.5 size-5 shrink-0 accent-primary"
      />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold">{children}</span>
        {note && <span className="text-sm text-muted-foreground">{note}</span>}
      </span>
    </label>
  );
}

/** A choice that is on or off: a pill. */
function Pill({
  pressed,
  onClick,
  children,
  describedBy,
  off = false,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  describedBy?: string;
  /** It can't hold here: shown, said why, and left out of the ask. */
  off?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-describedby={describedBy}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        pressed && !off
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-background hover:bg-accent hover:text-accent-foreground",
        off && "border-dashed text-muted-foreground",
        pressed && off && "line-through",
      )}
    >
      {children}
    </button>
  );
}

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
        data-testid="suggest-kinds"
      >
        {fits.map((fit) => {
          const note = noteOf(fit);
          return (
            <span key={fit.kind} className="inline-flex flex-col gap-0.5">
              <Pill
                pressed={kinds.includes(fit.kind)}
                off={fit.over}
                onClick={() => onToggle(fit.kind)}
                {...(note ? { describedBy: `${id}-${fit.kind}` } : {})}
              >
                {fit.kind}
              </Pill>
              {note && (
                <span
                  id={`${id}-${fit.kind}`}
                  className="px-1 text-xs text-muted-foreground"
                  data-testid="suggest-kind-note"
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

function Wishes({
  wishes,
  held,
  onChange,
}: {
  wishes: readonly SuggestWish[];
  /** By wish text: whether the curator holds it as said (`wishReads`). */
  held: ReadonlyMap<string, boolean>;
  onChange: (wishes: SuggestWish[]) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const add = (event: FormEvent) => {
    event.preventDefault();
    const text = wishWords(draft);
    if (!text || wishes.length >= WISHES_MAX) return;
    if (wishes.some((wish) => wish.text.toLowerCase() === text.toLowerCase())) {
      setDraft("");
      return;
    }
    onChange([...wishes, { text, must: true }]);
    setDraft("");
  };
  return (
    <div className="flex flex-col gap-2">
      <span id={`${id}-label`} className="text-sm font-semibold">
        Wishes
      </span>
      {wishes.length > 0 && (
        <ul
          aria-labelledby={`${id}-label`}
          className="flex flex-wrap gap-2"
          data-testid="suggest-wishes"
        >
          {wishes.map((wish, index) => (
            <li
              key={wish.text}
              className="inline-flex items-center rounded-full border border-border bg-background pl-4"
            >
              <span className="text-sm">{wish.text}</span>
              <button
                type="button"
                aria-pressed={wish.must}
                onClick={() =>
                  onChange(
                    wishes.map((one, at) =>
                      at === index ? { ...one, must: !one.must } : one,
                    ),
                  )
                }
                className={cn(
                  "ml-2 inline-flex min-h-11 items-center px-2 text-xs font-semibold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                )}
              >
                <span
                  className={cn(
                    "rounded-full px-2 leading-6",
                    wish.must
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  Must
                </span>
                <span className="sr-only"> for {wish.text}</span>
              </button>
              {wish.must && held.get(wish.text) === false && (
                <span
                  className="text-xs text-muted-foreground"
                  data-testid="suggest-wish-nice"
                  title="Said as a clause, not a thing the dish is made with, so the curator weighs it rather than holding every pick to it. Name the food or thing instead."
                >
                  read as nice to have
                  <span className="sr-only">
                    : said as a clause, not a thing the dish is made with
                  </span>
                </span>
              )}
              <button
                type="button"
                onClick={() => onChange(wishes.filter((_, at) => at !== index))}
                className="inline-flex size-11 items-center justify-center rounded-r-full text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <XIcon aria-hidden className="size-4" />
                <span className="sr-only">Remove {wish.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-add`} className="sr-only">
          Add a wish
        </label>
        <Input
          id={`${id}-add`}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="white beans, a crisp topping…"
          maxLength={60}
          className="h-11 flex-1 basis-48"
          data-testid="suggest-wish-field"
        />
        <Button
          type="submit"
          variant="outline"
          className="min-h-11"
          disabled={!wishWords(draft) || wishes.length >= WISHES_MAX}
        >
          Add wish
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        Must: every pick has it. Otherwise nice to have, and a pick may miss it.
      </p>
    </div>
  );
}

/**
 * The Suggestions page's ask (66b): what to suggest, how many and for whom,
 * wishes and kinds, composed into one plain-text ask the curator reads
 * (`composeAsk`) and shown as text you can change before it goes to
 * `/curator`, filled in with its intent picked — never started from here.
 *
 * The ask is the page's one large thing, in the display face: what you
 * choose above is what it says, word for word. Once you type in it, the
 * choices stop rewriting it until you take them up again.
 */
export function SuggestBuilder({
  people,
  meals,
}: {
  /** My days' people: the plans' starting "for N". */
  people: number;
  /** My days' meals, named under Whole days. */
  meals: readonly string[];
}) {
  const start = startingSpec(people);
  const [what, setWhat] = useState<SuggestWhat>(start.what);
  const [counts, setCounts] = useState({
    dishes: COUNT_BOUNDS.dishes.start,
    week: COUNT_BOUNDS.week.start,
    days: COUNT_BOUNDS.days.start,
  });
  const [forPeople, setForPeople] = useState(start.people);
  const [onHand, setOnHand] = useState(start.onHand);
  const [weeknight, setWeeknight] = useState(start.weeknight);
  const [wishes, setWishes] = useState<SuggestWish[]>([]);
  const [kinds, setKinds] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [edited, setEdited] = useState(false);
  /** The typed ask set aside by "Use my choices again", to go back to. */
  const [setAside, setSetAside] = useState<string | null>(null);
  const askId = useId();
  const pausedId = useId();

  const spec = {
    what,
    count: what === "tonight" ? 1 : counts[what],
    people: forPeople,
    onHand,
    weeknight,
    wishes,
    kinds,
  };
  const composed = composeAsk(spec);
  /* 66b review: a must the curator won't hold is shown as read nice. */
  const held = new Map(
    wishReads(spec, composed.prompt).map((wish) => [wish.text, wish.held]),
  );
  const ask = edited ? text : composed.prompt;
  /* Typed over, the ask goes with the curator's own guess of it (66a). */
  const intent = edited ? curatorIntent(ask) : composed.intent;
  const href = suggestHref(ask, intent);
  const empty = ask.trim() === "";

  const setCount = (value: number) => {
    if (what === "tonight") return;
    setCounts((now) => ({ ...now, [what]: value }));
  };
  const toggleKind = (kind: string) =>
    setKinds((now) =>
      now.includes(kind) ? now.filter((one) => one !== kind) : [...now, kind],
    );

  return (
    <section
      aria-labelledby="suggest-builder"
      className="flex min-w-0 flex-col gap-6 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-6"
      data-testid="suggest-builder"
    >
      <h2 id="suggest-builder" className="sr-only">
        Build an ask
      </h2>

      <fieldset
        className={cn(
          "flex flex-col gap-2.5 transition-opacity",
          edited && "opacity-60",
        )}
        data-paused={edited || undefined}
        {...(edited ? { "aria-describedby": pausedId } : {})}
      >
        <legend className={cn(eyebrow, "mb-2.5")}>
          What to suggest
          {edited && (
            <span
              className="ml-2 rounded-full bg-muted px-2 py-0.5 tracking-normal normal-case"
              data-testid="suggest-paused-tag"
            >
              paused
            </span>
          )}
        </legend>
        <div
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
          data-testid="suggest-what"
        >
          {WHATS.map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 rounded-lg border border-border bg-background px-3 py-2.5 transition-colors hover:bg-accent/60",
                "has-[:checked]:border-primary has-[:checked]:bg-accent has-[:checked]:text-accent-foreground",
                "has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
              )}
            >
              <input
                type="radio"
                name="suggest-what"
                value={option.value}
                checked={what === option.value}
                onChange={() => setWhat(option.value)}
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

      <div
        className={cn(
          "flex flex-col gap-4 transition-opacity",
          edited && "opacity-60",
        )}
        data-testid="suggest-choices"
        data-paused={edited || undefined}
        {...(edited ? { "aria-describedby": pausedId } : {})}
      >
        {what === "tonight" && (
          <Check
            checked={onHand}
            onChange={setOnHand}
            testId="suggest-on-hand"
            note={
              onHand
                ? "From the list of what's on hand."
                : "From your recipes, without checking what's on hand."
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
              value={counts[what]}
              min={COUNT_BOUNDS[what].min}
              max={COUNT_BOUNDS[what].max}
              onChange={setCount}
              testId="suggest-count"
            />
            {what !== "dishes" && (
              <Stepper
                label="People"
                noun="people"
                value={forPeople}
                min={PEOPLE_BOUNDS.min}
                max={PEOPLE_BOUNDS.max}
                onChange={setForPeople}
                testId="suggest-people"
              />
            )}
          </div>
        )}
        {what === "days" && meals.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Meals: {meals.join(", ")}, from{" "}
            <Link
              href="/settings/my-days"
              className="inline-flex min-h-6 items-center text-primary underline underline-offset-4"
            >
              My days
            </Link>
            .
          </p>
        )}
        {what === "dishes" && (
          <>
            <Check
              checked={weeknight}
              onChange={setWeeknight}
              testId="suggest-weeknight"
              note="45 minutes or less, by the page's times."
            >
              Weeknight
            </Check>
            <Wishes wishes={wishes} held={held} onChange={setWishes} />
          </>
        )}
        {(what === "week" || what === "days") && (
          <Kinds kinds={kinds} dinners={counts[what]} onToggle={toggleKind} />
        )}
      </div>

      <div className="flex flex-col gap-2.5 border-t border-border pt-5">
        <label htmlFor={askId} className={eyebrow}>
          The ask
        </label>
        <Textarea
          id={askId}
          value={ask}
          onChange={(event) => {
            setText(event.target.value);
            setEdited(true);
            setSetAside(null);
          }}
          rows={3}
          maxLength={2000}
          data-testid="suggest-ask"
          className="min-h-24 font-display text-lg leading-snug font-semibold md:text-xl"
        />
        <p
          className="font-mono text-xs text-muted-foreground"
          data-testid="suggest-intent"
        >
          {intent
            ? `Runs as: ${INTENT_LABELS[intent]}`
            : "The curator picks what kind of ask it is"}
        </p>
        {/* Always there, so a screen reader hears it change (66b review). */}
        <div
          aria-live="polite"
          id={pausedId}
          data-testid="suggest-paused"
          className="text-sm text-muted-foreground empty:hidden"
        >
          {edited ? (
            <p className="flex flex-wrap items-center gap-x-2">
              The choices above are paused: your text is the ask.
              <Button
                type="button"
                variant="link"
                className="min-h-11 px-0"
                onClick={() => {
                  setSetAside(text);
                  setEdited(false);
                }}
              >
                Use my choices again
              </Button>
            </p>
          ) : setAside !== null ? (
            <p className="flex flex-wrap items-center gap-x-2">
              The choices write the ask again.
              <Button
                type="button"
                variant="link"
                className="min-h-11 px-0"
                onClick={() => {
                  setText(setAside);
                  setEdited(true);
                  setSetAside(null);
                }}
              >
                Back to my text
              </Button>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
          {empty ? (
            <Button type="button" size="lg" className="min-h-11" disabled>
              <BotIcon aria-hidden />
              Ask the curator
            </Button>
          ) : (
            <Link
              href={href}
              prefetch={false}
              data-testid="suggest-go"
              className={cn(buttonVariants({ size: "lg" }), "min-h-11")}
            >
              <BotIcon aria-hidden />
              Ask the curator
            </Link>
          )}
          <span className="text-sm text-muted-foreground">
            Opens the curator with this filled in. Nothing runs until you press
            Start.
          </span>
        </div>
      </div>
    </section>
  );
}

export default SuggestBuilder;
