/**
 * The addresses to try when one is taken: `<slug>-2`, `<slug>-3`, …
 *
 * A slug that ends in a small `-<n>` (≤ 99) and whose `<base>` is taken is a
 * copy already and is counted on from (`cookies-2` → `cookies-3`, never
 * `cookies-2-2`); any other trailing number is part of the name
 * (`best-of-2024` → `best-of-2024-2`).
 */
export function copiedSlug(
  slug: string,
): { base: string; number: number } | undefined {
  const match = /^(.*\D)-(\d{1,2})$/.exec(slug);
  return match ? { base: match[1], number: Number(match[2]) } : undefined;
}

/** `slug`'s copies, in order. `counted`: its `copiedSlug` base is taken. */
export function* copySlugs(
  slug: string,
  counted: boolean,
  limit = 100,
): Generator<string> {
  const copied = counted ? copiedSlug(slug) : undefined;
  const base = copied?.base ?? slug;
  const from = copied ? copied.number + 1 : 2;
  for (let n = from; n < from + limit; n += 1) yield `${base}-${n}`;
}

/** The first of them `isTaken` says is free, for a page that knows them all. */
export function freeSlug(
  slug: string,
  isTaken: (candidate: string) => boolean,
): string | undefined {
  const copied = copiedSlug(slug);
  for (const candidate of copySlugs(
    slug,
    copied !== undefined && isTaken(copied.base),
  )) {
    if (!isTaken(candidate)) return candidate;
  }
  return undefined;
}
