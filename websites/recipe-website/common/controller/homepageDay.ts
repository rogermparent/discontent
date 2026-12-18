import { withinComingUpWindow, type CalendarDay } from "../util/holidays";
import type { ShownFeature } from "./homepageComingUp";
import { PLAN_LIMIT, upcomingPlans, type DayPlan } from "./homepagePlans";

/**
 * What the homepage shows on one day (48e, canvas B; 47h's `homepageShown`
 * before it; 66a without Tonight, with the plans), worked out once in the
 * browser on the reader's day — the server's for the first render — so
 * every section agrees. Pure and dependency-light: the browser imports it.
 *
 * **A recipe shows once on the page, and the earliest section wins**, in
 * the page's reading order: the next holiday's courses, the holidays after
 * it, Featured, New in the collection. A plan shown above (under its
 * holiday, or as a dated entry) is not shown again in "On the plan" or
 * Featured.
 */

/** Holidays after the next one that get a card ("Then"). */
export const THEN_LIMIT = 2;
/** Pictures on a "Then" card with no plan. */
export const THEN_PICKS = 4;

/** The day as a whole number, for a pick that moves once a day. */
export function dayNumber({ year, month, day }: CalendarDay): number {
  return Math.round(Date.UTC(year, month - 1, day) / 86_400_000);
}

/**
 * `count` items of `items` starting at `seed` (wrapping), each once: the
 * day's turn through a fixed list, so every candidate gets its night.
 */
export function rotate<T>(items: T[], seed: number, count: number): T[] {
  if (items.length === 0) return [];
  const start = ((seed % items.length) + items.length) % items.length;
  const out: T[] = [];
  for (let i = 0; i < Math.min(count, items.length); i++) {
    out.push(items[(start + i) % items.length]);
  }
  return out;
}

/** A dated holiday as the day reads it. */
export interface DayFeast {
  slug: string;
  rule: string;
  /** Each course card's candidates, in lead order. */
  cards: Array<{ slug: string; picks: string[] }>;
  /** Every recipe's slug in lead order, for a card's pictures. */
  top: string[];
  /**
   * 66a: the plans filed under it, of the latest year any is in (Roger's
   * rule, `latestYearPlans`), newest first.
   */
  plans?: string[];
}

/** A dated plan as its own entry (66a). */
export interface PlanEntry {
  kind: "plan";
  slug: string;
  /** Days to its start; 0 while it runs. */
  days: number;
  running: boolean;
}

/** A holiday after the next one ("Then"). */
export interface HolidayEntry {
  kind: "holiday";
  slug: string;
  days: number;
  /** Its pictures — none when it has plans. */
  picks: string[];
  /** Its plans: the dated ones filed under it first, then the year's. */
  plans: string[];
}

export interface HomepageDay {
  /**
   * 66a: dated plans before the next holiday (all of them when no holiday
   * is within the window), soonest first.
   */
  before: PlanEntry[];
  /** The soonest dated holiday within 180 days, with each card's pick. */
  next?: {
    slug: string;
    days: number;
    cards: Array<{ slug: string; pick?: string }>;
    plans: string[];
  };
  /**
   * The holidays after it, each with its pictures (none when it has
   * plans), and the dated plans among them, in date order.
   */
  then: Array<HolidayEntry | PlanEntry>;
  /** The holiday after those, for "After that: …". */
  after?: { slug: string; days: number };
  /** "On the plan"'s plan is shown above. */
  planShown: boolean;
  /** Featured's rows, in order, by `key`. */
  featured: string[];
  /** New in the collection's recipes, in order. */
  fresh: string[];
}

/** Each slug once, in first-seen order. */
const unique = (slugs: string[]) => [...new Set(slugs)];

/**
 * The day's answer.
 *
 * - **Next up**: the soonest holiday within the 180-day window; each card
 *   takes its first candidate nothing above shows, else its first (a
 *   course with a card still shows its dish).
 * - **Then**: the `THEN_LIMIT` after it; a holiday with plans shows them,
 *   one without its first `THEN_PICKS` unshown recipes. **After that**: the
 *   one after those.
 * - **Plans** (66a): a holiday's are the latest year's filed under it
 *   (`DayFeast.plans`). A dated plan (`upcomingPlans`: running or to come,
 *   within the window) filed under a holiday the page shows joins that
 *   holiday's plans, first — once, with its date (Da3); any other is its
 *   own entry by date, at most `PLAN_LIMIT`: before Next up when it comes
 *   first, else among Then's holidays, and dropped when it falls after the
 *   "After that" holiday (the page names nothing so far out).
 * - **Featured** less a holiday with a row above, a dated holiday outside
 *   the window (past), a plan shown above or in "On the plan", a recipe
 *   already shown or featured twice; cut to `featuredLimit`, and a
 *   dangling entry drops after the cut (22g: it takes its slot).
 * - **New in the collection**: the candidates nothing above shows, cut to
 *   `freshLimit` — the newest anyway when every one is above.
 */
export function homepageDay({
  today,
  now,
  feasts,
  plans = [],
  featured,
  featuredLimit,
  planGroup,
  fresh,
  freshLimit,
}: {
  today: CalendarDay;
  /**
   * 66a review: the render time, ms — the browser's, once known; a plan
   * dated ahead of it by hand is a dated entry (`datedEntry`).
   */
  now?: number;
  feasts: DayFeast[];
  /** 66a: the dated plans' candidates, each with its span and holidays. */
  plans?: DayPlan[];
  featured: ShownFeature[];
  featuredLimit: number;
  /** The plan "On the plan" shows (the newest). */
  planGroup?: string;
  /** New in the collection's candidates, newest first. */
  fresh: string[];
  freshLimit: number;
}): HomepageDay {
  const shown = new Set<string>();
  const coming = withinComingUpWindow(feasts, today);
  const [first, ...later] = coming;
  const thenFeasts = later.slice(0, THEN_LIMIT);
  const afterFeast = later[THEN_LIMIT];
  const onPageFeasts = first ? [first, ...thenFeasts] : [];

  /* The dated plans: under a holiday the page shows, else their own entry. */
  const datedUnder = new Map<string, string[]>();
  const own: PlanEntry[] = [];
  for (const plan of upcomingPlans(plans, today, undefined, now)) {
    const home = onPageFeasts.find((feast) =>
      plan.holidays.includes(feast.slug),
    );
    if (home) {
      datedUnder.set(home.slug, [
        ...(datedUnder.get(home.slug) ?? []),
        plan.slug,
      ]);
    } else if (!afterFeast || plan.days <= afterFeast.days) {
      own.push({
        kind: "plan",
        slug: plan.slug,
        days: plan.days,
        running: plan.running,
      });
    }
  }
  const ownShown = own.slice(0, PLAN_LIMIT);
  /*
   * Every plan shown once (66a review): one filed under two holidays the
   * page shows sits under the first — Next up, then Then in order — and
   * is left out of the later one's list. Called in that order.
   */
  const shownPlans = new Set<string>(ownShown.map((plan) => plan.slug));
  const plansOf = (feast: DayFeast & { days: number }) => {
    const list = unique([
      ...(datedUnder.get(feast.slug) ?? []),
      ...(feast.plans ?? []),
    ]).filter((slug) => !shownPlans.has(slug));
    for (const slug of list) shownPlans.add(slug);
    return list;
  };

  const next = first && {
    slug: first.slug,
    days: first.days,
    cards: first.cards.map((card) => {
      const pick = card.picks.find((slug) => !shown.has(slug)) ?? card.picks[0];
      if (pick) shown.add(pick);
      return { slug: card.slug, ...(pick ? { pick } : {}) };
    }),
    plans: plansOf(first),
  };
  const holidays = thenFeasts.map((feast): HolidayEntry => {
    const feastPlans = plansOf(feast);
    if (feastPlans.length > 0) {
      return {
        kind: "holiday",
        slug: feast.slug,
        days: feast.days,
        picks: [],
        plans: feastPlans,
      };
    }
    const picks = feast.top
      .filter((slug) => !shown.has(slug))
      .slice(0, THEN_PICKS);
    for (const slug of picks) shown.add(slug);
    return {
      kind: "holiday",
      slug: feast.slug,
      days: feast.days,
      picks,
      plans: [],
    };
  });
  /* Before Next up only when strictly sooner: a plan on its day follows it. */
  const before = next
    ? ownShown.filter((plan) => plan.days < next.days)
    : ownShown;
  const among = next ? ownShown.filter((plan) => plan.days >= next.days) : [];
  /* By date; on one day the holiday first, as on the almanac. */
  const then: Array<HolidayEntry | PlanEntry> = [...holidays, ...among].sort(
    (a, b) =>
      a.days - b.days ||
      (a.kind === b.kind ? 0 : a.kind === "holiday" ? -1 : 1),
  );
  const planShown = planGroup !== undefined && shownPlans.has(planGroup);

  const onPage = new Set(onPageFeasts.map((feast) => feast.slug));
  const inWindow = new Set(coming.map((feast) => feast.slug));
  const dated = new Set(feasts.map((feast) => feast.slug));
  const featuredRecipes = new Set<string>();
  const kept = featured
    .filter((entry) => {
      if (entry.holiday) {
        if (onPage.has(entry.holiday)) return false;
        if (dated.has(entry.holiday) && !inWindow.has(entry.holiday)) {
          return false;
        }
      }
      if (entry.group) {
        if (shownPlans.has(entry.group)) return false;
        if (!planShown && entry.group === planGroup) return false;
      }
      if (entry.recipe) {
        if (shown.has(entry.recipe) || featuredRecipes.has(entry.recipe)) {
          return false;
        }
        featuredRecipes.add(entry.recipe);
      }
      return true;
    })
    .slice(0, featuredLimit)
    .filter((entry) => !entry.dangling);
  for (const entry of kept) if (entry.recipe) shown.add(entry.recipe);
  const unseen = fresh.filter((slug) => !shown.has(slug));

  return {
    before,
    ...(next ? { next } : {}),
    then,
    ...(afterFeast
      ? { after: { slug: afterFeast.slug, days: afterFeast.days } }
      : {}),
    planShown,
    featured: kept.map((entry) => entry.key),
    fresh: (unseen.length > 0 ? unseen : fresh).slice(0, freshLimit),
  };
}
