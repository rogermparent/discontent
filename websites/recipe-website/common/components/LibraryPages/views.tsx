"use client";

import Link from "next/link";
import { useMemo } from "react";
import Markdown from "@discontent/component-library/components/Markdown";
import { Button } from "@discontent/component-library/components/ui/button";
import ClientRecipeList, { ClientListItem } from "../ClientList";
import { DrinksPage } from "../DrinksPage";
import { EmptyState } from "../EmptyState";
import { Almanac } from "../HolidaysPage/Almanac";
import {
  HolidayMenuFromUrl,
  type HolidayMenuProps,
} from "../HolidaysPage/HolidayMenu";
import { Monogram } from "../Homepage/Monogram";
import {
  RecipeCardPlaceholder,
  RecipeGrid,
  cardTime,
  recipeCardImageClassName,
} from "../List/shared";
import { MAKE_KINDS } from "../MakePage/kinds";
import { PageHeading, PageSection } from "../PageLayout";
import { TagBoard } from "../TagPage/Board";
import { TermRecipes } from "../TagPage/TermRecipes";
import {
  MENU_LEAD_CARDS,
  recipesOfKind,
  type HolidayEntry,
} from "../../controller/holidaysPage";
import {
  TERM_NARROW_ROW_LIMIT,
  plural,
  spelledTagQuery,
} from "../../controller/tagBoardPage";
import type { TermPageData } from "../../controller/tagVocabulary";
import type { Library } from "../../library/library";
import {
  libraryAlmanac,
  libraryDrinks,
  libraryFacetTerms,
  libraryFeatures,
  libraryGroups,
  libraryHoliday,
  libraryRecipes,
  libraryTagBoard,
  libraryTerm,
} from "../../library/views";
import { useLibraryPagesExtras } from "./extras";
import type { AwayPage } from "./pages";
import {
  NotHere,
  PageMain,
  PlanAway,
  PlanRows,
  PlansAway,
  RecipeAway,
  today,
  useMoved,
  useSteps,
  useTitle,
} from "./recipeAndPlan";
import { AwayPhoto } from "./photos";

/*
 * 72a: the recipe pages, drawn in the browser from the library, with the
 * components the server's pages use: the editor's while it is out of reach
 * (`editor/src/away/`), the public site's with no signal (`export/src/kept/`).
 * What a page changes in the editor (edit, delete, plan) is not here.
 * What one of the apps has of its own is in `extras.ts`. What a page keeps
 * in this browser (the scale, the cook view, ticks, timers, saved recipes)
 * works as ever, in the same places, so nothing is lost either way.
 */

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
  const { drinksForGuests, drinksShelf } = useLibraryPagesExtras();
  return (
    <DrinksPage
      data={useMemo(() => libraryDrinks(library), [library])}
      second={drinksShelf}
      forGuests={drinksForGuests}
    />
  );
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
            {/* A full load: the worker has that page, and no payload of it. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/search">Search</a>
          </Button>
        </div>
        <PageHeading>Plans</PageHeading>
        <PlanRows plans={libraryGroups(library).slice(0, 6)} />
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
