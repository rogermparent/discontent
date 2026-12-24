import { createHash } from "node:crypto";

/** A JSON value with its object keys sorted and `undefined` fields dropped. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, field]) => field !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, field]) => [key, stable(field)]),
    );
  }
  return value;
}

/**
 * Which version of a stored item this is: a hash of the record, the same
 * whatever order its keys were written in. A form carries the version it
 * loaded (`BASE_VERSION_FIELD`), and the write is refused when the stored
 * item is another one by then (`UpdateContentOptions.expectVersion`), so a
 * page left open never saves its old copy over a newer change.
 *
 * Of the whole record as it is on disk, never of a form's values: a field no
 * form shows (`formerSlugs`, a page's label) counts as a change too.
 */
export function contentVersion(data: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(stable(data)) ?? "")
    .digest("hex")
    .slice(0, 32);
}
