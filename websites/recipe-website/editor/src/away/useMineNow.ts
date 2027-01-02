"use client";

import { useMemo, useState } from "react";
import { findRecipe } from "recipe-website-common/library/views";
import type { Library } from "recipe-website-common/library/library";
import { awaySettings } from "recipe-website-common/state/kinds";
import { useAppState } from "recipe-website-common/state/useAppState";
import {
  localDay,
  withCookedChanges,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";
import { dayKey } from "recipe-website-common/util/holidays";
import {
  eatFirst,
  leftoverView,
  withLeftoverActs,
  type LeftoverView,
} from "recipe-website-common/util/leftovers";
import { shelfAfter, type Shelf } from "recipe-website-common/util/shelfAfter";
import { dayInZone, parseTimeZone } from "recipe-website-common/util/timeZone";
import { useOutbox } from "../outbox/OutboxProvider";
import type { Mine } from "./mine";

export interface MineNow {
  /** What to eat first, first. */
  leftovers: LeftoverView[];
  /** Newest first, and without the photos, which aren't on the device. */
  cooked: CookedEntry[];
  onHand: Shelf & { missing: boolean };
  /** Today on the cook's calendar. */
  today: string;
}

/**
 * The owner's own as it is with what waits on this device made: a portion
 * eaten on the train is eaten on the page too. One the editor couldn't make is
 * left out, as it says on `/outbox`.
 */
export function useMineNow(
  library: Library,
  mine: Mine | undefined,
): MineNow | undefined {
  const waiting = useOutbox()?.waiting;
  const [settings] = useAppState(awaySettings);
  const [now] = useState(() => Date.now());
  const timeZone = parseTimeZone(settings?.timeZone);
  return useMemo(() => {
    if (!mine) return undefined;
    const going = (waiting ?? []).filter(({ why }) => !why);
    const today = dayKey(dayInZone(now, timeZone));
    const leftovers = withLeftoverActs(
      mine.leftovers,
      going.flatMap(({ id, change }) =>
        change.kind === "leftover"
          ? [{ id, name: change.name, act: change.act }]
          : [],
      ),
    )
      .map((entry) => {
        const found = entry.recipe
          ? findRecipe(library, entry.recipe)
          : undefined;
        return leftoverView(
          found ? { ...entry, recipe: found.slug } : entry,
          today,
          found?.recipe,
        );
      })
      .sort(eatFirst);
    const cooked = withCookedChanges(mine.cooked, going).map(
      ({ photo: _photo, ...entry }) => {
        void _photo;
        const found = findRecipe(library, entry.recipe);
        return found
          ? { ...entry, recipe: found.slug, name: found.recipe.name }
          : entry;
      },
    );
    const { missing, ...kept } = mine.onHand;
    const shelf = going.reduce<Shelf>(
      (held, { at, change }) =>
        change.kind === "shelf"
          ? shelfAfter(held, change, localDay(new Date(at)))
          : held,
      kept,
    );
    return { leftovers, cooked, onHand: { ...shelf, missing }, today };
  }, [library, mine, waiting, now, timeZone]);
}
