"use client";

import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { ListFilter } from "lucide-react";
import { useSearch } from "./SearchContext";
import { CorrectionNote } from "./CorrectionNote";
import { EmptyState } from "../EmptyState";
import { SearchSkeleton } from "./SearchSkeleton";
import { GroupRail } from "./GroupRail";
import { GroupResults } from "./GroupResults";
import { RecentSearches } from "./RecentSearches";
import { QueryChips } from "./QueryChips";
import { SearchTicker } from "./SearchTicker";
import { NarrowColumn, hasNarrowRows } from "./NarrowColumn";
import {
  KindBands,
  NO_RESULTS_ID,
  NoResults,
  ResultGrid,
  SeasonBands,
  TEXT_BAND_ID,
  TermCard,
  TextBand,
  type CardContext,
  type FocusTarget,
} from "./SearchBands";
import { SEARCH_MARKS } from "./SearchCard";
import { useFacetModel } from "./useFacetModel";
import { useTextSearch, useTextSearchOn } from "./useTextSearch";
import { kindBands, queryWords, seasonBands, subjectOf } from "./searchView";
import { countFilterTerms } from "./queryLanguage";
import { countFacets, queryKind } from "../../util/facets";
import { localDay } from "../../util/holidays";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@discontent/component-library/components/ui/sheet";
import { RecipeSort, RecipeSortControl, useSortedRecipes } from "../RecipeSort";
import { useIsOwner } from "../AppLayout/OwnerContext";
import {
  SELECT_SLUG_ATTR,
  SearchSelectProvider,
  SelectToggle,
  useSelectionState,
  type SearchSelectCard,
} from "./searchSelectContext";
import type { SelectToGroup } from "./SearchSelect";
import { groupNameFromQuery, keepExisting, toggleSlug } from "./selection";

/* The bar and its dialog load when Select is first turned on (65j). */
const SelectBar = lazy(() =>
  import("./SearchSelect").then((module) => ({ default: module.SelectBar })),
);

/**
 * `/search` below the field (43s, canvas B "Sorted by what it is"): the
 * ticker and sort, the query's chips, the idle browse rails, then two
 * columns — **Narrow** on the left (a sheet on a phone) and the answer on
 * the right:
 *
 * - a `tag:` query opens on its term (`TermCard`), then bands by date when
 *   its results fall into holidays or collections (`SeasonBands`);
 * - results of both kinds, with no Kind chosen, band into Drinks and Food
 *   (`KindBands`);
 * - anything else is one grid, revealed sixty at a time.
 *
 * With "Also look in steps and notes" on (71a), what only those found is a
 * band under all of it (`TextBand`).
 *
 * Every layout is a partition of `displayedRecipes` in its order (sorted by
 * the Sort control), so what the engine ranks and the filter keeps is
 * exactly what it was (42s's parity contract).
 */
export function SearchResultsPage({
  select,
}: {
  /**
   * 65j: Select mode's writes and the groups to add to — the editor's page
   * passes them for a signed-in owner; the export never does.
   */
  select?: SelectToGroup;
} = {}) {
  const {
    query,
    parsedQuery,
    displayedRecipes: asTyped,
    correction: closest,
    allRecipes,
    isSearching,
    status,
    error,
    retry,
    recordSearch,
  } = useSearch();
  const model = useFacetModel();
  const filterCount = countFilterTerms(parsedQuery.filter);
  const [sort, setSort] = useState<RecipeSort>("relevance");
  /*
   * 71a: recipes only their steps or notes match. The page's results are
   * the engine's and these together (the count, Narrow and Select read
   * both); the layouts below draw them apart. A recipe the engine ranked on
   * some of the words moves to the band when a step holds the rest.
   */
  const [textOn, setTextOn] = useTextSearchOn();
  const typedText = useTextSearch(textOn);
  /*
   * A typo's search shows the book's closest word instead, under a note —
   * unless the steps or notes say the word as typed, or are still to be read.
   */
  const correction =
    typedText.loading || typedText.found?.size ? undefined : closest;
  const correctedText = useTextSearch(
    textOn && !!correction,
    correction?.text ?? "",
  );
  const text = correction ? correctedText : typedText;
  const displayedRecipes = correction?.recipes ?? asTyped;
  const shownText = correction?.text ?? parsedQuery.text;
  const shownQuery = correction?.query ?? query;
  const textToggle = useRef<HTMLButtonElement>(null);
  const found = text.found?.size ? text.found : undefined;
  const results = useMemo(() => {
    if (!found || !displayedRecipes) return displayedRecipes;
    const shown = new Set(displayedRecipes.map((recipe) => recipe.slug));
    return [
      ...displayedRecipes,
      ...allRecipes.filter(({ slug }) => found.has(slug) && !shown.has(slug)),
    ];
  }, [found, displayedRecipes, allRecipes]);
  const sortedRecipes = useSortedRecipes(results, sort);
  const { indexed, inText } = useMemo(() => {
    if (!found || !sortedRecipes) {
      return { indexed: sortedRecipes, inText: [] };
    }
    const inText = sortedRecipes.filter(({ slug }) => found.has(slug));
    if (sort === "relevance") {
      /* The words together in one step before the words apart. */
      const apart = ({ slug }: { slug: string }) =>
        found.get(slug)?.phrase ? 0 : 1;
      inText.sort((a, b) => apart(a) - apart(b));
    }
    return {
      indexed: sortedRecipes.filter(({ slug }) => !found.has(slug)),
      inText,
    };
  }, [found, sortedRecipes, sort]);
  const [narrowOpen, setNarrowOpen] = useState(false);
  const owner = useIsOwner();
  const selectable = !!select && owner;
  const [selection, setSelection] = useSelectionState(selectable, query);

  const counts = useMemo(
    () => countFacets(model, sortedRecipes ?? []),
    [model, sortedRecipes],
  );
  const corpus = useMemo(
    () => countFacets(model, allRecipes),
    [model, allRecipes],
  );
  const subject = useMemo(() => subjectOf(model, query), [model, query]);
  const words = useMemo(() => queryWords(shownText), [shownText]);
  /* The layouts, once per results (the reveal and the sheet re-render). */
  const layout = useMemo(() => {
    if (!indexed || indexed.length === 0) return undefined;
    const seasons = subject
      ? seasonBands(model, indexed, subject, localDay(new Date()))
      : undefined;
    const kinds =
      !seasons && queryKind(model, query) === undefined
        ? kindBands(model, indexed)
        : undefined;
    return { seasons, kinds };
  }, [model, indexed, subject, query]);

  /*
   * A band's "All N" and the term card's Narrower chips rewrite the query
   * and go with the layout they sat in; focus then moves to the term card's
   * name (when there is one) or the first result, after the render that
   * shows the new query (43s review).
   */
  const mainRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ target: FocusTarget; from: string } | null>(
    null,
  );
  /* "Search for … anyway" goes with its note: focus moves to what it found. */
  const focusNothing = useRef(false);
  useEffect(() => {
    if (!focusNothing.current) return;
    const heading = mainRef.current?.querySelector<HTMLElement>(
      `#${NO_RESULTS_ID}`,
    );
    if (!heading) return;
    focusNothing.current = false;
    heading.focus();
  });
  useEffect(() => {
    const press = pendingFocus.current;
    if (!press || press.from === query) return;
    pendingFocus.current = null;
    const root = mainRef.current;
    const term =
      press.target === "term"
        ? root?.querySelector<HTMLElement>("#search-term-name")
        : null;
    (term ?? root?.querySelector<HTMLElement>("[data-card-grid] a"))?.focus();
  });

  /*
   * 71d: a changed search keeps every pick, so a set can be gathered over
   * several; the bar says how many it doesn't show. Only a pick that is no
   * recipe any more goes, once the corpus is in to tell.
   */
  const corpusReady = status === "success" && allRecipes.length > 0;
  useEffect(() => {
    if (!selectable || !corpusReady) return;
    const corpus = new Set(allRecipes.map((recipe) => recipe.slug));
    setSelection((current) => {
      const slugs = keepExisting(current.slugs, corpus);
      return slugs === current.slugs ? current : { ...current, slugs };
    });
  }, [selectable, corpusReady, allRecipes, setSelection]);

  const selectCard = useMemo((): SearchSelectCard | undefined => {
    if (!selectable) return undefined;
    const picked = new Set(selection.slugs);
    return {
      active: selection.active,
      isPicked: (slug) => picked.has(slug),
      toggle: (slug) =>
        setSelection((current) => ({
          ...current,
          slugs: toggleSlug(current.slugs, slug),
        })),
      start: (slug) =>
        setSelection((current) => ({
          active: true,
          slugs: current.slugs.includes(slug)
            ? current.slugs
            : [...current.slugs, slug],
        })),
    };
  }, [selectable, selection, setSelection]);

  if (status === "error") {
    return (
      <EmptyState
        title="Search is unavailable"
        message={error?.message || "Something went wrong loading recipes."}
        action={
          <Button type="button" onClick={retry}>
            Try again
          </Button>
        }
      />
    );
  }

  const hasFilter = !!query;
  const total = sortedRecipes?.length;
  const card: CardContext = {
    model,
    // The *free text*, never the raw query: `tag:dessert` must not go on to
    // <mark> the word "dessert" inside names and descriptions.
    highlightQuery: shownText,
    words,
    // Opening a result is a commit: the query clearly worked, so it earns
    // its place in RECENT (typing alone never does) — as the book spells it.
    onOpen: () => recordSearch(shownQuery),
    focusAfter: (target) => {
      pendingFocus.current = { target, from: query };
    },
  };
  // Changing the query or the sort starts the reveal over.
  const revealKey = `${query}|${sort}`;
  const hasResults = !!sortedRecipes && sortedRecipes.length > 0;

  let body;
  if (isSearching) {
    body = <SearchSkeleton />;
  } else if (!sortedRecipes || !indexed || sortedRecipes.length === 0) {
    /* Not "nothing mentions it" while the steps are still to be read. */
    body = text.loading ? (
      <SearchSkeleton />
    ) : hasFilter ? (
      <NoResults
        model={model}
        text={parsedQuery.text}
        query={query}
        corpusSize={allRecipes.length}
        textRead={textOn && !text.failed}
        onReadText={
          textOn
            ? undefined
            : () => {
                setTextOn(true);
                /* The button goes; the switch it stands for stays. */
                textToggle.current?.focus();
              }
        }
      />
    ) : null;
  } else {
    const { seasons, kinds } = layout ?? {};
    const main = seasons ? (
      <SeasonBands
        bands={seasons.bands}
        rest={seasons.rest}
        card={card}
        revealKey={revealKey}
      />
    ) : kinds ? (
      <KindBands bands={kinds} card={card} />
    ) : indexed.length > 0 ? (
      <ResultGrid key={revealKey} recipes={indexed} card={card} />
    ) : null;
    body = (
      <>
        {main}
        {inText.length > 0 && (
          <TextBand
            recipes={inText}
            card={{ ...card, found }}
            revealKey={revealKey}
          />
        )}
      </>
    );
  }

  const narrow =
    hasResults && hasNarrowRows(model, counts, query) ? (
      <NarrowColumn model={model} counts={counts} recipes={sortedRecipes} />
    ) : null;

  const page = (
    <div className={SEARCH_MARKS}>
      {correction && !isSearching && (
        <CorrectionNote
          correction={correction}
          textRead={textOn && !text.failed}
          onAsTyped={() => {
            focusNothing.current = true;
          }}
        />
      )}
      <div className="my-2 flex flex-row flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <SearchTicker
            count={total}
            query={shownQuery}
            filterCount={filterCount}
            isSearching={isSearching}
            kinds={
              hasResults && !isSearching && counts.kinds.drinks > 0
                ? counts.kinds
                : undefined
            }
          />
        </div>
        {narrow && (
          <Sheet open={narrowOpen} onOpenChange={setNarrowOpen}>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 lg:hidden"
              >
                <ListFilter aria-hidden />
                Narrow
              </Button>
            </SheetTrigger>
            <SheetContent
              side="bottom"
              /* `pt-12`: the column's head ("Clear tags") clears the
                 sheet's 16 px close button by its 24 px spacing (2.5.8). */
              className="max-h-[85vh] overflow-y-auto rounded-t-xl p-4 pt-12"
            >
              <SheetTitle className="sr-only">Narrow these results</SheetTitle>
              {narrow}
            </SheetContent>
          </Sheet>
        )}
        {selectable && (hasResults || selection.active) && (
          <SelectToggle
            active={selection.active}
            onToggle={() =>
              setSelection((current) =>
                current.active
                  ? { active: false, slugs: [] }
                  : { active: true, slugs: [] },
              )
            }
          />
        )}
        <RecipeSortControl value={sort} onChange={setSort} />
      </div>
      {/* 71a: only beside words to look for; `tag:` alone reads no steps. */}
      {parsedQuery.text.trim() && (
        <div className="flex flex-wrap items-center gap-x-4 text-sm">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
            <Checkbox
              ref={textToggle}
              checked={textOn}
              onCheckedChange={(next) => setTextOn(next === true)}
              data-testid="search-text-toggle"
            />
            Also look in steps and notes
          </label>
          {text.failed ? (
            <span role="status" className="text-muted-foreground">
              Steps and notes didn&apos;t load.{" "}
              <button
                type="button"
                onClick={text.retry}
                className="min-h-6 underline underline-offset-2 hover:text-foreground"
              >
                Try again
              </button>
            </span>
          ) : text.loading ? (
            <span role="status" className="text-muted-foreground">
              Reading steps and notes…
            </span>
          ) : (
            indexed &&
            indexed.length > 0 &&
            inText.length > 0 &&
            !isSearching && (
              <button
                type="button"
                data-testid="search-text-jump"
                onClick={() => {
                  const heading = document.getElementById(TEXT_BAND_ID);
                  heading?.focus({ preventScroll: true });
                  heading?.scrollIntoView();
                }}
                className="min-h-11 font-medium text-primary underline-offset-4 hover:underline"
              >
                {inText.length} in steps and notes
              </button>
            )
          )}
        </div>
      )}
      {/* One chip per typed term — nothing at all for a plain search. */}
      <QueryChips />
      {/* Idle: recents and the group rail are the browse affordance; groups
          lead, being destinations rather than filters. */}
      {!hasFilter && <RecentSearches />}
      {!hasFilter && <GroupRail />}
      <div className="mt-3 lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        {/* Not while the sheet holds the column: one Narrow at a time. */}
        {narrow && !narrowOpen && (
          <aside
            aria-label="Narrow these results"
            className="hidden pr-1 lg:block"
          >
            {narrow}
          </aside>
        )}
        <div
          ref={mainRef}
          className={
            narrow
              ? "flex min-w-0 flex-col gap-6"
              : "flex min-w-0 flex-col gap-6 lg:col-span-2"
          }
        >
          {/* Matching groups sit above the results; the ticker counts recipes. */}
          <GroupResults correction={correction} />
          {subject && hasResults && !isSearching && (
            <TermCard
              model={model}
              slug={subject}
              counts={counts}
              corpus={corpus}
              focusAfter={card.focusAfter}
            />
          )}
          {body}
        </div>
      </div>
      {select && selectCard?.active && (
        <Suspense fallback={null}>
          <SelectBar
            select={select}
            slugs={selection.slugs}
            setSlugs={(next) =>
              setSelection((current) => ({
                ...current,
                slugs: next(current.slugs),
              }))
            }
            onPage={() =>
              Array.from(
                mainRef.current?.querySelectorAll<HTMLElement>(
                  `[${SELECT_SLUG_ATTR}]`,
                ) ?? [],
                (card) => card.getAttribute(SELECT_SLUG_ATTR) ?? "",
              ).filter(Boolean)
            }
            results={(sortedRecipes ?? []).map((recipe) => recipe.slug)}
            settled={!!sortedRecipes && !isSearching && !text.loading}
            names={
              new Map(allRecipes.map((recipe) => [recipe.slug, recipe.name]))
            }
            defaultName={groupNameFromQuery(
              shownText,
              subject ? model.terms.get(subject)?.label : undefined,
            )}
          />
        </Suspense>
      )}
    </div>
  );
  return selectCard ? (
    <SearchSelectProvider value={selectCard}>{page}</SearchSelectProvider>
  ) : (
    page
  );
}
