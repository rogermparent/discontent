/**
 * Where the files of a past fold are today, for its Undo.
 *
 * A fold's commit names paths, and a path holds a slug. A plan given another
 * address since, or the kept recipe itself, is not at the path the fold wrote:
 * to skip it as deleted would leave the fold standing there, unsaid. So each
 * item is looked up under the name it has now.
 */
import { formerSlugOwner } from "@discontent/cms/content/formerSlugOwner";
import { formerSlugsOf } from "@discontent/cms/content/formerSlugs";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import type {
  AnyContentTypeConfig,
  ContentTypeConfig,
} from "@discontent/cms/content/types";
import { slugKey } from "@discontent/cms/util/slugKey";
import { featuredRecipeContentConfig } from "recipe-website-common/controller/featuredRecipeContentConfig";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";
import type {
  FeaturedRecipe,
  Recipe,
  TagTerm,
} from "recipe-website-common/controller/types";
import { rewriteRecipeLinksDeep } from "recipe-website-common/util/recipeLinkRewrite";
import type { CurationContext } from "./context";
import { readRecords } from "./recipeTwins";

type Ctx = Pick<CurationContext, "contentDirectory">;

async function recordAt<T>(
  { contentDirectory }: Ctx,
  config: AnyContentTypeConfig,
  slug: string,
): Promise<T | null> {
  return readContentFileOrNull({
    config: config as ContentTypeConfig,
    slug,
    contentDirectory,
  }).catch(() => null) as Promise<T | null>;
}

export interface KeptNow {
  /** The recipe that has the folded one's address now, by its slug today. */
  slug?: string;
  /**
   * It is the recipe that was kept, under whatever name. Not so once that one
   * was folded into a third: then only the address is that recipe's to give.
   */
  same: boolean;
}

/** What became of the recipe a fold kept. `date` is its own, and never moves. */
export async function keptNow(
  ctx: Ctx,
  { fold, kept, date }: { fold: string; kept: string; date: number },
): Promise<KeptNow> {
  const names = [
    /* Whoever holds the folded one's address, if it was the kept one's. */
    await formerSlugOwner(recipeContentConfig, fold, ctx.contentDirectory),
    kept,
    await formerSlugOwner(recipeContentConfig, kept, ctx.contentDirectory),
  ];
  for (const slug of names) {
    const recipe =
      slug && (await recordAt<Recipe>(ctx, recipeContentConfig, slug));
    if (!recipe) continue;
    if (slug === kept || formerSlugsOf(recipe).includes(kept)) {
      return { slug, same: slug === kept || recipe.date === date };
    }
  }
  return { same: false };
}

/**
 * The path a file of the fold's commit has today, or nothing when its item is
 * gone. `at` is the record the fold left, for what has no former names.
 */
export async function placeNow(
  ctx: Ctx,
  file: string,
  { kept, now }: { kept: string; now: KeptNow },
  at: () => Promise<unknown>,
): Promise<string | undefined> {
  for (const config of [
    recipeContentConfig,
    groupContentConfig,
    tagTermContentConfig,
    featuredRecipeContentConfig,
  ] as unknown as ContentTypeConfig[]) {
    for (const directory of [config.dataDirectory, config.uploadsDirectory]) {
      if (!directory || !file.startsWith(`${directory}/`)) continue;
      const [slug, ...rest] = file.slice(directory.length + 1).split("/");
      const today =
        config.contentType === recipeContentConfig.contentType && slug === kept
          ? now.same
            ? now.slug
            : undefined
          : await slugNow(ctx, config, slug, at);
      return today && [directory, today, ...rest].join("/");
    }
  }
  return file;
}

async function slugNow(
  ctx: Ctx,
  config: ContentTypeConfig,
  slug: string,
  at: () => Promise<unknown>,
): Promise<string | undefined> {
  if (await recordAt(ctx, config, slug)) return slug;
  if (config.formerSlugs) {
    return formerSlugOwner(config, slug, ctx.contentDirectory);
  }
  /* A tag renamed, or merged into another, leaves its slug as an alias. */
  if (config.contentType === tagTermContentConfig.contentType) {
    const terms = await readRecords<TagTerm>(ctx, config);
    return [...terms].find(([, term]) =>
      term.aliases?.some((alias) => slugKey(alias) === slug),
    )?.[0];
  }
  /* A homepage feature leaves nothing, but keeps the moment it was made. */
  const { date } = ((await at()) ?? {}) as Partial<FeaturedRecipe>;
  const features = await readRecords<FeaturedRecipe>(ctx, config);
  return [...features].find(([, one]) => date && one.date === date)?.[0];
}

/**
 * A record of the fold's commit as it would read had the kept recipe had
 * today's name then, so what the rename did isn't taken for somebody's change.
 */
export function withNameNow<T>(record: T, was: string, now: string): T {
  if (was === now) return record;
  const visit = (value: unknown): unknown => {
    if (value === was) return now;
    if (Array.isArray(value)) return value.map(visit);
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([key, part]) => [key, visit(part)]),
      );
    }
    return value;
  };
  const copy = visit(record);
  rewriteRecipeLinksDeep(copy, was, now);
  return copy as T;
}
