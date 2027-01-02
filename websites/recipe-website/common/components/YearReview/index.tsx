import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { cn } from "@discontent/component-library/lib/utils";
import type {
  YearMonth,
  YearNewTerm,
  YearPlan,
  YearRecipe,
  YearReview as YearReviewData,
  YearTimedRecipe,
} from "../../controller/yearReview";
import { formatDurationLong } from "../../util/formatDuration";
import { quoteQueryValue } from "../SearchForm/queryLanguage";
import { EmptyState } from "../EmptyState";
import { PageMain } from "../PageLayout";
import {
  counted,
  monthName,
  sentenceList,
  yearHref,
  yearTitle,
} from "./shared";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const LINK = cn("underline-offset-4 hover:underline", FOCUS);
const EYEBROW =
  "m-0 font-mono text-xs font-medium tracking-[0.1em] text-foreground uppercase";
/** The search for everything from one site. */
const sourceHref = (host: string) =>
  `/search?q=${encodeURIComponent(`source:${quoteQueryValue(host)}`)}`;
const NUMBER = "font-mono text-sm text-muted-foreground tabular-nums";

/**
 * A recipe's photo, filling its square; decorative, since the name is always
 * beside it. The server makes its sizes (`ServerPhoto.tsx`); a browser drawing
 * the page by itself asks for them (72a).
 */
export type YearPhoto = (props: {
  recipe: YearRecipe;
}) => ReactNode | Promise<ReactNode>;

/** A photo's square, in both. A fixed width and no `sizes`: two files a photo
 * (256 and 640 px), both among the export's five widths, so the page adds none. */
export const YEAR_PHOTO = {
  alt: "",
  width: 256,
  height: 256,
  loading: "lazy",
  className: "h-full w-full object-cover",
} as const;

/**
 * `/year/<year>`: a look back at one year of the book. Server-rendered and
 * static in both apps, with nothing to press but links. Every section with
 * nothing in it is left out, so a year of three recipes is a short page
 * rather than a page of zeroes.
 *
 * It says what it leaves out: the cooked log ("Made it") began at the end of
 * 2026 and is never public, so nothing here is a record of cooking.
 */
export function YearReview({
  review,
  earlier,
  later,
  Photo,
}: {
  review: YearReviewData;
  earlier?: number;
  later?: number;
  Photo: YearPhoto;
}) {
  const { year, months, holidays, newCuisines, newDrinks } = review;
  return (
    <PageMain>
      <article className="mx-auto flex w-full max-w-6xl flex-col gap-14 px-3 pt-8 pb-16 sm:gap-16 sm:px-4 sm:pt-12">
        <header className="flex flex-col gap-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b-2 border-foreground pb-2.5">
            <p className={EYEBROW}>Looking back</p>
            {(earlier || later) && (
              <nav aria-label="Other years" className="flex gap-6">
                {earlier && <YearLink year={earlier} rel="prev" />}
                {later && <YearLink year={later} rel="next" />}
              </nav>
            )}
          </div>
          <h1 className="m-0 font-display text-[clamp(3rem,1.6rem+6vw,7rem)] leading-[0.92] font-extrabold tracking-[-0.045em]">
            {yearTitle(year)}
          </h1>
          <p
            className="m-0 max-w-[42rem] text-xl leading-relaxed"
            data-testid="year-lead"
          >
            <Lead review={review} />
          </p>
          <p className="m-0 max-w-[42rem] text-muted-foreground">
            This page counts what was collected and planned, not what was
            cooked.
          </p>
        </header>

        {review.recipes > 0 && (
          <Section
            id="months"
            title="Month by month"
            note="Each recipe counts on the date it carries, usually the day it was added."
          >
            <MonthChart months={months} />
          </Section>
        )}

        {review.sources.length > 0 && (
          <Section
            id="sources"
            title="Where they came from"
            note={counted(review.sourceCount, "site")}
          >
            <Sources review={review} />
          </Section>
        )}

        {newCuisines.length > 0 && (
          <Section
            id="cuisines"
            title="New cuisines"
            note={`The book had none of these before ${year}.`}
          >
            <NewTerms
              Photo={Photo}
              terms={newCuisines}
              testId="year-cuisines"
            />
          </Section>
        )}

        {review.drinks > 0 && (
          <Section
            id="drinks"
            title="At the bar"
            note={`${counted(review.drinks, "drink")} added`}
          >
            <Bar review={review} />
            {newDrinks.length > 0 && (
              <div className="flex flex-col gap-4">
                <h3 className="m-0 font-display text-xl font-semibold tracking-[-0.02em]">
                  New to the book
                </h3>
                <NewTerms
                  Photo={Photo}
                  terms={newDrinks}
                  testId="year-new-drinks"
                />
                {review.moreNewDrinks > 0 && (
                  <p className="m-0 text-muted-foreground">
                    And {counted(review.moreNewDrinks, "more", "more")}.
                  </p>
                )}
              </div>
            )}
          </Section>
        )}

        {(holidays.length > 0 || review.otherPlans.length > 0) && (
          <Section id="plans" title="What was planned">
            <Plans review={review} />
          </Section>
        )}

        {review.longest && review.quickest && (
          <Section
            id="times"
            title="The longest and the quickest"
            note="Dishes only, by the time each recipe gives."
          >
            <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2">
              <Timed Photo={Photo} label="Longest" recipe={review.longest} />
              <Timed Photo={Photo} label="Quickest" recipe={review.quickest} />
            </ul>
          </Section>
        )}

        {months.some((month) => month.photos.length > 0) && (
          <Section id="photos" title="The photos">
            <Photos Photo={Photo} months={months} />
          </Section>
        )}
      </article>
    </PageMain>
  );
}

/** `/year` in a book with nothing in it yet. */
export function NoYears() {
  return (
    <PageMain>
      <div className="mx-auto w-full max-w-6xl px-3 pt-8 pb-16 sm:px-4 sm:pt-12">
        <h1 className="m-0 font-display text-5xl font-extrabold tracking-[-0.04em]">
          The year in the kitchen
        </h1>
        <EmptyState message="There are no recipes to look back on yet." />
      </div>
    </PageMain>
  );
}

function YearLink({ year, rel }: { year: number; rel: "prev" | "next" }) {
  return (
    <Link
      href={yearHref(year)}
      rel={rel}
      className={cn(
        "inline-flex min-h-6 items-center font-mono text-xs font-medium tabular-nums",
        LINK,
      )}
    >
      {rel === "prev" ? `← ${year}` : `${year} →`}
    </Link>
  );
}

function Lead({ review }: { review: YearReviewData }) {
  const { recipes, dishes, drinks, sourceCount, holidays } = review;
  const plans =
    review.holidayPlans + review.otherPlans.length + review.moreOtherPlans;
  const kinds =
    dishes > 0 && drinks > 0
      ? `: ${counted(dishes, "dish", "dishes")} and ${counted(drinks, "drink")}`
      : "";
  const from =
    sourceCount > 0
      ? `${kinds ? "," : ""} from ${counted(sourceCount, "site")}`
      : "";
  const labels = [...new Set(holidays.map((holiday) => holiday.label))];
  const occasions =
    labels.length > 4 ? `${labels.length} holidays` : sentenceList(labels);
  return (
    <>
      {recipes > 0
        ? `${counted(recipes, "recipe")} joined the book${kinds}${from}.`
        : "No recipes joined the book."}
      {plans > 0 &&
        ` ${counted(plans, "plan was", "plans were")} made${
          occasions ? `, including ones for ${occasions}` : ""
        }.`}
    </>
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
  return (
    <section
      aria-labelledby={`year-${id}`}
      className="flex flex-col gap-6"
      data-testid={`year-section-${id}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-foreground pb-2.5">
        <h2
          id={`year-${id}`}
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

const monthId = (month: number) => `photos-${monthName(month).toLowerCase()}`;

/**
 * Recipes a month: columns from `sm` up, rows on a phone, where twelve
 * columns would be slivers. One list either way, so a screen reader hears
 * "October 425" and never the drawing. A month with photos links to them.
 */
function MonthChart({ months }: { months: YearMonth[] }) {
  const most = Math.max(...months.map((month) => month.count), 1);
  return (
    <ol
      className="m-0 grid list-none grid-cols-1 gap-1.5 p-0 sm:h-72 sm:grid-cols-12 sm:gap-2"
      data-testid="year-months"
    >
      {months.map(({ month, count, photos }) => {
        const body = (
          <>
            <span className="w-9 shrink-0 text-sm sm:order-3 sm:w-auto">
              <span aria-hidden>{monthName(month).slice(0, 3)}</span>
              <span className="sr-only">{monthName(month)}</span>
            </span>
            {/* To scale along the row on a phone; up the column from `sm`,
                where 3.5rem is the count, the month and their gaps. */}
            <span
              aria-hidden
              className="h-4 min-w-0 flex-1 sm:order-2 sm:h-[calc((100%-3.5rem)*var(--share))] sm:w-full sm:max-w-14 sm:flex-none"
              style={{ "--share": count / most } as CSSProperties}
            >
              <span className="block h-full w-[calc(100%*var(--share))] rounded-r bg-primary sm:w-full sm:rounded-t sm:rounded-br-none" />
            </span>
            <span className="w-10 shrink-0 text-right font-mono text-sm tabular-nums sm:order-1 sm:w-auto sm:text-center">
              {count.toLocaleString("en-US")}
            </span>
          </>
        );
        const layout =
          "flex w-full items-center gap-3 rounded-sm sm:h-full sm:flex-col sm:justify-end sm:gap-1.5";
        return (
          <li key={month} className="flex min-w-0 sm:h-72">
            {photos.length > 0 ? (
              <a
                href={`#${monthId(month)}`}
                className={cn(layout, "min-h-6 hover:bg-muted", FOCUS)}
              >
                {body}
              </a>
            ) : (
              <div className={cn(layout, "min-h-6 text-muted-foreground")}>
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** A name, a bar to scale and a count, on one line. */
function BarRow({
  href,
  label,
  count,
  most,
}: {
  href: string;
  label: string;
  count: number;
  most: number;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_3rem] items-center gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_3rem]">
      <Link
        href={href}
        className={cn("flex min-h-6 min-w-0 items-center", LINK)}
      >
        <span className="truncate">{label}</span>
      </Link>
      <span aria-hidden className="block h-3">
        <span
          className="block h-full min-w-0.5 rounded-r bg-primary"
          style={{ width: `${(count / most) * 100}%` }}
        />
      </span>
      <span className={cn(NUMBER, "text-right")}>
        {count.toLocaleString("en-US")}
      </span>
    </li>
  );
}

function Sources({ review }: { review: YearReviewData }) {
  const { sources, sourceCount, otherSources, unsourced } = review;
  const rest = [
    otherSources > 0 &&
      `${counted(otherSources, "more", "more")} came from ${counted(
        sourceCount - sources.length,
        "other site",
      )}`,
    unsourced > 0 &&
      `${counted(unsourced, "recipe names", "recipes name")} no site`,
  ].filter((line) => line !== false);
  return (
    <>
      <ol
        className="m-0 flex list-none flex-col gap-2 p-0"
        data-testid="year-sources"
      >
        {sources.map(({ host, name, count }) => (
          <BarRow
            key={host}
            href={sourceHref(host)}
            label={name}
            count={count}
            most={sources[0].count}
          />
        ))}
      </ol>
      {rest.length > 0 && (
        <p
          className="m-0 text-muted-foreground"
          data-testid="year-sources-rest"
        >
          {rest.join(", and ")}.
        </p>
      )}
    </>
  );
}

function Bar({ review: { spirits } }: { review: YearReviewData }) {
  if (spirits.length === 0) return null;
  return (
    <ol
      className="m-0 flex list-none flex-col gap-2 p-0"
      data-testid="year-spirits"
    >
      {spirits.map(({ slug, label, count }) => (
        <BarRow
          key={slug}
          href={`/tags/${slug}`}
          label={label}
          count={count}
          most={spirits[0].count}
        />
      ))}
    </ol>
  );
}

function NewTerms({
  Photo,
  terms,
  testId,
}: {
  Photo: YearPhoto;
  terms: YearNewTerm[];
  testId: string;
}) {
  return (
    <ul
      className="m-0 grid list-none grid-cols-1 gap-x-8 gap-y-5 p-0 sm:grid-cols-2 lg:grid-cols-3"
      data-testid={testId}
    >
      {terms.map(({ slug, label, count, first, photo }) => (
        <li key={slug} className="flex items-center gap-4">
          <span className="block size-20 shrink-0 overflow-hidden rounded-lg bg-muted">
            <Photo recipe={photo ?? { slug, name: label }} />
          </span>
          <div className="flex min-w-0 flex-col">
            <p className="m-0 flex items-baseline gap-2">
              <Link
                href={`/tags/${slug}`}
                className={cn("font-display text-lg font-semibold", LINK)}
              >
                {label}
              </Link>
              <span className={NUMBER}>{counted(count, "recipe")}</span>
            </p>
            <p className="m-0 text-sm text-muted-foreground">
              First:{" "}
              <Link
                href={`/recipe/${first.slug}`}
                className={cn("underline", LINK)}
              >
                {first.name}
              </Link>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function PlanLinks({ plans }: { plans: YearPlan[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {plans.map(({ slug, name, itemCount }) => (
        <li key={slug} className="flex flex-wrap items-baseline gap-x-3">
          <Link href={`/group/${slug}`} className={LINK}>
            {name}
          </Link>
          <span className={NUMBER}>{counted(itemCount, "item")}</span>
        </li>
      ))}
    </ul>
  );
}

function Plans({ review }: { review: YearReviewData }) {
  const { holidays, otherPlans, moreOtherPlans } = review;
  return (
    <dl
      className="m-0 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-y-5"
      data-testid="year-plans"
    >
      {holidays.map(({ slug, label, forYear, plans }) => (
        <PlanRow
          key={`${slug}-${forYear ?? ""}`}
          term={
            <Link href={`/tags/${slug}`} className={LINK}>
              {forYear ? `${label} ${forYear}` : label}
            </Link>
          }
        >
          <PlanLinks plans={plans} />
        </PlanRow>
      ))}
      {otherPlans.length > 0 && (
        <PlanRow term={holidays.length > 0 ? "Other plans" : "Plans"}>
          <PlanLinks plans={otherPlans} />
          {moreOtherPlans > 0 && (
            <p className="m-0 mt-1.5 text-muted-foreground">
              And {counted(moreOtherPlans, "more", "more")}.
            </p>
          )}
        </PlanRow>
      )}
    </dl>
  );
}

function PlanRow({ term, children }: { term: ReactNode; children: ReactNode }) {
  return (
    <>
      <dt className="font-display text-lg leading-6 font-semibold">{term}</dt>
      <dd className="m-0 mb-3 sm:mb-0">{children}</dd>
    </>
  );
}

function Timed({
  Photo,
  label,
  recipe,
}: {
  Photo: YearPhoto;
  label: string;
  recipe: YearTimedRecipe;
}) {
  return (
    <li className="flex items-center gap-4 rounded-xl border border-border bg-card p-4 text-card-foreground">
      <span className="block size-24 shrink-0 overflow-hidden rounded-lg bg-muted">
        <Photo recipe={recipe} />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="m-0 text-sm text-muted-foreground">{label}</p>
        <p className="m-0 font-display text-2xl font-bold tracking-[-0.02em]">
          {formatDurationLong(recipe.minutes)}
        </p>
        <Link href={`/recipe/${recipe.slug}`} className={LINK}>
          {recipe.name}
        </Link>
      </div>
    </li>
  );
}

function Photos({ Photo, months }: { Photo: YearPhoto; months: YearMonth[] }) {
  return (
    <div className="flex flex-col gap-10">
      {months
        .filter((month) => month.photos.length > 0)
        .map(({ month, photos, morePhotos }) => (
          <section
            key={month}
            aria-labelledby={monthId(month)}
            className="flex flex-col gap-3"
            data-testid="year-photo-month"
          >
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h3
                id={monthId(month)}
                className="m-0 scroll-mt-24 font-display text-xl font-semibold tracking-[-0.02em]"
              >
                {monthName(month)}
              </h3>
              {morePhotos > 0 && (
                <p className={cn("m-0", NUMBER)}>
                  {photos.length} of{" "}
                  {(photos.length + morePhotos).toLocaleString("en-US")}
                </p>
              )}
            </div>
            <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:gap-3 lg:grid-cols-6">
              {photos.map((recipe) => (
                <li key={recipe.slug}>
                  <Link
                    href={`/recipe/${recipe.slug}`}
                    className={cn("group flex flex-col gap-1.5", FOCUS)}
                  >
                    <span className="block aspect-square overflow-hidden rounded-lg bg-muted">
                      <Photo recipe={recipe} />
                    </span>
                    <span className="line-clamp-2 text-sm leading-snug underline-offset-4 group-hover:underline">
                      {recipe.name}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

export default YearReview;
