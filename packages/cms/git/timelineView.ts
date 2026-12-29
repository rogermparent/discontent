/**
 * A timeline (`timeline.ts`) as a page draws it: the records at any save, and
 * the order and lines the saves go in. Pure, and safe in the browser.
 */

/** One save, which is one commit. */
export interface TimelineSave {
  id: string;
  /** The saves it was made on: none for the first, two where copies joined. */
  parents: string[];
  /** Epoch ms. */
  at: number;
  /** Who made it. */
  by: string;
  /**
   * What it changed, as `<contentType>/<slug>` and the version it became, or
   * null where it was deleted. For a save that joined two copies, what the
   * other copy brought.
   */
  changes: [key: string, version: string | null][];
}

export interface Timeline {
  /** Oldest first, each after the saves it was made on. */
  saves: TimelineSave[];
  /** Every different version of every record, once. */
  versions: Record<string, Record<string, unknown>>;
  /** Where the list was cut short: the records before its first save. */
  starts: Record<string, Record<string, string>>;
  /** There are older saves than these. */
  more: boolean;
}

/** `<contentType>/<slug>` to version. */
export type RecordVersions = ReadonlyMap<string, string>;

const NOTHING: RecordVersions = new Map();

/** The records as they were right after a save, for any save. */
export function recordsAtSave(
  timeline: Timeline,
): (save: string) => RecordVersions {
  const found = new Map<string, RecordVersions>();
  for (const [id, start] of Object.entries(timeline.starts)) {
    found.set(id, new Map(Object.entries(start)));
  }
  const saves = new Map(timeline.saves.map((save) => [save.id, save]));
  return (id) => {
    /* Back along first parents to one that is known, then forward again. */
    const back: TimelineSave[] = [];
    let at: string | undefined = id;
    while (at !== undefined && !found.has(at)) {
      const save = saves.get(at);
      if (!save) break;
      back.push(save);
      at = save.parents[0];
    }
    let records = (at !== undefined && found.get(at)) || NOTHING;
    for (const save of back.reverse()) {
      if (save.changes.length > 0) {
        const next = new Map(records);
        for (const [key, version] of save.changes) {
          if (version) next.set(key, version);
          else next.delete(key);
        }
        records = next;
      }
      found.set(save.id, records);
    }
    return records;
  };
}

/** A stretch another copy went on its own, until it joined this one. */
export interface TimelineBranch {
  /** 1 for the first line beside the main one, 2 where two overlap. */
  lane: number;
  /** Its saves, as places in `points`, oldest first. */
  points: number[];
  /** Where it left: a place in `points`, or -1 from before the first. */
  from: number;
  /** Where it joined. */
  to: number;
}

export interface TimelinePoint {
  save: TimelineSave;
  /** 0 is this copy's own line. */
  lane: number;
}

export interface TimelineLines {
  /** In the order they happened, each after the saves it was made on. */
  points: TimelinePoint[];
  branches: TimelineBranch[];
}

/**
 * The saves in the order they happened, and which line each is on. Copies
 * that were apart saved at the same time, so there were two lists then and
 * not one: the line of the copy that joined them is the main one, and the
 * other's is a branch beside it.
 */
export function timelineLines(timeline: Timeline): TimelineLines {
  const saves = byTime(timeline.saves);
  const place = new Map(saves.map((save, index) => [save.id, index]));
  const lanes = new Map<string, number>();
  const chain = (id: string | undefined, lane: number): number[] => {
    const points: number[] = [];
    for (let at = id; at !== undefined && !lanes.has(at);) {
      const index = place.get(at);
      if (index === undefined) break;
      lanes.set(at, lane);
      points.push(index);
      at = saves[index].parents[0];
    }
    return points.reverse();
  };

  /* The newest save is the one nothing was made on. */
  const under = new Set(saves.flatMap(({ parents }) => parents));
  const tip = saves.findLast(({ id }) => !under.has(id));
  chain(tip?.id, 0);

  const branches: TimelineBranch[] = [];
  for (let index = saves.length - 1; index >= 0; index--) {
    for (const parent of saves[index].parents.slice(1)) {
      if (lanes.has(parent)) continue;
      const points = chain(parent, -1);
      if (points.length === 0) continue;
      const from = place.get(saves[points[0]].parents[0] ?? "") ?? -1;
      let lane = 1;
      while (
        branches.some(
          (one) => one.lane === lane && one.from < index && from < one.to,
        )
      ) {
        lane++;
      }
      for (const point of points) lanes.set(saves[point].id, lane);
      branches.push({ lane, points, from, to: index });
    }
  }
  return {
    points: saves.map((save) => ({ save, lane: lanes.get(save.id) ?? 0 })),
    branches: branches.reverse(),
  };
}

/** By time, but never before a save it was made on (clocks differ). */
function byTime(saves: readonly TimelineSave[]): TimelineSave[] {
  const known = new Set(saves.map(({ id }) => id));
  const waits = new Map<string, number>();
  const after = new Map<string, TimelineSave[]>();
  const ready: TimelineSave[] = [];
  for (const save of saves) {
    const parents = save.parents.filter((id) => known.has(id));
    waits.set(save.id, parents.length);
    if (parents.length === 0) ready.push(save);
    for (const parent of parents) {
      const list = after.get(parent);
      if (list) list.push(save);
      else after.set(parent, [save]);
    }
  }
  const ordered: TimelineSave[] = [];
  while (ready.length > 0) {
    let first = 0;
    for (let i = 1; i < ready.length; i++) {
      if (ready[i].at < ready[first].at) first = i;
    }
    const [save] = ready.splice(first, 1);
    ordered.push(save);
    for (const next of after.get(save.id) ?? []) {
      const left = waits.get(next.id)! - 1;
      waits.set(next.id, left);
      if (left === 0) ready.push(next);
    }
  }
  return ordered;
}

/**
 * Only the saves that matter to one page, on the lines they were on. Where
 * just one side of two copies did anything that matters, nobody was apart as
 * far as this page goes, so those saves are on one line and the join is left
 * out.
 */
export function focusLines(
  { points, branches }: TimelineLines,
  matters: (save: TimelineSave) => boolean,
): TimelineLines {
  const keep = new Set<number>();
  points.forEach(({ save }, index) => {
    if (save.parents.length < 2 && matters(save)) keep.add(index);
  });
  const lanes = points.map(({ lane }) => lane);
  const apart = branches.flatMap((branch) => {
    const own = branch.points.filter((index) => keep.has(index));
    if (own.length === 0) return [];
    let beside = false;
    for (let index = branch.from + 1; index < branch.to; index++) {
      if (keep.has(index) && lanes[index] !== branch.lane) beside = true;
    }
    if (beside) return [{ ...branch, points: own }];
    for (const index of own) lanes[index] = 0;
    return [];
  });
  for (const { to } of apart) keep.add(to);
  const order = [...keep].sort((a, b) => a - b);
  const place = new Map(order.map((index, at) => [index, at]));
  return {
    points: order.map((index) => ({
      save: points[index].save,
      lane: lanes[index],
    })),
    branches: apart.map(({ lane, points: own, from, to }) => ({
      lane,
      points: own.map((index) => place.get(index)!),
      from: order.findLastIndex((index) => index <= from),
      to: place.get(to)!,
    })),
  };
}
