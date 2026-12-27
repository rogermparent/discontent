"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import { Stepper } from "recipe-website-common/components/SuggestControls";
import {
  activeWishes,
  readWish,
  toggledWishKind,
  WISH_TEXT_MAX,
  WISHES_MAX,
  type Wish,
  type WishAbout,
  type WishKind,
} from "recipe-editor/controller/agent/wishes";
import type {
  AgentIntent,
  IntentChoice,
} from "recipe-editor/controller/agent/intents/guess";
import { IntentRow, KIND_TILES, settledLine } from "./IntentRow";
import { OTHER_PLACE } from "./readAsk";
import { COUNT_MAX, COUNT_MIN } from "./recount";

/**
 * 59c (Dc7, Roger's f04): on a plan, what shapes the plan itself — its
 * meals, days, people, leftovers and a dish cooked once for several — has
 * no Must: the plan is built that way. Every other part (a nutrient, a
 * diet, an ingredient) has the toggle.
 */
const STRUCTURAL: ReadonlySet<WishAbout> = new Set([
  "slot",
  "days",
  "people",
  "leftovers",
  "component",
]);

/** Whether a plan's wish shapes the plan (no Must toggle), read from its words. */
export function shapesPlan(wish: Pick<Wish, "text">): boolean {
  return STRUCTURAL.has(readWish(wish.text).about);
}

/**
 * 62j: whether a wish is a quota over the set ("2 × standard"), read from
 * its words: it has no Must toggle — nor does the add form for one typed.
 */
export function countsTheSet(wish: Pick<Wish, "text">): boolean {
  return readWish(wish.text).about === "set";
}

/** What "Ask again" sends: each wish's words, kind, who set it and id. */
export type WishToSend = Pick<Wish, "id" | "text" | "kind" | "by">;

/** The wishes a run uses, as sent (the server reads the rest again). */
export function wishesToSend(list: readonly Wish[]): WishToSend[] {
  return activeWishes(list).map(({ id, text, kind, by }) => ({
    id,
    text,
    kind,
    by,
  }));
}

/** Whether two lists ask for the same: the same words and kinds, in order. */
export function sameWishes(a: readonly Wish[], b: readonly Wish[]): boolean {
  const key = (list: readonly Wish[]) =>
    JSON.stringify(
      activeWishes(list).map((wish) => [wish.text.trim(), wish.kind]),
    );
  return key(a) === key(b);
}

const PROPOSED_WORDS: Readonly<
  Record<NonNullable<Wish["state"]>, { tag: string; undo: string }>
> = {
  "proposed-add": { tag: "added by your follow-up", undo: "Take it out" },
  "proposed-drop": { tag: "dropped by your follow-up", undo: "Keep it" },
  "proposed-change": {
    tag: "changed by your follow-up",
    undo: "Change it back",
  },
};

/**
 * A part that is only a number — "5 days", "for 2" — is changed with − and +
 * and never typed. The curator's own words for the two (`planDays.ts`).
 */
const NUMBERED = [
  {
    is: /^(\d+) days?$/i,
    label: "Days",
    noun: "days",
    max: 14,
    say: (n: number) => `${n} ${n === 1 ? "day" : "days"}`,
  },
  {
    is: /^for (\d+)$/i,
    label: "People",
    noun: "people",
    max: 12,
    say: (n: number) => `for ${n}`,
  },
] as const;

export function numbered(text: string) {
  for (const { is, ...rest } of NUMBERED) {
    const match = is.exec(text.trim());
    if (match) return { ...rest, value: Number(match[1]) };
  }
  return undefined;
}

/** The part that is open: the kind, the count, a wish by id, or a new one. */
type Part = "kind" | "count" | "add" | { wish: string };

const partKey = (part: Part) =>
  typeof part === "string" ? part : `wish-${part.wish}`;

/** Where focus goes once React has committed the change (55a's rule). */
type FocusAt = { part: Part } | { at: "add-field" | "run" };

/** The key of the element a focus move goes to (its id is `idFor(key)`). */
const keyOf = (to: FocusAt) =>
  "part" in to ? `tile-${partKey(to.part)}` : to.at;

/** The run's kind of ask, for its tile. */
export interface ReadingKind {
  /** Absent while the model is still deciding (`auto`, `intentPending`). */
  choice?: IntentChoice;
  /** Whether the run is still working: nothing can be asked again yet. */
  live: boolean;
  /** Ask the same again as another kind: a new run, not a follow-up. */
  onPick?: (intent: AgentIntent) => void;
  busy: boolean;
  error?: string;
}

const tileClass =
  "inline-flex min-h-11 max-w-full min-w-0 items-center gap-2 rounded-lg border bg-background px-3 py-1.5 text-left text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none aria-expanded:border-primary aria-expanded:bg-accent aria-expanded:text-accent-foreground";

const tagClass =
  "shrink-0 rounded-full bg-muted px-1.5 text-xs leading-5 font-normal text-muted-foreground";

/**
 * **How I read it** ("Just ask", 2026-12-25): what the curator made of an
 * ask, as parts to tap — what kind it is, how many, and each wish it read
 * (58d's chips) — right under the ask, so fixing the reading is the way to
 * change an answer. It took the place of the ask's builder (66e), the row of
 * nine kinds and "Change and run again".
 *
 * - Each part is one 44 px button that opens its own small panel under the
 *   parts, one at a time: a number has − and +, a wish its words, **Must**
 *   (`aria-pressed`: every pick meets it; otherwise it is weighed) and
 *   Remove. Nothing here writes in the ask's box.
 * - **The kind asks again as soon as another is picked** (51d, D1): a new
 *   run of the same words. Every other change waits for **Ask again with
 *   these changes**, which shows once something changed: each ask can cost.
 * - **Proposed parts** — a follow-up's changes, which the run already used —
 *   say so, each with a way back in its panel; "Undo the follow-up's
 *   changes" puts them all back.
 *
 * Focus: a panel that closes gives focus back to its part, a removed part to
 * the next one — each by a counter and an effect once React has committed
 * (55a: never a focus right after an `await` or a state change).
 */
export function Reading({
  kind,
  count,
  wishes,
  mode = "online",
  onAskAgain,
  busy = false,
  error,
  onResetError,
}: {
  kind?: ReadingKind;
  /** How many the ask names, when asking again can change it. */
  count?: number;
  /**
   * The wishes as the run used them (and a follow-up's proposals); absent
   * for a kind of ask that has none.
   */
  wishes?: readonly Wish[];
  /**
   * 58e2: a whole-day plan's wishes; one from Settings › My days says so,
   * and the default calories say "default".
   */
  mode?: "online" | "plan";
  /** Absent: the parts only show what the run used. */
  onAskAgain?: (wishes: WishToSend[], count?: number) => void;
  busy?: boolean;
  /** Why the last "Ask again" was refused. */
  error?: string;
  /** Called when "Put it back" is pressed, so the parent can clear `error`. */
  onResetError?: () => void;
}) {
  const prefix = useId();
  const headingId = `${prefix}-heading`;
  const panelId = `${prefix}-panel`;
  const errorId = `${prefix}-error`;
  const hintId = `${prefix}-hint`;
  const asked = wishes ?? [];
  const [draft, setDraft] = useState<Wish[]>(() => [...asked]);
  const [many, setMany] = useState(count);
  const [open, setOpen] = useState<Part>();
  const [words, setWords] = useState("");
  const [addKind, setAddKind] = useState<WishKind>("must");
  /* 55a: a counter the effect focuses once per move. */
  const [focus, setFocus] = useState<{ to: FocusAt; n: number }>();
  const focused = useRef(0);
  const idFor = (key: string) => `${prefix}-focus-${key}`;
  useEffect(() => {
    if (!focus || focus.n === focused.current) return;
    focused.current = focus.n;
    document.getElementById(`${prefix}-focus-${keyOf(focus.to)}`)?.focus();
  }, [focus, prefix]);
  const moveFocus = (to: FocusAt) =>
    setFocus((before) => ({ to, n: (before?.n ?? 0) + 1 }));

  const changed = !sameWishes(draft, asked) || many !== count;
  const proposals = draft.some((wish) => wish.state !== undefined);
  const full = activeWishes(draft).length >= WISHES_MAX;
  const openKey = open === undefined ? undefined : partKey(open);
  const openWish =
    typeof open === "object"
      ? draft.find((wish) => wish.id === open.wish)
      : undefined;

  const toggle = (part: Part) => {
    if (openKey === partKey(part)) {
      setOpen(undefined);
      return;
    }
    setOpen(part);
    if (typeof part === "object") {
      setWords(draft.find((wish) => wish.id === part.wish)?.text ?? "");
    } else if (part === "add") {
      setWords("");
      setAddKind("must");
      /* Adding is typing: the field is where they are going. The other
       * panels keep focus on the part, so a phone's keyboard stays down. */
      moveFocus({ at: "add-field" });
    }
  };
  const close = (part: Part) => {
    setOpen(undefined);
    moveFocus({ part });
  };
  const update = (id: string, change: (wish: Wish) => Wish | undefined) =>
    setDraft((list) =>
      list.flatMap((wish) => {
        if (wish.id !== id) return [wish];
        const next = change(wish);
        return next ? [next] : [];
      }),
    );
  const withoutMark = ({ state: _state, was: _was, ...wish }: Wish): Wish =>
    wish;
  /** The person's own words for a wish: theirs from now on. */
  const say = (id: string, text: string) =>
    update(id, (wish) =>
      text === wish.text
        ? wish
        : { ...withoutMark(wish), text, by: "you" as const },
    );
  const saveWords = (wish: Wish) => {
    const text = words.replace(/\s+/g, " ").trim();
    if (!text) return;
    say(wish.id, text);
    close({ wish: wish.id });
  };
  const remove = (id: string) => {
    const shown = draft.filter((wish) => wish.state !== "proposed-drop");
    const index = shown.findIndex((wish) => wish.id === id);
    const next = shown[index + 1] ?? shown[index - 1];
    update(id, () => undefined);
    close(next ? { wish: next.id } : "add");
  };
  const undo = (wish: Wish) => {
    if (wish.state === "proposed-add") {
      remove(wish.id);
      return;
    }
    update(wish.id, (each) =>
      each.state === "proposed-change" && each.was
        ? { ...withoutMark(each), text: each.was }
        : withoutMark(each),
    );
    close({ wish: wish.id });
  };
  const undoAll = () => {
    setDraft((list) =>
      list.flatMap((wish) =>
        wish.state === "proposed-add"
          ? []
          : wish.state === "proposed-change" && wish.was
            ? [{ ...withoutMark(wish), text: wish.was }]
            : [withoutMark(wish)],
      ),
    );
    setOpen(undefined);
    moveFocus(onAskAgain ? { at: "run" } : { part: "add" });
  };
  const saveAdd = () => {
    const text = words.replace(/\s+/g, " ").trim();
    if (!text || full) return;
    const key = text.toLowerCase();
    if (!activeWishes(draft).some((wish) => wish.text.toLowerCase() === key)) {
      /* One past the highest you-N in the draft, so a second mount (Ask
       * again) never repeats an id. */
      const top = draft.reduce((most, wish) => {
        const match = /^you-(\d+)$/.exec(wish.id);
        return match ? Math.max(most, Number(match[1])) : most;
      }, 0);
      setDraft((list) => [
        ...list,
        {
          id: `you-${top + 1}`,
          text,
          /* 62j review: a quota typed is never a must. */
          kind: countsTheSet({ text }) ? "nice" : addKind,
          about: "other",
          by: "you",
        },
      ]);
    }
    close("add");
  };
  const putBack = () => {
    setDraft([...asked]);
    setMany(count);
    setOpen(undefined);
    onResetError?.();
    moveFocus({
      part:
        wishes !== undefined ? "add" : count !== undefined ? "count" : "kind",
    });
  };

  const tile = (part: Part, children: ReactNode, extra?: string) => (
    <button
      id={idFor(`tile-${partKey(part)}`)}
      type="button"
      aria-expanded={openKey === partKey(part)}
      aria-controls={openKey === partKey(part) ? panelId : undefined}
      className={cn(tileClass, extra ?? "border-input")}
      onClick={() => toggle(part)}
    >
      {children}
    </button>
  );

  /** Must, on or off, and what it means for this kind of ask. */
  const mustToggle = (
    must: boolean,
    onClick: () => void,
    { label, id }: { label?: string; id: string },
  ) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        type="button"
        variant={must ? "default" : "outline"}
        className="min-h-11 rounded-full"
        aria-pressed={must}
        {...(label ? { "aria-label": label } : {})}
        aria-describedby={id}
        onClick={onClick}
      >
        Must
      </Button>
      <span id={id} className="text-sm text-muted-foreground">
        {must
          ? mode === "plan"
            ? "The plan holds to it, or says where it falls short."
            : "Every pick meets it."
          : mode === "plan"
            ? "Nice to have: weighed, and said when the plan misses it."
            : "Nice to have: weighed, and a pick may miss it."}
      </span>
    </div>
  );

  const wishPanel = (wish: Wish) => {
    const quota = countsTheSet(wish);
    const dropped = wish.state === "proposed-drop";
    const shapes = mode === "plan" && shapesPlan(wish);
    const number = mode === "plan" ? numbered(wish.text) : undefined;
    const undoWords = wish.state && PROPOSED_WORDS[wish.state].undo;
    return (
      <>
        {dropped ? null : number ? (
          <Stepper
            label={number.label}
            noun={number.noun}
            value={number.value}
            min={1}
            max={number.max}
            onChange={(value) => say(wish.id, number.say(value))}
            testId="curator-tile-number"
          />
        ) : (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              saveWords(wish);
            }}
          >
            <span className="flex min-w-0 flex-1 basis-48 flex-col gap-1.5">
              <label htmlFor={idFor("words")} className="text-sm font-semibold">
                In your words
              </label>
              <Input
                id={idFor("words")}
                value={words}
                onChange={(event) => setWords(event.target.value)}
                maxLength={WISH_TEXT_MAX}
                autoComplete="off"
                className="h-11 min-h-11 bg-background"
              />
            </span>
            <Button type="submit" variant="outline" className="min-h-11">
              Save
            </Button>
          </form>
        )}
        {!dropped &&
          (quota || shapes
            ? !number && (
                <p
                  className="text-sm text-muted-foreground"
                  data-testid={
                    quota ? "curator-wish-set" : "curator-wish-shapes"
                  }
                >
                  {quota
                    ? "How many of the picks are this kind, not something each one meets."
                    : "This shapes the plan itself."}
                </p>
              )
            : mustToggle(
                wish.kind === "must",
                /* 58h review: the person's from now on. */
                () => update(wish.id, toggledWishKind),
                { label: `Must: ${wish.text}`, id: idFor("must-hint") },
              ))}
        <div className="flex flex-wrap gap-2">
          {undoWords && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              aria-label={`${undoWords}: “${wish.state === "proposed-change" && wish.was ? wish.was : wish.text}”`}
              onClick={() => undo(wish)}
            >
              {undoWords}
            </Button>
          )}
          {!dropped && wish.state !== "proposed-add" && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              aria-label={`Remove “${wish.text}”`}
              onClick={() => remove(wish.id)}
            >
              Remove
            </Button>
          )}
        </div>
      </>
    );
  };

  /* 57a: an ask of several lines took no one kind: none is pressed. */
  const lines = kind?.choice?.asks !== undefined && kind.choice.by === "rules";
  /* 2026-12-26 (Roger): online taken for mine, or the other way round, is the
   * misreading that costs most, so the other is one tap, not two. */
  const otherPlace =
    kind?.onPick && !kind.live && kind.choice && !kind.choice.asks
      ? OTHER_PLACE[kind.choice.id]
      : undefined;
  const kindError = kind?.error && (
    <p role="alert" className="border-l-2 border-destructive pl-2 text-sm">
      {kind.error}
    </p>
  );
  const panel =
    open === "kind" && kind ? (
      <>
        <IntentRow
          value={lines ? undefined : kind.choice?.id}
          onPick={(intent) => {
            if (lines || intent !== kind.choice?.id) kind.onPick?.(intent);
          }}
          label="Ask it as"
          line={
            <>
              {kind.choice ? (
                <span>{settledLine(kind.choice)}</span>
              ) : (
                <span>
                  {kind.live
                    ? "Deciding what kind of ask it is…"
                    : "It ended before deciding what kind of ask it was."}
                </span>
              )}{" "}
              {kind.onPick && (
                <span>
                  {kind.live
                    ? "Once it ends, pick another to ask again."
                    : kind.busy
                      ? "Starting…"
                      : "Pick another to ask again as that."}
                </span>
              )}
            </>
          }
          disabled={!kind.onPick || kind.live || kind.busy}
          testId="curator-run-intents"
        />
        {kindError}
      </>
    ) : open === "count" && many !== undefined ? (
      <Stepper
        label="How many"
        noun="recipes"
        value={many}
        min={COUNT_MIN}
        max={COUNT_MAX}
        onChange={setMany}
        testId="curator-tile-number"
      />
    ) : open === "add" ? (
      <form
        data-testid="curator-wish-add"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          saveAdd();
        }}
      >
        <span className="flex flex-col gap-1.5">
          <label htmlFor={idFor("add-field")} className="text-sm font-semibold">
            What else?
          </label>
          <Input
            id={idFor("add-field")}
            value={words}
            onChange={(event) => setWords(event.target.value)}
            maxLength={WISH_TEXT_MAX}
            autoComplete="off"
            placeholder={mode === "plan" ? "no fish" : "no dairy"}
            className="h-11 min-h-11 bg-background"
          />
        </span>
        {(mode !== "plan" || !shapesPlan({ text: words })) &&
          !countsTheSet({ text: words }) &&
          mustToggle(
            addKind === "must",
            () => setAddKind((now) => (now === "must" ? "nice" : "must")),
            { id: idFor("must-hint") },
          )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" className="min-h-11">
            Add it
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11"
            onClick={() => close("add")}
          >
            Cancel
          </Button>
        </div>
      </form>
    ) : openWish ? (
      wishPanel(openWish)
    ) : null;

  return (
    <section
      aria-labelledby={headingId}
      data-testid="curator-reading"
      className="flex min-w-0 flex-col gap-3"
      /* The whole reading, not the panel alone: focus stays on the part
       * that opened it. */
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== "Escape" || open === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        close(open);
      }}
    >
      <p id={headingId} className="text-sm text-muted-foreground">
        How I read it. Tap a part to change it.
        {proposals ? " Your follow-up changed the marked ones." : ""}
      </p>
      <ul
        aria-labelledby={headingId}
        className="flex flex-wrap gap-2"
        data-testid="curator-tiles"
      >
        {kind && (
          <li className="max-w-full" data-testid="curator-tile-kind">
            {tile(
              "kind",
              kind.choice
                ? lines
                  ? `${kind.choice.asks} asks`
                  : KIND_TILES[kind.choice.id]
                : kind.live
                  ? "Deciding…"
                  : "Not decided",
            )}
          </li>
        )}
        {many !== undefined && (
          <li className="max-w-full" data-testid="curator-tile-count">
            {tile("count", `${many} ${many === 1 ? "recipe" : "recipes"}`)}
          </li>
        )}
        {draft.map((wish) => {
          const dropped = wish.state === "proposed-drop";
          const quota = countsTheSet(wish);
          const plain = quota || (mode === "plan" && shapesPlan(wish));
          const must = wish.kind === "must" && !plain && !dropped;
          return (
            <li
              key={wish.id}
              className="max-w-full"
              data-testid="curator-wish"
              data-kind={quota ? "set" : plain ? "plan" : wish.kind}
              {...(wish.state ? { "data-state": wish.state } : {})}
            >
              {tile(
                { wish: wish.id },
                <>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {wish.state === "proposed-change" && wish.was ? (
                      <>
                        <del className="text-muted-foreground">{wish.was}</del>
                        <span aria-hidden="true"> → </span>
                        <span className="sr-only"> now </span>
                        <ins className="no-underline">{wish.text}</ins>
                      </>
                    ) : dropped ? (
                      <del className="text-muted-foreground">{wish.text}</del>
                    ) : (
                      wish.text
                    )}
                  </span>
                  {must && (
                    <span
                      data-testid="curator-wish-must"
                      className="shrink-0 rounded-full bg-primary px-1.5 text-xs leading-5 font-normal text-primary-foreground"
                    >
                      must
                    </span>
                  )}
                  {wish.state ? (
                    <span
                      data-testid="curator-wish-proposed"
                      className={tagClass}
                    >
                      {PROPOSED_WORDS[wish.state].tag}
                    </span>
                  ) : wish.by === "settings" ? (
                    <span
                      data-testid="curator-wish-settings"
                      className={tagClass}
                    >
                      from My days
                    </span>
                  ) : wish.by === "default" ? (
                    <span
                      data-testid="curator-wish-default"
                      className={tagClass}
                    >
                      default
                    </span>
                  ) : null}
                </>,
                cn(
                  must ? "border-primary" : "border-input",
                  wish.state && "border-dashed",
                ),
              )}
            </li>
          );
        })}
        {wishes !== undefined && !full && (
          <li>
            {tile(
              "add",
              <>
                <PlusIcon aria-hidden className="size-4" />
                Add
              </>,
            )}
          </li>
        )}
      </ul>
      {kind?.choice?.fellBack && (
        <p
          data-testid="curator-reading-fell-back"
          className="border-l-2 border-warning pl-2 text-sm"
        >
          There was no web search here for it, so this did not look online for
          new recipes.
        </p>
      )}
      {otherPlace && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 self-start"
          data-testid="curator-other-place"
          disabled={kind?.busy}
          onClick={() => kind?.onPick?.(otherPlace.intent)}
        >
          {kind?.busy ? "Starting…" : otherPlace.words}
        </Button>
      )}
      {open !== "kind" && kindError}
      {panel && open !== undefined && (
        <div
          id={panelId}
          role="group"
          aria-label={
            open === "kind"
              ? "Change what kind of ask it is"
              : open === "count"
                ? "Change how many"
                : open === "add"
                  ? "Add a part"
                  : `Change “${openWish?.text ?? ""}”`
          }
          data-testid="curator-tile-panel"
          className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-3.5"
        >
          {panel}
        </div>
      )}
      {(proposals || (changed && onAskAgain)) && (
        <div className="flex flex-wrap items-center gap-2">
          {changed && onAskAgain && (
            <>
              <Button
                id={idFor("run")}
                type="button"
                className="min-h-11"
                disabled={busy}
                aria-describedby={error ? errorId : hintId}
                onClick={() =>
                  onAskAgain(
                    wishesToSend(draft),
                    many !== count ? many : undefined,
                  )
                }
              >
                {busy ? "Starting…" : "Ask again with these changes"}
              </Button>
              {!busy && (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11"
                  onClick={putBack}
                >
                  Put it back
                </Button>
              )}
            </>
          )}
          {proposals && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={undoAll}
            >
              Undo the follow-up&apos;s changes
            </Button>
          )}
        </div>
      )}
      {changed && onAskAgain && !error && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {mode === "plan"
            ? "Plans it again. Nothing is saved until you say so."
            : "Looks again. Nothing is saved until you say so."}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="border-l-2 border-destructive pl-2 text-sm"
        >
          {error}
        </p>
      )}
    </section>
  );
}
