"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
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

/**
 * 59c (Dc7, Roger's f04): on a plan, what shapes the plan itself — its
 * meals, days, people, leftovers and a dish cooked once for several — has
 * no Must: the plan is built that way. Every other chip (a nutrient, a
 * diet, an ingredient) has the toggle.
 */
const STRUCTURAL: ReadonlySet<WishAbout> = new Set([
  "slot",
  "days",
  "people",
  "leftovers",
  "component",
]);

/** Whether a plan's chip shapes the plan (no Must toggle), read from its words. */
export function shapesPlan(wish: Pick<Wish, "text">): boolean {
  return STRUCTURAL.has(readWish(wish.text).about);
}

/**
 * 62j: whether a chip is a quota over the set ("2 × standard"), read from
 * its words: it has no Must toggle — nor does the add form for one typed.
 */
export function countsTheSet(wish: Pick<Wish, "text">): boolean {
  return readWish(wish.text).about === "set";
}

/** What "Run again" sends: each wish's words, kind, who set it and id. */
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
 * A chip's small form (Edit, Add a wish): a `<form>` — or, in the Build it
 * panel (66e), which sits inside the ask's own form, a group that acts as
 * one. A form may not hold another, and a nested one's submit reaches the
 * ask's (it started a run), so there Enter in the field saves, the save
 * button is a plain button, and nothing submits the ask.
 */
function ChipForm({
  nested,
  label,
  onSave,
  onKeyDown,
  className,
  testId,
  children,
}: {
  nested: boolean;
  /** The group's name, said on entering it (a form has its field's). */
  label: string;
  onSave: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
  className: string;
  testId?: string;
  children: ReactNode;
}) {
  if (!nested) {
    return (
      <form
        className={className}
        data-testid={testId}
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
        onKeyDown={onKeyDown}
      >
        {children}
      </form>
    );
  }
  return (
    <div
      role="group"
      aria-label={label}
      className={className}
      data-testid={testId}
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          !event.nativeEvent.isComposing &&
          event.target instanceof HTMLInputElement
        ) {
          event.preventDefault();
          onSave();
          return;
        }
        onKeyDown(event);
      }}
    >
      {children}
    </div>
  );
}

/** Where focus goes once React has committed the change (55a's rule). */
type FocusAt =
  { at: "field" | "edit"; id: string } | { at: "add" | "add-field" | "run" };

/** The key of the element a focus move goes to (its id is `idFor(key)`). */
const keyOf = (to: FocusAt) =>
  to.at === "field" || to.at === "edit" ? `${to.at}-${to.id}` : to.at;

/**
 * 58d (D11; Roger's 57 d01 note): a run's wishes as chips the person can
 * change, then run the same ask again with — on an online run's result,
 * and built for 58e2's plan card.
 *
 * - A labelled list, one chip per wish: its words; a **Must** toggle
 *   (`aria-pressed`: pressed is must, every pick meets it; not pressed is
 *   nice to have, weighed and may be missed); Edit (an inline field: Enter
 *   or Save keeps it, Escape or Cancel leaves it); Remove.
 * - **Proposed chips** — a follow-up's changes, which the run already used
 *   — are marked "added", "dropped" (struck through) or "changed" (was →
 *   now), each with a way back; "Undo the follow-up's changes" puts them
 *   all back.
 * - **Add a wish**, then **Run again with these wishes** (`onRunAgain`,
 *   once something changed): the same ask, its intent and — for a
 *   follow-up — the run it followed, with these wishes as written.
 *
 * Focus: to the field when an edit opens, back to its Edit button when it
 * closes, to the next chip's Edit (or Add a wish) after a remove — each by
 * a counter and an effect once React has committed (55a: never a focus
 * right after an `await` or a state change).
 *
 * 66e: also the Build it panel's wishes (`onChange`): the same chips, each
 * change handed up as it is made so the panel writes the ask, a `note` per
 * chip ("read as nice to have"), the panel's own caps, and no Reset or Run
 * again — the ask box is the run. Every control is a 44 px target.
 */
export function WishChips({
  wishes,
  onRunAgain,
  busy = false,
  error,
  onResetError,
  given = false,
  headingLevel = 3,
  mode = "online",
  onChange,
  note,
  max = WISHES_MAX,
  textMax = WISH_TEXT_MAX,
}: {
  /**
   * 66e: the Build it panel's wishes — each change handed up as it is made
   * (the panel writes the ask from them). No Reset: nothing to reset to.
   */
  onChange?: (wishes: Wish[]) => void;
  /** 66e: a line beside a chip (the panel's "read as nice to have"). */
  note?: (wish: Wish) => ReactNode;
  /** How many wishes it takes (the panel's 8; else the server's 12). */
  max?: number;
  /** A wish's longest words (the panel's 60; else the server's 80). */
  textMax?: number;
  /**
   * 58e2: a whole-day plan's chips; a chip from Settings › My days says
   * so. 59c (Dc7, amends De2-6): a target, diet or ingredient chip has the
   * Must toggle — must: the plan holds to it or names the shortfall; nice:
   * weighed, and said when missed — while the meals, days, people,
   * leftovers and a component shape the plan and have none ("shapes the
   * plan"). The default calories say "default".
   */
  mode?: "online" | "plan";
  /** The wishes as the run used them (and a follow-up's proposals). */
  wishes: readonly Wish[];
  /** Absent: the chips only show what the run used. */
  onRunAgain?: (wishes: WishToSend[]) => void;
  busy?: boolean;
  /** Why the last Run again was refused. */
  error?: string;
  /** Called when Reset is pressed, so the parent can clear `error`. */
  onResetError?: () => void;
  /** The run was given these wishes (a Run again), not read from the words. */
  given?: boolean;
  headingLevel?: 2 | 3 | 4;
}) {
  const prefix = useId();
  const headingId = `${prefix}-heading`;
  const legendId = `${prefix}-legend`;
  const errorId = `${prefix}-error`;
  const [draft, setDraft] = useState<Wish[]>(() => [...wishes]);
  const [editing, setEditing] = useState<string>();
  const [editText, setEditText] = useState("");
  const [adding, setAdding] = useState(false);
  const [addText, setAddText] = useState("");
  const [addKind, setAddKind] = useState<WishKind>("must");
  /* 66e: each change of the draft goes up to the panel (not the first). */
  const reported = useRef(draft);
  useEffect(() => {
    if (!onChange || reported.current === draft) return;
    reported.current = draft;
    onChange(draft);
  }, [draft, onChange]);
  /* 55a: a counter the effect focuses once per move. */
  const [focus, setFocus] = useState<{ to: FocusAt; n: number }>();
  const focused = useRef(0);
  /* Each focus target's id, so the effect finds it once committed. */
  const idFor = (key: string) => `${prefix}-focus-${key}`;
  useEffect(() => {
    if (!focus || focus.n === focused.current) return;
    focused.current = focus.n;
    const element = document.getElementById(
      `${prefix}-focus-${keyOf(focus.to)}`,
    );
    element?.focus();
    if (element instanceof HTMLInputElement) element.select();
  }, [focus, prefix]);
  const moveFocus = (to: FocusAt) =>
    setFocus((before) => ({ to, n: (before?.n ?? 0) + 1 }));

  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";
  const changed = !sameWishes(draft, wishes);
  const proposals = draft.some((wish) => wish.state !== undefined);
  const activeCount = activeWishes(draft).length;
  const full = activeCount >= max;
  const building = onChange !== undefined;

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

  const startEdit = (wish: Wish) => {
    setEditing(wish.id);
    setEditText(wish.text);
    moveFocus({ at: "field", id: wish.id });
  };
  const endEdit = (id: string) => {
    setEditing(undefined);
    moveFocus({ at: "edit", id });
  };
  const saveEdit = (id: string) => {
    const text = editText.replace(/\s+/g, " ").trim();
    if (!text) return;
    update(id, (wish) =>
      text === wish.text
        ? wish
        : { ...withoutMark(wish), text, by: "you" as const },
    );
    endEdit(id);
  };
  const remove = (id: string) => {
    const shown = draft.filter((wish) => wish.state !== "proposed-drop");
    const index = shown.findIndex((wish) => wish.id === id);
    const next = shown[index + 1] ?? shown[index - 1];
    update(id, () => undefined);
    moveFocus(next ? { at: "edit", id: next.id } : { at: "add" });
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
    moveFocus({ at: "edit", id: wish.id });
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
    moveFocus({ at: onRunAgain ? "run" : "add" });
  };
  const openAdd = () => {
    setAdding(true);
    setAddText("");
    setAddKind("must");
    moveFocus({ at: "add-field" });
  };
  const closeAdd = () => {
    setAdding(false);
    moveFocus({ at: "add" });
  };
  const saveAdd = () => {
    const text = addText.replace(/\s+/g, " ").trim();
    if (!text || full) return;
    const key = text.toLowerCase();
    if (!activeWishes(draft).some((wish) => wish.text.toLowerCase() === key)) {
      /* One past the highest you-N in the draft, so a second mount (Run
       * again) never repeats an id. */
      const top = draft.reduce((most, wish) => {
        const match = /^you-(\d+)$/.exec(wish.id);
        return match ? Math.max(most, Number(match[1])) : most;
      }, 0);
      const id = `you-${top + 1}`;
      setDraft((list) => [
        ...list,
        {
          id,
          text,
          /* 62j review: a quota typed is never a must. */
          kind: countsTheSet({ text }) ? "nice" : addKind,
          about: "other",
          by: "you",
        },
      ]);
    }
    closeAdd();
  };
  const escape = (event: KeyboardEvent, close: () => void) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };

  return (
    <section
      aria-labelledby={headingId}
      data-testid="curator-wishes"
      className={cn(
        "flex min-w-0 flex-col gap-2",
        !building && "rounded-lg border border-border bg-card p-3.5",
      )}
    >
      <Heading
        id={headingId}
        className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground"
      >
        Wishes
      </Heading>
      <p id={legendId} className="text-sm text-muted-foreground">
        {mode === "plan"
          ? draft.length === 0
            ? "None: the plan follows your days as asked."
            : "Must: the plan holds to it, or says where it falls short. Otherwise nice to have: weighed, and said when the plan misses it. Meals, days, people, leftovers and a dish cooked once shape the plan itself, so they have no Must."
          : draft.length === 0
            ? building
              ? "None yet: add what the dishes should have."
              : "None: each pick was judged by the dish alone."
            : "Must: every pick meets it. Otherwise nice to have: weighed, and a pick may miss it."}
        {draft.some((wish) => countsTheSet(wish))
          ? " A “2 ×” wish is how many of the picks are that kind, not something each pick meets, so it has no Must."
          : ""}
        {given ? " This run used them as you set them." : ""}
        {proposals
          ? " Your follow-up changed the marked ones, and this run used them."
          : ""}
      </p>
      {draft.length > 0 && (
        <ul
          aria-labelledby={headingId}
          className="flex flex-wrap gap-2"
          data-testid="curator-wish-list"
        >
          {draft.map((wish) => {
            const dropped = wish.state === "proposed-drop";
            const proposed = wish.state
              ? PROPOSED_WORDS[wish.state]
              : undefined;
            /* 62j: a quota over the set ("2 × standard") has no Must:
             * no one pick meets it. */
            const quota = countsTheSet(wish);
            const must = wish.kind === "must" && !quota;
            /* 59c: a plan's meals, days, people … have no Must. */
            const structural = (mode === "plan" && shapesPlan(wish)) || quota;
            return (
              <li
                key={wish.id}
                data-testid="curator-wish"
                data-kind={quota ? "set" : structural ? "plan" : wish.kind}
                {...(wish.state ? { "data-state": wish.state } : {})}
                className={cn(
                  "flex min-w-0 max-w-full flex-wrap items-center gap-x-1 rounded-lg border bg-background px-1.5",
                  must && !dropped && !structural
                    ? "border-primary"
                    : "border-border",
                  proposed && !dropped && "border-dashed",
                )}
              >
                {editing === wish.id ? (
                  <ChipForm
                    nested={building}
                    label={`Edit “${wish.text}”`}
                    className="flex min-w-0 flex-wrap items-center gap-1.5"
                    onSave={() => saveEdit(wish.id)}
                    onKeyDown={(event) => escape(event, () => endEdit(wish.id))}
                  >
                    <label
                      htmlFor={idFor(`field-${wish.id}`)}
                      className="sr-only"
                    >
                      Wish
                    </label>
                    <Input
                      id={idFor(`field-${wish.id}`)}
                      value={editText}
                      onChange={(event) => setEditText(event.target.value)}
                      maxLength={textMax}
                      autoComplete="off"
                      className="my-1 h-11 min-h-11 w-56 max-w-full"
                    />
                    <Button
                      type={building ? "button" : "submit"}
                      size="sm"
                      className="min-h-11"
                      {...(building
                        ? { onClick: () => saveEdit(wish.id) }
                        : {})}
                    >
                      Save
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => endEdit(wish.id)}
                    >
                      Cancel
                    </Button>
                  </ChipForm>
                ) : (
                  <>
                    {!dropped && !structural && (
                      /* 66e: a 44 px target around the small pill. */
                      <button
                        type="button"
                        className="group/must inline-flex min-h-11 items-center rounded-full px-0.5 focus-visible:outline-none"
                        aria-pressed={must}
                        aria-label={`Must: ${wish.text}`}
                        aria-describedby={legendId}
                        onClick={() =>
                          /* 58h review: the person's from now on. */
                          update(wish.id, toggledWishKind)
                        }
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "rounded-full border px-2 text-xs leading-6 font-medium transition-colors group-focus-visible/must:ring-[3px] group-focus-visible/must:ring-ring/50",
                            must
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-input bg-background group-hover/must:bg-accent group-hover/must:text-accent-foreground",
                          )}
                        >
                          Must
                        </span>
                      </button>
                    )}
                    <span
                      data-testid="curator-wish-text"
                      className="min-w-0 text-sm [overflow-wrap:anywhere]"
                    >
                      {wish.state === "proposed-change" && wish.was ? (
                        <>
                          <del className="text-muted-foreground">
                            {wish.was}
                          </del>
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
                    {proposed && (
                      <span
                        data-testid="curator-wish-proposed"
                        className="rounded-full bg-accent px-1.5 text-xs leading-5 text-accent-foreground"
                      >
                        {proposed.tag}
                      </span>
                    )}
                    {!proposed && wish.by === "settings" && (
                      <span
                        data-testid="curator-wish-settings"
                        className="rounded-full bg-muted px-1.5 text-xs leading-5 text-muted-foreground"
                      >
                        from My days
                      </span>
                    )}
                    {!proposed && wish.by === "default" && (
                      <span
                        data-testid="curator-wish-default"
                        className="rounded-full bg-muted px-1.5 text-xs leading-5 text-muted-foreground"
                      >
                        default
                      </span>
                    )}
                    {!dropped && note?.(wish)}
                    {structural && !dropped && (
                      <span
                        data-testid={
                          quota ? "curator-wish-set" : "curator-wish-shapes"
                        }
                        className="text-xs text-muted-foreground"
                      >
                        {quota ? "of the picks" : "shapes the plan"}
                      </span>
                    )}
                    {!dropped && (
                      <Button
                        id={idFor(`edit-${wish.id}`)}
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-11 min-w-11 px-2 text-xs"
                        aria-label={`Edit “${wish.text}”`}
                        onClick={() => startEdit(wish)}
                      >
                        Edit
                      </Button>
                    )}
                    {proposed && (
                      <Button
                        {...(dropped ? { id: idFor(`edit-${wish.id}`) } : {})}
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-11 min-w-11 px-2 text-xs"
                        aria-label={`${proposed.undo}: “${wish.state === "proposed-change" && wish.was ? wish.was : wish.text}”`}
                        onClick={() => undo(wish)}
                      >
                        {proposed.undo}
                      </Button>
                    )}
                    {!dropped && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-11 min-w-11 px-2 text-xs"
                        aria-label={`Remove “${wish.text}”`}
                        onClick={() => remove(wish.id)}
                      >
                        Remove
                      </Button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {adding ? (
        <ChipForm
          nested={building}
          label="Add a wish"
          testId="curator-wish-add"
          onSave={saveAdd}
          onKeyDown={(event) => escape(event, closeAdd)}
          className="flex flex-wrap items-center gap-2"
        >
          <label htmlFor={idFor("add-field")} className="text-sm font-semibold">
            New wish
          </label>
          <Input
            id={idFor("add-field")}
            value={addText}
            onChange={(event) => setAddText(event.target.value)}
            maxLength={textMax}
            autoComplete="off"
            placeholder={
              mode === "plan"
                ? "no fish"
                : building
                  ? "white beans, a crisp topping…"
                  : "no dairy"
            }
            className="h-11 min-h-11 flex-1 basis-48"
          />
          {(mode !== "plan" || !shapesPlan({ text: addText })) &&
            !countsTheSet({ text: addText }) && (
              <Button
                type="button"
                size="sm"
                variant={addKind === "must" ? "default" : "outline"}
                className="min-h-11 rounded-full"
                aria-pressed={addKind === "must"}
                aria-describedby={legendId}
                onClick={() =>
                  setAddKind((kind) => (kind === "must" ? "nice" : "must"))
                }
              >
                Must
              </Button>
            )}
          <Button
            type={building ? "button" : "submit"}
            size="sm"
            className="min-h-11"
            {...(building ? { onClick: saveAdd } : {})}
          >
            Add
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={closeAdd}
          >
            Cancel
          </Button>
        </ChipForm>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {!adding && (
          <Button
            id={idFor("add")}
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            disabled={full}
            onClick={openAdd}
          >
            Add a wish
          </Button>
        )}
        {proposals && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={undoAll}
          >
            Undo the follow-up&apos;s changes
          </Button>
        )}
        {onRunAgain && (
          <Button
            id={idFor("run")}
            type="button"
            size="sm"
            className="min-h-11"
            disabled={!changed || busy}
            aria-describedby={error ? errorId : `${prefix}-run-hint`}
            onClick={() => onRunAgain(wishesToSend(draft))}
          >
            {busy ? "Starting…" : "Run again with these wishes"}
          </Button>
        )}
        {changed && !busy && !building && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-11"
            onClick={() => {
              setDraft([...wishes]);
              setEditing(undefined);
              setAdding(false);
              onResetError?.();
              moveFocus({ at: "add" });
            }}
          >
            Reset
          </Button>
        )}
      </div>
      {onRunAgain && !error && (
        <p id={`${prefix}-run-hint`} className="text-xs text-muted-foreground">
          {changed
            ? mode === "plan"
              ? "Plans the same ask again with these wishes as written: a new plan, nothing saved until you say so."
              : "Runs the same ask again with these wishes as written: a new run, nothing saved until you say so."
            : "Change a wish to run the ask again with it."}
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
