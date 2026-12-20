/**
 * The Node half of "tags are stored as slugs" (slug refs): every write path
 * that stores tags — the recipe and group forms, the curation seats (MCP,
 * CLI, HTTP, the curator), term assign / rename / merge — sends what it was
 * given through `resolveTagsForWrite` and stores the slugs it answers. A
 * name that is no term yet gets a record, labelled as written, created by
 * `termsAlongside` inside the write's own lock and commit (the engine's
 * `alongside` hook), so every tag in use has a record and every reader can
 * take its label from there (`tagLabel`).
 *
 * Plain Node — no Next, no `unstable_cache` — so the CLI and the server
 * actions share it.
 */
import { readAggregate } from "@discontent/cms/aggregates/readAggregate";
import { createContent } from "@discontent/cms/content/createContent";
import { getContentItemDirectory } from "@discontent/cms/content/filesystem";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { termTreeAggregate } from "@discontent/cms/taxonomies/tree";
import { exists } from "fs-extra";
import {
  tagNameIndex,
  tagsForWrite,
  type NewTagTerm,
  type TagNameIndex,
  type TagsForWrite,
} from "recipe-website-common/controller/tagRefs";
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";
import type {
  TagTerm,
  TagTermEntryKey,
  TagTermIndexValue,
} from "recipe-website-common/controller/types";

export type { NewTagTerm, TagsForWrite };

/** The records' slugs, labels and aliases, from the term tree aggregate. */
export async function readTagNameIndex(
  contentDirectory: string,
): Promise<TagNameIndex> {
  const tree = await readAggregate({
    config: tagTermContentConfig,
    aggregateConfig: termTreeAggregate(),
    contentDirectory,
  });
  return tagNameIndex(tree);
}

/** `names` as the slugs a write stores, and the records it must create. */
export async function resolveTagsForWrite(
  contentDirectory: string,
  names: readonly string[],
): Promise<TagsForWrite> {
  return tagsForWrite(await readTagNameIndex(contentDirectory), names);
}

/** What a created record is announced as (the editor's cache hint). */
export type TermCreated = (
  slug: string,
  result: Awaited<ReturnType<typeof createContent>>,
) => void;

/**
 * The engine's `alongside` hook for a write whose tags need records: each
 * one created with `commit: false`, its paths handed back to join the
 * write's commit. A record that appeared since the tags were resolved is
 * left as it is. `undefined` when there is nothing to create, so a write
 * with only known tags passes no hook at all.
 */
export function termsAlongside(
  newTerms: readonly NewTagTerm[],
  {
    author,
    onCreated,
  }: {
    author?: { name: string; email: string };
    onCreated?: TermCreated;
  } = {},
): ((contentDirectory: string) => Promise<string[]>) | undefined {
  if (newTerms.length === 0) return undefined;
  return async (contentDirectory) => {
    const paths: string[] = [];
    for (const term of newTerms) {
      const directory = getContentItemDirectory(
        tagTermContentConfig as unknown as ContentTypeConfig,
        term.slug,
        contentDirectory,
      );
      if (await exists(directory)) continue;
      const data: TagTerm = {
        label: term.label,
        date: Date.now(),
        ...(term.parent ? { parent: term.parent } : {}),
      };
      const result = await createContent<
        TagTerm,
        TagTermIndexValue,
        TagTermEntryKey
      >({
        config: tagTermContentConfig,
        slug: term.slug,
        data,
        contentDirectory,
        author,
        commit: false,
      });
      paths.push(...(result.touchedPaths ?? []));
      onCreated?.(term.slug, result);
    }
    return paths;
  };
}

/** A curation seat's tags, resolved, and the hook that creates their records. */
export interface SeatTags {
  /** `undefined` (not sent) and `null` (clear) pass through as they came. */
  tags: string[] | null | undefined;
  newTerms: NewTagTerm[];
  alongside?: (contentDirectory: string) => Promise<string[]>;
}

/**
 * For the curation seats (`curation/recipes.ts`, `curation/groups.ts`): the
 * slugs to store, and an `alongside` that creates the new records in the
 * write's commit — each announced through `ctx.onWrite`, so a running
 * editor's term pages and tree refresh as a `term_create` would.
 */
export async function seatTags(
  ctx: {
    contentDirectory: string;
    author?: { name: string; email: string };
    onWrite?: (event: {
      contentType: string;
      kind: "create";
      result: Awaited<ReturnType<typeof createContent>>;
      slug: string;
    }) => void;
  },
  tags: readonly string[] | null | undefined,
): Promise<SeatTags> {
  if (tags === null || tags === undefined) {
    return { tags: tags as null | undefined, newTerms: [] };
  }
  const resolved = await resolveTagsForWrite(ctx.contentDirectory, tags);
  const alongside = termsAlongside(resolved.newTerms, {
    ...(ctx.author ? { author: ctx.author } : {}),
    onCreated: (slug, result) =>
      ctx.onWrite?.({
        contentType: tagTermContentConfig.contentType,
        kind: "create",
        result,
        slug,
      }),
  });
  return {
    tags: resolved.tags,
    newTerms: resolved.newTerms,
    ...(alongside ? { alongside } : {}),
  };
}
