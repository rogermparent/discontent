/**
 * Former slugs: an item remembers the slugs it was renamed away from, so an
 * old URL can still find it.
 *
 * Opt-in per content type (`ContentTypeConfig.formerSlugs`). For a type that
 * opts in, the engine owns the data file's `formerSlugs: string[]`:
 *
 * - **An update** keeps the stored list, whatever the caller sent (a form
 *   rebuilds the record from its fields and would drop it), and a rename
 *   appends the slug it leaves (deduped) and drops the slug it lands on — so
 *   a rename back to a former slug takes it off the list, and a chain
 *   `a → b → c` leaves `c` with `["a", "b"]`, every old URL one hop away.
 * - **A create** stores none: a copy, an import or an overwrite is a new
 *   item, and an old item's history is not its own.
 * - **A slug that is another item's former slug** is refused on a create or a
 *   rename (`FormerSlugConflictError`, a `SlugConflictError`) unless the
 *   write says `reuseFormerSlug`; then the slug is taken off the other item's
 *   list in the same commit, and its old links open the new item instead.
 *
 * The lookup is an aggregate, `former-slugs` — `Record<former, current>` —
 * appended to the type's aggregates by `aggregatesOf`, so every write keeps it
 * in step, `rebuildIndex` re-derives it, its spec version feeds the index
 * version, and readers get a cache tag. It folds the **index value**, so the
 * type's `buildIndexValue` must carry `formerSlugs` (the taxonomy kind's rule:
 * a field only the data file carries folds as nothing).
 *
 * Pure: no I/O here, so the aggregate config can be imported by `aggregatesOf`
 * without pulling in the write path. The reads are in `formerSlugOwner.ts`.
 */
import type { Key } from "../store/types";
import type { AggregateConfig } from "../aggregates/types";
import { isContentSlug } from "./slugShape";

/** The data file's and the index value's field. */
export const FORMER_SLUGS_FIELD = "formerSlugs";

/** The aggregate's directory name, unique within a content type. */
export const FORMER_SLUGS_AGGREGATE = "former-slugs";

/** Former slug → the slug of the item that holds it now. */
export type FormerSlugMap = Record<string, string>;

interface FormerSlugAccumulator {
  formers: Map<string, string>;
  current: Set<string>;
}

/**
 * The derived aggregate. When two items claim one former slug (only a merge
 * can do that: the write path refuses it) the older item keeps it — entries
 * fold oldest first — and a former slug that is some live item's current slug
 * is dropped: a live page always wins over a redirect.
 */
export const formerSlugsAggregate: AggregateConfig<
  /* Any type's index value: the fold reads only `formerSlugs`. Loose for the
   * variance reason `ContentTypeConfig.aggregates` gives. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  any,
  Key,
  FormerSlugAccumulator,
  FormerSlugMap
> = {
  name: FORMER_SLUGS_AGGREGATE,
  /* Bump when the fold or the finalize changes what it produces. */
  version: "1",
  initial: () => ({ formers: new Map(), current: new Set() }),
  fold: (accumulator, { value, id }) => {
    accumulator.current.add(id);
    for (const former of formerSlugsOf(value)) {
      if (former !== id && !accumulator.formers.has(former)) {
        accumulator.formers.set(former, id);
      }
    }
    return accumulator;
  },
  finalize: ({ formers, current }) =>
    Object.fromEntries(
      [...formers.entries()]
        .filter(([former]) => !current.has(former))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ),
};

/**
 * The `formerSlugs` an item or index value carries, as a clean list: only
 * strings of the engine's slug shape, so a hand-edited file can never make a
 * redirect or an export page out of a path.
 */
export function formerSlugsOf(item: unknown): string[] {
  const list =
    item && typeof item === "object"
      ? (item as Record<string, unknown>)[FORMER_SLUGS_FIELD]
      : undefined;
  return Array.isArray(list)
    ? list.filter(
        (slug): slug is string =>
          typeof slug === "string" && isContentSlug(slug),
      )
    : [];
}

/**
 * The list after a write: `stored`, plus `from` when the write renames away
 * from it, minus `to` (the slug the item lands on) and minus `release` (a
 * slug another write takes). Deduped, in the order the slugs were left.
 * `undefined` when empty, so an item that was never renamed stores no key.
 */
export function nextFormerSlugs(
  stored: readonly string[] | undefined,
  { from, to, release }: { from?: string; to?: string; release?: string },
): string[] | undefined {
  const next: string[] = [];
  for (const slug of [...(stored ?? []), ...(from ? [from] : [])]) {
    if (slug === to || slug === release || next.includes(slug)) continue;
    next.push(slug);
  }
  return next.length > 0 ? next : undefined;
}

/**
 * `data` with its `formerSlugs` set to `list`, or with the key removed when
 * `list` is `undefined`. A new object; `data` is not touched.
 */
export function withFormerSlugs<TData>(
  data: TData,
  list: string[] | undefined,
): TData {
  const { [FORMER_SLUGS_FIELD]: _dropped, ...rest } = data as Record<
    string,
    unknown
  >;
  void _dropped;
  return (list ? { ...rest, [FORMER_SLUGS_FIELD]: list } : rest) as TData;
}
