"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { parseDayKey } from "../../util/holidays";
import {
  monthView,
  type MonthItem,
  type SeasonItem,
  type SeasonRecipe,
} from "../../util/inSeason";
import type { SeasonSource } from "../../util/produceSeasons";
import { useToday } from "../Homepage/useToday";
import { RecipeCardPlaceholder } from "../List/shared";
import { PureRecipeImage } from "../RecipeImage/PureRecipeImage";
import { quoteQueryValue } from "../SearchForm/queryLanguage";
import { counted, monthName, sentenceList } from "../YearReview/shared";
import { REGION_SETTING_HREF } from "./shared";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const LINK = cn(
  "inline-flex min-h-6 items-center text-primary underline-offset-4 hover:underline",
  FOCUS,
);
const EYEBROW =
  "m-0 font-mono text-xs font-medium tracking-[0.1em] text-foreground uppercase";

/** Things shown under a heading before "Show all": August has thirty. */
const THINGS_SHOWN = 9;
/** Things on their last month named in the opening line; more are counted. */
const LAST_NAMED = 4;
const MONTHS = Array.from({ length: 12 }, (_, month) => month);

const searchHref = (words: string) =>
  `/search?q=${encodeURIComponent(`ingredient:${quoteQueryValue(words)}`)}`;

export interface InSeasonRegion {
  name: string;
  /** The same in a sentence: "the Midwest". */
  place: string;
  /** Whose chart it goes by: "Massachusetts". */
  chart: string;
  sources: readonly SeasonSource[];
  /** The whole country, which has nowhere farther away. */
  whole: boolean;
}

/**
 * `/in-season` (docs/in-season.md): what a month has, each with the book's
 * recipes for it, and what the next one brings.
 *
 * **The month is the browser's**, as the almanac's day is: the export is
 * static, so the server's (the build's, there) only draws the first render.
 * Any other month is a press away, to plan ahead.
 */
export function InSeason({
  region,
  farther,
  items,
  serverDay,
  canChange,
}: {
  region: InSeasonRegion;
  /** The whole country's sources; none when that is the region. */
  farther: readonly SeasonSource[];
  items: readonly SeasonItem[];
  serverDay: string;
  canChange: boolean;
}) {
  const current = parseDayKey(useToday(serverDay) ?? serverDay).month - 1;
  const [picked, setPicked] = useState<number>();
  const month = picked ?? current;
  const following = (month + 1) % 12;
  const view = monthView(items, month);
  const { place } = region;

  return (
    <div className="flex flex-col gap-12 sm:gap-16">
      <header className="flex flex-col gap-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b-2 border-foreground pb-2.5">
          <p className={EYEBROW} data-testid="in-season-region">
            {region.name}
          </p>
          {canChange && (
            <Link href={REGION_SETTING_HREF} className={cn(LINK, "text-sm")}>
              Change region
            </Link>
          )}
        </div>
        <h1
          className="m-0 font-display text-[clamp(2.75rem,1.6rem+5vw,6rem)] leading-[0.95] font-extrabold tracking-[-0.045em]"
          aria-live="polite"
        >
          In season in {monthName(month)}
        </h1>
        <p
          className="m-0 max-w-[42rem] text-xl leading-relaxed"
          data-testid="in-season-lead"
        >
          <Lead here={view.here} place={place} month={month} />
        </p>
        <MonthPicker month={month} current={current} onPick={setPicked} />
      </header>

      {view.here.length > 0 && (
        <Section
          id="here"
          title={region.whole ? "Good now" : `Grown in ${place}`}
        >
          <Things key={month} items={view.here} />
        </Section>
      )}

      {view.away.length > 0 && (
        <Section
          id="away"
          title="From farther away"
          note="In season elsewhere in the country, and in the shops."
        >
          <Things key={month} items={view.away} />
        </Section>
      )}

      {(view.next.length > 0 || view.nextAway.length > 0) && (
        <Section id="next" title={`New in ${monthName(following)}`}>
          <Coming
            label={region.whole ? undefined : `Grown in ${place}`}
            items={view.next}
          />
          <Coming label="From farther away" items={view.nextAway} />
        </Section>
      )}

      {view.always.length > 0 && (
        <Section id="always" title="Good all year">
          <Names items={view.always} />
        </Section>
      )}

      <footer className="flex max-w-[42rem] flex-col gap-2 border-t border-border pt-5 text-sm text-muted-foreground">
        <p className="m-0">
          {region.whole ? (
            <>
              The months are the seasons of <Sources sources={region.sources} />
              . Winter is December to February.
            </>
          ) : (
            <>
              What’s grown in {place} goes by {region.chart}’s chart:{" "}
              <Sources sources={region.sources} />. What comes from farther away
              goes by the seasons of <Sources sources={farther} />.
            </>
          )}
        </p>
        <p className="m-0">
          Weather moves a season by a week or two. A recipe counts when it buys
          the thing fresh, not canned, frozen or dried; pumpkin counts either
          way.
        </p>
      </footer>
    </div>
  );
}

function Lead({
  here,
  place,
  month,
}: {
  here: readonly MonthItem[];
  place: string;
  month: number;
}) {
  if (here.length === 0) {
    return `Nothing is fresh from ${place} in ${monthName(month)}. The shops have more, from farther away.`;
  }
  const last = here.filter((item) => item.last);
  const which =
    last.length > LAST_NAMED
      ? `${last.length} of them`
      : sentenceList(last.map(({ name }) => inSentence(name)));
  return `${place[0].toUpperCase()}${place.slice(1)} has ${counted(here.length, "fruit or vegetable", "fruits and vegetables")} in season.${
    last.length > 0 ? ` It is the last month for ${which}.` : ""
  }`;
}

/** "Swiss chard" and "Brussels sprouts" keep their capital in a sentence. */
const inSentence = (name: string) =>
  /^(?:Swiss|Brussels|Napa|Lima)\b/.test(name)
    ? name
    : name[0].toLowerCase() + name.slice(1);

function MonthPicker({
  month,
  current,
  onPick,
}: {
  month: number;
  current: number;
  onPick: (month: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Month"
      className="grid grid-cols-6 gap-1.5 lg:grid-cols-12"
    >
      {MONTHS.map((each) => (
        <button
          key={each}
          type="button"
          aria-pressed={each === month}
          aria-label={
            each === current
              ? `${monthName(each)}, this month`
              : monthName(each)
          }
          onClick={() => onPick(each)}
          className={cn(
            "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-md border font-mono text-sm font-medium",
            FOCUS,
            each === month
              ? "border-foreground bg-foreground text-background"
              : "border-border text-foreground hover:border-foreground",
          )}
        >
          {monthName(each).slice(0, 3)}
          <span
            aria-hidden
            className={cn(
              "h-0.5 w-4 rounded-full",
              each === current ? "bg-current" : "bg-transparent",
            )}
          />
        </button>
      ))}
    </div>
  );
}

function Section({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section
      aria-labelledby={heading}
      className="flex flex-col gap-6"
      data-testid={`in-season-${id}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-foreground pb-2.5">
        <h2
          id={heading}
          className="m-0 font-display text-2xl leading-none font-bold tracking-[-0.03em] sm:text-[2rem]"
        >
          {title}
        </h2>
        {note && <p className="m-0 text-sm text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** Each thing with its recipes, then the ones the book has none for. */
function Things({ items }: { items: readonly MonthItem[] }) {
  const [all, setAll] = useState(false);
  const cooked = items.filter(({ recipes }) => recipes.length > 0);
  const none = items.filter(({ recipes }) => recipes.length === 0);
  const shown = all ? cooked : cooked.slice(0, THINGS_SHOWN);
  return (
    <>
      {shown.length > 0 && (
        <ul className="m-0 grid list-none grid-cols-1 gap-x-8 gap-y-10 p-0 md:grid-cols-2 lg:grid-cols-3">
          {shown.map((item) => (
            <Thing key={item.key} item={item} />
          ))}
        </ul>
      )}
      {cooked.length > shown.length && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => setAll(true)}
        >
          Show all {cooked.length}
        </Button>
      )}
      {none.length > 0 && (
        <p
          className="m-0 max-w-[42rem] text-muted-foreground"
          data-testid="in-season-none"
        >
          No recipe for these yet:{" "}
          {sentenceList(none.map(({ name }) => inSentence(name)))}.
        </p>
      )}
    </>
  );
}

function Thing({ item }: { item: MonthItem }) {
  const { name, recipes, more, search, last } = item;
  return (
    <li className="flex min-w-0 flex-col gap-3" data-testid="in-season-item">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="m-0 font-display text-xl leading-tight font-semibold tracking-[-0.02em]">
          {name}
        </h3>
        {last && (
          <span className="font-mono text-xs text-muted-foreground">
            Last month
          </span>
        )}
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {recipes.map((recipe) => (
          <RecipeRow key={recipe.slug} recipe={recipe} />
        ))}
      </ul>
      {more > 0 && (
        <Link href={searchHref(search)} className={cn(LINK, "self-start")}>
          More with {inSentence(name)}
        </Link>
      )}
    </li>
  );
}

function RecipeRow({ recipe }: { recipe: SeasonRecipe }) {
  return (
    <li>
      <Link
        href={`/recipe/${recipe.slug}`}
        className={cn(
          "group flex min-h-14 items-center gap-3 rounded-lg",
          FOCUS,
        )}
      >
        <span className="size-14 shrink-0 overflow-hidden rounded-md bg-muted">
          {recipe.image ? (
            <PureRecipeImage
              slug={recipe.slug}
              image={recipe.image}
              alt=""
              width={400}
              height={600}
              className="h-full w-full object-cover"
              fallback={<RecipeCardPlaceholder name={recipe.name} />}
            />
          ) : (
            <RecipeCardPlaceholder name={recipe.name} />
          )}
        </span>
        <span className="min-w-0 leading-snug group-hover:text-primary">
          {recipe.name}
        </span>
      </Link>
    </li>
  );
}

function Coming({
  label,
  items,
}: {
  label?: string;
  items: readonly SeasonItem[];
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {label && <h3 className={EYEBROW}>{label}</h3>}
      <Names items={items} />
    </div>
  );
}

/** Names in a row, each a link to its recipes when there are any. */
function Names({ items }: { items: readonly SeasonItem[] }) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0">
      {items.map(({ key, name, search, recipes }) => (
        <li key={key}>
          {recipes.length > 0 ? (
            <Link href={searchHref(search)} className={LINK}>
              {name}
            </Link>
          ) : (
            <span className="inline-flex min-h-6 items-center text-muted-foreground">
              {name}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Sources({ sources }: { sources: readonly SeasonSource[] }) {
  return sources.map(({ publisher, title, url }, index) => (
    <span key={url}>
      {index > 0 && " and "}
      <a
        href={url}
        rel="noreferrer"
        target="_blank"
        className="text-foreground underline underline-offset-4"
      >
        {title}
      </a>
      {sources[index + 1]?.publisher !== publisher && ` (${publisher})`}
    </span>
  ));
}
