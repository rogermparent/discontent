"use client";

import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { lookBackDraft } from "../../state/kinds";
import { useAppState } from "../../state/useAppState";
import {
  LOOK_BACK_HOME_DAYS,
  asksHowItWent,
  lookBackHref,
} from "../../util/planLookBack";
import { useHomeDay } from "./HomeDay";

/** A holiday's plan that is over, or nearly, and not looked back on. */
export interface AskedPlan {
  slug: string;
  name: string;
  /** The last day it is eaten, `YYYY-MM-DD`. */
  over: string;
}

/**
 * "How did Christmas 2026 go?" on the homepage (72b, editor only): from the
 * day after a holiday with a plan, for two weeks, the latest one. Its page
 * asks the questions; "Not now" there takes this away too.
 */
export function HomeLookBack({ plans }: { plans: AskedPlan[] }) {
  const page = useHomeDay();
  const plan = plans.find(
    ({ over }) =>
      page !== null && asksHowItWent(over, page.today, LOOK_BACK_HOME_DAYS),
  );
  return plan ? <Ask plan={plan} /> : null;
}

function Ask({ plan }: { plan: AskedPlan }) {
  const [draft] = useAppState(lookBackDraft, plan.slug);
  if (draft?.later) return null;
  return (
    <Link
      href={lookBackHref(plan.slug)}
      data-testid="home-look-back"
      className="group flex min-h-11 max-w-[52rem] flex-row items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-2.5 text-card-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold break-words group-hover:underline group-hover:underline-offset-4">
          How did {plan.name} go?
        </span>
        <span className="text-sm text-muted-foreground">
          Say what to keep and what to change while you remember.
        </span>
      </span>
      <ArrowRightIcon aria-hidden className="size-4 shrink-0 text-primary" />
    </Link>
  );
}
