"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  saveInventoryChanges,
  saveInventoryDay,
} from "recipe-editor/controller/actions/inventory";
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
import type { SavedInventoryProps } from "recipe-website-common/components/MakePage/SavedInventory";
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
import {
  isKept,
  useAwayAdds,
} from "recipe-website-common/context/AwayAddsContext";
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
import {
  shelfAfter,
  type Shelf,
  type ShelfPatch,
} from "recipe-website-common/util/shelfAfter";
import { parseTimeZone } from "recipe-website-common/util/timeZone";
import { PartyPlanner } from "../drinkParty/PartyPlanner";
import { RoundMaker } from "../drinkRound/RoundMaker";
import type { Mine } from "./mine";
import { MineView } from "./MinePages";
import type { BookPage } from "./pages";
import { useMineNow } from "./useMineNow";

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

/** The list saved in the editor, as this device keeps it: a change waits. */
function useSavedShelf(
  library: Library,
  mine: Mine | undefined,
): SavedInventoryProps | undefined {
  const now = useMineNow(library, mine);
  const adds = useAwayAdds();
  /* As the last press left it: what waits reaches the page a moment later. */
  const held = useRef<Shelf>(undefined);
  const onHand = now?.onHand;
  const today = now?.today ?? "";
  useEffect(() => {
    held.current = onHand;
  }, [onHand]);
  return useMemo(() => {
    if (!onHand || !adds) return undefined;
    const keep = async <T,>(
      patch: ShelfPatch,
      send: (id: string) => Promise<T>,
    ): Promise<T | Shelf> => {
      const answer = await adds.through({ kind: "shelf", ...patch }, send);
      if (!isKept(answer)) return answer;
      const next = shelfAfter(held.current ?? onHand, patch, today);
      held.current = next;
      return next;
    };
    return {
      items: onHand.items,
      missing: onHand.missing,
      save: (diff) => keep(diff, (id) => saveInventoryChanges(diff, id)),
      days: {
        since: onHand.since,
        today,
        setDay: (item, day = today) =>
          keep({ day: { item, day } }, (id) => saveInventoryDay(item, day, id)),
      },
    };
  }, [onHand, adds, today]);
}

function MakeAway({
  library,
  mine,
}: {
  library: Library;
  mine: Mine | undefined;
}) {
  useTitle("What can I make");
  const saved = useSavedShelf(library, mine);
  const tags = useMemo(() => libraryTagOptions(library), [library]);
  const asked = useSearchParams().getAll(ASK_SCOPE_PARAM);
  return (
    <PageMain>
      <PageSection grow maxWidth="none" className="mx-auto max-w-7xl">
        {!saved && (
          <p
            className="mb-4 text-sm text-muted-foreground"
            data-testid="make-away"
          >
            This counts from the list on this device. The one saved in the
            editor opens when it’s back.
          </p>
        )}
        <MakePage
          tags={tags}
          {...(saved ? { saved } : {})}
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

export function BookPageView({
  library,
  mine,
  page,
}: {
  library: Library;
  mine: Mine | undefined;
  page: BookPage;
}) {
  switch (page.kind) {
    case "make":
      return <MakeAway library={library} mine={mine} />;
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
    default:
      return <MineView library={library} mine={mine} page={page} />;
  }
}
