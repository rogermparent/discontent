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
  SUGGEST_KINDS,
  composeAsk,
  startingSpec,
  suggestHref,
  wishWords,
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
  value,
  min,
  max,
  onChange,
  testId,
}: {
  label: string;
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
          className="size-11 rounded-r-none"
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          <MinusIcon aria-hidden />
          <span className="sr-only">Fewer</span>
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
          className="size-11 rounded-l-none"
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          <PlusIcon aria-hidden />
          <span className="sr-only">More</span>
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
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        pressed
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-background hover:bg-accent hover:text-accent-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Kinds({
  kinds,
  onToggle,
}: {
  kinds: readonly string[];
  onToggle: (kind: string) => void;
}) {
  const id = useId();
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
        {SUGGEST_KINDS.map((kind) => (
          <Pill
            key={kind}
            pressed={kinds.includes(kind)}
            onClick={() => onToggle(kind)}
          >
            {kind}
          </Pill>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        A count (“fish twice”) is held to; “lots of greens” is weighed.
      </p>
    </div>
  );
}

function Wishes({
  wishes,
  onChange,
}: {
  wishes: readonly SuggestWish[];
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
  const askId = useId();

  const composed = composeAsk({
    what,
    count: what === "tonight" ? 1 : counts[what],
    people: forPeople,
    onHand,
    weeknight,
    wishes,
    kinds,
  });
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

      <fieldset className="flex flex-col gap-2.5">
        <legend className={cn(eyebrow, "mb-2.5")}>What to suggest</legend>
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

      <div className="flex flex-col gap-4" data-testid="suggest-choices">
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
              value={counts[what]}
              min={COUNT_BOUNDS[what].min}
              max={COUNT_BOUNDS[what].max}
              onChange={setCount}
              testId="suggest-count"
            />
            {what !== "dishes" && (
              <Stepper
                label="People"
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
            <Wishes wishes={wishes} onChange={setWishes} />
          </>
        )}
        {(what === "week" || what === "days") && (
          <Kinds kinds={kinds} onToggle={toggleKind} />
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
        {edited && (
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            You changed the ask, so the choices above no longer rewrite it.
            <Button
              type="button"
              variant="link"
              className="min-h-11 px-0"
              onClick={() => {
                setEdited(false);
                setText("");
              }}
            >
              Use my choices again
            </Button>
          </p>
        )}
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
