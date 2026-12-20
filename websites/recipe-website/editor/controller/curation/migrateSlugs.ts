/**
 * `recipes migrate-slugs [--apply]` (slug refs): every stored tag becomes
 * its term's slug, and every tag in use gets a term record — the lookup
 * table Roger asked for ("tag by slug … a lookup table for names").
 *
 * - A recipe's or group's tag written as a name ("bean salads", "pork
 *   shoulder", "breads & doughs") is rewritten to the slug its term has
 *   (`tagsForWrite`: a record's slug, label or alias, any case; else the
 *   name's `slugKey`). Order is kept; two spellings of one term become one.
 * - A tag in use with no record gets one. Its label is the first spelling
 *   a carrier wrote when that was a name ("Pork Shoulder" as written); a
 *   slug-shaped tag (`tom-and-jerry`) has no name to keep, so it is
 *   humanised in sentence case, the vocabulary's style — a later word keeps
 *   a capital only where the carriers' own text writes it with one, mid-
 *   sentence ("Tom and Jerry", "Roy Rogers", "Agua fresca"). Accents cannot
 *   come back from a slug, so a word the carriers write with one accent
 *   takes it ("Frosé"), listed as such; one written two ways is listed for
 *   a person to settle. Its parent is `drink` when
 *   every carrier carries `drink` (the 127 drink names already sit there),
 *   else none.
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
  humanizeSlug,
  isSlugShaped,
  nameSlug,
  NEW_TAG_PARENT_ROOT,
  tagNameIndex,
  tagsForWrite,
  tidyTagName,
} from "recipe-website-common/controller/tagRefs";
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
  /** `drink` when every carrier carries `drink`. */
  parent?: string;
  uses: number;
  /**
   * The label as the slug gave it, when an accent from the recipes was
   * applied to `label` ("Frose" → "Frosé"): every carrier that writes the
   * word with an accent writes the same one.
   */
  unaccented?: string;
  /**
   * Words the carriers write with different accents: not applied, listed
   * for a person to settle on the term's page.
   */
  accentsToCheck?: string[];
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

/** Keys whose strings are no prose: the name is title case, the rest ids. */
const NOT_PROSE = new Set([
  "name",
  "tags",
  "slug",
  "image",
  "imageAlt",
  "video",
  "source",
  "sourceUrl",
  "url",
  "date",
]);

/** A carrier's prose (description, notes, steps, ingredients), as strings. */
function carrierText(value: unknown, key?: string): string[] {
  if (key !== undefined && NOT_PROSE.has(key)) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((item) => carrierText(item));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => carrierText(v, k));
  }
  return [];
}

/**
 * Whether the carriers' prose writes `word` with a capital mid-sentence
 * and never without — a proper name ("Jerry", "Rogers") — rather than as
 * a title's or a sentence's first word.
 */
function writtenProper(text: readonly string[], word: string): boolean {
  let capital = 0;
  let lower = 0;
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`,
    "giu",
  );
  for (const passage of text) {
    for (const match of passage.matchAll(pattern)) {
      const before = passage.slice(0, match.index).trimEnd();
      if (before === "" || /[.!?:;\n#*>-]$/.test(before)) continue;
      if (match[0][0] === match[0][0].toUpperCase()) capital += 1;
      else lower += 1;
    }
  }
  return capital > 0 && lower === 0;
}

function fold(word: string): string {
  return word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * `label` with the accents its carriers write its words with: a word every
 * accented spelling of which agrees ("Frosé" for "Frose") takes it; a word
 * written with two different accents is left and named in `toCheck`. A
 * slug keeps no accents, so the recipes' own names and prose are the only
 * place to find them.
 */
function accentedLabel(
  label: string,
  passages: readonly string[],
): { label: string; applied: boolean; toCheck: string[] } {
  const spellings = new Map<string, Set<string>>();
  for (const passage of passages) {
    for (const [token] of passage.matchAll(/[\p{L}\p{N}]+/gu)) {
      if (/^[A-Za-z0-9]*$/.test(token)) continue;
      const key = fold(token);
      const forms = spellings.get(key) ?? new Set<string>();
      forms.add(token.toLowerCase());
      spellings.set(key, forms);
    }
  }
  let applied = false;
  const toCheck: string[] = [];
  const words = label.split(" ").map((word) => {
    const forms = spellings.get(word.toLowerCase());
    if (!forms) return word;
    if (forms.size > 1) {
      toCheck.push(`${word}: ${[...forms].join(" / ")}`);
      return word;
    }
    const [accented] = forms;
    applied = true;
    return word[0] === word[0].toUpperCase()
      ? accented[0].toUpperCase() + accented.slice(1)
      : accented;
  });
  return { label: words.join(" "), applied, toCheck };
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
  /** Per new slug: the first spelling, and every carrier (tags rewritten). */
  const newCarriers = new Map<
    string,
    { spelling: string; carriers: Carrier["data"][]; tags: string[][] }
  >();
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
      else
        toCreate.set(term.slug, {
          slug: term.slug,
          label: term.label,
          uses: 1,
        });
      const seen = newCarriers.get(term.slug);
      if (seen) {
        seen.carriers.push(carrier.data);
        seen.tags.push(after);
      } else {
        const spelling =
          before.find((tag) => nameSlug(tidyTagName(tag)) === term.slug) ??
          term.slug;
        newCarriers.set(term.slug, {
          spelling,
          carriers: [carrier.data],
          tags: [after],
        });
      }
    }
    for (const tag of before) {
      const name = tidyTagName(tag);
      const slug = index.resolve(name) ?? nameSlug(name);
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

  for (const [slug, term] of toCreate) {
    const seen = newCarriers.get(slug);
    if (!seen) continue;
    if (isSlugShaped(seen.spelling)) {
      const text = seen.carriers.flatMap((data) => carrierText(data));
      term.label = humanizeSlug(slug, (word) => writtenProper(text, word));
      const names = seen.carriers.flatMap((data) =>
        typeof data.name === "string" ? [data.name] : [],
      );
      const accents = accentedLabel(term.label, [...names, ...text]);
      if (accents.applied) {
        term.unaccented = term.label;
        term.label = accents.label;
      }
      if (accents.toCheck.length > 0) term.accentsToCheck = accents.toCheck;
    }
    if (
      index.hasRecord(NEW_TAG_PARENT_ROOT) &&
      seen.tags.every((tags) => tags.includes(NEW_TAG_PARENT_ROOT))
    ) {
      term.parent = NEW_TAG_PARENT_ROOT;
    }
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

  /* The subject counts what is written: the plan made inside the lock. */
  const subject = (plan: MigrateSlugsResult) =>
    `Migrate tags to slugs (` +
    [
      `${plan.files.filter((file) => file.type === "recipe").length} recipes`,
      `${plan.files.filter((file) => file.type === "group").length} groups`,
      `${plan.termsToCreate.length} new terms`,
    ].join(", ") +
    `)`;
  let written: MigrateSlugsResult = result;

  await withBatchCommit(
    ctx,
    () => subject(written),
    async (batchCtx) => {
      /* Fresh inside the lock: nothing may have moved since the plan. */
      const { result: fresh, carriers } = await planSlugMigration(
        ctx.contentDirectory,
      );
      written = fresh;
      const paths = batchCtx.batch?.paths ?? [];
      for (const term of fresh.termsToCreate) {
        const written = await createContent<TagTerm, unknown, never>({
          config: tagTermContentConfig as never,
          slug: term.slug,
          data: {
            label: term.label,
            date: Date.now(),
            ...(term.parent ? { parent: term.parent } : {}),
            /* Made by a tag's use, as a tag write's are (`term create` fills it). */
            auto: true,
          },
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
    },
  );
  return { ...written, applied: true, dryRun: false, commit: subject(written) };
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
        `  ${term.slug}  label ${JSON.stringify(term.label)}  ${term.parent ? `parent ${term.parent}` : "no parent"}  (${term.uses} ${term.uses === 1 ? "use" : "uses"})`,
      );
    }
    const accented = result.termsToCreate.filter((term) => term.unaccented);
    if (accented.length > 0) {
      lines.push("");
      lines.push(
        "Accent from the recipe names (a slug keeps none; every carrier that writes the word agrees):",
      );
      for (const term of accented) {
        lines.push(
          `  ${term.slug}  ${JSON.stringify(term.unaccented)} → ${JSON.stringify(term.label)}`,
        );
      }
    }
    const unsettled = result.termsToCreate.filter(
      (term) => term.accentsToCheck,
    );
    if (unsettled.length > 0) {
      lines.push("");
      lines.push(
        "Accents to check (the carriers write these differently; fix on the term's page):",
      );
      for (const term of unsettled) {
        lines.push(
          `  ${term.slug}  ${JSON.stringify(term.label)}  ${term.accentsToCheck!.join("; ")}`,
        );
      }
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
  const underRoot = result.termsToCreate.filter((term) => term.parent).length;
  const withAccent = result.termsToCreate.filter(
    (term) => term.unaccented,
  ).length;
  const toCheck = result.termsToCreate.filter(
    (term) => term.accentsToCheck,
  ).length;
  lines.push(
    `Term records to create: ${result.termsToCreate.length}${result.applied && result.termsToCreate.length > 0 ? " (created)" : ""}` +
      (result.termsToCreate.length > 0
        ? ` — ${underRoot} under ${NEW_TAG_PARENT_ROOT}, ${result.termsToCreate.length - underRoot} with no parent; ${withAccent} with an accent from the recipe names, ${toCheck} to check`
        : "") +
      ".",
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
