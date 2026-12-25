"use client";

import {
  MAIN_SHOPPING_LIST,
  shoppingListHref,
} from "recipe-website-common/util/shoppingLists";
import { readKeptLibrary } from "../away/library";
import { ask } from "../pwa/offlineSession";
import { photoNeeds } from "../pwa/savedOffline";
import { planNeeds } from "./planNeeds";

/*
 * Plans taken along: the page's side of `public/sw-taken.js`
 * (`docs/taken-plans.md`).
 */

/** The shopping list a plan's lines are on, and the pages that show it. */
export interface TakenList {
  name: string;
  pages: string[];
}

/** A plan on this device, or on its way here, as the worker says. */
export interface TakenPlan {
  slug: string;
  name: string;
  recipes: number;
  /** How many photos it wants, how many are settled, and how many the editor doesn't have. */
  photos: number;
  done: number;
  gone: number;
  bytes: number;
  list: TakenList | null;
  state: "taking" | "ready" | "unfinished";
  /** Why it isn't finished. */
  why?: "away" | "full" | "stopped";
  /** When the recipes in it were read from the editor. */
  from: number;
  /** When it was last gone over. */
  checkedAt: number;
}

export interface Taken {
  plans: TakenPlan[];
  /** When the library kept here was read; 0 for none. */
  libraryAsOf: number;
  /** The editor is out of reach. */
  away: boolean;
}

const worker = () => navigator.serviceWorker?.controller ?? undefined;

/** What is taken here; undefined where no worker of this build answers. */
export async function readTaken(): Promise<Taken | undefined> {
  const at = worker();
  return at && (await ask<Taken>(at, { type: "taken" }, 5_000));
}

/** Longer than the worker's own limit: it answers by itself. */
const LIBRARY_MS = 100_000;

/** The editor's library, fetched now. False when it didn't come. */
export async function fetchLibrary(): Promise<boolean> {
  const at = worker();
  const answer =
    at &&
    (await ask<{ kept: boolean }>(at, { type: "take-library" }, LIBRARY_MS));
  return answer?.kept === true;
}

/** The list a plan is on, as the plan's page knows it. */
export function takenList(
  list: { id: string; name: string } | undefined,
): TakenList | null {
  if (!list) return null;
  /* The bottom bar's Shopping opens the first; the plan's link the second. */
  return {
    name: list.name,
    pages: ["/shopping", shoppingListHref(list.id || MAIN_SHOPPING_LIST)],
  };
}

const need = () => photoNeeds(window.screen, window.devicePixelRatio)[0];

/**
 * Take a plan: the library as the editor has it now, then whatever it lacks,
 * which the worker goes on with and tells of (`onTaken`). Answers "away" when
 * the editor didn't, and "missing" when it has no such plan.
 */
export async function takePlan(
  slug: string,
  list: TakenList | null,
): Promise<"taking" | "away" | "missing"> {
  if (!(await fetchLibrary())) return "away";
  const kept = await readKeptLibrary();
  if (!kept) return "away";
  const needs = planNeeds(kept.library, slug, need());
  if (!needs) return "missing";
  worker()?.postMessage({
    type: "take-plan",
    plan: { ...needs, list, from: kept.asOf },
  });
  return "taking";
}

export async function leavePlan(slug: string): Promise<void> {
  const at = worker();
  if (at) await ask(at, { type: "leave-plan", slug }, 10_000);
}

/** An hour: what a plan holds is gone over again after this at the latest. */
const CHECK_MS = 60 * 60_000;

/**
 * Whether a taken plan wants going over: cut short, or not looked at since the
 * recipes here changed, or for an hour (its list moves without them).
 */
export function isDue(plan: TakenPlan, libraryAsOf: number, now: number) {
  return (
    plan.state === "unfinished" ||
    plan.from < libraryAsOf ||
    now - plan.checkedAt > CHECK_MS
  );
}

/**
 * At home, bring the taken plans up to the recipes now on this device: a dish
 * added since gets its photo, a renamed plan is followed, and one deleted is
 * let go.
 */
export async function refreshTaken(): Promise<void> {
  const taken = await readTaken();
  if (!taken || taken.away || taken.plans.length === 0) return;
  const due = taken.plans.filter(
    (plan) =>
      plan.state !== "taking" && isDue(plan, taken.libraryAsOf, Date.now()),
  );
  if (due.length === 0) return;
  const kept = await readKeptLibrary();
  /* The public site's stands in away from home, and may be older. */
  if (!kept || kept.source !== "editor") return;
  for (const { slug, list } of due) {
    const needs = planNeeds(kept.library, slug, need());
    if (needs) {
      worker()?.postMessage({
        type: "take-plan",
        quiet: needs.slug === slug,
        plan: { ...needs, list, from: kept.asOf },
      });
    }
    if (needs?.slug !== slug) await leavePlan(slug);
  }
}

/** Hear of each change to a taken plan (`null`: let go). */
export function onTaken(
  listener: (slug: string, plan: TakenPlan | null) => void,
): () => void {
  const container = navigator.serviceWorker;
  if (!container) return () => undefined;
  const onMessage = (event: MessageEvent) => {
    const data = event.data as {
      type?: string;
      slug?: string;
      plan?: TakenPlan | null;
    } | null;
    if (data?.type === "taken-plan" && data.slug) {
      listener(data.slug, data.plan ?? null);
    }
  };
  container.addEventListener("message", onMessage);
  return () => container.removeEventListener("message", onMessage);
}
