"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRightIcon } from "lucide-react";
import { countLabel } from "recipe-website-common/controller/homepageIntents";
import { useToday } from "recipe-website-common/components/Homepage/useToday";

const QUICK_QUERY = "tag:quick tag:main";
const WARM_QUERY = "tag:warm-drinks";

const eyebrow =
  "font-mono text-xs leading-4 font-medium tracking-[0.08em] text-muted-foreground uppercase";

/** A day's turn: the slugs shown, quick dinners then warm drinks. */
export interface DayPicks {
  quick: string[];
  warm: string[];
}

/** `/search` for a query, as the old Tonight row opened it (42f's Df3). */
function searchHref(query: string): string {
  return `/search?q=${encodeURIComponent(query)}`;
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
 * Tonight's quick dinners and warm drinks for the reader's day (66b
 * review): `days` holds the server's day and the days either side, drawn
 * on the server (`TonightIdeas`); the server's day draws the first render
 * and the browser's takes over at hydration (`useToday`, as the homepage).
 */
export function TonightPick({
  days,
  today: serverToday,
  rows,
  quickTotal,
  warmTotal,
}: {
  days: Record<string, DayPicks>;
  /** The server's day, `YYYY-MM-DD`. */
  today: string;
  /** Each shown recipe's row, by slug. */
  rows: Record<string, ReactNode>;
  quickTotal: number;
  warmTotal: number;
}) {
  const today = useToday(serverToday) ?? serverToday;
  const { quick, warm } = days[today] ??
    days[serverToday] ?? {
      quick: [],
      warm: [],
    };
  return (
    <>
      {quick.length > 0 && (
        <div className="flex flex-col gap-3" data-testid="curator-ideas-quick">
          <h3 className={eyebrow}>
            A quick dinner{" "}
            <span className="tracking-normal normal-case">
              · {countLabel(quickTotal, "quick main")}
            </span>
          </h3>
          <ul className="flex flex-col gap-3">
            {quick.map((slug) => rows[slug])}
          </ul>
          <MoreLink href={searchHref(QUICK_QUERY)}>
            All {countLabel(quickTotal, "quick main")}
          </MoreLink>
        </div>
      )}
      {warm.length > 0 && (
        <div className="flex flex-col gap-3" data-testid="curator-ideas-warm">
          <h3 className={eyebrow}>
            Something warm{" "}
            <span className="tracking-normal normal-case">
              · {countLabel(warmTotal, "warm drink")}
            </span>
          </h3>
          <ul className="flex flex-col gap-3">
            {warm.map((slug) => rows[slug])}
          </ul>
          <MoreLink href={searchHref(WARM_QUERY)}>
            All {countLabel(warmTotal, "warm drink")}
          </MoreLink>
        </div>
      )}
    </>
  );
}
