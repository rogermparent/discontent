"use client";

import { useEffect, useState } from "react";
import type { TimelineLines } from "@discontent/cms/git/timelineView";

/** How long playing it all takes at most, and the longest wait at one save. */
const PLAY_MS = 12_000;
const STEP_MS = 650;

export interface Rewind {
  /** Where it is, as a place in `lines.points`; the last one is now. */
  place: number;
  isNow: boolean;
  /**
   * The save to show. Now it is the last one. While two copies were apart it
   * is the last save of the one that is picked.
   */
  save: string | undefined;
  /** While two copies were apart: each one's line, and whose saves are on it. */
  sides: { lane: number; names: string[] }[];
  lane: number;
  playing: boolean;
  goTo(place: number): void;
  pickSide(lane: number): void;
  toNow(): void;
  togglePlay(): void;
}

/** Where a page is in its history (`RewindBar` draws it). */
export function useRewind(lines: TimelineLines): Rewind {
  /* By save and not by place: a sync can put older saves in between. */
  const [at, setAt] = useState<{ save: string; lane: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const { points, branches } = lines;
  const last = points.length - 1;
  const found = at ? points.findIndex(({ save }) => save.id === at.save) : last;
  const place = found < 0 ? last : found;
  const isNow = place === last;

  const goTo = (to: number) => {
    const next = Math.max(0, Math.min(last, to));
    setAt(
      next === last
        ? null
        : { save: points[next].save.id, lane: points[next].lane },
    );
  };

  /* The stretch it is in, if copies were apart there. */
  const branch = branches.find(({ from, to }) => from < place && place < to);
  const lane = branch && at ? at.lane : 0;
  const onLane = (index: number, wanted: number) =>
    points[index].lane === wanted;
  let save = points[place]?.save.id;
  let sides: Rewind["sides"] = [];
  if (branch) {
    const names = (wanted: number) => [
      ...new Set(
        points
          .slice(branch.from + 1, branch.to)
          .filter((point) => point.lane === wanted)
          .map((point) => point.save.by),
      ),
    ];
    sides = [0, branch.lane].map((one) => ({ lane: one, names: names(one) }));
    let index = place;
    while (index > branch.from && !onLane(index, lane)) index--;
    save = points[index]?.save.id;
  }

  useEffect(() => {
    if (!playing) return;
    const wait = Math.max(40, Math.min(STEP_MS, PLAY_MS / points.length));
    const timer = setTimeout(() => {
      const next = place + 1;
      if (next >= last) {
        setPlaying(false);
        setAt(null);
      } else {
        setAt({ save: points[next].save.id, lane: points[next].lane });
      }
    }, wait);
    return () => clearTimeout(timer);
  }, [playing, place, last, points]);

  return {
    place,
    isNow,
    save,
    sides,
    lane,
    playing,
    goTo: (to) => {
      setPlaying(false);
      goTo(to);
    },
    pickSide: (wanted) => at && setAt({ ...at, lane: wanted }),
    toNow: () => {
      setPlaying(false);
      setAt(null);
    },
    togglePlay: () => {
      if (!playing) goTo(0);
      setPlaying(!playing && last > 0);
    },
  };
}
