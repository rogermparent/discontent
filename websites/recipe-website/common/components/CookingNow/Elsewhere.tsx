"use client";

import { createContext, useContext } from "react";
import Link from "next/link";
import { MonitorSmartphone } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { openingScale } from "../../state/kinds";
import type { ScreenKind, SharedTimer } from "../../util/cookingShare";
import type { KitchenLinkView, KitchenOffer } from "../../util/kitchenLink";
import { formatScale, parseScale } from "../../util/scale";
import { dishHref, dishStep } from "./cookingNow";

/*
 * Carry on cooking on another screen (`docs/cook-another-screen.md`): what this
 * one offers when something is going on another of the cook's, and the line in
 * the cook view that says they are on it together. The editor's alone provides
 * it (`editor/src/cooking`); on the public site there is none.
 */

export interface CookingElsewhere extends KitchenLinkView {
  /** What this screen is, to tell two phones apart. */
  here: ScreenKind;
  carryOn(): void;
  notNow(): void;
  apart(): void;
}

export const CookingElsewhereContext = createContext<
  CookingElsewhere | undefined
>(undefined);

/** "your phone", or "your other phone" on a phone. */
const screenName = (on: ScreenKind, here: ScreenKind) =>
  on === here ? `your other ${on}` : `your ${on}`;

const clock = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** "timer rings at 12:10 PM", for the one up first. */
function timersText(timers: readonly SharedTimer[]): string | undefined {
  const going = timers
    .filter(({ endsAt }) => endsAt !== undefined)
    .sort((a, b) => a.endsAt! - b.endsAt!);
  const [first] = going;
  if (!first) {
    return timers.length > 0
      ? `${timers.length === 1 ? "timer" : `${timers.length} timers`} paused`
      : undefined;
  }
  const done = first.endsAt! <= Date.now();
  const which = done ? "timer done" : `timer rings at ${clock(first.endsAt!)}`;
  return going.length > 1
    ? `${going.length} timers, ${done ? "one done" : `the first at ${clock(first.endsAt!)}`}`
    : which;
}

function offerText({ dishes, timers }: KitchenOffer) {
  const lead = [...dishes].sort((a, b) => b.dish.at - a.dish.at)[0];
  /* Set there, or the link's it was opened by: a plan's double batch. */
  const scale =
    lead &&
    parseScale(
      openingScale(
        lead.scale,
        new URLSearchParams(lead.dish.query).get("scale"),
      ),
    );
  const more = dishes.length - 1;
  return {
    lead,
    title: lead?.dish.name ?? timers[0]?.label ?? "Cooking",
    facts: [
      lead && dishStep(lead.dish),
      scale && !scale.equals(1) && formatScale(scale),
      timersText(timers),
      more > 0 && `${more} more ${more === 1 ? "dish" : "dishes"}`,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

/** What is going on another screen, to carry on with here or not. In a cook
 * view, only for the dish it shows. */
export function ElsewhereOffer({
  slug,
  className,
}: {
  slug?: string;
  className?: string;
}) {
  const elsewhere = useContext(CookingElsewhereContext);
  const offer = elsewhere?.offer;
  if (!elsewhere || !offer) return null;
  if (slug && !offer.dishes.some(({ dish }) => dish.slug === slug)) return null;
  const { lead, title, facts } = offerText(offer);
  const shown = slug
    ? offer.dishes.find(({ dish }) => dish.slug === slug)
    : lead;
  const href = shown && dishHref(shown.dish);
  const go = "h-11 flex-1";
  return (
    <section
      aria-label="Cooking on another screen"
      data-testid="cooking-elsewhere"
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-primary bg-card p-3 text-card-foreground shadow-sm print:hidden",
        className,
      )}
    >
      <p className="flex gap-2.5 text-sm">
        <MonitorSmartphone
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-primary"
        />
        <span className="min-w-0">
          <b className="block text-base leading-tight font-semibold">
            {title} is going on {screenName(offer.on, elsewhere.here)}
          </b>
          <span className="text-muted-foreground">{facts}</span>
        </span>
      </p>
      <div className="flex gap-2">
        {href ? (
          <Button asChild className={go}>
            <Link
              href={href}
              /* The cook view open on it already: no page to go back to. */
              replace={slug !== undefined}
              onClick={elsewhere.carryOn}
            >
              Carry on here
            </Link>
          </Button>
        ) : (
          <Button type="button" className={go} onClick={elsewhere.carryOn}>
            Carry on here
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={elsewhere.notNow}
        >
          Not now
        </Button>
      </div>
    </section>
  );
}

/** Whether there is an offer: the tray shows for it alone. */
export function useElsewhereOffer(): KitchenOffer | undefined {
  return useContext(CookingElsewhereContext)?.offer;
}

/** "Also on your phone", in the cook view, and the way out of it. */
export function AlsoCooking() {
  const elsewhere = useContext(CookingElsewhereContext);
  if (!elsewhere || elsewhere.with.length === 0) return null;
  const names = [
    ...new Set(elsewhere.with.map((on) => screenName(on, elsewhere.here))),
  ];
  return (
    <p
      data-testid="also-cooking"
      className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"
    >
      <MonitorSmartphone aria-hidden="true" className="size-4" />
      Also on {names.join(" and ")}
      <button
        type="button"
        onClick={elsewhere.apart}
        title="Steps, ticks and timers stay here, and stop following the other screen"
        className="touch-tall inline-flex min-h-6 items-center rounded-sm underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        Cook apart
      </button>
    </p>
  );
}
