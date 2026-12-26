"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Markdown from "@discontent/component-library/components/Markdown";
import { Button } from "@discontent/component-library/components/ui/button";
import { EmptyState } from "../EmptyState";
import { PlanPage } from "../GroupDetailPage/PlanPage";
import type { PlanCooked } from "../GroupDetailPage/types";
import { Monogram } from "../Homepage/Monogram";
import { RecipeCardPlaceholder } from "../List/shared";
import {
  PageActions,
  PageHeading,
  PageMain as Main,
  PageSection,
} from "../PageLayout";
import { AppearsInList } from "../View/AppearsInList";
import { RecipeViewBody } from "../View/Body";
import type { GroupListEntry } from "../../controller/groupPaginationConfig";
import { usePageAddress, usePane } from "../../context/PageAddress";
import type { Library } from "../../library/library";
import {
  findGroup,
  findRecipe,
  groupAppearsIn,
  libraryGroups,
  libraryPlan,
  recipeAppearsIn,
} from "../../library/views";
import { groupCountLabel } from "../../util/groupCountLabel";
import { groupKindLabel } from "../../util/groupKindLabel";
import { dayKey, localDay } from "../../util/holidays";
import type { PlanPageData } from "../../util/planPage";
import { useLibraryPagesExtras } from "./extras";
import { AwayPhoto, useRecipePhoto } from "./photos";

/*
 * A recipe and a plan drawn from the library, and what every page drawn from it
 * uses: in a file of their own, because the page beside another is one of these
 * (`docs/side-by-side.md`) and needs none of the rest (`views.tsx`).
 */

export const today = () => dayKey(localDay(new Date()));

export function useTitle(title: string) {
  const say = usePane()?.title;
  useEffect(() => {
    if (say) say(title);
    else document.title = title;
  }, [say, title]);
}

/** The document's main part, unless it is a pane beside that. */
export function PageMain({ children }: { children: ReactNode }) {
  if (!usePane()) return <Main>{children}</Main>;
  return <div className="flex w-full grow flex-col">{children}</div>;
}

/** Nothing at this address in the library. */
export function NotHere({ what }: { what: string }) {
  useTitle("Not here");
  const { notHere } = useLibraryPagesExtras();
  return (
    <PageMain>
      <PageSection grow>
        <div data-testid="away-not-here">
          <EmptyState
            title={`This ${what} isn’t in this copy`}
            message={notHere}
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
export function useMoved(to: string | undefined) {
  const address = usePageAddress();
  useEffect(() => {
    if (!to) return;
    const now = address.read();
    if (now.pathname === to) return;
    now.pathname = to;
    address.replace(now);
  }, [address, to]);
}

export function RecipeAway({
  library,
  slug,
}: {
  library: Library;
  slug: string;
}) {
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
  const { recipeActions, cookedLog, afterCooking, pageActions, publicSite } =
    useLibraryPagesExtras();
  const actions = pageActions?.(slug, recipe.name);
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
          publicSite={publicSite}
          ingredientActions={recipeActions?.(slug, recipe.name)}
          cookedLog={cookedLog?.(slug, recipe.name)}
          afterCooking={afterCooking?.(slug, recipe.name)}
          appearsIn={<AppearsInList groups={recipeAppearsIn(library, slug)} />}
        />
      </PageSection>
      {actions && <PageActions>{actions}</PageActions>}
    </PageMain>
  );
}

export function PlanAway({
  library,
  slug,
}: {
  library: Library;
  slug: string;
}) {
  const found = findGroup(library, slug);
  const at = found?.slug;
  const { planLog, planShopping, planTakeAway } = useLibraryPagesExtras();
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
  const draw = (cooked?: PlanCooked) => (
    <PageMain>
      <PageSection
        maxWidth="none"
        className="mx-auto w-full max-w-6xl py-0"
        grow
      >
        <PlanPage
          key={at}
          data={plan.data}
          cooked={cooked}
          serverDay={today()}
          images={images}
          takeAway={planTakeAway?.(found.slug, group.name)}
          shoppingPanel={planShopping?.(found.slug, group.name)}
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
        />
      </PageSection>
    </PageMain>
  );
  return planLog && group.kind === "meal-plan"
    ? planLog(found.slug, draw)
    : draw();
}

export function PlanRows({ plans }: { plans: readonly GroupListEntry[] }) {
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

export function useSteps(total: number) {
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

export function PlansAway({ library }: { library: Library }) {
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
