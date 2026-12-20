/**
 * `recipes migrate-slugs [--apply]` (slug refs): every stored tag becomes
 * its term's slug, and every tag in use gets a term record — the lookup
 * table Roger asked for ("tag by slug … a lookup table for names").
 *
 * - A recipe's or group's tag written as a name ("bean salads", "pork
 *   shoulder", "breads & doughs") is rewritten to the slug its term has
 *   (`tagsForWrite`: a record's slug, label or alias, any case; else the
 *   name's `slugKey`). Order is kept; two spellings of one term become one.
 * - A tag in use with no record gets one, labelled with the first spelling
 *   a carrier wrote (`newTermLabel`: a name as written, a slug humanised),
 *   no parent.
 *
 * A dry run (the default) reads data files only — never an index, so it
 * runs on a copy whose indexes were never built — and writes nothing.
 * `--apply` writes it all through the engine (`createContent` /
 * `updateContent`, each with `commit: false`) inside one batch: the
 * repository's write lock, one commit, `(partial)` on a failure part-way
 * (`withBatchCommit`). Each record keeps every other byte: the data file is
 * read and written back with only `tags` replaced.
 *
 * Idempotent: once applied, a second run finds nothing to do. No index key
 * moves (recipes and groups are keyed `[date, slug]`; tag keys were already
 * `slugKey(tag)`), so `indexVersion` stays; the folds recompute on each
 * write.
 *
 * Choice option and fill-in keys are not this command's: see the PR.
 */
import { createContent } from "@discontent/cms/content/createContent";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import type { TermTree } from "@discontent/cms/taxonomies/tree";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import {
  tagNameIndex,
  tagsForWrite,
  tidyTagName,
} from "recipe-website-common/controller/tagRefs";
import { tagSlug } from "recipe-website-common/controller/tagSlug";
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";
import type { TagTerm } from "recipe-website-common/controller/types";
import { withBatchCommit } from "./batch";
import type { CurationContext } from "./context";

type CarrierType = "recipe" | "group";

/** One data file the migration rewrites. */
export interface MigrateSlugsFile {
  type: CarrierType;
  slug: string;
  /** Relative to the content directory. */
  path: string;
  before: string[];
  after: string[];
}

/** One stored spelling rewritten, and how many carriers carried it. */
export interface MigrateSlugsRewrite {
  from: string;
  to: string;
  uses: number;
}

/** A record to create, for a tag in use that has none. */
export interface MigrateSlugsTerm {
  slug: string;
  label: string;
  uses: number;
}

export interface MigrateSlugsResult {
  applied: boolean;
  /** Nothing written (no `--apply`): the CLI then gives no stale-editor hint. */
  dryRun: boolean;
  scanned: { recipes: number; groups: number; terms: number };
  files: MigrateSlugsFile[];
  rewrites: MigrateSlugsRewrite[];
  /** Tag uses rewritten, across every file. */
  tagsRewritten: number;
  termsToCreate: MigrateSlugsTerm[];
  /**
   * Tags in use with no term record once this is applied — always empty, by
   * construction; a nonzero count is a bug, and the check is here so the
   * report says so.
   */
  missingRecords: string[];
  /** Choice option and fill-in keys: not this command's (a follow-up). */
  choiceKeysToAdd: 0;
  /** With `--apply` and something to write: the commit's subject. */
  commit?: string;
}

interface Carrier {
  type: CarrierType;
  slug: string;
  data: Record<string, unknown> & { tags?: unknown; date: number };
}

const CONFIGS = {
  recipe: recipeContentConfig,
  group: groupContentConfig,
} as const;

async function listSlugs(
  contentDirectory: string,
  dataDirectory: string,
): Promise<string[]> {
  try {
    const entries = await readdir(path.join(contentDirectory, dataDirectory), {
      withFileTypes: true,
    });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function readCarriers(
  contentDirectory: string,
  type: CarrierType,
): Promise<Carrier[]> {
  const config = CONFIGS[type] as unknown as ContentTypeConfig<Carrier["data"]>;
  const carriers: Carrier[] = [];
  for (const slug of await listSlugs(contentDirectory, config.dataDirectory)) {
    const data = await readContentFileOrNull<Carrier["data"], unknown, never>({
      config: config as never,
      slug,
      contentDirectory,
    });
    if (data) carriers.push({ type, slug, data });
  }
  return carriers;
}

/** The term records, read from their data files, as the tree's shape. */
async function readRecords(contentDirectory: string): Promise<TermTree> {
  const tree: TermTree = {};
  const config = tagTermContentConfig as unknown as ContentTypeConfig<TagTerm>;
  for (const slug of await listSlugs(contentDirectory, config.dataDirectory)) {
    const term = await readContentFileOrNull<TagTerm, unknown, never>({
      config: config as never,
      slug,
      contentDirectory,
    });
    if (!term) continue;
    tree[slug] = {
      label: term.label,
      ...(term.aliases?.length ? { aliases: term.aliases } : {}),
      children: [],
    };
  }
  return tree;
}

function storedTags(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((tag): tag is string => typeof tag === "string")
    : [];
}

function same(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((tag, i) => tag === b[i]);
}

/** What the migration would do, read from data files only. */
export async function planSlugMigration(contentDirectory: string): Promise<{
  result: MigrateSlugsResult;
  carriers: Map<string, Carrier>;
}> {
  const [recipes, groups, records] = await Promise.all([
    readCarriers(contentDirectory, "recipe"),
    readCarriers(contentDirectory, "group"),
    readRecords(contentDirectory),
  ]);
  const index = tagNameIndex(records);

  const files: MigrateSlugsFile[] = [];
  const rewrites = new Map<string, MigrateSlugsRewrite>();
  const toCreate = new Map<string, MigrateSlugsTerm>();
  const inUse = new Set<string>();
  const carriers = new Map<string, Carrier>();
  let tagsRewritten = 0;

  for (const carrier of [...recipes, ...groups]) {
    const before = storedTags(carrier.data.tags);
    if (before.length === 0) continue;
    const { tags: after, newTerms } = tagsForWrite(index, before);
    for (const slug of after) inUse.add(slug);
    for (const term of newTerms) {
      const entry = toCreate.get(term.slug);
      if (entry) entry.uses += 1;
      else toCreate.set(term.slug, { ...term, uses: 1 });
    }
    for (const tag of before) {
      const name = tidyTagName(tag);
      const slug = index.resolve(name) ?? tagSlug(name);
      if (tag === slug) continue;
      tagsRewritten += 1;
      const key = `${tag}\u0000${slug}`;
      const entry = rewrites.get(key);
      if (entry) entry.uses += 1;
      else rewrites.set(key, { from: tag, to: slug, uses: 1 });
    }
    if (same(before, after)) continue;
    const config = CONFIGS[carrier.type];
    files.push({
      type: carrier.type,
      slug: carrier.slug,
      path: path.join(config.dataDirectory, carrier.slug, config.dataFilename),
      before,
      after,
    });
    carriers.set(`${carrier.type}:${carrier.slug}`, {
      ...carrier,
      data: { ...carrier.data, tags: after },
    });
  }

  const missingRecords = [...inUse]
    .filter((slug) => !index.hasRecord(slug) && !toCreate.has(slug))
    .sort();

  return {
    result: {
      applied: false,
      dryRun: true,
      scanned: {
        recipes: recipes.length,
        groups: groups.length,
        terms: Object.keys(records).length,
      },
      files,
      rewrites: [...rewrites.values()].sort(
        (a, b) => b.uses - a.uses || a.from.localeCompare(b.from),
      ),
      tagsRewritten,
      termsToCreate: [...toCreate.values()].sort((a, b) =>
        a.slug.localeCompare(b.slug),
      ),
      missingRecords,
      choiceKeysToAdd: 0,
    },
    carriers,
  };
}

/**
 * The seat: a dry run, or — `apply` — every record and rewrite in one
 * commit. A second run after an apply plans nothing.
 */
export async function migrateSlugs(
  ctx: CurationContext,
  { apply = false }: { apply?: boolean } = {},
): Promise<MigrateSlugsResult> {
  const planned = await planSlugMigration(ctx.contentDirectory);
  const { result } = planned;
  if (!apply) return result;
  if (result.files.length === 0 && result.termsToCreate.length === 0) {
    return { ...result, applied: true, dryRun: false };
  }

  const commit =
    `Migrate tags to slugs (` +
    [
      `${result.files.filter((file) => file.type === "recipe").length} recipes`,
      `${result.files.filter((file) => file.type === "group").length} groups`,
      `${result.termsToCreate.length} new terms`,
    ].join(", ") +
    `)`;

  await withBatchCommit(ctx, commit, async (batchCtx) => {
    /* Fresh inside the lock: nothing may have moved since the plan. */
    const { result: fresh, carriers } = await planSlugMigration(
      ctx.contentDirectory,
    );
    const paths = batchCtx.batch?.paths ?? [];
    for (const term of fresh.termsToCreate) {
      const written = await createContent<TagTerm, unknown, never>({
        config: tagTermContentConfig as never,
        slug: term.slug,
        data: { label: term.label, date: Date.now() },
        contentDirectory: ctx.contentDirectory,
        author: ctx.author,
        commit: false,
      });
      paths.push(...(written.touchedPaths ?? []));
      ctx.onWrite?.({
        contentType: tagTermContentConfig.contentType,
        kind: "create",
        result: written,
        slug: term.slug,
      });
    }
    for (const file of fresh.files) {
      const carrier = carriers.get(`${file.type}:${file.slug}`);
      if (!carrier) continue;
      const config = CONFIGS[file.type] as unknown as ContentTypeConfig<
        Carrier["data"],
        unknown,
        [number, string]
      >;
      const written = await updateContent({
        config,
        slug: file.slug,
        currentSlug: file.slug,
        currentIndexKey: config.buildIndexKey(file.slug, carrier.data),
        data: carrier.data,
        contentDirectory: ctx.contentDirectory,
        author: ctx.author,
        commit: false,
      });
      paths.push(...(written.touchedPaths ?? []));
      ctx.onWrite?.({
        contentType: config.contentType,
        kind: "update",
        result: written,
        slug: file.slug,
      });
    }
  });
  return { ...result, applied: true, dryRun: false, commit };
}

/** The report a person reads: per file, then the summary. */
export function formatMigrateSlugs(result: MigrateSlugsResult): string {
  const lines: string[] = [];
  const verb = result.applied ? "Rewrote" : "Would rewrite";
  for (const file of result.files) {
    lines.push(`${file.path}`);
    lines.push(`  - ${JSON.stringify(file.before)}`);
    lines.push(`  + ${JSON.stringify(file.after)}`);
  }
  if (result.termsToCreate.length > 0) {
    lines.push("");
    lines.push(
      `${result.applied ? "Created" : "Would create"} term records (taxonomies/tag/data/<slug>/term.json):`,
    );
    for (const term of result.termsToCreate) {
      lines.push(
        `  ${term.slug}  label ${JSON.stringify(term.label)}  (${term.uses} ${term.uses === 1 ? "use" : "uses"})`,
      );
    }
  }
  if (result.rewrites.length > 0) {
    lines.push("");
    lines.push("Spellings rewritten:");
    for (const rewrite of result.rewrites) {
      lines.push(
        `  ${JSON.stringify(rewrite.from)} → ${rewrite.to}  (${rewrite.uses})`,
      );
    }
  }
  lines.push("");
  lines.push(
    `Scanned ${result.scanned.recipes} recipes, ${result.scanned.groups} groups, ${result.scanned.terms} term records.`,
  );
  lines.push(
    `${verb} ${result.tagsRewritten} tag ${result.tagsRewritten === 1 ? "use" : "uses"} in ${result.files.length} ${result.files.length === 1 ? "file" : "files"}.`,
  );
  lines.push(
    `Term records to create: ${result.termsToCreate.length}${result.applied && result.termsToCreate.length > 0 ? " (created)" : ""}.`,
  );
  lines.push(
    `Choice keys to add: ${result.choiceKeysToAdd} (choice option and fill-in keys are a follow-up).`,
  );
  lines.push(
    `Tags in use with no term record afterwards: ${result.missingRecords.length}${result.missingRecords.length > 0 ? ` — ${result.missingRecords.join(", ")}` : ""}.`,
  );
  if (result.commit) lines.push(`Committed: ${result.commit}`);
  else if (
    !result.applied &&
    (result.files.length > 0 || result.termsToCreate.length > 0)
  ) {
    lines.push("Dry run: nothing written. --apply writes it as one commit.");
  } else if (result.files.length === 0 && result.termsToCreate.length === 0) {
    lines.push("Nothing to migrate.");
  }
  return lines.join("\n");
}
