/**
 * A form's edits merged with a newer version of what it was opened on:
 * `base` is the record the form loaded, `mine` what the form holds now, and
 * `theirs` the record as it is stored now, written by something else since
 * (another tab or device, an agent, the curator, a sync).
 *
 * The rule is the sync conflicts' (`conflictMerge.ts`): a field only one side
 * changed takes that side's value; a field both changed is joined where the
 * two changes don't touch (words in a set, different lines of a list,
 * different parts of one line's record); anything else is asked, and nothing
 * is guessed. Pure and browser-safe, so a kept draft can be merged the same
 * way when its item changed since.
 */
import { editValueKey, sameEditValue } from "./editRequest";

export type MergeSide = "mine" | "theirs";

/** One field of a form, and how two changes to it may be joined. */
export interface MergeField<Values> {
  key: keyof Values & string;
  label: string;
  /**
   * `whole`: a value two changes to which are always a choice. `words`: a set
   * whose order means nothing (tags). `parts`: a list or a record whose
   * separate parts can each take their own side's change.
   */
  join: "whole" | "words" | "parts";
  /** The value as lines a person reads, for the view of what changed. */
  lines(value: unknown): string[];
}

export interface MergeRow<Values> {
  field: MergeField<Values>;
  /**
   * `theirs`: only the newer version changed it. `joined`: both did, and the
   * changes fit together. `clash`: both did, and one has to be picked.
   */
  kind: "theirs" | "joined" | "clash";
  base: unknown;
  mine: unknown;
  theirs: unknown;
  /** What a merge gives it; for a clash, nothing until a side is picked. */
  merged?: unknown;
}

const NO = Symbol("no merge");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Which entry of `side` each entry of `base` is kept as, in order (an LCS). */
function keptAs(base: readonly unknown[], side: readonly unknown[]): number[] {
  const n = base.length;
  const m = side.length;
  const run: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  const [baseKeys, sideKeys] = [base, side].map((list) =>
    list.map(editValueKey),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      run[i][j] =
        baseKeys[i] === sideKeys[j]
          ? run[i + 1][j + 1] + 1
          : Math.max(run[i + 1][j], run[i][j + 1]);
    }
  }
  const kept = new Array<number>(n).fill(-1);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (baseKeys[i] === sideKeys[j]) kept[i++] = j++;
    else if (run[i + 1][j] >= run[i][j + 1]) i += 1;
    else j += 1;
  }
  return kept;
}

/**
 * `edited` changed some lines of `base` in place (as many lines as before);
 * the same edits made to `other`, which may have added or taken out lines
 * around them. Not possible when `other` changed or removed one of them.
 */
function editsOnto(
  base: unknown[],
  edited: unknown[],
  other: unknown[],
): unknown[] | typeof NO {
  const out = [...other];
  const kept = keptAs(base, other);
  for (let i = 0; i < base.length; i += 1) {
    if (sameEditValue(base[i], edited[i])) continue;
    if (kept[i] < 0) return NO;
    out[kept[i]] = edited[i];
  }
  return out;
}

/** One stretch between lines both sides kept. */
function mergeStretch(
  base: unknown[],
  mine: unknown[],
  theirs: unknown[],
): unknown[] | typeof NO {
  if (sameEditValue(base, mine)) return theirs;
  if (sameEditValue(base, theirs) || sameEditValue(mine, theirs)) return mine;
  const inPlace = [mine, theirs].map((side) => side.length === base.length);
  if (!inPlace[0] || !inPlace[1]) {
    return inPlace[0]
      ? editsOnto(base, mine, theirs)
      : inPlace[1]
        ? editsOnto(base, theirs, mine)
        : NO;
  }
  /* As many lines on each side: line by line, each its own merge. */
  const out: unknown[] = [];
  for (let i = 0; i < base.length; i += 1) {
    const merged = joinParts(base[i], mine[i], theirs[i]);
    if (merged === NO) return NO;
    out.push(merged);
  }
  return out;
}

function mergeLists(
  base: unknown[],
  mine: unknown[],
  theirs: unknown[],
): unknown[] | typeof NO {
  const inMine = keptAs(base, mine);
  const inTheirs = keptAs(base, theirs);
  const out: unknown[] = [];
  let [b, m, t] = [0, 0, 0];
  for (let i = 0; i <= base.length; i += 1) {
    const end = i === base.length;
    if (!end && (inMine[i] < 0 || inTheirs[i] < 0)) continue;
    const stretch = mergeStretch(
      base.slice(b, i),
      mine.slice(m, end ? undefined : inMine[i]),
      theirs.slice(t, end ? undefined : inTheirs[i]),
    );
    if (stretch === NO) return NO;
    out.push(...stretch);
    if (end) break;
    out.push(mine[inMine[i]]);
    [b, m, t] = [i + 1, inMine[i] + 1, inTheirs[i] + 1];
  }
  return out;
}

function joinParts(
  base: unknown,
  mine: unknown,
  theirs: unknown,
): unknown | typeof NO {
  if (sameEditValue(base, mine)) return theirs;
  if (sameEditValue(base, theirs) || sameEditValue(mine, theirs)) return mine;
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    return mergeLists(Array.isArray(base) ? base : [], mine, theirs);
  }
  if (isRecord(base) && isRecord(mine) && isRecord(theirs)) {
    const out: Record<string, unknown> = {};
    for (const key of new Set([
      ...Object.keys(mine),
      ...Object.keys(theirs),
      ...Object.keys(base),
    ])) {
      const merged = joinParts(base[key], mine[key], theirs[key]);
      if (merged === NO) return NO;
      if (merged !== undefined) out[key] = merged;
    }
    return out;
  }
  return NO;
}

/** What either side added, less what either removed, in a stable order. */
function joinWords(base: unknown, mine: unknown, theirs: unknown): string[] {
  const [b, m, t] = [base, mine, theirs].map((words) =>
    Array.isArray(words) ? (words as string[]) : [],
  );
  const gone = new Set(
    b.filter((word) => !m.includes(word) || !t.includes(word)),
  );
  return [...new Set([...m, ...t])].filter((word) => !gone.has(word));
}

function sameField(field: MergeField<never>, a: unknown, b: unknown): boolean {
  if (field.join === "words" && Array.isArray(a) && Array.isArray(b)) {
    return sameEditValue([...a].sort(), [...b].sort());
  }
  return sameEditValue(a, b);
}

/**
 * What there is to say and to ask: a row for each field the newer version
 * changed, unless the form holds the same change already. A field only the
 * form changed needs no row (`mineOnly` counts those).
 */
export function planMerge<Values extends object>(
  fields: readonly MergeField<Values>[],
  base: Values,
  mine: Values,
  theirs: Values,
): { rows: MergeRow<Values>[]; mineOnly: MergeField<Values>[] } {
  const rows: MergeRow<Values>[] = [];
  const mineOnly: MergeField<Values>[] = [];
  for (const field of fields) {
    const [b, m, t] = [base[field.key], mine[field.key], theirs[field.key]];
    const same = (x: unknown, y: unknown) =>
      sameField(field as unknown as MergeField<never>, x, y);
    if (same(m, t)) continue;
    if (same(b, t)) {
      mineOnly.push(field);
      continue;
    }
    const row = { field, base: b, mine: m, theirs: t };
    if (same(b, m)) {
      rows.push({ ...row, kind: "theirs", merged: t });
      continue;
    }
    const merged =
      field.join === "words"
        ? joinWords(b, m, t)
        : field.join === "parts"
          ? joinParts(b, m, t)
          : NO;
    rows.push(
      merged === NO
        ? { ...row, kind: "clash" }
        : { ...row, kind: "joined", merged },
    );
  }
  return { rows, mineOnly };
}

/** The clashes `picks` leaves open. */
export function openClashes<Values>(
  rows: readonly MergeRow<Values>[],
  picks: Readonly<Record<string, MergeSide | undefined>>,
): MergeRow<Values>[] {
  return rows.filter((row) => row.kind === "clash" && !picks[row.field.key]);
}

/**
 * The form's values with the newer version's changes in, each clash as
 * picked (`mine` for one left open: call this once `openClashes` is empty).
 */
export function mergedValues<Values extends object>(
  mine: Values,
  rows: readonly MergeRow<Values>[],
  picks: Readonly<Record<string, MergeSide | undefined>>,
): Values {
  const out = { ...mine } as Record<string, unknown>;
  for (const row of rows) {
    out[row.field.key] =
      row.kind !== "clash"
        ? row.merged
        : picks[row.field.key] === "theirs"
          ? row.theirs
          : row.mine;
  }
  return out as Values;
}
