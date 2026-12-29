/**
 * The recipes this book has twice: the pairs worth a look, read from the
 * data files, less the ones a person has said are two recipes.
 *
 * "Two recipes" is kept in the content repository, one small file per pair
 * under `two-recipes/`, so every device agrees and two answers given on two
 * machines merge by themselves. It is one of `UNINDEXED_DIRECTORIES`: no
 * index reads it. The slugs in it are read through the recipes' former
 * slugs, so an answer survives a rename or a fold without being rewritten.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { getDataDirectory } from "@discontent/cms/content/filesystem";
import { formerSlugsOf } from "@discontent/cms/content/formerSlugs";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import {
  assertNoMergeInProgress,
  commitContentChanges,
} from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { z } from "zod";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import type { Group, Recipe } from "recipe-website-common/controller/types";
import { hostnameLabel } from "recipe-website-common/util/hostnameLabel";
import {
  findTwins,
  pairKey,
  twinReasons,
  type TwinSort,
} from "recipe-website-common/util/recipeTwins";
import type { CurationContext } from "./context";
import { readCookedLog } from "./cooked";
import { NotFoundError, ValidationError } from "./errors";

/** Relative to the content directory. */
export const TWO_RECIPES_DIRECTORY = "two-recipes";

const ANSWER_FILE = /^[0-9a-f]{16}\.json$/;
const AnswerSchema = z.object({
  recipes: z.tuple([z.string().min(1), z.string().min(1)]),
});

/** Files read at once: a big book must not open thousands of them. */
const READ_AT_ONCE = 32;

type Readable = Pick<CurationContext, "contentDirectory">;

/** Every record of a type, by slug; one that can't be read is left out. */
export async function readRecords<TData>(
  { contentDirectory }: Readable,
  config: unknown,
): Promise<Map<string, TData>> {
  const typed = config as ContentTypeConfig;
  let slugs: string[];
  try {
    slugs = (
      await readdir(
        /*turbopackIgnore: true*/ getDataDirectory(typed, contentDirectory),
      )
    ).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Map();
    throw error;
  }
  const records = new Map<string, TData>();
  for (let at = 0; at < slugs.length; at += READ_AT_ONCE) {
    const batch = slugs.slice(at, at + READ_AT_ONCE);
    const read = await Promise.all(
      batch.map((slug) =>
        readContentFileOrNull({ config: typed, slug, contentDirectory }).catch(
          () => null,
        ),
      ),
    );
    batch.forEach((slug, index) => {
      if (read[index]) records.set(slug, read[index] as TData);
    });
  }
  return records;
}

/** One side of a pair, as the list shows it. */
export interface TwinSide {
  slug: string;
  name: string;
  image?: string;
  /** Where it came from, in a word or two. */
  from?: string;
  /** Meal plans and collections it is in. */
  plans: number;
  /** Times it was made. */
  made: number;
}

export interface TwinRow {
  a: TwinSide;
  b: TwinSide;
  sort: TwinSort;
  reasons: string[];
}

export interface Twins {
  /** How many recipes were read. */
  read: number;
  pairs: TwinRow[];
  /** Pairs a person has said are two recipes, both still here. */
  apart: { a: TwinSide; b: TwinSide }[];
}

export async function readTwins(ctx: Readable): Promise<Twins> {
  const [recipes, groups, cooked, answers] = await Promise.all([
    readRecords<Recipe>(ctx, recipeContentConfig),
    readRecords<Group>(ctx, groupContentConfig),
    readCookedLog(ctx),
    readAnswers(ctx),
  ]);

  const plans = new Map<string, number>();
  for (const group of groups.values()) {
    const named = new Set(
      (Array.isArray(group.items) ? group.items : []).flatMap((item) =>
        item?.recipe ? [item.recipe] : [],
      ),
    );
    for (const slug of named) plans.set(slug, (plans.get(slug) ?? 0) + 1);
  }
  const made = new Map<string, number>();
  for (const { recipe } of cooked)
    made.set(recipe, (made.get(recipe) ?? 0) + 1);

  const side = (slug: string): TwinSide => {
    const recipe = recipes.get(slug)!;
    const from =
      recipe.source?.name ||
      (recipe.source?.url ? hostnameLabel(recipe.source.url) : undefined);
    return {
      slug,
      name: recipe.name || slug,
      ...(recipe.image ? { image: recipe.image } : {}),
      ...(from ? { from } : {}),
      plans: plans.get(slug) ?? 0,
      made: made.get(slug) ?? 0,
    };
  };

  /* An answer given before a rename names the old slug. */
  const now = new Map<string, string>();
  for (const [slug, recipe] of recipes) {
    for (const former of formerSlugsOf(recipe)) {
      if (!recipes.has(former)) now.set(former, slug);
    }
  }
  const apart = new Set<string>();
  for (const [one, other] of answers) {
    const a = now.get(one) ?? one;
    const b = now.get(other) ?? other;
    if (a !== b && recipes.has(a) && recipes.has(b)) apart.add(pairKey(a, b));
  }

  return {
    read: recipes.size,
    pairs: findTwins(
      [...recipes].map(([slug, recipe]) => ({ slug, recipe })),
      apart,
    ).map((pair) => ({
      a: side(pair.a),
      b: side(pair.b),
      sort: pair.sort,
      reasons: twinReasons(pair),
    })),
    apart: [...apart].sort().map((key) => {
      const [a, b] = key.split("\n");
      return { a: side(a), b: side(b) };
    }),
  };
}

function answersDirectory({ contentDirectory }: Readable): string {
  return path.join(contentDirectory, TWO_RECIPES_DIRECTORY);
}

async function readAnswerFiles(
  ctx: Readable,
): Promise<{ file: string; recipes: [string, string] }[]> {
  let files: string[];
  try {
    files = await readdir(/*turbopackIgnore: true*/ answersDirectory(ctx));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const read = await Promise.all(
    files
      .filter((file) => ANSWER_FILE.test(file))
      .sort()
      .map(async (file) => {
        try {
          const parsed = AnswerSchema.safeParse(
            JSON.parse(
              await readFile(
                /*turbopackIgnore: true*/ path.join(
                  answersDirectory(ctx),
                  file,
                ),
                "utf8",
              ),
            ),
          );
          return parsed.success ? [{ file, recipes: parsed.data.recipes }] : [];
        } catch {
          /* Gone since, or no answer (a hand edit, a conflict). */
          return [];
        }
      }),
  );
  return read.flat();
}

async function readAnswers(ctx: Readable): Promise<[string, string][]> {
  return (await readAnswerFiles(ctx)).map(({ recipes }) => recipes);
}

async function requireBoth(
  ctx: Readable,
  slugs: readonly [string, string],
): Promise<[Recipe, Recipe]> {
  if (slugs[0] === slugs[1]) {
    throw new ValidationError("Those are one recipe already.");
  }
  const read = async (slug: string) => {
    const recipe = await readContentFileOrNull({
      config: recipeContentConfig,
      slug,
      contentDirectory: ctx.contentDirectory,
    });
    if (!recipe) throw new NotFoundError(`No recipe at slug "${slug}"`, slug);
    return recipe as Recipe;
  };
  return [await read(slugs[0]), await read(slugs[1])];
}

/** "These are two recipes": the pair is not shown again. */
export async function setApart(
  ctx: CurationContext,
  slugs: readonly [string, string],
): Promise<void> {
  await withWriteLock(ctx.contentDirectory, "two recipes", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await requireBoth(ctx, slugs);
    const recipes = [...slugs].sort();
    const file = `${createHash("sha256").update(recipes.join("\n")).digest("hex").slice(0, 16)}.json`;
    const relative = path.join(TWO_RECIPES_DIRECTORY, file);
    await writeFileAtomic(
      path.join(ctx.contentDirectory, relative),
      `${JSON.stringify({ recipes }, null, 2)}\n`,
    );
    await commitContentChanges(
      `Two recipes, not one: ${recipes.join(" and ")}`,
      ctx.author,
      [relative],
      ctx.contentDirectory,
    );
  });
}

/** Take a "two recipes" answer back, whatever the two were called then. */
export async function unsetApart(
  ctx: CurationContext,
  slugs: readonly [string, string],
): Promise<void> {
  await withWriteLock(ctx.contentDirectory, "two recipes", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const [one, other] = await requireBoth(ctx, slugs);
    const names = [
      new Set([slugs[0], ...formerSlugsOf(one)]),
      new Set([slugs[1], ...formerSlugsOf(other)]),
    ];
    const gone: string[] = [];
    for (const { file, recipes } of await readAnswerFiles(ctx)) {
      const [a, b] = recipes;
      if (
        (names[0].has(a) && names[1].has(b)) ||
        (names[0].has(b) && names[1].has(a))
      ) {
        const relative = path.join(TWO_RECIPES_DIRECTORY, file);
        await rm(path.join(ctx.contentDirectory, relative), { force: true });
        gone.push(relative);
      }
    }
    if (gone.length === 0) return;
    await commitContentChanges(
      `Maybe one recipe after all: ${[...slugs].sort().join(" and ")}`,
      ctx.author,
      gone,
      ctx.contentDirectory,
    );
  });
}
