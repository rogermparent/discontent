import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRightIcon, CookingPotIcon } from "lucide-react";
import type {
  TonightCandidates,
  TonightRecipe,
} from "recipe-website-common/controller/homepageTonight";
import {
  dayNumber,
  rotate,
} from "recipe-website-common/controller/homepageDay";
import {
  addDays,
  dayKey,
  nextSeasonal,
  type CalendarDay,
} from "recipe-website-common/util/holidays";
import { TonightPick, type DayPicks } from "./TonightPick";
import { formatTotalTime } from "recipe-website-common/util/planPage";
import { RecipeThumb } from "recipe-website-common/components/Homepage/RecipeThumb";

/** Quick dinners shown, and warm drinks (the old Tonight row's two each). */
const QUICK_SHOWN = 2;
const WARM_SHOWN = 2;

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

/** The day's turn: two quick dinners, and warm drinks in their season. */
function picksFor(candidates: TonightCandidates, day: CalendarDay): DayPicks {
  const seed = dayNumber(day);
  const quick = rotate(candidates.quick, seed, QUICK_SHOWN);
  const quickShown = new Set(quick.map((recipe) => recipe.slug));
  const warm = nextSeasonal(candidates.warmHolidays, day)
    ? rotate(
        candidates.warm.filter((recipe) => !quickShown.has(recipe.slug)),
        seed,
        WARM_SHOWN,
      )
    : [];
  return {
    quick: quick.map((recipe) => recipe.slug),
    warm: warm.map((recipe) => recipe.slug),
  };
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

/**
 * Tonight's ideas: what the homepage's Tonight row offered (48e), moved to
 * `/suggest` by 66a/66b and, since 66e, on `/curator`'s Ask step in place
 * of the generic examples, while the ask box is empty:
 * two quick dinners and, in the warm season, something warm to drink —
 * the day's turn through the candidates — then the way to What can I make?
 * (`/make`, linked, not rebuilt). Read from tags, no model.
 *
 * The day is the reader's (66b review, as 66a's homepage). The rows are
 * drawn here, on the server (a recipe's picture is server-only), for the
 * server's day and the days either side — the reader's calendar is never
 * more than a day from the server's — and `TonightPick` shows the
 * browser's day's at hydration, so on the Pi (UTC) the turn doesn't flip
 * at 7 pm.
 */
export function TonightIdeas({
  candidates,
  today,
}: {
  candidates: TonightCandidates;
  /** The server's day. */
  today: CalendarDay;
}) {
  const days: Record<string, DayPicks> = {};
  for (const offset of [-1, 0, 1]) {
    const day = addDays(today, offset);
    days[dayKey(day)] = picksFor(candidates, day);
  }
  const shown = new Set(
    Object.values(days).flatMap((picks) => [...picks.quick, ...picks.warm]),
  );
  const rows: Record<string, ReactNode> = {};
  for (const recipe of [...candidates.quick, ...candidates.warm]) {
    if (shown.has(recipe.slug) && !rows[recipe.slug]) {
      rows[recipe.slug] = <RecipeRow key={recipe.slug} recipe={recipe} />;
    }
  }
  return (
    <section
      aria-labelledby="curator-ideas"
      className="flex min-w-0 flex-col gap-4"
      data-testid="curator-ideas"
    >
      <div className="flex flex-col gap-0.5">
        <h2 id="curator-ideas" className="font-display text-base font-bold">
          Tonight&rsquo;s ideas
        </h2>
        <p className="text-sm text-muted-foreground">
          Or skip the ask and cook one of these.
        </p>
      </div>
      <TonightPick
        days={days}
        today={dayKey(today)}
        rows={rows}
        quickTotal={candidates.quick.length}
        warmTotal={candidates.warm.length}
      />
      <Link
        href="/make"
        data-testid="curator-ideas-make"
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

export default TonightIdeas;
