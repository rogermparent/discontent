/**
 * One change taken back out of a record that has moved on since.
 *
 * `before` and `after` are the record around the change; `now` is what it is
 * today. Each part is looked at by itself, down to a list's entries: what the
 * change made and nobody has touched goes back, what somebody has changed
 * stays theirs. A part both changed is left as it is now and said
 * (`whole: false`), never guessed at.
 *
 * Field by field rather than by lines, as git would do it: two fields that
 * happen to be neighbours in the file are not one change.
 *
 * Pure.
 */
import { sameJson } from "../sync/conflictMerge";

type Json = unknown;
type JsonObject = Record<string, Json>;

export interface TakenBack<T> {
  value: T;
  /** Everything the change did is out again. */
  whole: boolean;
}

function isObject(value: Json): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function takeBack<T>(now: T, after: T, before: T): TakenBack<T> {
  return back(now, after, before) as TakenBack<T>;
}

function back(now: Json, after: Json, before: Json): TakenBack<Json> {
  if (sameJson(before, after)) return { value: now, whole: true };
  if (sameJson(now, after)) return { value: before, whole: true };
  if (sameJson(now, before)) return { value: now, whole: true };
  if (isObject(now) && isObject(after) && isObject(before)) {
    return backInObject(now, after, before);
  }
  if (Array.isArray(now) && Array.isArray(after) && Array.isArray(before)) {
    return backInList(now, after, before);
  }
  return { value: now, whole: false };
}

function backInObject(
  now: JsonObject,
  after: JsonObject,
  before: JsonObject,
): TakenBack<Json> {
  const value: JsonObject = {};
  let whole = true;
  /* In today's order, with what the change removed at the end. */
  for (const key of new Set([...Object.keys(now), ...Object.keys(before)])) {
    const part = back(now[key], after[key], before[key]);
    whole &&= part.whole;
    if (part.value !== undefined) value[key] = part.value;
  }
  return { value, whole };
}

function backInList(
  now: readonly Json[],
  after: readonly Json[],
  before: readonly Json[],
): TakenBack<Json> {
  /* Entries added at the end (a tag, a note): they come off, wherever they
   * are by now. One that is gone already was taken off by hand. */
  if (
    after.length > before.length &&
    before.every((entry, at) => sameJson(entry, after[at]))
  ) {
    const added = after.slice(before.length);
    return {
      value: now.filter(
        (entry) => !added.some((other) => sameJson(entry, other)),
      ),
      whole: true,
    };
  }
  if (after.length !== before.length) return { value: now, whole: false };

  /* Entries changed in place (a plan's row): each found again as the change
   * left it, where it stood first of all (two rows may read alike), or, in a
   * list still as long, looked into where it stood. */
  const value = [...now];
  const settled = new Set<number>();
  let whole = true;
  after.forEach((entry, at) => {
    if (sameJson(entry, before[at])) return;
    const isIt = (other: Json, place: number) =>
      !settled.has(place) && sameJson(other, entry);
    const found = isIt(value[at], at) ? at : value.findIndex(isIt);
    if (found >= 0) {
      value[found] = before[at];
      settled.add(found);
      return;
    }
    const stands =
      now.length === after.length &&
      !after.some((other) => sameJson(other, now[at]));
    const part = stands
      ? back(now[at], entry, before[at])
      : { value: undefined, whole: false };
    if (stands) {
      value[at] = part.value;
      settled.add(at);
    }
    whole &&= part.whole;
  });
  return { value, whole };
}
