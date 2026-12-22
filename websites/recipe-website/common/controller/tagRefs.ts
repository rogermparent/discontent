/**
 * Tags are stored as slugs; names are display only (slug refs).
 *
 * Roger: "Things should all probably associate and tag by slug such that we
 * can make some sort of lookup table for names if we really need to". The
 * lookup table is the term records (`taxonomies/tag/data/<slug>/term.json`):
 * every tag a recipe or group carries is a term slug, and every term in use
 * has a record whose `label` is what a reader sees.
 *
 * Two halves, both pure (no LMDB, no Next), so the browser, the server and
 * the tests read the same rules:
 *
 * - **Write** (`tagsForWrite`): what a person, an import or the curator sent
 *   — "Pork Shoulder", `pork-shoulder`, a term's label or one of its
 *   aliases, in any case — becomes the term's slug. A name that matches an
 *   existing record's slug, label or alias (case- and accent-insensitive,
 *   `buildTermLookup`'s spellings) stores that record's slug rather than a
 *   near-duplicate; anything else stores `slugKey(name)` and asks for a new
 *   record labelled as it was written (`newTermLabel`).
 * - **Read** (`tagLabel`): a slug's label is its record's; a tag with no
 *   record shows as stored and warns once per slug — after `migrate-slugs`
 *   every tag in use has a record.
 */
import type { TermTree } from "@discontent/cms/taxonomies/tree";
import { buildTermLookup } from "./tagExpansion";
import { normalizeTag } from "./normalizeTags";
import { tagSlug } from "./tagSlug";

/**
 * A name's slug as the folds make it — lowercased first, then `slugKey`
 * (`normalizeTerm` then `termSlug`) — so "TidyMom®" is `tidymom`, the
 * term every fold, `tag:` and `/tags/<slug>` already call it, never the
 * camel-case split `slugKey` alone would make (`tidy-mom`).
 */
export function nameSlug(name: string): string {
  return tagSlug(normalizeTag(name));
}

/** Collapse whitespace and trim, keeping the case it was written in. */
export function tidyTagName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/**
 * The label a new record gets from the name that made it: the name as
 * written, whitespace tidied — "Pork Shoulder", "breads & doughs", and a
 * name written as a slug (`agua-fresca`, `dessert`) as that slug — so what a
 * reader saw before the record existed is what it shows after. Relabel it
 * on the term's page.
 */
export function newTermLabel(raw: string): string {
  return tidyTagName(raw);
}

/** The record slugs, labels and aliases a write resolves names against. */
export interface TagNameIndex {
  /** The record that `name` (slug, label or alias, any case) names, if any. */
  resolve(name: string): string | undefined;
  /** Whether `slug` has a record. */
  hasRecord(slug: string): boolean;
}

/** From the term tree aggregate (a Node-safe read, or `tagTermReads.tree`). */
export function tagNameIndex(tree: TermTree | null | undefined): TagNameIndex {
  const records = Object.entries(tree ?? {}).map(([slug, node]) => ({
    slug,
    label: node.label,
    ...(node.aliases?.length ? { aliases: node.aliases } : {}),
    record: true,
  }));
  const lookup = buildTermLookup(records);
  const slugs = new Set(records.map((record) => record.slug));
  return {
    resolve(name) {
      /* The slug first, so a slug always names its own record. */
      const slug = nameSlug(name);
      if (slugs.has(slug)) return slug;
      const found = lookup(name);
      return found && slugs.has(found) ? found : undefined;
    },
    hasRecord: (slug) => slugs.has(slug),
  };
}

/** A record a write needs, because one of its tags names no term yet. */
export interface NewTagTerm {
  slug: string;
  label: string;
  /** `drink` when the carrier is a drink and `drink` has a record. */
  parent?: string;
}

/**
 * The root a new tag goes under when its carrier carries it: the real
 * vocabulary's drink names (127 of them) all sit under `drink`, so a new
 * tag first written on a drink joins them. Any other carrier's new tag is
 * a root, to be placed on its term page.
 */
export const NEW_TAG_PARENT_ROOT = "drink";

/**
 * A slug-shaped stored tag (`tom-and-jerry`: lowercase words joined by
 * hyphens, nothing else) — one with no written name to keep as a label.
 */
export function isSlugShaped(tag: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tag);
}

/**
 * A slug as a sentence-case label, the real vocabulary's style ("Hot
 * chocolate", "Soda fountain"): the first word capitalised, the rest
 * lowercase unless `proper(word)` says the source writes it with a capital
 * ("Tom and Jerry", "Roy Rogers"). Accents cannot come back from a slug
 * (`ponche-navideno` is "Ponche navideno"); `migrate-slugs` lists the
 * labels a carrier spells with one.
 */
export function humanizeSlug(
  slug: string,
  proper: (word: string) => boolean = () => false,
): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word, i) =>
      i === 0 || proper(word) ? word[0].toUpperCase() + word.slice(1) : word,
    )
    .join(" ");
}

export interface TagsForWrite {
  /** Slugs, deduplicated, in the order first written. */
  tags: string[];
  /** The records to create in the same commit, one per new slug. */
  newTerms: NewTagTerm[];
}

/**
 * What a write stores for `names`: one slug per term, first spelling's
 * order, empties dropped — and the records the new ones need.
 */
export function tagsForWrite(
  index: TagNameIndex,
  names: readonly string[],
): TagsForWrite {
  const tags: string[] = [];
  const newTerms: NewTagTerm[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    if (typeof raw !== "string") continue;
    const name = tidyTagName(raw);
    if (!name) continue;
    const known = index.resolve(name);
    const slug = known ?? nameSlug(name);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    tags.push(slug);
    if (!known) newTerms.push({ slug, label: newTermLabel(name) });
  }
  /* A drink's new tags join the drink names under `drink` (its record kept). */
  if (
    tags.includes(NEW_TAG_PARENT_ROOT) &&
    index.hasRecord(NEW_TAG_PARENT_ROOT)
  ) {
    for (const term of newTerms) {
      if (term.slug !== NEW_TAG_PARENT_ROOT) term.parent = NEW_TAG_PARENT_ROOT;
    }
  }
  return { tags, newTerms };
}

/**
 * Slugs without the record lookup, for a write that cannot read the
 * vocabulary (a browser form before it posts, a test): the slug of each
 * name, deduplicated. Never resolves an alias — `tagsForWrite` does.
 */
export function tagSlugs(names: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of names) {
    if (typeof raw !== "string") continue;
    const slug = nameSlug(raw);
    if (slug && !out.includes(slug)) out.push(slug);
  }
  return out;
}

/** A label source: a slug → label map (or record), or the term tree. */
export type TagLabels =
  | ReadonlyMap<string, string>
  | Readonly<Record<string, string>>
  | TermTree
  | null
  | undefined;

const warned = new Set<string>();

function recordLabel(labels: TagLabels, slug: string): string | undefined {
  if (!labels) return undefined;
  if (labels instanceof Map) return labels.get(slug);
  const entry = (labels as Record<string, unknown>)[slug];
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object") {
    return (entry as { label?: string }).label;
  }
  return undefined;
}

/**
 * What a reader sees for a stored tag: its record's label. A tag with no
 * record (content `migrate-slugs` has not reached) shows as it is stored —
 * what it showed before records were required — and warns once per slug,
 * so the missing record is noticed. A legacy name ("bean salads") is
 * slugged to find its record, so unmigrated content reads the same.
 */
export function tagLabel(labels: TagLabels, tag: string): string {
  const slug = nameSlug(tag);
  const label = recordLabel(labels, slug);
  if (label) return label;
  if (labels && slug && !warned.has(slug)) {
    warned.add(slug);
    console.warn(
      `Tag "${tag}" has no term record, so it shows as stored; \`recipes migrate-slugs\` creates the missing records.`,
    );
  }
  return tag;
}

/** The term tree as a plain `slug → label` map, for a client prop. */
export function tagLabelMap(
  tree: TermTree | null | undefined,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(tree ?? {}).map(([slug, node]) => [slug, node.label]),
  );
}
