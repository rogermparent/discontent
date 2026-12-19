"use client";

import Link from "next/link";
import { useId, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCwIcon, ShuffleIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import {
  fetchIngredients,
  useSearch,
} from "recipe-website-common/components/SearchForm/SearchContext";
import { StaticTape } from "recipe-website-common/components/MakePage/Tape";
import { AddGroupToShopping } from "recipe-website-common/components/ShoppingPage/AddToShopping";
import { browserListSummary } from "recipe-website-common/util/browserShoppingLists";
import { formatScale, parseScale } from "recipe-website-common/util/scale";
import {
  newSeed,
  readBook,
  readKinds,
  suggest,
  swapPick,
  SUGGEST_BOUNDS,
  wishCount,
  type SuggestOptions,
  type SuggestResult,
  type SuggestWhat,
  type SuggestWish,
} from "recipe-website-common/util/suggestPicker";
import { SUGGEST_KINDS } from "recipe-website-common/util/suggestCore";
import { servingsScale } from "recipe-website-common/util/servingsScale";
import {
  SUGGEST_PLAN,
  suggestRecipeSource,
  suggestShoppingSources,
  type SuggestExtras,
} from "recipe-website-common/util/suggestSources";
import type { ShoppingRecipeSource } from "recipe-website-common/util/shoppingAdd";
import {
  addToBrowserList,
  createBrowserList,
  useBrowserLists,
} from "../shopping/actions";
import {
  Check,
  Pill,
  Stepper,
  eyebrow,
} from "recipe-website-common/components/SuggestControls";
import { WishList } from "./controls";

/** What the reader chose: kept in this browser with the set it made. */
interface Choices {
  what: SuggestWhat;
  counts: Record<SuggestWhat, number>;
  people: number;
  kinds: string[];
  weeknight: boolean;
  wishes: SuggestWish[];
}

const START: Choices = {
  what: "week",
  counts: {
    week: SUGGEST_BOUNDS.week.start,
    dishes: SUGGEST_BOUNDS.dishes.start,
  },
  people: SUGGEST_BOUNDS.people.start,
  kinds: [],
  weeknight: false,
  wishes: [],
};

/** A first seed that is the same on every load until Shuffle. */
const START_SEED = 1;

const STORAGE_KEY = "suggest-v1";

interface Saved {
  v: 1;
  choices: Choices;
  seed: number;
  /** The set after a Swap, which the seed alone doesn't make. */
  swapped?: SuggestResult;
  /** What each place showed before, so a Swap finds another. */
  avoid?: Record<number, string[]>;
}

const FRESH: Saved = { v: 1, choices: START, seed: START_SEED };

/*
 * The kept state is the page's state: read with `useSyncExternalStore` (as
 * the search box's is, `SearchContext`), so the server and the first paint
 * use the defaults and the browser's copy follows, with no effect setting
 * state. A browser that refuses to keep it (private mode, full) still
 * works, from memory.
 */
const SAVED_EVENT = "suggest-saved";
let unkept: string | undefined;

function subscribeSaved(callback: () => void) {
  window.addEventListener(SAVED_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(SAVED_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function savedSnapshot(): string {
  if (unkept !== undefined) return unkept;
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

const noSaved = () => "";

function parseSaved(raw: string): Saved {
  if (!raw) return FRESH;
  try {
    const saved = JSON.parse(raw) as Saved;
    if (saved?.v !== 1 || !saved.choices || !saved.choices.counts) {
      return FRESH;
    }
    return { ...saved, choices: { ...START, ...saved.choices } };
  } catch {
    return FRESH;
  }
}

function writeSaved(saved: Saved) {
  const raw = JSON.stringify(saved);
  try {
    localStorage.setItem(STORAGE_KEY, raw);
    unkept = undefined;
  } catch {
    unkept = raw;
  }
  window.dispatchEvent(new Event(SAVED_EVENT));
}

const noSubscription = () => () => {};

async function fetchExtras(): Promise<SuggestExtras> {
  const response = await fetch("/suggest/sources");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const WHATS: ReadonlyArray<{ value: SuggestWhat; name: string; note: string }> =
  [
    { value: "week", name: "A week of dinners", note: "mains, soups, pizza" },
    { value: "dishes", name: "A few dishes", note: "anything but drinks" },
  ];

/**
 * 67b: Suggestions on the read-only export, with no model (Roger's b02
 * note). The curator's builder's choices (66b/66e) — a week of dinners or
 * a few dishes, how many, for how many people, kinds, weeknight, wishes —
 * answered in the browser from what the book says of each recipe
 * (`suggestPicker`), over the search documents the service worker keeps,
 * so it works offline. The set is first; the choices that make it follow.
 */
export function SuggestApp() {
  const { allRecipes, allTerms, status } = useSearch();
  const ingredients = useQuery({
    queryKey: ["recipe-ingredients"],
    queryFn: fetchIngredients,
    staleTime: Infinity,
  });
  const linesReady = ingredients.isSuccess || ingredients.isError;
  const raw = useSyncExternalStore(subscribeSaved, savedSnapshot, noSaved);
  const saved = useMemo(() => parseSaved(raw), [raw]);
  const { choices, seed, swapped } = saved;
  const avoid = saved.avoid ?? {};
  /* False on the server and while hydrating: the kept set isn't read yet. */
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const save = (next: Partial<Omit<Saved, "v">>) => {
    const merged = { ...saved, ...next };
    writeSaved({
      v: 1,
      choices: merged.choices,
      seed: merged.seed,
      ...(merged.swapped ? { swapped: merged.swapped } : {}),
      ...(merged.avoid && Object.keys(merged.avoid).length > 0
        ? { avoid: merged.avoid }
        : {}),
    });
  };
  const [said, setSaid] = useState("");
  const [landed, setLanded] = useState<number>();

  const book = useMemo(
    () =>
      readBook(
        allRecipes.map((recipe) => ({
          ...recipe,
          ingredients: ingredients.data?.[recipe.slug],
        })),
        allTerms,
      ),
    [allRecipes, allTerms, ingredients.data],
  );
  const ready = hydrated && status === "success" && linesReady;

  const options: SuggestOptions = useMemo(
    () => ({
      what: choices.what,
      count: choices.counts[choices.what],
      kinds: choices.kinds,
      weeknight: choices.weeknight,
      wishes: choices.wishes,
      seed,
    }),
    [choices, seed],
  );
  const drawn = useMemo(
    () => (ready ? suggest(book, options) : undefined),
    [ready, book, options],
  );
  /* A swapped set holds while its picks are all still in the book. */
  const slugs = useMemo(
    () => new Set(allRecipes.map((recipe) => recipe.slug)),
    [allRecipes],
  );
  const result =
    swapped && swapped.picks.every((pick) => slugs.has(pick.slug))
      ? swapped
      : drawn;

  const change = (next: Partial<Choices>) => {
    /* People only rescale the list: the set, swaps and all, stays. */
    if (Object.keys(next).every((key) => key === "people")) {
      save({ choices: { ...choices, ...next } });
      return;
    }
    save({
      choices: { ...choices, ...next },
      swapped: undefined,
      avoid: undefined,
    });
    setLanded(undefined);
  };

  const shuffle = () => {
    save({ seed: newSeed(), swapped: undefined, avoid: undefined });
    setLanded(undefined);
    setSaid("Shuffled: a new set.");
  };

  const swap = (index: number) => {
    if (!result) return;
    const old = result.picks[index];
    const seen = new Set([...(avoid[index] ?? []), old.slug]);
    const nextAvoid = { ...avoid, [index]: [...seen] };
    const next = swapPick(book, options, result.picks, index, seen);
    if (!next) {
      save({ avoid: nextAvoid });
      setSaid(`Nothing else fits in place of ${old.name}.`);
      return;
    }
    save({ swapped: next, avoid: nextAvoid });
    setLanded(index);
    setSaid(`Swapped ${old.name} for ${next.picks[index].name}.`);
  };

  const wishCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!ready) return counts;
    for (const wish of choices.wishes) {
      counts.set(wish.text, wishCount(book, wish.text));
    }
    return counts;
  }, [ready, book, choices.wishes]);

  const count = choices.counts[choices.what];
  const noun = choices.what === "week" ? "dinners" : "dishes";

  return (
    <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <PickedSet
        recipesFor={(extras) =>
          Object.fromEntries(
            allRecipes.map((recipe) => [
              recipe.slug,
              suggestRecipeSource(
                {
                  name: recipe.name,
                  lines: ingredients.data?.[recipe.slug],
                  headings: recipe.ingredientHeadings,
                },
                extras[recipe.slug],
              ),
            ]),
          )
        }
        result={result}
        ready={ready}
        count={count}
        noun={noun}
        people={choices.people}
        onShuffle={shuffle}
        onSwap={swap}
        landed={landed}
      />
      <Choose
        choices={choices}
        count={count}
        noun={noun}
        onChange={change}
        wishCounts={wishCounts}
      />
      <p aria-live="polite" className="sr-only" data-testid="suggest-said">
        {said}
      </p>
    </div>
  );
}

/** The set: a ledger card, one ruled row a pick, its time in the margin. */
function PickedSet({
  recipesFor,
  result,
  ready,
  count,
  noun,
  people,
  onShuffle,
  onSwap,
  landed,
}: {
  /** Every recipe as the add reads it, from the index and the extras. */
  recipesFor: (extras: SuggestExtras) => Record<string, ShoppingRecipeSource>;
  result: SuggestResult | undefined;
  ready: boolean;
  count: number;
  noun: string;
  people: number;
  onShuffle: () => void;
  onSwap: (index: number) => void;
  landed: number | undefined;
}) {
  const headingId = useId();
  const picks = result?.picks ?? [];
  const extras = useQuery({
    queryKey: ["suggest-extras"],
    queryFn: fetchExtras,
    staleTime: Infinity,
    enabled: picks.length > 0,
  });
  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 overflow-hidden rounded-lg border border-border bg-card shadow-xs"
      data-testid="suggest-set"
      data-ready={ready ? "true" : undefined}
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 sm:px-5">
        <h2 id={headingId} className={eyebrow}>
          {picks.length} {noun} · for {people}
        </h2>
        <Button
          type="button"
          variant="ghost"
          className="-mr-2 min-h-11"
          onClick={onShuffle}
          disabled={!ready}
        >
          <ShuffleIcon aria-hidden />
          Shuffle
        </Button>
      </header>

      {!ready ? (
        <ol aria-label="Loading the book" className="divide-y divide-border">
          {Array.from({ length: Math.min(count, 5) }, (_, index) => (
            <li
              key={index}
              className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-3 px-4 py-4 sm:px-5"
            >
              <span className="h-4 rounded bg-muted motion-safe:animate-pulse" />
              <span className="h-5 w-2/3 rounded bg-muted motion-safe:animate-pulse" />
            </li>
          ))}
        </ol>
      ) : picks.length === 0 ? (
        <div className="flex flex-col gap-2 px-4 py-6 sm:px-5">
          <p className="font-display text-lg font-semibold">
            Nothing in the book fits every must.
          </p>
          <p className="text-sm text-muted-foreground">
            Make a wish nice to have, take one off, or turn off Weeknight.
          </p>
        </div>
      ) : (
        <ol className="divide-y divide-border" data-testid="suggest-picks">
          {picks.map((pick, index) => {
            const extra = extras.data?.[pick.slug];
            const servings = extra?.servings;
            const scale = parseScale(
              servingsScale(people, servings, { pieces: extra?.pieces }),
            );
            return (
              /* Keyed by place: a Swap keeps the row, and its button focus. */
              <li
                key={index}
                className={cn(
                  "grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 sm:px-5",
                  landed === index &&
                    "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-300",
                )}
                data-testid="suggest-pick"
                data-slug={pick.slug}
              >
                <span
                  className="pt-1 text-right font-mono text-sm text-muted-foreground tabular-nums"
                  title={
                    pick.minutes === undefined
                      ? "No time given"
                      : `${pick.minutes} minutes`
                  }
                >
                  {pick.minutes === undefined ? "—" : `${pick.minutes}′`}
                  <span className="sr-only">
                    {pick.minutes === undefined
                      ? ", no time given"
                      : " minutes"}
                  </span>
                </span>
                <div className="flex min-w-0 flex-col gap-1.5 border-l-2 border-primary/70 pl-3">
                  <Link
                    href={`/recipe/${pick.slug}`}
                    className="inline-flex min-h-11 items-center font-display text-lg leading-tight font-semibold tracking-[-0.01em] break-words hover:text-primary lg:min-h-0 lg:py-1"
                  >
                    {pick.name}
                  </Link>
                  {(pick.why.length > 0 || servings) && (
                    <ul
                      aria-label={`Why ${pick.name}`}
                      className="flex flex-wrap gap-1.5"
                      data-testid="suggest-why"
                    >
                      {pick.why.map((reason) => (
                        <li key={reason}>
                          <StaticTape kind="have">{reason}</StaticTape>
                        </li>
                      ))}
                      {servings ? (
                        <li>
                          <StaticTape
                            kind="saved"
                            className="whitespace-nowrap"
                          >
                            serves {servings}
                            {scale ? ` · make ${formatScale(scale)}` : ""}
                          </StaticTape>
                        </li>
                      ) : null}
                    </ul>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => onSwap(index)}
                >
                  <RefreshCwIcon aria-hidden />
                  Swap
                  <span className="sr-only"> {pick.name}</span>
                </Button>
              </li>
            );
          })}
        </ol>
      )}

      {ready && result && (
        <SetReport result={result} count={count} noun={noun} />
      )}

      {ready && picks.length > 0 && (
        <AddAll
          picks={picks}
          people={people}
          extras={extras.data}
          recipesFor={recipesFor}
          failed={extras.isError}
        />
      )}
    </section>
  );
}

/** What the set meets of the kinds and wishes, and what falls short. */
function SetReport({
  result,
  count,
  noun,
}: {
  result: SuggestResult;
  count: number;
  noun: string;
}) {
  const lines: Array<{ text: string; ok: boolean }> = [];
  if (result.picks.length > 0 && result.picks.length < count) {
    lines.push({
      text: `Only ${result.picks.length} of ${count} ${noun} fit these choices.`,
      ok: false,
    });
  }
  for (const kind of result.kinds) {
    lines.push(
      kind.over
        ? {
            text: `${kind.kind}: needs ${kind.needs} ${noun}; left out.`,
            ok: false,
          }
        : kind.needs !== undefined
          ? {
              text: `${kind.kind}: ${Math.min(kind.met, kind.needs)} of ${kind.needs}${kind.ok ? "" : " — short"}`,
              ok: kind.ok,
            }
          : {
              text: `${kind.kind}: ${kind.met} of ${result.picks.length}`,
              ok: kind.ok,
            },
    );
  }
  for (const wish of result.wishes) {
    if (wish.empty) {
      lines.push({
        text: `“${wish.text}” names nothing to look for; left out.`,
        ok: false,
      });
      continue;
    }
    if (wish.without) continue;
    if (wish.must && wish.matches === 0) {
      lines.push({
        text: `Nothing in the book says “${wish.text}”.`,
        ok: false,
      });
    } else if (!wish.must) {
      lines.push({
        text: `${wish.text} (nice to have): ${wish.met} of ${result.picks.length}`,
        ok: wish.met > 0,
      });
    }
  }
  if (lines.length === 0) return null;
  return (
    <ul
      className="flex flex-col gap-1 border-t border-border bg-muted/40 px-4 py-3 text-sm sm:px-5"
      data-testid="suggest-report"
    >
      {lines.map((line) => (
        <li key={line.text} className="flex gap-2">
          <span aria-hidden className="w-4 shrink-0 font-mono">
            {line.ok ? "✓" : "–"}
          </span>
          {line.text}
        </li>
      ))}
    </ul>
  );
}

/** "Add all to a list": the picks as one plan, each at the people's scale. */
function AddAll({
  picks,
  people,
  extras,
  recipesFor,
  failed,
}: {
  picks: SuggestResult["picks"];
  people: number;
  extras: SuggestExtras | undefined;
  recipesFor: (extras: SuggestExtras) => Record<string, ShoppingRecipeSource>;
  failed: boolean;
}) {
  const { lists } = useBrowserLists();
  const summaries = useMemo(() => lists.map(browserListSummary), [lists]);
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2 border-t border-border px-4 py-4 sm:px-5"
      data-testid="suggest-add"
    >
      <h2 id={headingId} className="font-display text-base font-semibold">
        Add all {picks.length} to a shopping list
      </h2>
      <p className="text-sm text-muted-foreground">
        Each recipe is scaled from its servings to {people} (as written where it
        gives none); lists stay in this browser —{" "}
        <Link
          href="/shopping"
          className="underline underline-offset-4 hover:text-primary"
        >
          open them
        </Link>
        .
      </p>
      {failed ? (
        <p className="text-sm" role="status">
          The recipes&apos; lines didn&apos;t load. Open this page online once,
          then it works offline.
        </p>
      ) : (
        <AddGroupToShopping
          group={SUGGEST_PLAN}
          add={async (list, input) =>
            extras
              ? addToBrowserList(
                  suggestShoppingSources(
                    recipesFor(extras),
                    picks.map((pick) => ({
                      slug: pick.slug,
                      scale: servingsScale(
                        people,
                        extras[pick.slug]?.servings,
                        { pieces: extras[pick.slug]?.pieces },
                      ),
                    })),
                  ),
                  list,
                  input,
                )
              : {
                  error: "The recipes' lines are still loading.",
                  code: "browser" as const,
                }
          }
          createList={({ name }) => createBrowserList(name)}
          lists={summaries}
          listsLive
          touch
        />
      )}
    </section>
  );
}

/** The choices, under the set (a rail beside it from `lg`). */
function Choose({
  choices,
  count,
  noun,
  onChange,
  wishCounts,
}: {
  choices: Choices;
  count: number;
  noun: string;
  onChange: (next: Partial<Choices>) => void;
  wishCounts: ReadonlyMap<string, number>;
}) {
  const headingId = useId();
  const kindsId = useId();
  const what = choices.what;
  const bounds = SUGGEST_BOUNDS[what];
  const kinds = readKinds(SUGGEST_KINDS, count);
  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-[calc(var(--header-height)+1rem)]"
      data-testid="suggest-choices"
    >
      <h2 id={headingId} className={eyebrow}>
        Change the picks
      </h2>
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">What to pick</legend>
        <div className="grid grid-cols-2 gap-2">
          {WHATS.map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 rounded-lg border border-border bg-background px-3 py-2 transition-colors hover:bg-accent/60",
                "has-[:checked]:border-primary has-[:checked]:bg-accent has-[:checked]:text-accent-foreground",
                "has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
              )}
            >
              <input
                type="radio"
                name="suggest-what"
                value={option.value}
                checked={what === option.value}
                onChange={() => onChange({ what: option.value })}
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

      <div className="flex flex-wrap gap-x-8 gap-y-4">
        <Stepper
          label={what === "week" ? "Dinners" : "How many"}
          noun={noun}
          value={count}
          min={bounds.min}
          max={bounds.max}
          onChange={(value) =>
            onChange({ counts: { ...choices.counts, [what]: value } })
          }
          testId="suggest-count"
        />
        <Stepper
          label="People"
          noun="people"
          value={choices.people}
          min={SUGGEST_BOUNDS.people.min}
          max={SUGGEST_BOUNDS.people.max}
          onChange={(people) => onChange({ people })}
          testId="suggest-people"
        />
      </div>

      <div className="flex flex-col gap-2">
        <span id={kindsId} className="text-sm font-semibold">
          Kinds
        </span>
        <div
          role="group"
          aria-labelledby={kindsId}
          className="flex flex-wrap gap-2"
          data-testid="suggest-kinds"
        >
          {kinds.map((kind, index) => {
            const noteId = `${kindsId}-note-${index}`;
            return (
              <span key={kind.kind} className="inline-flex flex-col gap-0.5">
                <Pill
                  pressed={choices.kinds.includes(kind.kind)}
                  off={kind.over}
                  onClick={() =>
                    onChange({
                      kinds: choices.kinds.includes(kind.kind)
                        ? choices.kinds.filter((each) => each !== kind.kind)
                        : [...choices.kinds, kind.kind],
                    })
                  }
                  {...(kind.over ? { describedBy: noteId } : {})}
                >
                  {kind.kind}
                </Pill>
                {kind.over && (
                  <span
                    id={noteId}
                    className="px-1 text-xs text-muted-foreground"
                  >
                    Needs {kind.needs} {noun}; left out.
                  </span>
                )}
              </span>
            );
          })}
        </div>
        <p className="text-sm text-muted-foreground">
          A count (“fish twice”) is held to; “lots of greens” is weighed.
        </p>
      </div>

      <Check
        checked={choices.weeknight}
        onChange={(weeknight) => onChange({ weeknight })}
        testId="suggest-weeknight"
        note="45 minutes or less, by the recipe's times."
      >
        Weeknight
      </Check>

      <WishList
        wishes={choices.wishes}
        onChange={(wishes) => onChange({ wishes })}
        counts={wishCounts}
      />
    </section>
  );
}
