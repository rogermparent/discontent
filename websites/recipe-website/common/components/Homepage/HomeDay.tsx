"use client";

import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  homepageDay,
  type DayFeast,
  type HomepageDay,
} from "../../controller/homepageDay";
import type { ShownFeature } from "../../controller/homepageComingUp";
import type { DayPlan } from "../../controller/homepagePlans";
import { parseDayKey } from "../../util/holidays";
import { useToday } from "./useToday";

/** The day's answer and what every island draws it with. */
export interface HomeDayValue {
  day: HomepageDay;
  /** The reader's day, `YYYY-MM-DD` — the server's until the browser's is known. */
  today: string;
  /**
   * Whether `today` is the browser's own yet. Countdowns and dates wait for
   * it, so the static export never prints a number from its build day.
   */
  known: boolean;
  /**
   * 66a review: the render time in the browser, ms (none on the server's
   * first render): a plan dated ahead of it by hand is dated (`datedEntry`).
   */
  now?: number;
  /** Small pictures by recipe slug, rendered on the server. */
  thumbs: Record<string, ReactNode>;
  /** Larger pictures (the course cards), by recipe slug. */
  cards: Record<string, ReactNode>;
  /** Recipe names by slug, for the holidays' recipes. */
  names: Record<string, string>;
}

const HomeDayContext = createContext<HomeDayValue | null>(null);

/*
 * The page's render time, read once per page load (a stable snapshot, as
 * `useSyncExternalStore` asks): the server's render has none, so hydration
 * matches and the browser's takes over right after.
 */
let loadedAt: number | undefined;
const noSubscribe = () => () => {};
function renderTime(): number {
  loadedAt ??= Date.now();
  return loadedAt;
}

/**
 * The homepage's day (48e, `homepageDay`): the next holiday and the ones
 * after it, the dated plans among them (66a), and which recipe shows where — a recipe once on the
 * page. Worked out once here on the browser's day (the server's for the
 * first render, as everywhere on the page), so the islands cannot disagree.
 */
export function HomeDayProvider({
  serverDay,
  feasts,
  planViews,
  plans,
  featured,
  featuredLimit,
  planGroup,
  fresh,
  freshLimit,
  thumbs,
  cards,
  names,
  children,
}: {
  serverDay: string;
  /** The holidays, each with the slugs of the plans filed under it. */
  feasts: Array<Omit<DayFeast, "plans"> & { plans?: string[] }>;
  /**
   * Every plan the page may show, by slug — the same record `Feasts`
   * draws, so the payload carries each date once (67a review).
   */
  planViews: Record<string, { date: number }>;
  /** 66a: the dated plans' spans and holidays. */
  plans: DayPlan[];
  featured: ShownFeature[];
  featuredLimit: number;
  planGroup?: string;
  fresh: string[];
  freshLimit: number;
  thumbs: Record<string, ReactNode>;
  cards: Record<string, ReactNode>;
  names: Record<string, string>;
  children: ReactNode;
}) {
  const browserDay = useToday(null);
  const today = browserDay ?? serverDay;
  const now = useSyncExternalStore<number | undefined>(
    noSubscribe,
    renderTime,
    () => undefined,
  );
  /* 67a: each holiday's plans with their dates, for the day's order. */
  const datedFeasts = useMemo<DayFeast[]>(
    () =>
      feasts.map((feast) => ({
        ...feast,
        plans: (feast.plans ?? []).flatMap((slug) =>
          planViews[slug] ? [{ slug, date: planViews[slug].date }] : [],
        ),
      })),
    [feasts, planViews],
  );
  const day = useMemo(
    () =>
      homepageDay({
        today: parseDayKey(today),
        ...(now !== undefined ? { now } : {}),
        feasts: datedFeasts,
        plans,
        featured,
        featuredLimit,
        ...(planGroup ? { planGroup } : {}),
        fresh,
        freshLimit,
      }),
    [
      today,
      now,
      datedFeasts,
      plans,
      featured,
      featuredLimit,
      planGroup,
      fresh,
      freshLimit,
    ],
  );
  const value = useMemo(
    () => ({
      day,
      today,
      known: browserDay !== null,
      ...(now !== undefined ? { now } : {}),
      thumbs,
      cards,
      names,
    }),
    [day, today, browserDay, now, thumbs, cards, names],
  );
  return (
    <HomeDayContext.Provider value={value}>{children}</HomeDayContext.Provider>
  );
}

/** The day's answer; `null` outside a `HomeDayProvider`. */
export function useHomeDay(): HomeDayValue | null {
  return useContext(HomeDayContext);
}
