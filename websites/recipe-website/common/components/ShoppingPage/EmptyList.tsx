"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronRight,
  History,
  ListChecks,
  Search,
} from "lucide-react";
import { upcomingPlans } from "../../controller/homepagePlans";
import {
  formatDayShort,
  parseDayKey,
  type CalendarDay,
} from "../../util/holidays";
import type { ShoppingPlanAhead } from "../../util/shoppingPlansAhead";
import {
  shoppingListHref,
  type ShoppingListSummary,
} from "../../util/shoppingLists";
import type { ShoppingView } from "../../util/shoppingView";
import { usePageTime, useToday } from "../Homepage/useToday";

/** What the page knows of where to go next, the same in Plan and in Shop. */
export interface EmptyListNext {
  /** The list shown, which is never offered as another. */
  listId: string;
  /** Every list not deleted, where the page has more than one to know of. */
  lists?: readonly ShoppingListSummary[];
  /** The dated plans that may still be ahead; the browser's day decides. */
  ahead?: readonly ShoppingPlanAhead[];
  /** The list as it was (`docs/shopping-rewind.md`). */
  rewind?: string;
}

/** At most this many of each: a way on, not another list to read. */
const SHOWN = 2;

/** "today", "tomorrow", "Sat 26 Dec"; a plan under way is "now". */
function whenLabel(
  plan: { days: number; running: boolean },
  start: CalendarDay,
): string {
  if (plan.running) return "now";
  if (plan.days === 0) return "today";
  if (plan.days === 1) return "tomorrow";
  return formatDayShort(start);
}

function NextLink({
  href,
  icon,
  children,
  detail,
}: {
  href: string;
  icon: ReactNode;
  children: ReactNode;
  detail?: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-11 items-center gap-3 px-3 py-2 text-left hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {icon}
        <span className="min-w-0 flex-1 break-words font-medium">
          {children}
        </span>
        {detail && (
          <span className="shrink-0 text-sm text-muted-foreground">
            {detail}
          </span>
        )}
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
      </Link>
    </li>
  );
}

/**
 * What the list says when nothing on it is left to buy, and where to go from
 * there: another list with lines left (this one may only be the one opened
 * last), the next plans to shop for, all the plans, the recipes. A plan and a
 * recipe each add from their own page.
 *
 * A list whose lines are all ticked or probably at home is not empty: it says
 * which, and points only at another list that has something left.
 */
export function EmptyList({
  view,
  listId,
  lists = [],
  ahead = [],
  rewind,
  add,
}: EmptyListNext & {
  view: ShoppingView;
  /** Where this layout's add box is. */
  add: "above" | "below";
}) {
  const today = useToday(null);
  const now = usePageTime();
  const empty = view.counts.items === 0;
  const others = lists
    .filter((each) => each.id !== listId && !each.archived && each.left > 0)
    .slice(0, SHOWN);
  /* The server doesn't know the reader's day: no plans until the browser's. */
  const plans =
    empty && today
      ? upcomingPlans(ahead, parseDayKey(today), undefined, now).slice(0, SHOWN)
      : [];
  const names = new Map(ahead.map((plan) => [plan.slug, plan.name]));
  const icon = "size-4 shrink-0 text-muted-foreground";
  const { checked, onHand } = view.counts;

  return (
    <div
      className="flex flex-col gap-3 py-6 print:hidden"
      data-testid="shopping-empty"
    >
      <p className="text-center text-muted-foreground">
        {empty
          ? `The list is empty. Add lines ${add}, or start from one of these.`
          : [
              "Nothing left to buy.",
              checked > 0 && `${checked} ticked.`,
              onHand > 0 && `${onHand} probably at home.`,
            ]
              .filter(Boolean)
              .join(" ")}
      </p>
      {(empty || others.length > 0) && (
        <nav aria-label="Where to go next" className="mx-auto w-full max-w-md">
          <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {others.map((each) => (
              <NextLink
                key={each.id}
                href={shoppingListHref(each.id)}
                icon={<ListChecks aria-hidden className={icon} />}
                detail={`${each.left} left`}
              >
                {each.name}
              </NextLink>
            ))}
            {plans.map((plan) => (
              <NextLink
                key={plan.slug}
                href={`/group/${plan.slug}`}
                icon={<CalendarDays aria-hidden className={icon} />}
                detail={whenLabel(plan, parseDayKey(plan.start))}
              >
                {names.get(plan.slug)}
              </NextLink>
            ))}
            {empty && (
              <>
                {rewind && (
                  <NextLink
                    href={rewind}
                    icon={<History aria-hidden className={icon} />}
                  >
                    See what was on it
                  </NextLink>
                )}
                <NextLink
                  href="/groups"
                  icon={<CalendarDays aria-hidden className={icon} />}
                >
                  Pick a meal plan
                </NextLink>
                <NextLink
                  href="/search"
                  icon={<Search aria-hidden className={icon} />}
                >
                  Find a recipe
                </NextLink>
              </>
            )}
          </ul>
        </nav>
      )}
      {empty && (
        <p className="text-center text-sm text-muted-foreground">
          A plan or a recipe adds what it needs from its own page.
        </p>
      )}
    </div>
  );
}
