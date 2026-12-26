/**
 * Reading the former-slug lookup (`formerSlugs.ts`): which item a former slug
 * belongs to now. The write path asks it before a create or a rename; a
 * site's pages ask it through a cached aggregate read before answering 404.
 */
import type { Key } from "../store/types";
import { readAggregate } from "../aggregates/readAggregate";
import { getContentDirectory } from "../fs/getContentDirectory";
import { readContentIndex } from "./readContentIndex";
import { formerSlugsAggregate, type FormerSlugMap } from "./formerSlugs";
import type { AnyContentTypeConfig } from "./types";

/**
 * The whole map, former slug → current slug. `{}` for a type that keeps no
 * former slugs. An aggregate never folded (an instance not yet reindexed
 * since the type opted in) is folded here from the content index instead,
 * so the write path's guard never passes for want of a rebuild; that walk is
 * O(N) and happens only until the first write or rebuild stores the value.
 */
export async function readFormerSlugMap(
  config: AnyContentTypeConfig,
  contentDirectory: string = getContentDirectory(),
): Promise<FormerSlugMap> {
  if (!config.formerSlugs) return {};
  const stored = await readAggregate({
    config,
    aggregateConfig: formerSlugsAggregate,
    contentDirectory,
  });
  if (stored) return stored;
  const { entries } = await readContentIndex<{ formerSlugs?: unknown }, Key>({
    config,
    reverse: false,
    contentDirectory,
  });
  let accumulator = formerSlugsAggregate.initial();
  for (const { key, value } of entries) {
    accumulator = formerSlugsAggregate.fold(accumulator, {
      key,
      value,
      id: Array.isArray(key) ? String(key[key.length - 1]) : String(key),
    });
  }
  return formerSlugsAggregate.finalize!(accumulator);
}

/**
 * The item that holds `slug` as a former slug, or `undefined` when none
 * does — and always `undefined` while an item lives at `slug` itself.
 */
export async function formerSlugOwner(
  config: AnyContentTypeConfig,
  slug: string,
  contentDirectory?: string,
): Promise<string | undefined> {
  const map = await readFormerSlugMap(config, contentDirectory);
  return Object.prototype.hasOwnProperty.call(map, slug)
    ? map[slug]
    : undefined;
}
