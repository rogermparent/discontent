import type { ReactNode } from "react";
import type { GroupListEntry } from "../../controller/groupPaginationConfig";
import type { HomepageFacet } from "../../controller/homepageFacets";
import type { HomepageIntent } from "../../controller/homepageIntents";
import type { DayPlan } from "../../controller/homepagePlans";
import type { FreshBatch, FreshCuisine } from "../../controller/homepageFresh";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { BrowseChips } from "./BrowseChips";
import { BrowseTerms } from "./BrowseTerms";
import { featuredRows, type FeaturedStripEntry } from "./FeaturedPanel";
import { Feasts, type FeastView, type PlanView } from "./Feasts";
import { HomeDayProvider } from "./HomeDay";
import { HomeIntro } from "./HomeIntro";
import { HomeRail } from "./HomeRail";
import { NewInCollection, type NewRecipe } from "./NewInCollection";
import { HomeLookBack, type AskedPlan } from "./HomeLookBack";
import { HomePrep } from "./HomePrep";
import { PlanPanel, type PlanLine } from "./PlanPanel";
import type { PlanTask } from "../PlanPrep";

/**
 * The homepage — canvas B (48e; `agent-epic-48.md`), quieter since 66a
 * (Roger, 2026-12-18: "a bit busy above the fold"): Tonight and the Make
 * tile left for the Suggestions page, and the band goes straight to what
 * you are getting ready for, then shows what's new:
 *
 * - **The band:** the date and the days to the next holiday, "What are you
 *   making?", the search field (with Ask for a signed-in editor with a
 *   model) and the intents as `tag:` chips; for the editor, "Waiting on
 *   you (N)" beside the date.
 * - **Start this today**, for the editor, on a day a plan has something to
 *   start: a thaw, a marinade, a dough's chill (`HomePrep`).
 * - **"How did Christmas 2026 go?"**, for the editor, for two weeks after a
 *   holiday with a plan (`HomeLookBack`).
 * - **The calendar:** dated plans and holidays in date order — **Next up**
 *   the next holiday as its menu by course; **Then** the two after it and
 *   the dated plans among them. Each holiday lists its plans, this
 *   year's first, a later year's marked, then the past (67a).
 * - **New in the collection** by batch and cuisine, beside **On the plan**
 *   and **Featured**; then **Browse** as one index line.
 *
 * On a phone it is one column in the same order. Every value arrives as a
 * prop — the route does all the reading — and what depends on the reader's
 * day (the date, the next holiday, the plans to come, which recipe shows where)
 * is worked out in the browser (`HomeDayProvider`), so both apps render the
 * same page and the static export never shows a build day's answer.
 */
export default function Homepage({
  intents,
  recipeCount,
  serverDay,
  ask,
  waiting,
  feasts,
  plans,
  datedPlans,
  names,
  thumbs,
  cards,
  featured,
  featuredLimit,
  plan,
  planLines,
  showShopping = false,
  prep = [],
  howItWent = [],
  recipes,
  batches,
  cuisines,
  freshLimit,
  moreRecipes,
  facets,
  tags,
}: {
  intents: HomepageIntent[];
  recipeCount: number;
  /** The server's day, `YYYY-MM-DD`, for the first render. */
  serverDay: string;
  /** Editor only: the search field with Ask (`HomeAsk`). */
  ask?: (field: ReactNode) => ReactNode;
  /**
   * Editor only (66a): "Waiting on you (N)", beside the date — what is left
   * of 65f's "Ask the curator" field, whose job the search bar's Ask took.
   */
  waiting?: ReactNode;
  feasts: FeastView[];
  /** 66a: every plan the page may show, by slug. */
  plans: Record<string, PlanView>;
  /** 66a: the dated plans' spans and holidays, for the day to place. */
  datedPlans: DayPlan[];
  /** Recipe names by slug, for the holidays' recipes. */
  names: Record<string, string>;
  /** Small pictures by recipe slug, rendered on the server. */
  thumbs: Record<string, ReactNode>;
  /** Larger pictures (the course cards), by recipe slug. */
  cards: Record<string, ReactNode>;
  /** Features, newest first (22g): enough that `featuredLimit` remain. */
  featured: FeaturedStripEntry[];
  featuredLimit: number;
  /** The newest group, if there is one. */
  plan?: GroupListEntry;
  /** Its lines, resolved; `undefined` when the record could not be read. */
  planLines?: PlanLine[];
  /** A signed-in editor: the plan panels link the shopping list. */
  showShopping?: boolean;
  /** Editor only: the plans' make-ahead work around the server's day. */
  prep?: PlanTask[];
  /** Editor only (72b): the holidays' plans just over, not looked back on. */
  howItWent?: AskedPlan[];
  /** New in the collection's candidates, newest first. */
  recipes: NewRecipe[];
  batches: FreshBatch[];
  cuisines: FreshCuisine[];
  freshLimit: number;
  moreRecipes: boolean;
  /** The tag vocabulary's facet roots, ordered (`homepageFacets`). */
  facets: HomepageFacet[];
  /** Flat tag labels for the fallback chips, when `facets` is empty. */
  tags: string[];
}) {
  const rows = featuredRows(featured);
  const holidayLabels = Object.fromEntries(
    feasts.map((feast) => [feast.slug, feast.label]),
  );
  const intro = (
    <HomeIntro
      intents={intents}
      recipeCount={recipeCount}
      ask={ask}
      waiting={waiting}
      holidayLabels={holidayLabels}
    />
  );
  return (
    <PageMain>
      <PageSection
        maxWidth="none"
        className="mx-auto flex max-w-6xl flex-col pt-6 pb-14 sm:pt-9"
      >
        <HomeDayProvider
          serverDay={serverDay}
          feasts={feasts.map((feast) => ({
            slug: feast.slug,
            rule: feast.rule,
            cards: feast.cards.map((card) => ({
              slug: card.slug,
              picks: card.picks,
            })),
            top: feast.top,
            plans: feast.plans,
          }))}
          planViews={plans}
          plans={datedPlans}
          featured={rows.map(({ key, holiday, recipe, group, dangling }) => ({
            key,
            ...(holiday ? { holiday } : {}),
            ...(recipe ? { recipe } : {}),
            ...(group ? { group } : {}),
            ...(dangling ? { dangling } : {}),
          }))}
          featuredLimit={featuredLimit}
          {...(plan ? { planGroup: plan.slug } : {})}
          fresh={recipes.map((recipe) => recipe.slug)}
          freshLimit={freshLimit}
          thumbs={thumbs}
          cards={cards}
          names={names}
        >
          <div className="flex flex-col gap-10 lg:gap-12">
            {prep.length > 0 || howItWent.length > 0 ? (
              <div className="flex flex-col gap-6">
                {intro}
                <HomeLookBack plans={howItWent} />
                <HomePrep prep={prep} />
              </div>
            ) : (
              intro
            )}
            <Feasts feasts={feasts} plans={plans} showShopping={showShopping} />
            <div className="flex flex-col gap-10 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
              <NewInCollection
                recipes={recipes}
                batches={batches}
                cuisines={cuisines}
                limit={freshLimit}
                recipeCount={recipeCount}
                moreRecipes={moreRecipes}
              />
              <HomeRail
                plan={
                  plan ? (
                    <PlanPanel
                      plan={plan}
                      lines={planLines}
                      showShopping={showShopping}
                    />
                  ) : null
                }
                rows={rows}
                limit={featuredLimit}
                className="flex min-w-0 flex-col gap-4"
              />
            </div>
            {facets.length > 0 ? (
              <BrowseTerms facets={facets} />
            ) : (
              <BrowseChips tags={tags} />
            )}
          </div>
        </HomeDayProvider>
      </PageSection>
    </PageMain>
  );
}
