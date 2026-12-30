"use client";

import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";
import {
  ArrowRightIcon,
  BotIcon,
  CalendarClockIcon,
  CalendarPlusIcon,
  ChevronDownIcon,
  ShoppingCartIcon,
} from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  groupPrefillHref,
  type GroupPrefill,
} from "../../controller/groupPrefill";
import { nextPlanHref } from "../../util/planLookBack";
import type { FeastCourse } from "../../controller/homepageFeasts";
import type { PlanEntry, PlanYears } from "../../controller/homepageDay";
import { datedEntry } from "../../controller/homepagePlans";
import {
  countdownLabel,
  formatDayShort,
  nextOccurrence,
  parseDayKey,
} from "../../util/holidays";
import { DayLeaf } from "./DayLeaf";
import { useHomeDay } from "./HomeDay";
import { Monogram } from "./Monogram";
import {
  LEAD_LINES,
  LEAD_LINES_PHONE,
  LEAD_LINES_SLACK,
  STRIP_LINES,
} from "./planLines";

/**
 * A plan as the homepage draws it (66a): under its holiday, or as a dated
 * entry of its own.
 */
export interface PlanView {
  slug: string;
  name: string;
  /** "6 recipes", spelled out on the server. */
  count: string;
  /** The group's `date`, ms: whether it is a dated entry is the browser's call (`datedEntry`). */
  date: number;
  /** A day's start in UTC (`explicitShape`). */
  shape?: boolean;
  /** It has whole days (`day` rows), where its lines were read. */
  wholeDay?: boolean;
  /** Its day and its last day (a whole-day plan's), `YYYY-MM-DD`, UTC. */
  start: string;
  end: string;
  /** 72b, editor only: what the next plan made from it starts with. */
  again?: { line: string; asked: boolean };
  /**
   * Its lines; only where the page may show them. All of them, each with its
   * `label` (the row's own words, else the recipe's course), for a plan that
   * may lead Next up; the first few for a strip of pictures otherwise.
   */
  lines?: Array<{ href: string; name: string; slug?: string; label?: string }>;
}

/** One dated holiday as the homepage draws it (the route's `feastViews`). */
export interface FeastView {
  slug: string;
  rule: string;
  label: string;
  /** "52 dishes · 7 drinks · featured", spelled out on the server. */
  counts: string;
  cards: FeastCourse[];
  also: Array<Pick<FeastCourse, "slug" | "label" | "count">>;
  top: string[];
  /**
   * The plans filed under it, newest first (66a); which show, in what
   * order, is the day's (67a, `PlanYears`).
   */
  plans: string[];
  /**
   * Editor only: `/group/new` filled in from the menu ("Start a plan from
   * the menu", and 67a's "Start a 2026 plan" with the year in its name).
   */
  startPlan?: GroupPrefill;
  /** Editor only, with a model: `/curator` with the ask filled in. */
  curatorHref?: string;
}

const menuHref = (slug: string) => `/holidays/${slug}`;

function Countdown({ days, testId }: { days: number; testId: string }) {
  return (
    <span
      className="font-mono text-sm whitespace-nowrap text-primary tabular-nums"
      data-testid={testId}
    >
      {countdownLabel(days)}
    </span>
  );
}

/** A dish in Next up: a row on a phone, a card in a row of six on a computer. */
function DishLink({
  href,
  picture,
  eyebrow,
  name,
}: {
  href: string;
  picture: ReactNode;
  eyebrow?: string;
  name: string;
}) {
  return (
    <Link
      href={href}
      className="group grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-3 border-b border-border py-1.5 lg:flex lg:flex-col lg:items-stretch lg:gap-1.5 lg:border-0 lg:py-0"
    >
      <div className="size-14 overflow-hidden rounded-md bg-muted lg:aspect-square lg:size-auto">
        {picture}
      </div>
      <span className="flex min-w-0 flex-col">
        {eyebrow && (
          <span className="font-mono text-[0.6875rem] leading-4 font-medium tracking-[0.08em] text-muted-foreground uppercase">
            {eyebrow}
          </span>
        )}
        <span className="text-[0.9375rem] leading-5 font-medium group-hover:underline group-hover:underline-offset-4 lg:text-sm">
          {name}
        </span>
      </span>
    </Link>
  );
}

const DISH_GRID = "flex flex-col lg:grid lg:grid-cols-6 lg:gap-3.5";

/** A course on the menu row: its picture, "MAINS · 6" and the dish. */
function CourseCard({
  feast,
  course,
  pick,
}: {
  feast: FeastView;
  course: FeastCourse;
  pick?: string;
}) {
  const page = useHomeDay();
  const name = pick ? page?.names[pick] : undefined;
  const picture = pick ? (page?.cards[pick] ?? page?.thumbs[pick]) : undefined;
  return (
    <li data-testid="feast-course" data-course={course.slug}>
      <DishLink
        href={pick ? `/recipe/${pick}` : menuHref(feast.slug)}
        picture={picture ?? <Monogram label={name ?? course.label} small />}
        eyebrow={`${course.label} · ${course.count}`}
        name={name ?? `See the ${course.label.toLowerCase()}`}
      />
    </li>
  );
}

/**
 * Whether a plan shows its day (66a review): a dated entry at render time
 * (`datedEntry`) — a date set ahead, or a day plan not over — never the
 * moment an undated plan was saved. Waits for the browser's day.
 */
function comingOrOn(
  plan: PlanView,
  today: string | undefined,
  now: number | undefined,
): boolean {
  return today !== undefined && datedEntry(plan, now, parseDayKey(today));
}

/** A plan's row: a 44 px link with its name, how much is on it and its day. */
function PlanRow({
  plan,
  day,
  from,
  later,
  children,
}: {
  plan: PlanView;
  /** Show its day: a dated entry still to come or on now. */
  day: boolean;
  /** An earlier year's, among a later year's: "· from Christmas 2025". */
  from?: string;
  /** 67a: dated a later year — say so beside it, a mistyped year. */
  later: boolean;
  /** Next up's plan: its recipes, under a larger name. */
  children?: ReactNode;
}) {
  const start = parseDayKey(plan.start);
  const note = `home-plan-later-${plan.slug}`;
  return (
    <li className="flex flex-col">
      <Link
        href={`/group/${plan.slug}`}
        className="group inline-flex min-h-11 max-w-full flex-row flex-wrap items-center gap-x-2 text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        data-testid="feast-plan"
        {...(later ? { "aria-describedby": note } : {})}
      >
        <span
          className={
            children
              ? "font-display text-xl leading-tight font-semibold tracking-tight group-hover:underline group-hover:underline-offset-4"
              : "font-semibold group-hover:underline group-hover:underline-offset-4"
          }
        >
          {plan.name}
        </span>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          · {plan.count}
          {day && !later && (
            <>
              {" · "}
              <time dateTime={plan.start}>{formatDayShort(start)}</time>
            </>
          )}
          {from !== undefined && ` · from ${from}`}
        </span>
      </Link>
      {later && (
        <p
          id={note}
          className="flex flex-row items-center gap-1.5 pb-2 text-xs text-muted-foreground"
          data-testid="feast-plan-later"
        >
          <CalendarClockIcon aria-hidden className="size-3.5 shrink-0" />
          <span>
            Dated{" "}
            <time dateTime={plan.start}>
              {formatDayShort(start)} {start.year}
            </time>{" "}
            — check the date?
          </span>
        </p>
      )}
      {children}
    </li>
  );
}

/**
 * A holiday's plans (66a; 67a by usefulness, Roger's a09): this year's
 * first — the year of the holiday's next occurrence — then any dated a
 * later year, each marked "Dated … — check the date?", then the latest
 * earlier year's when this year has none ("Plans from Christmas 2025" —
 * the occurrence, not the calendar year). With plans this year, the
 * earlier year's fold under the list, one 44 px row. Every
 * year-dependent word, and the fold, waits for the browser's day.
 */
function PlanList({
  feast,
  plans,
  years,
  folded,
  lead,
}: {
  feast: FeastView;
  plans: PlanView[];
  years: PlanYears;
  folded: PlanView[];
  /** Next up: the first plan's recipes, under its name. */
  lead?: ReactNode;
}) {
  const page = useHomeDay();
  if (plans.length === 0) return null;
  const known = page?.known === true;
  const today = known ? page.today : undefined;
  const later = new Set(years.later);
  /* Every plan listed is an earlier year's: the eyebrow says which. */
  const allPast =
    known && years.current === 0 && years.later.length === 0
      ? years.pastYear
      : undefined;
  const id = `home-plans-${feast.slug}`;
  return (
    <div className="flex w-full min-w-0 flex-col" data-testid="feast-plans">
      <p
        id={id}
        className="font-mono text-[0.6875rem] leading-4 font-medium tracking-[0.08em] text-muted-foreground uppercase"
      >
        {plans.length === 1 ? "Plan" : "Plans"}
        {allPast !== undefined && ` from ${feast.label} ${allPast}`}
      </p>
      <ul aria-labelledby={id} className="flex flex-col">
        {plans.map((plan, index) => {
          const isLater = known && later.has(plan.slug);
          const isPast =
            !years.thisYear && index >= years.current && !later.has(plan.slug);
          return (
            <PlanRow
              key={plan.slug}
              plan={plan}
              day={comingOrOn(plan, today, page?.now)}
              later={isLater}
              {...(known &&
              isPast &&
              allPast === undefined &&
              years.pastYear !== undefined
                ? { from: `${feast.label} ${years.pastYear}` }
                : {})}
            >
              {index === 0 && lead}
            </PlanRow>
          );
        })}
      </ul>
      {known && folded.length > 0 && years.pastYear !== undefined && (
        <details className="group/folded" data-testid="feast-plans-folded">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
            {folded.length === 1 ? "A plan" : `${folded.length} plans`} from{" "}
            {feast.label} {years.pastYear}
            <ChevronDownIcon
              aria-hidden
              className="size-4 transition-transform group-open/folded:rotate-180"
            />
          </summary>
          <ul
            aria-label={`Plans from ${feast.label} ${years.pastYear}`}
            className="flex flex-col"
          >
            {folded.map((plan) => (
              <PlanRow key={plan.slug} plan={plan} day={false} later={false} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * 67a (Roger's a05): "Start a 2026 plan" beside a holiday's plans when
 * it has no plan this year (`thisYear`: filed under it, listed here or
 * under an earlier holiday) — the year of its next occurrence, on the
 * browser's day. It opens what "Start a plan from the menu" opens, named
 * for the year ("Christmas 2026"), since last year's plan likely took the
 * bare name. 72b: before it, the last plan as the start (`StartFromLast`).
 */
function StartYearPlan({
  feast,
  plans,
  years,
}: {
  feast: FeastView;
  /** The plans listed; with none this year, the past ones are among them. */
  plans: PlanView[];
  years: PlanYears;
}) {
  const page = useHomeDay();
  if (!feast.startPlan || !page?.known || years.thisYear) return null;
  const past = plans.filter(
    (plan) => plan.again && !years.later.includes(plan.slug),
  );
  const last = past.find((plan) => plan.again?.asked) ?? past[0];
  const whose =
    years.pastYear === years.year - 1 ? "last year" : String(years.pastYear);
  return (
    <>
      {last?.again && (
        <StartFromLast
          title={`${feast.label} ${years.year}`}
          whose={whose}
          plan={last}
          again={last.again}
          year={years.year}
          /* Several: say which. */
          named={plans.length > 1}
        />
      )}
      <Button asChild variant="outline" size="sm">
        <Link
          href={groupPrefillHref({
            ...feast.startPlan,
            name: `${feast.label} ${years.year}`,
          })}
          data-testid="feast-plan-start-year"
        >
          <CalendarPlusIcon aria-hidden />
          Start a {years.year} plan
        </Link>
      </Button>
    </>
  );
}

/**
 * 72b: the last plan as this year's start. Once looked back on ("How did it
 * go?") it says what changes; without that it is the plan as it was, one
 * button beside the other.
 */
function StartFromLast({
  title,
  whose,
  plan,
  again,
  year,
  named,
}: {
  title: string;
  /** "last year", or the year. */
  whose: string;
  plan: PlanView;
  again: { line: string; asked: boolean };
  year: number;
  named: boolean;
}) {
  const from = `Start from ${named ? plan.name : `${whose}\u2019s`}`;
  const button = (
    <Button
      asChild
      size="sm"
      variant={again.asked ? "default" : "outline"}
      className={again.asked ? "self-start" : undefined}
    >
      <Link href={nextPlanHref(plan.slug, year)} data-testid="feast-plan-again">
        <CalendarPlusIcon aria-hidden />
        {from}
      </Link>
    </Button>
  );
  if (!again.asked) return button;
  return (
    <div
      className="flex w-full max-w-xl flex-col gap-2.5 rounded-lg border border-border bg-background p-3.5"
      data-testid="feast-plan-look-back"
    >
      <p className="font-semibold">{title}</p>
      <p className="text-sm break-words">
        {from}: {again.line}.
      </p>
      {button}
    </div>
  );
}

/** A plan's lines as a strip of pictures (the first `STRIP_LINES`). */
function planThumbs(
  plan: PlanView,
  page: ReturnType<typeof useHomeDay>,
): Array<{ href: string; name: string; thumb: ReactNode }> {
  return (plan.lines ?? []).slice(0, STRIP_LINES).map((line) => ({
    href: line.href,
    name: line.name,
    thumb: (line.slug ? page?.thumbs[line.slug] : undefined) ?? (
      <Monogram label={line.name} small />
    ),
  }));
}

/** A strip of small pictures, each a link named for its recipe. */
function Thumbs({
  label,
  items,
}: {
  label: string;
  items: Array<{ href: string; name: string; thumb: ReactNode }>;
}) {
  if (items.length === 0) return null;
  return (
    <ul
      aria-label={label}
      className="grid grid-cols-6 gap-1.5 sm:flex sm:flex-row sm:gap-2"
    >
      {items.map((item, index) => (
        <li key={`${index}-${item.href}`}>
          <Link
            href={item.href}
            aria-label={item.name}
            title={item.name}
            className="block aspect-square overflow-hidden rounded-md bg-muted transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:size-14"
          >
            {item.thumb}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Next up's plan: its recipes as the courses are drawn, in the plan's order,
 * then the plan and (for an editor) its shopping list. A phone shows the
 * first six of a long one, and the rest in place.
 */
function LeadPlan({
  plan,
  showShopping,
}: {
  plan: PlanView;
  showShopping: boolean;
}) {
  const page = useHomeDay();
  const [open, setOpen] = useState(false);
  const all = plan.lines ?? [];
  const lines = all.slice(0, LEAD_LINES);
  const more = all.length - lines.length;
  const folds = lines.length > LEAD_LINES_PHONE + LEAD_LINES_SLACK;
  const folded = folds && !open;
  const id = `home-lead-${plan.slug}`;
  return (
    <div className="flex flex-col gap-3 pt-1 pb-2">
      <ul id={id} aria-label={`On ${plan.name}`} className={DISH_GRID}>
        {lines.map((line, index) => (
          <li
            key={line.href}
            data-testid="lead-dish"
            className={
              folded && index >= LEAD_LINES_PHONE
                ? "hidden lg:block"
                : undefined
            }
          >
            <DishLink
              href={line.href}
              picture={
                (line.slug
                  ? (page?.cards[line.slug] ?? page?.thumbs[line.slug])
                  : undefined) ?? <Monogram label={line.name} small />
              }
              eyebrow={line.label}
              name={line.name}
            />
          </li>
        ))}
      </ul>
      {more > 0 && (
        <p
          className={`font-mono text-xs text-muted-foreground tabular-nums ${folded ? "hidden lg:block" : ""}`}
        >
          and {more} more on the plan
        </p>
      )}
      <div className="flex flex-row flex-wrap gap-2">
        {folds && (
          <Button
            type="button"
            variant="outline"
            className="lg:hidden"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            {open
              ? "Show fewer"
              : `Show ${lines.length - LEAD_LINES_PHONE} more`}
          </Button>
        )}
        <Button asChild variant="outline">
          <Link href={`/group/${plan.slug}`}>Open the plan</Link>
        </Button>
        {showShopping && (
          <Button asChild variant="outline">
            <Link href={`/group/${plan.slug}#plan-shopping-heading`}>
              <ShoppingCartIcon aria-hidden />
              Put it on the shopping list
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * The holiday's own dishes beside its plan: a course's lead each, never one
 * the plan has, as small pictures with their names under them.
 */
function Suggestions({
  feast,
  picks,
}: {
  feast: FeastView;
  picks: Map<string, string | undefined>;
}) {
  const page = useHomeDay();
  const items = feast.cards.flatMap((course) => {
    const slug = picks.get(course.slug);
    if (!slug) return [];
    const name = page?.names[slug] ?? slug;
    return [
      {
        href: `/recipe/${slug}`,
        name,
        thumb: page?.thumbs[slug] ?? page?.cards[slug] ?? (
          <Monogram label={name} small />
        ),
      },
    ];
  });
  const id = `home-ideas-${feast.slug}`;
  return (
    <div
      className="flex flex-col gap-2 border-t border-border pt-3"
      data-testid="feast-suggestions"
    >
      <div className="flex flex-row flex-wrap items-center justify-between gap-x-4">
        <h3
          id={id}
          className="font-mono text-[0.6875rem] leading-4 font-medium tracking-[0.08em] text-muted-foreground uppercase"
        >
          More ideas for {feast.label}
        </h3>
        <Link
          href={menuHref(feast.slug)}
          className="inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline"
        >
          Open the menu
        </Link>
      </div>
      {items.length > 0 && (
        <>
          <Thumbs label={`More ideas for ${feast.label}`} items={items} />
          <p className="text-sm text-muted-foreground">
            {items.map((item) => item.name).join(" · ")}
          </p>
        </>
      )}
    </div>
  );
}

/**
 * The next holiday: its plan's recipes with the menu's as suggestions, or
 * with no plan its menu by course (48e, canvas B's "Next up").
 */
function NextUp({
  feast,
  days,
  picks,
  lead,
  plans,
  years,
  folded,
  showShopping,
}: {
  feast: FeastView;
  days: number;
  picks: Map<string, string | undefined>;
  /** Its plan, when that has recipes to lead with (`homepageDay`'s `lead`). */
  lead?: PlanView;
  plans: PlanView[];
  years: PlanYears;
  folded: PlanView[];
  showShopping: boolean;
}) {
  const page = useHomeDay();
  const today = page ? parseDayKey(page.today) : undefined;
  const date =
    page?.known && today ? nextOccurrence(feast.rule, today) : undefined;
  const planList = plans.length > 0 && (
    <div className="flex flex-col items-start gap-2">
      <PlanList
        feast={feast}
        plans={plans}
        years={years}
        folded={folded}
        {...(lead
          ? { lead: <LeadPlan plan={lead} showShopping={showShopping} /> }
          : {})}
      />
      <StartYearPlan feast={feast} plans={plans} years={years} />
    </div>
  );
  return (
    <section
      aria-labelledby="home-next-eyebrow home-next"
      className="flex flex-col gap-4"
      data-testid="next-feast"
    >
      <div className="flex flex-row flex-wrap items-center justify-between gap-4">
        <div className="flex flex-row items-center gap-4">
          <DayLeaf day={date} />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p
              id="home-next-eyebrow"
              className="font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase"
            >
              Next up
            </p>
            <h2 className="flex flex-row flex-wrap items-baseline gap-x-3 font-display text-[1.625rem] leading-tight font-bold tracking-tight sm:text-3xl">
              <Link
                id="home-next"
                href={menuHref(feast.slug)}
                className="underline-offset-4 hover:underline"
              >
                {feast.label}
              </Link>
              {page?.known && <Countdown days={days} testId="next-countdown" />}
            </h2>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {feast.counts}
            </p>
          </div>
        </div>
        {!lead && (
          <Button asChild variant="outline" className="hidden sm:inline-flex">
            <Link href={menuHref(feast.slug)}>
              Open the menu
              <ArrowRightIcon aria-hidden />
            </Link>
          </Button>
        )}
      </div>
      {lead ? (
        <>
          {planList}
          <Suggestions feast={feast} picks={picks} />
        </>
      ) : (
        <>
          <ul
            aria-label={`${feast.label}'s menu by course`}
            className={DISH_GRID}
          >
            {feast.cards.map((course) => (
              <CourseCard
                key={course.slug}
                feast={feast}
                course={course}
                pick={
                  picks.has(course.slug)
                    ? picks.get(course.slug)
                    : course.picks[0]
                }
              />
            ))}
          </ul>
          {feast.also.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Also on the menu:{" "}
              {feast.also.map((course, index) => (
                <Fragment key={course.slug}>
                  {index > 0 && " · "}
                  <Link
                    href={menuHref(feast.slug)}
                    className="inline-flex min-h-6 items-center gap-1 text-primary underline-offset-4 hover:underline"
                  >
                    {course.label}
                    {/* The count as the cards write it ("SIDES · 20"), not
                    glued to the name ("Salads 2" read as a name). */}
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      · {course.count}
                    </span>
                  </Link>
                </Fragment>
              ))}
            </p>
          )}
          <Button asChild variant="outline" className="sm:hidden">
            <Link href={menuHref(feast.slug)}>Open the whole menu</Link>
          </Button>
          {planList ||
            (feast.startPlan ? (
              <div
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground sm:flex-row sm:flex-wrap sm:items-center"
                data-testid="feast-plan-prompt"
              >
                <p className="min-w-0 text-sm sm:min-w-64 sm:flex-1">
                  <b>No {feast.label} plan yet.</b>{" "}
                  <span className="text-muted-foreground">
                    Start one from the menu, a dish a course, or hand it to the
                    curator.
                  </span>
                </p>
                <Button asChild>
                  <Link href={groupPrefillHref(feast.startPlan)}>
                    <CalendarPlusIcon aria-hidden />
                    Start a plan from the menu
                  </Link>
                </Button>
                {feast.curatorHref && (
                  <Button asChild variant="outline">
                    <Link href={feast.curatorHref}>
                      <BotIcon aria-hidden />
                      Ask the curator
                    </Link>
                  </Button>
                )}
              </div>
            ) : null)}
        </>
      )}
    </section>
  );
}

/** One of the holidays after the next: its plans, else a few of its dishes. */
function ThenCard({
  feast,
  days,
  picks,
  plans,
  years,
  folded,
  showShopping,
}: {
  feast: FeastView;
  days: number;
  picks: string[];
  plans: PlanView[];
  years: PlanYears;
  folded: PlanView[];
  showShopping: boolean;
}) {
  const page = useHomeDay();
  const today = page ? parseDayKey(page.today) : undefined;
  const date =
    page?.known && today ? nextOccurrence(feast.rule, today) : undefined;
  const pickThumbs = picks.map((slug) => {
    const name = page?.names[slug] ?? slug;
    return {
      href: `/recipe/${slug}`,
      name,
      thumb: page?.thumbs[slug] ?? <Monogram label={name} small />,
    };
  });
  const [lead] = plans;
  return (
    <li
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-[1.125rem] text-card-foreground"
      data-testid="then-feast"
    >
      <div className="flex flex-row items-center gap-3.5">
        <DayLeaf day={date} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="flex flex-row flex-wrap items-baseline gap-x-2.5">
            <Link
              href={menuHref(feast.slug)}
              className="font-display text-xl leading-tight font-semibold tracking-tight underline-offset-4 hover:underline"
            >
              {feast.label}
            </Link>
            {page?.known && <Countdown days={days} testId="then-countdown" />}
          </h3>
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            {feast.counts}
          </p>
        </div>
      </div>
      {lead ? (
        <>
          <PlanList feast={feast} plans={plans} years={years} folded={folded} />
          <Thumbs label={`On ${lead.name}`} items={planThumbs(lead, page)} />
          <div className="mt-auto flex flex-row flex-wrap gap-2">
            <StartYearPlan feast={feast} plans={plans} years={years} />
            {/* One plan: its shopping list. Several: each plan's page has
                its own, and a button here couldn't say which. */}
            {showShopping && plans.length === 1 && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/group/${lead.slug}#plan-shopping-heading`}>
                  <ShoppingCartIcon aria-hidden />
                  Put it on the shopping list
                </Link>
              </Button>
            )}
            <Button asChild variant="ghost" size="sm">
              <Link href={menuHref(feast.slug)}>Open the menu</Link>
            </Button>
          </div>
        </>
      ) : (
        <>
          <Thumbs label={`From ${feast.label}`} items={pickThumbs} />
          {pickThumbs.length > 0 && (
            <p className="text-sm">
              {pickThumbs.map((item) => item.name).join(" · ")}
            </p>
          )}
        </>
      )}
    </li>
  );
}

/**
 * A dated plan as its own entry (66a), dressed as a holiday's card so the
 * list reads as one calendar: its day as the leaf, "Plan" where a holiday
 * has none, its name (→ the plan), the countdown — "on now" while a
 * whole-day plan runs — how much is on it, and its lines' pictures.
 */
function PlanCard({ entry, plan }: { entry: PlanEntry; plan: PlanView }) {
  const page = useHomeDay();
  const start = page?.known ? parseDayKey(plan.start) : undefined;
  const id = `home-plan-${plan.slug}`;
  return (
    <li
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-[1.125rem] text-card-foreground"
      data-testid="dated-plan"
      data-plan={plan.slug}
    >
      <div className="flex flex-row items-center gap-3.5">
        <DayLeaf day={start} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="font-mono text-[0.6875rem] leading-4 font-medium tracking-[0.08em] text-muted-foreground uppercase">
            Plan
          </p>
          <h3 className="flex flex-row flex-wrap items-baseline gap-x-2.5">
            <Link
              id={id}
              href={`/group/${plan.slug}`}
              className="font-display text-xl leading-tight font-semibold tracking-tight underline-offset-4 hover:underline"
            >
              {plan.name}
            </Link>
            {page?.known && (
              <span
                className="font-mono text-sm whitespace-nowrap text-primary tabular-nums"
                data-testid="plan-countdown"
              >
                {entry.running ? "on now" : countdownLabel(entry.days)}
              </span>
            )}
          </h3>
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            {plan.count}
          </p>
        </div>
      </div>
      <Thumbs label={`On ${plan.name}`} items={planThumbs(plan, page)} />
    </li>
  );
}

/**
 * The holidays on the homepage (48e, canvas B), with the plans (66a, Roger
 * 2026-12-18) — one calendar, soonest first:
 *
 * - dated plans that come before the next holiday, each its own card;
 * - **Next up** — the next holiday: with a plan, that plan's recipes and the
 *   menu's as smaller suggestions; with none, its menu by course, each course
 *   a card with its count and its lead dish (`homepageFeasts`); its plans (this
 *   year's first, a dated one first with its day; 67a: a later year's
 *   marked, the past after) or (editor only) a prompt to start one;
 * - **Then**: the two holidays after it — their plans, else a few of their
 *   dishes — and the dated plans among them, by date; and "After that".
 *
 * A client island: which holiday is next, and which plans are still to
 * come, is the reader's day's (`homepageDay`). Nothing renders when no
 * holiday is within 180 days and no plan is dated, or the site has neither.
 */
export function Feasts({
  feasts,
  plans,
  showShopping = false,
}: {
  feasts: FeastView[];
  /** Every plan the page may show, by slug. */
  plans: Record<string, PlanView>;
  showShopping?: boolean;
}) {
  const page = useHomeDay();
  if (!page) return null;
  const { day } = page;
  const bySlug = new Map(feasts.map((feast) => [feast.slug, feast]));
  const plansOf = (slugs: string[]) =>
    slugs.flatMap((slug) => (plans[slug] ? [plans[slug]] : []));
  const next = day.next && bySlug.get(day.next.slug);
  const picks = new Map(
    (day.next?.cards ?? []).map((card) => [card.slug, card.pick]),
  );
  const before = day.before.flatMap((entry) =>
    plans[entry.slug] ? [{ entry, plan: plans[entry.slug] }] : [],
  );
  const then = day.then.flatMap((entry) => {
    if (entry.kind === "plan") {
      const plan = plans[entry.slug];
      return plan
        ? [
            {
              key: `plan-${entry.slug}`,
              node: <PlanCard entry={entry} plan={plan} />,
            },
          ]
        : [];
    }
    const feast = bySlug.get(entry.slug);
    return feast
      ? [
          {
            key: `holiday-${entry.slug}`,
            node: (
              <ThenCard
                feast={feast}
                days={entry.days}
                picks={entry.picks}
                plans={plansOf(entry.plans)}
                years={entry.planYears}
                folded={plansOf(entry.planYears.folded)}
                showShopping={showShopping}
              />
            ),
          },
        ]
      : [];
  });
  const after = day.after && bySlug.get(day.after.slug);
  return (
    <>
      {before.length > 0 && (
        <ul
          aria-label="Plans coming up"
          className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5"
        >
          {before.map(({ entry, plan }) => (
            <PlanCard key={plan.slug} entry={entry} plan={plan} />
          ))}
        </ul>
      )}
      {next && day.next && (
        <NextUp
          feast={next}
          days={day.next.days}
          picks={picks}
          {...(day.next.lead ? { lead: plans[day.next.lead] } : {})}
          plans={plansOf(day.next.plans)}
          years={day.next.planYears}
          folded={plansOf(day.next.planYears.folded)}
          showShopping={showShopping}
        />
      )}
      {then.length > 0 && (
        <section aria-labelledby="home-then" className="flex flex-col gap-4">
          <div className="flex flex-row flex-wrap items-baseline justify-between gap-x-4">
            <h2
              id="home-then"
              className="font-display text-2xl font-semibold tracking-tight"
            >
              Then
            </h2>
            <Link
              href="/holidays"
              className="inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline"
            >
              All holidays
            </Link>
          </div>
          <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
            {then.map(({ key, node }) => (
              <Fragment key={key}>{node}</Fragment>
            ))}
          </ul>
          {after && day.after && page.known && (
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              After that:{" "}
              <Link
                href={menuHref(after.slug)}
                className="text-primary underline-offset-4 hover:underline"
              >
                {after.label}
              </Link>
              , {countdownLabel(day.after.days)} · {after.counts}
            </p>
          )}
        </section>
      )}
    </>
  );
}

export default Feasts;
