import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRightIcon, CookingPotIcon } from "lucide-react";
import type { TonightRecipe } from "recipe-website-common/controller/homepageTonight";
import { countLabel } from "recipe-website-common/controller/homepageIntents";
import { formatTotalTime } from "recipe-website-common/util/planPage";
import { RecipeThumb } from "recipe-website-common/components/Homepage/RecipeThumb";

const QUICK_QUERY = "tag:quick tag:main";
const WARM_QUERY = "tag:warm-drinks";

const eyebrow =
  "font-mono text-xs leading-4 font-medium tracking-[0.08em] text-muted-foreground uppercase";

/** `/search` for a query, as the old Tonight row opened it (42f's Df3). */
function searchHref(query: string): string {
  return `/search?q=${encodeURIComponent(query)}`;
}

/** "15 min · Chinese · easy": the time first, in a `<time>`, then the words. */
function Meta({ recipe }: { recipe: TonightRecipe }) {
  const parts: ReactNode[] = [];
  if (recipe.minutes) {
    parts.push(
      <time key="time" dateTime={`PT${recipe.minutes}M`}>
        {formatTotalTime(recipe.minutes)}
      </time>,
    );
  }
  for (const word of recipe.meta) parts.push(word);
  if (parts.length === 0) return null;
  return (
    <span className="block font-mono text-xs text-muted-foreground tabular-nums">
      {parts.map((part, index) => (
        <span key={index}>
          {index > 0 && " · "}
          {part}
        </span>
      ))}
    </span>
  );
}

function RecipeRow({ recipe }: { recipe: TonightRecipe }) {
  return (
    <li>
      <Link
        href={`/recipe/${recipe.slug}`}
        className="group grid min-h-11 grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-3.5"
      >
        <span className="block size-14 overflow-hidden rounded-md bg-muted">
          <RecipeThumb
            slug={recipe.slug}
            name={recipe.name}
            {...(recipe.image ? { image: recipe.image } : {})}
          />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-display text-base leading-snug font-semibold group-hover:underline group-hover:underline-offset-4">
            {recipe.name}
          </span>
          <Meta recipe={recipe} />
        </span>
      </Link>
    </li>
  );
}

function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center gap-1 self-start text-sm text-primary underline-offset-4 hover:underline"
    >
      {children}
      <ArrowRightIcon aria-hidden className="size-4" />
    </Link>
  );
}

/**
 * What the homepage's Tonight row offered (48e), moved here by 66a/66b:
 * two quick dinners and, in the warm season, something warm to drink —
 * the day's turn through the candidates — then the way to What can I make?
 * (`/make`, linked, not rebuilt). Read from tags, no model.
 */
export function SuggestIdeas({
  quick,
  quickTotal,
  warm,
  warmTotal,
}: {
  quick: TonightRecipe[];
  quickTotal: number;
  warm: TonightRecipe[];
  warmTotal: number;
}) {
  return (
    <section
      aria-labelledby="suggest-ideas"
      className="flex min-w-0 flex-col gap-5"
      data-testid="suggest-ideas"
    >
      <h2
        id="suggest-ideas"
        className="font-display text-2xl font-semibold tracking-tight"
      >
        Tonight
      </h2>
      {quick.length > 0 && (
        <div className="flex flex-col gap-3" data-testid="suggest-quick">
          <h3 className={eyebrow}>
            A quick dinner{" "}
            <span className="tracking-normal normal-case">
              · {countLabel(quickTotal, "quick main")}
            </span>
          </h3>
          <ul className="flex flex-col gap-3">
            {quick.map((recipe) => (
              <RecipeRow key={recipe.slug} recipe={recipe} />
            ))}
          </ul>
          <MoreLink href={searchHref(QUICK_QUERY)}>
            All {countLabel(quickTotal, "quick main")}
          </MoreLink>
        </div>
      )}
      {warm.length > 0 && (
        <div className="flex flex-col gap-3" data-testid="suggest-warm">
          <h3 className={eyebrow}>
            Something warm{" "}
            <span className="tracking-normal normal-case">
              · {countLabel(warmTotal, "warm drink")}
            </span>
          </h3>
          <ul className="flex flex-col gap-3">
            {warm.map((recipe) => (
              <RecipeRow key={recipe.slug} recipe={recipe} />
            ))}
          </ul>
          <MoreLink href={searchHref(WARM_QUERY)}>
            All {countLabel(warmTotal, "warm drink")}
          </MoreLink>
        </div>
      )}
      <Link
        href="/make"
        data-testid="suggest-make"
        className="group flex min-h-11 items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-card-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <CookingPotIcon aria-hidden className="size-5 shrink-0 text-primary" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold">What can I make?</span>
          <span className="text-sm text-muted-foreground">
            Your recipes against what you have on hand
          </span>
        </span>
        <ArrowRightIcon aria-hidden className="size-4 shrink-0" />
      </Link>
    </section>
  );
}

export default SuggestIdeas;
