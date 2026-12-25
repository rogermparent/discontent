"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Markdown from "@discontent/component-library/components/Markdown";
import { Button } from "@discontent/component-library/components/ui/button";
import ClientRecipeList, {
  ClientListItem,
} from "recipe-website-common/components/ClientList";
import { DrinksPage } from "recipe-website-common/components/DrinksPage";
import { EmptyState } from "recipe-website-common/components/EmptyState";
import { PlanPage } from "recipe-website-common/components/GroupDetailPage/PlanPage";
import { Almanac } from "recipe-website-common/components/HolidaysPage/Almanac";
import {
  HolidayMenuFromUrl,
  type HolidayMenuProps,
} from "recipe-website-common/components/HolidaysPage/HolidayMenu";
import { Monogram } from "recipe-website-common/components/Homepage/Monogram";
import {
  RecipeCardPlaceholder,
  RecipeGrid,
  cardTime,
  recipeCardImageClassName,
} from "recipe-website-common/components/List/shared";
import { MAKE_KINDS } from "recipe-website-common/components/MakePage/kinds";
import {
  PageActions,
  PageHeading,
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { TagBoard } from "recipe-website-common/components/TagPage/Board";
import { TermRecipes } from "recipe-website-common/components/TagPage/TermRecipes";
import { AppearsInList } from "recipe-website-common/components/View/AppearsInList";
import { RecipeViewBody } from "recipe-website-common/components/View/Body";
import type { GroupListEntry } from "recipe-website-common/controller/groupPaginationConfig";
import {
  MENU_LEAD_CARDS,
  recipesOfKind,
  type HolidayEntry,
} from "recipe-website-common/controller/holidaysPage";
import {
  TERM_NARROW_ROW_LIMIT,
  plural,
  spelledTagQuery,
} from "recipe-website-common/controller/tagBoardPage";
import type { TermPageData } from "recipe-website-common/controller/tagVocabulary";
import type { Library } from "recipe-website-common/library/library";
import {
  findGroup,
  findRecipe,
  groupAppearsIn,
  libraryAlmanac,
  libraryDrinks,
  libraryFacetTerms,
  libraryFeatures,
  libraryGroups,
  libraryHoliday,
  libraryPlan,
  libraryRecipes,
  libraryTagBoard,
  libraryTerm,
  recipeAppearsIn,
} from "recipe-website-common/library/views";
import { groupCountLabel } from "recipe-website-common/util/groupCountLabel";
import { groupKindLabel } from "recipe-website-common/util/groupKindLabel";
import { dayKey, localDay } from "recipe-website-common/util/holidays";
import type { PlanPageData } from "recipe-website-common/util/planPage";
import { addRecipeToGroup } from "recipe-editor/controller/actions/groups";
import { addToShoppingList } from "recipe-editor/controller/actions/shopping";
import { GroupPicker } from "recipe-website-common/components/GroupPicker";
import {
  AddGroupToShopping,
  AddRecipeToShopping,
} from "recipe-website-common/components/ShoppingPage/AddToShopping";
import { useAwayAdds } from "recipe-website-common/context/AwayAddsContext";
import { CookedLog, MadeItAfterCooking } from "../cooked/MadeIt";
import { OutboxView } from "../outbox/OutboxView";
import { TakeWithMe } from "../taken/TakeWithMe";
import { groupChoicesFrom } from "./groupChoices";
import type { AwayPage } from "./pages";
import { AwayPhoto, useRecipePhoto } from "./photos";

/*
 * 72a: the editor's pages, drawn in the browser from the library, with the
 * components the server's pages use. What a page changes in the editor (edit,
 * delete, plan) is not here: `AwayBar` says so once. Adding to a list or a
 * plan and "Made it" are: they wait on the device until the editor is back
 * (`docs/away-changes.md`). What it keeps in this browser (the scale, the cook
 * view, ticks, timers, saved recipes) works as ever, in the same places, so
 * nothing is lost either way.
 */

const today = () => dayKey(localDay(new Date()));

function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

/** Nothing at this address in the library. */
function NotHere({ what }: { what: string }) {
  useTitle("Not here");
  return (
    <PageMain>
      <PageSection grow>
        <div data-testid="away-not-here">
          <EmptyState
            title={`This ${what} isn’t in this copy`}
            message="It may be newer than the copy. It opens when the editor is back."
            action={
              <Button asChild variant="outline">
                <Link href="/recipes">All recipes</Link>
              </Button>
            }
          />
        </div>
      </PageSection>
    </PageMain>
  );
}

/** An address that moved: the page's own, with its query. */
function useMoved(to: string | undefined) {
  useEffect(() => {
    if (to && window.location.pathname !== to) {
      window.history.replaceState(null, "", to + window.location.search);
    }
  }, [to]);
}

function RecipeAway({ library, slug }: { library: Library; slug: string }) {
  const found = findRecipe(library, slug);
  useMoved(found && `/recipe/${found.slug}`);
  if (!found) return <NotHere what="recipe" />;
  return <RecipePage key={found.slug} library={library} {...found} />;
}

function RecipePage({
  library,
  slug,
  recipe,
}: {
  library: Library;
} & NonNullable<ReturnType<typeof findRecipe>>) {
  useTitle(recipe.name);
  const photo = useRecipePhoto(slug, recipe.name, recipe.image);
  /* None for a guest: the lists, plans and log are the owner's. */
  const owner = useAwayAdds() !== undefined;
  return (
    <PageMain>
      <PageSection maxWidth="none" className="py-0" grow>
        <RecipeViewBody
          recipe={recipe}
          slug={slug}
          gramsBank={library.grams}
          nutritionBank={library.nutrition}
          tagLabels={library.tree}
          photo={photo}
          appearsIn={<AppearsInList groups={recipeAppearsIn(library, slug)} />}
          {...(owner
            ? {
                ingredientActions: (
                  <AddRecipeToShopping
                    recipe={slug}
                    recipeName={recipe.name}
                    add={addToShoppingList}
                  />
                ),
                /* The log itself is on the editor alone. */
                cookedLog: (
                  <CookedLog recipe={slug} name={recipe.name} entries={[]} />
                ),
                afterCooking: (
                  <MadeItAfterCooking recipe={slug} name={recipe.name} />
                ),
              }
            : {})}
        />
      </PageSection>
      {owner && (
        <PageActions>
          <GroupPicker
            recipe={slug}
            name={recipe.name}
            groups={groupChoicesFrom(library, slug)}
            add={addRecipeToGroup}
          />
        </PageActions>
      )}
    </PageMain>
  );
}

function PlanAway({ library, slug }: { library: Library; slug: string }) {
  const found = findGroup(library, slug);
  const at = found?.slug;
  const owner = useAwayAdds() !== undefined;
  useMoved(at && `/group/${at}`);
  useTitle(found?.group.name ?? "Plan");
  const [plan, setPlan] = useState<{ of: Library; data: PlanPageData }>();
  useEffect(() => {
    if (!at) return;
    let left = false;
    void libraryPlan(library, at)?.then((data) => {
      if (!left) setPlan({ of: library, data });
    });
    return () => {
      left = true;
    };
  }, [library, at]);
  const images = useMemo(() => {
    const made: Record<string, ReactNode> = {};
    const picture = (of: string, name: string, image?: string) => {
      const placeholder = <RecipeCardPlaceholder name={name} />;
      made[of] ??= image ? (
        <AwayPhoto
          of="recipe"
          slug={of}
          image={image}
          alt=""
          width={400}
          height={600}
          sizes="(max-width: 768px) 50vw, 25vw"
          className="h-full w-full object-cover"
          fallback={placeholder}
        />
      ) : (
        placeholder
      );
    };
    for (const row of plan?.data.rows ?? []) {
      if (row.recipe) {
        picture(row.recipe.slug, row.recipe.name, row.recipe.image);
      }
      for (const thumb of row.group?.thumbs ?? []) {
        const name = row.group?.recipes.find((r) => r.slug === thumb.slug);
        picture(thumb.slug, name?.name ?? thumb.slug, thumb.image);
      }
    }
    return made;
  }, [plan]);
  if (!found) return <NotHere what="plan" />;
  if (!plan || plan.data.slug !== at) return <Drawing />;
  const { group } = found;
  return (
    <PageMain>
      <PageSection
        maxWidth="none"
        className="mx-auto w-full max-w-6xl py-0"
        grow
      >
        <PlanPage
          key={at}
          data={plan.data}
          serverDay={today()}
          images={images}
          description={
            group.description ? (
              <Markdown>{group.description}</Markdown>
            ) : undefined
          }
          media={
            group.image ? (
              <div className="relative aspect-[4/3] w-full max-w-sm overflow-hidden rounded-md">
                <AwayPhoto
                  of="plan"
                  slug={found.slug}
                  image={group.image}
                  alt={`Photo of ${group.name}`}
                  width={580}
                  height={450}
                  sizes="(max-width: 640px) 100vw, 24rem"
                  loading="eager"
                  className="absolute inset-0 h-full w-full rounded-md object-cover"
                  fallback={<Monogram label={group.name} />}
                />
              </div>
            ) : undefined
          }
          appearsIn={
            <AppearsInList groups={groupAppearsIn(library, found.slug)} />
          }
          takeAway={owner ? <TakeWithMe slug={found.slug} /> : undefined}
          shoppingPanel={
            owner ? (
              <section
                aria-label="Shopping list"
                className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 text-card-foreground"
              >
                <p className="text-sm text-muted-foreground">
                  Add the whole plan, sub-plans included:
                </p>
                <AddGroupToShopping
                  group={found.slug}
                  name={group.name}
                  add={addToShoppingList}
                />
              </section>
            ) : undefined
          }
        />
      </PageSection>
    </PageMain>
  );
}

/** A holiday's picture: the record's, else its newest recipe photo, else its initial. */
function HolidayPicture({
  entry,
  small = false,
  sizes,
}: {
  entry: Pick<HolidayEntry, "slug" | "label" | "image" | "recipeImage">;
  small?: boolean;
  sizes: string;
}) {
  const monogram = <Monogram label={entry.label} small={small} />;
  const photo = entry.image
    ? { of: "term" as const, slug: entry.slug, image: entry.image }
    : entry.recipeImage
      ? { of: "recipe" as const, ...entry.recipeImage }
      : undefined;
  if (!photo) return monogram;
  return (
    <AwayPhoto
      {...photo}
      alt=""
      width={small ? 96 : 640}
      height={small ? 96 : 480}
      sizes={sizes}
      className="h-full w-full object-cover"
      fallback={monogram}
    />
  );
}

function HolidaysAway({ library }: { library: Library }) {
  useTitle("Holidays");
  const entries = libraryAlmanac(library);
  return (
    <PageMain>
      <div className="mx-auto w-full max-w-6xl px-3 pt-8 pb-16 sm:px-4 sm:pt-12">
        {entries && entries.length > 0 ? (
          <Almanac
            serverDay={today()}
            cards={entries.map(
              ({ image: _image, recipeImage: _recipeImage, ...entry }, i) => ({
                ...entry,
                picture: (
                  <HolidayPicture
                    entry={entries[i]}
                    sizes="(max-width: 768px) 100vw, 33vw"
                  />
                ),
              }),
            )}
          />
        ) : (
          <EmptyState message="No recipes are filed under a holiday yet." />
        )}
      </div>
    </PageMain>
  );
}

function HolidayAway({ library, slug }: { library: Library; slug: string }) {
  const found = libraryHoliday(library, slug);
  const alias = found && "alias" in found ? found.alias : undefined;
  useMoved(alias && `/holidays/${alias}`);
  if (alias) return <HolidayAway library={library} slug={alias} />;
  if (!found || !("menu" in found)) return <NotHere what="holiday" />;
  return <HolidayPage key={slug} library={library} menu={found.menu} />;
}

function HolidayPage({
  library,
  menu,
}: {
  library: Library;
  menu: HolidayMenuProps["menu"];
}) {
  useTitle(menu.label);
  const lead = new Set(
    MAKE_KINDS.flatMap((kind) =>
      recipesOfKind(menu.recipes, kind.id)
        .slice(0, MENU_LEAD_CARDS)
        .map((recipe) => recipe.slug),
    ),
  );
  const pictures = Object.fromEntries(
    menu.recipes
      .filter((recipe) => lead.has(recipe.slug))
      .map(({ slug, name, image }) => {
        const placeholder = <RecipeCardPlaceholder name={name} />;
        return [
          slug,
          image ? (
            <AwayPhoto
              key={slug}
              of="recipe"
              slug={slug}
              image={image}
              alt=""
              width={400}
              height={500}
              sizes="(max-width: 768px) 50vw, 25vw"
              className={recipeCardImageClassName}
              fallback={placeholder}
            />
          ) : (
            placeholder
          ),
        ];
      }),
  );
  return (
    <PageMain>
      <div className="mx-auto w-full max-w-6xl px-3 pt-8 pb-16 sm:px-4 sm:pt-10">
        <HolidayMenuFromUrl
          menu={menu}
          siblings={libraryAlmanac(library) ?? []}
          pictures={pictures}
          serverDay={today()}
          intro={
            menu.description ? (
              <div className="max-w-prose text-lg leading-relaxed">
                <Markdown>{menu.description}</Markdown>
              </div>
            ) : undefined
          }
        />
      </div>
    </PageMain>
  );
}

const WRAP = "mx-auto flex w-full max-w-6xl flex-col px-4";

function TagsAway({ library }: { library: Library }) {
  useTitle("Tags");
  const board = useMemo(() => libraryTagBoard(library), [library]);
  const pictures = useMemo(
    () =>
      Object.fromEntries(
        (libraryAlmanac(library) ?? []).map((entry) => [
          entry.slug,
          <HolidayPicture key={entry.slug} entry={entry} small sizes="48px" />,
        ]),
      ),
    [library],
  );
  return (
    <PageMain>
      <div className={`${WRAP} pt-6 pb-12 lg:pt-8`}>
        <TagBoard data={board} pictures={pictures} serverDay={today()} />
      </div>
    </PageMain>
  );
}

function TagAway({ library, slug }: { library: Library; slug: string }) {
  const found = useMemo(() => libraryTerm(library, slug), [library, slug]);
  const alias = found && "alias" in found ? found.alias : undefined;
  useMoved(alias && `/tags/${alias}`);
  if (alias) return <TagAway library={library} slug={alias} />;
  if (!found || !("term" in found)) return <NotHere what="tag" />;
  return <TagPage key={slug} library={library} term={found.term} />;
}

const LINK =
  "inline-flex min-h-6 items-center underline-offset-4 hover:text-primary hover:underline";

/** A tag's recipes and plans, with its narrower tags: one list, whatever the tag. */
function TagPage({ library, term }: { library: Library; term: TermPageData }) {
  useTitle(term.label);
  const terms = useMemo(() => libraryFacetTerms(library), [library]);
  const narrows = term.allRecipes.length <= TERM_NARROW_ROW_LIMIT;
  const query = encodeURIComponent(
    spelledTagQuery([term.slug], term.allRecipes),
  );
  return (
    <PageMain>
      <div className={`${WRAP} gap-6 pt-7 pb-12`}>
        <div className="flex flex-col gap-2.5">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-muted-foreground"
          >
            <Link href="/tags" className={LINK}>
              Tags
            </Link>
            {term.breadcrumb.slice(0, -1).map((crumb) => (
              <span key={crumb.slug} className="flex items-center gap-1.5">
                <span aria-hidden>›</span>
                <Link href={`/tags/${crumb.slug}`} className={LINK}>
                  {crumb.label}
                </Link>
              </span>
            ))}
          </nav>
          <h1 className="m-0 font-display text-[2rem] leading-10 font-bold tracking-[-0.025em] sm:text-[2.5rem] sm:leading-[44px]">
            {term.label}
          </h1>
          <p className="m-0 font-mono text-[0.6875rem] leading-4 tracking-[0.1em] text-muted-foreground uppercase">
            {plural(term.recipeCount, "recipe")}
            {term.groups.length > 0 &&
              ` · ${plural(term.groups.length, "plan")}`}
          </p>
          {term.description && (
            <div className="max-w-[680px] text-base leading-[26px]">
              <Markdown>{term.description}</Markdown>
            </div>
          )}
          {term.children.length > 0 && (
            <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="text-muted-foreground">Narrower:</span>
              {term.children.map((child) => (
                <Link
                  key={child.slug}
                  href={`/tags/${child.slug}`}
                  className={LINK}
                >
                  {child.label}
                  <span className="ml-1 font-mono text-xs text-muted-foreground">
                    {child.count}
                  </span>
                </Link>
              ))}
            </p>
          )}
        </div>
        {term.groups.length > 0 && <PlanRows plans={term.groups} />}
        {term.recipes.length > 0 ? (
          <TermRecipes
            slug={term.slug}
            label={term.label}
            terms={narrows ? terms : undefined}
            rows={narrows ? term.allRecipes : undefined}
            recipeCount={term.recipeCount}
            shownCount={term.recipes.length}
            searchHref={`/search?q=${query}`}
            grid={
              <RecipeGrid>
                {term.recipes.map((recipe) => (
                  <li key={recipe.slug}>
                    <ClientListItem recipe={recipe} meta={cardTime(recipe)} />
                  </li>
                ))}
              </RecipeGrid>
            }
          />
        ) : (
          <EmptyState message={`No recipes are tagged ${term.label}.`} />
        )}
      </div>
    </PageMain>
  );
}

function PlanRows({ plans }: { plans: readonly GroupListEntry[] }) {
  return (
    <ul
      data-testid="group-list"
      className="m-0 flex list-none flex-col gap-3 p-0"
    >
      {plans.map((plan) => (
        <li
          key={plan.slug}
          className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 text-card-foreground"
        >
          <span className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">
            {groupKindLabel(plan.kind)}
          </span>
          <Link
            href={`/group/${plan.slug}`}
            className="font-display text-xl leading-7 font-semibold underline-offset-4 hover:underline"
          >
            {plan.name}
          </Link>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {groupCountLabel(
              plan.itemCount - (plan.groupCount ?? 0),
              plan.groupCount ?? 0,
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Rows a list shows at first, and adds on each "Show more". */
const LIST_STEP = 48;

function useSteps(total: number) {
  const [shown, setShown] = useState(LIST_STEP);
  const more =
    shown < total ? (
      <div className="my-4 flex justify-center">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => setShown((now) => now + LIST_STEP)}
        >
          Show more
        </Button>
      </div>
    ) : null;
  return { shown, more };
}

function RecipesAway({ library }: { library: Library }) {
  useTitle("All Recipes");
  const recipes = libraryRecipes(library);
  const { shown, more } = useSteps(recipes.length);
  return (
    <PageMain>
      <PageSection grow>
        <PageHeading>All Recipes</PageHeading>
        <p className="mb-4 text-sm text-muted-foreground tabular-nums">
          {plural(recipes.length, "recipe")}, newest first
        </p>
        <ClientRecipeList recipes={recipes.slice(0, shown)} />
        {more}
      </PageSection>
    </PageMain>
  );
}

function PlansAway({ library }: { library: Library }) {
  useTitle("Plans");
  const plans = libraryGroups(library);
  const { shown, more } = useSteps(plans.length);
  return (
    <PageMain>
      <PageSection grow>
        <PageHeading as="h1">Plans</PageHeading>
        {plans.length > 0 ? (
          <PlanRows plans={plans.slice(0, shown)} />
        ) : (
          <EmptyState message="No plans yet." />
        )}
        {more}
      </PageSection>
    </PageMain>
  );
}

function FeaturesAway({ library }: { library: Library }) {
  useTitle("Featured Recipes");
  const features = libraryFeatures(library);
  return (
    <PageMain>
      <PageSection grow>
        <PageHeading>Featured Recipes</PageHeading>
        <RecipeGrid>
          {features.map(({ slug, href, name, note, recipe }) => (
            <li key={slug} className="flex flex-col gap-1">
              {recipe ? (
                <ClientListItem recipe={recipe} meta={note} />
              ) : (
                <Link
                  href={href}
                  className="flex aspect-[2/3] items-end rounded-lg border border-border bg-card p-3 font-display font-semibold"
                >
                  {name}
                </Link>
              )}
            </li>
          ))}
        </RecipeGrid>
      </PageSection>
    </PageMain>
  );
}

/** A feature's page is what it features. */
function FeatureAway({ library, slug }: { library: Library; slug: string }) {
  const feature = library.features.find((each) => each.slug === slug);
  if (feature?.term) return <TagAway library={library} slug={feature.term} />;
  if (feature?.group) {
    return <PlanAway library={library} slug={feature.group} />;
  }
  if (feature?.recipe) {
    return <RecipeAway library={library} slug={feature.recipe} />;
  }
  return <NotHere what="feature" />;
}

function DrinksAway({ library }: { library: Library }) {
  useTitle("Drinks");
  return <DrinksPage data={useMemo(() => libraryDrinks(library), [library])} />;
}

/** Shown only when this device never kept the home page itself. */
function HomeAway({ library }: { library: Library }) {
  useTitle("Recipes");
  return (
    <PageMain>
      <PageSection grow>
        <PageHeading as="h1">Newest recipes</PageHeading>
        <ClientRecipeList recipes={libraryRecipes(library).slice(0, 12)} />
        <div className="my-4 flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/recipes">All recipes</Link>
          </Button>
          <Button asChild variant="outline">
            <a href="/search">Search</a>
          </Button>
        </div>
        <PageHeading>Plans</PageHeading>
        <PlanRows plans={libraryGroups(library).slice(0, 6)} />
      </PageSection>
    </PageMain>
  );
}

/** What was done here and waits, which needs no library. */
export function OutboxAway() {
  useTitle("Done away from home");
  return (
    <PageMain>
      <PageSection grow>
        <OutboxView />
      </PageSection>
    </PageMain>
  );
}

/** While there is nothing to show yet. */
export function Drawing({ children }: { children?: ReactNode }) {
  return (
    <PageMain>
      <PageSection grow>
        <p role="status" className="py-8 text-center text-muted-foreground">
          {children ?? "Opening…"}
        </p>
      </PageSection>
    </PageMain>
  );
}

export function AwayView({
  library,
  page,
}: {
  library: Library;
  page: AwayPage;
}) {
  switch (page.kind) {
    case "home":
      return <HomeAway library={library} />;
    case "recipes":
      return <RecipesAway library={library} />;
    case "plans":
      return <PlansAway library={library} />;
    case "features":
      return <FeaturesAway library={library} />;
    case "tags":
      return <TagsAway library={library} />;
    case "holidays":
      return <HolidaysAway library={library} />;
    case "drinks":
      return <DrinksAway library={library} />;
    case "recipe":
      return <RecipeAway library={library} slug={page.slug} />;
    case "plan":
      return <PlanAway library={library} slug={page.slug} />;
    case "tag":
      return <TagAway library={library} slug={page.slug} />;
    case "holiday":
      return <HolidayAway library={library} slug={page.slug} />;
    case "feature":
      return <FeatureAway library={library} slug={page.slug} />;
  }
}
