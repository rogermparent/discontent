"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { addToShoppingList } from "recipe-editor/controller/actions/shopping";
import { ASK_SCOPE_PARAM } from "recipe-editor/controller/ask/urls";
import { ComparePage } from "recipe-website-common/components/ComparePage";
import { InSeasonView } from "recipe-website-common/components/InSeason/View";
import {
  NotHere,
  useMoved,
  useTitle,
} from "recipe-website-common/components/LibraryPages/recipeAndPlan";
import { AwayPhoto } from "recipe-website-common/components/LibraryPages/photos";
import { RecipeCardPlaceholder } from "recipe-website-common/components/List/shared";
import { MakePage } from "recipe-website-common/components/MakePage";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import {
  NoYears,
  YEAR_PHOTO,
  YearReview,
  type YearPhoto,
} from "recipe-website-common/components/YearReview";
import {
  yearHref,
  yearTitle,
} from "recipe-website-common/components/YearReview/shared";
import {
  libraryCompareSides,
  libraryCurrentYear,
  libraryDrinkChoices,
  libraryDrinkParty,
  libraryDrinkRound,
  libraryInSeason,
  libraryTagOptions,
  libraryYear,
} from "recipe-website-common/library/book";
import type { Library } from "recipe-website-common/library/library";
import { awaySettings } from "recipe-website-common/state/kinds";
import { useAppState } from "recipe-website-common/state/useAppState";
import {
  COMPARE_PARAM,
  compareSlugs,
} from "recipe-website-common/util/compareRecipes";
import {
  DEFAULT_REGION,
  parseRegion,
} from "recipe-website-common/util/produceSeasons";
import { parseTimeZone } from "recipe-website-common/util/timeZone";
import { PartyPlanner } from "../drinkParty/PartyPlanner";
import { RoundMaker } from "../drinkRound/RoundMaker";
import type { BookPage } from "./pages";

/*
 * 72a: the editor's pages made from every recipe, drawn from the library with
 * its own components. What they keep in this browser (a round, a party, what's
 * on hand) is where it always is. The library is kept for a signed-in owner
 * alone, so the pages that ask for a sign-in ask nothing here.
 */

const WIDE = "mx-auto max-w-6xl pb-12";

function Wide({ children }: { children: ReactNode }) {
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className={WIDE}>
        {children}
      </PageSection>
    </PageMain>
  );
}

function MakeAway({ library }: { library: Library }) {
  useTitle("What can I make");
  const tags = useMemo(() => libraryTagOptions(library), [library]);
  const asked = useSearchParams().getAll(ASK_SCOPE_PARAM);
  return (
    <PageMain>
      <PageSection grow maxWidth="none" className="mx-auto max-w-7xl">
        <p
          className="mb-4 text-sm text-muted-foreground"
          data-testid="make-away"
        >
          This counts from the list on this device. The one saved in the editor
          opens when it’s back.
        </p>
        <MakePage
          tags={tags}
          {...(asked.length > 0 ? { askScope: asked } : {})}
        />
      </PageSection>
    </PageMain>
  );
}

function InSeasonAway({ library }: { library: Library }) {
  useTitle("In season");
  const [settings] = useAppState(awaySettings);
  const region = parseRegion(settings?.region) ?? DEFAULT_REGION;
  const items = useMemo(
    () => libraryInSeason(library, region),
    [library, region],
  );
  return <InSeasonView region={region} items={items} canChange={false} />;
}

function CompareAway({ library }: { library: Library }) {
  useTitle("Compare recipes");
  const link = useSearchParams().get(COMPARE_PARAM);
  const read = useMemo(
    () => libraryCompareSides(library, compareSlugs(link)),
    [library, link],
  );
  return (
    <Wide>
      <ComparePage read={read} inBrowser />
    </Wide>
  );
}

const Photo: YearPhoto = ({ recipe: { slug, name, image } }) => {
  const placeholder = <RecipeCardPlaceholder name={name} />;
  return image ? (
    <AwayPhoto
      of="recipe"
      slug={slug}
      image={image}
      {...YEAR_PHOTO}
      fallback={placeholder}
    />
  ) : (
    placeholder
  );
};

function YearAway({ library, year }: { library: Library; year?: number }) {
  const [now] = useState(() => Date.now());
  const [settings] = useAppState(awaySettings);
  const timeZone = parseTimeZone(settings?.timeZone);
  const shown = year ?? libraryCurrentYear(library, now, timeZone);
  const page = useMemo(
    () =>
      shown === undefined ? null : libraryYear(library, shown, now, timeZone),
    [library, shown, now, timeZone],
  );
  useTitle(shown === undefined ? "The year in the kitchen" : yearTitle(shown));
  useMoved(
    year === undefined && shown !== undefined ? yearHref(shown) : undefined,
  );
  if (shown === undefined) return <NoYears />;
  return page ? (
    <YearReview {...page} Photo={Photo} />
  ) : (
    <NotHere what="year" />
  );
}

function RoundAway({ library }: { library: Library }) {
  useTitle("Mix a round");
  const choices = useMemo(() => libraryDrinkChoices(library), [library]);
  const drinks = useMemo(() => libraryDrinkRound(library), [library]);
  return (
    <Wide>
      <RoundMaker choices={choices} drinks={drinks} />
    </Wide>
  );
}

function PartyAway({ library }: { library: Library }) {
  useTitle("Drinks for a party");
  const choices = useMemo(() => libraryDrinkChoices(library), [library]);
  const party = useMemo(() => libraryDrinkParty(library), [library]);
  return (
    <Wide>
      <PartyPlanner choices={choices} {...party} add={addToShoppingList} />
    </Wide>
  );
}

export function BookView({
  library,
  page,
}: {
  library: Library;
  page: BookPage;
}) {
  switch (page.kind) {
    case "make":
      return <MakeAway library={library} />;
    case "in-season":
      return <InSeasonAway library={library} />;
    case "compare":
      return <CompareAway library={library} />;
    case "year":
      return <YearAway library={library} year={page.year} />;
    case "round":
      return <RoundAway library={library} />;
    case "party":
      return <PartyAway library={library} />;
  }
}
