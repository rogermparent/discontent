/**
 * What is left in the fridge and the freezer: one committed JSON file per
 * dish, `<content>/leftovers/<ulid>.json` =
 * `{recipe?, name, made, place, since?, thawed?, portions, eatBy?}`.
 *
 * **Not a content type, on purpose**, as the cooked log isn't: no config, no
 * index, no registry entry, so no rebuild, no aggregate and no export build
 * ever sees it. The only readers are this module and signed-in pages, and
 * `test/exportInventoryGuard.test.ts` pins that the public site reaches
 * neither. `leftovers/` is one of `UNINDEXED_DIRECTORIES`: a synced file
 * costs no reindex.
 *
 * One file each, so two devices never touch the same one and git merges them
 * by itself. Eaten up, the file goes; git keeps it. Every write is one
 * write-lock scope and one commit. A rename follows (`repointLeftovers`); a
 * deleted recipe leaves them, since the food is still there.
 *
 * How long it keeps is never stored: `leftoverView` works it out from the
 * recipe as it stands and `util/keepTimes.ts`, on each read. Only a day the
 * cook set by hand is (`eatBy`).
 */
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import {
  assertNoMergeInProgress,
  commitContentChanges,
} from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { ulid } from "@discontent/cms/util/ulid";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import type {
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import { isCookedDay } from "recipe-website-common/util/cookedEntry";
import {
  LEFTOVER_NAME_MAX,
  LEFTOVER_PORTIONS_MAX,
  eatFirst,
  leftoverView,
  portionsText,
  type LeftoverEntry,
  type LeftoverView,
} from "recipe-website-common/util/leftovers";
import type { CurationContext } from "./context";
import { NotFoundError, UnknownRecipeError } from "./errors";
import { parseInput } from "./schema";

/** Relative to the content directory. */
export const LEFTOVERS_DIRECTORY = "leftovers";

const ENTRY_ID = /^[0-9a-hjkmnp-tv-z]{26}$/;
const ENTRY_FILE = /^([0-9a-hjkmnp-tv-z]{26})\.json$/;

const DAY_MS = 24 * 60 * 60_000;

const DaySchema = z.string().refine(isCookedDay, "A date is YYYY-MM-DD");
/** The cook's calendar may be a day ahead of the server's UTC one. */
const PastDaySchema = DaySchema.refine(
  (day) => day <= new Date(Date.now() + DAY_MS).toISOString().slice(0, 10),
  "The date is in the future",
);
const PlaceSchema = z.enum(["fridge", "freezer"]);
const PortionsSchema = z
  .number()
  .int("Portions are a whole number")
  .min(1, "Portions are at least 1")
  .max(LEFTOVER_PORTIONS_MAX, `Portions are at most ${LEFTOVER_PORTIONS_MAX}`);
const NameSchema = z
  .string()
  .trim()
  .min(1, "Say what it is")
  .max(LEFTOVER_NAME_MAX, `A name is at most ${LEFTOVER_NAME_MAX} characters`);

export const LeftoverAddSchema = z
  .strictObject({
    /** Undo's: the entry goes back to these fields, or comes back with them. */
    id: z.string().regex(ENTRY_ID).optional(),
    recipe: z.string().min(1).optional(),
    /** Read only without a recipe, which has its own. */
    name: NameSchema.optional(),
    made: PastDaySchema,
    place: PlaceSchema,
    since: PastDaySchema.optional(),
    thawed: z.literal(true).optional(),
    portions: PortionsSchema,
    eatBy: DaySchema.optional(),
  })
  .refine(({ recipe, name }) => recipe || name, "Say what it is");

/** What is absent stays; `eatBy: null` takes the cook's own day off. */
export const LeftoverUpdateSchema = z.strictObject({
  made: PastDaySchema.optional(),
  portions: PortionsSchema.optional(),
  eatBy: DaySchema.nullable().optional(),
});

/** What a file holds, read strictly: anything else is no entry. */
const StoredSchema = z.object({
  recipe: z.string().min(1).optional(),
  name: z.string(),
  made: z.string().refine(isCookedDay),
  place: PlaceSchema,
  since: z.string().refine(isCookedDay).optional(),
  thawed: z.literal(true).optional(),
  portions: z.number().int().min(1),
  eatBy: z.string().refine(isCookedDay).optional(),
});

type Ctx = Pick<CurationContext, "contentDirectory">;

const entryFile = (id: string) => path.join(LEFTOVERS_DIRECTORY, `${id}.json`);

function serialize(entry: LeftoverEntry): string {
  const { recipe, name, made, place, since, thawed, portions, eatBy } = entry;
  return `${JSON.stringify(
    {
      ...(recipe ? { recipe } : {}),
      name,
      made,
      place,
      ...(since && since !== made ? { since } : {}),
      ...(thawed ? { thawed } : {}),
      portions,
      ...(eatBy ? { eatBy } : {}),
    },
    null,
    2,
  )}\n`;
}

const isMissing = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === "ENOENT";

/** One entry, or null: gone, or a file that is no entry. */
async function readEntry(
  { contentDirectory }: Ctx,
  id: string,
): Promise<LeftoverEntry | null> {
  try {
    const parsed = StoredSchema.safeParse(
      JSON.parse(
        await readFile(
          /*turbopackIgnore: true*/ path.join(contentDirectory, entryFile(id)),
          "utf8",
        ),
      ),
    );
    return parsed.success ? { id, ...parsed.data } : null;
  } catch (error) {
    if (isMissing(error) || error instanceof SyntaxError) return null;
    throw error;
  }
}

/** Every leftover, the oldest first. Empty when nothing was ever put away. */
export async function readLeftovers(ctx: Ctx): Promise<LeftoverEntry[]> {
  let names: string[];
  try {
    names = await readdir(
      /*turbopackIgnore: true*/ path.join(
        ctx.contentDirectory,
        LEFTOVERS_DIRECTORY,
      ),
    );
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const entries: LeftoverEntry[] = [];
  /* A fridge and a freezer's worth: one at a time is quick enough. */
  for (const name of names.sort()) {
    const id = ENTRY_FILE.exec(name)?.[1];
    const entry = id && (await readEntry(ctx, id));
    if (entry) entries.push(entry);
  }
  return entries;
}

function readRecipe(ctx: Ctx, slug: string): Promise<Recipe | null> {
  return readContentFileOrNull<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
}

/**
 * What to eat first: every leftover with its last day, worked out from its
 * recipe as it stands. `today` is the cook's; `slugs`, only those recipes'.
 */
export async function readLeftoverViews(
  ctx: Ctx,
  today: string,
  slugs?: readonly string[],
): Promise<LeftoverView[]> {
  const views: LeftoverView[] = [];
  for (const entry of await readLeftovers(ctx)) {
    if (slugs && !(entry.recipe && slugs.includes(entry.recipe))) continue;
    /* A recipe that can't be read costs its own words, not the page. */
    const recipe = entry.recipe
      ? await readRecipe(ctx, entry.recipe).catch(() => null)
      : null;
    views.push(leftoverView(entry, today, recipe ?? undefined));
  }
  return views.sort(eatFirst);
}

/**
 * Write one entry's file (`null` deletes it) and commit it. A commit that
 * fails puts the file back as it was.
 */
async function commitEntry(
  ctx: CurationContext,
  id: string,
  { before, after }: { before: string | null; after: string | null },
  message: string,
): Promise<void> {
  const relative = entryFile(id);
  const file = path.join(ctx.contentDirectory, relative);
  const put = (bytes: string | null) =>
    bytes === null ? rm(file, { force: true }) : writeFileAtomic(file, bytes);
  await put(after);
  try {
    await commitContentChanges(
      message,
      ctx.author,
      [relative],
      ctx.contentDirectory,
    );
  } catch (error) {
    await put(before);
    throw error;
  }
}

/** Put something away: a recipe that exists, or a name typed in. */
export async function addLeftover(
  ctx: CurationContext,
  raw: unknown,
): Promise<LeftoverEntry> {
  const { id, recipe, name, ...rest } = parseInput(LeftoverAddSchema, raw);
  return withWriteLock(ctx.contentDirectory, "leftovers: add", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const found = recipe ? await readRecipe(ctx, recipe) : null;
    /* An undo of a deleted recipe's brings its name; a new one can't. */
    if (recipe && !found && !name) {
      throw new UnknownRecipeError([recipe], { forceHint: false });
    }
    const held = id ? await readEntry(ctx, id) : null;
    const entry: LeftoverEntry = {
      id: id ?? ulid().toLowerCase(),
      ...(recipe ? { recipe } : {}),
      name: found?.name ?? name!,
      ...rest,
    };
    const before = held && serialize(held);
    const after = serialize(entry);
    if (before !== after) {
      await commitEntry(
        ctx,
        entry.id,
        { before, after },
        `Leftovers: ${entry.name}, ${portionsText(entry.portions)} in the ${entry.place}`,
      );
    }
    return entry;
  });
}

async function existing(ctx: Ctx, id: string): Promise<LeftoverEntry> {
  const entry = ENTRY_ID.test(id) ? await readEntry(ctx, id) : null;
  if (!entry) throw new NotFoundError("That is gone from the leftovers.");
  return entry;
}

/** One change of one entry; no commit when nothing moved. */
async function change(
  ctx: CurationContext,
  id: string,
  what: string,
  next: (current: LeftoverEntry) => {
    /** `null`: it is gone. */
    entry: LeftoverEntry | null;
    message: string;
  },
): Promise<LeftoverEntry | null> {
  return withWriteLock(ctx.contentDirectory, `leftovers: ${what}`, async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const current = await existing(ctx, id);
    const { entry, message } = next(current);
    const before = serialize(current);
    const after = entry && serialize(entry);
    if (before !== after) {
      await commitEntry(ctx, id, { before, after }, message);
    }
    return entry;
  });
}

/** Change the day it was made, the portions or the cook's own last day. */
export async function updateLeftover(
  ctx: CurationContext,
  id: string,
  raw: unknown,
): Promise<LeftoverEntry | null> {
  const input = parseInput(LeftoverUpdateSchema, raw);
  return change(ctx, id, "update", (current) => {
    const { eatBy: held, since, ...rest } = current;
    const eatBy = input.eatBy === undefined ? held : input.eatBy;
    const made = input.made ?? current.made;
    return {
      entry: {
        ...rest,
        made,
        /* Never put away before it was made. */
        ...(since && since > made ? { since } : {}),
        portions: input.portions ?? current.portions,
        ...(eatBy ? { eatBy } : {}),
      },
      message: `Update leftovers: ${current.name}`,
    };
  });
}

/** Some eaten, one portion unless said; the last one takes it off the list. */
export async function eatLeftover(
  ctx: CurationContext,
  id: string,
  portions: number | "all" = 1,
): Promise<LeftoverEntry | null> {
  return change(ctx, id, "eat", (current) => {
    const left = portions === "all" ? 0 : current.portions - portions;
    return left > 0
      ? {
          entry: { ...current, portions: left },
          message: `Ate leftovers: ${current.name}, ${portionsText(left)} left`,
        }
      : { entry: null, message: `Ate the last of: ${current.name}` };
  });
}

/** Take it off the list without eating it. */
export async function removeLeftover(
  ctx: CurationContext,
  id: string,
): Promise<null> {
  await change(ctx, id, "remove", (current) => ({
    entry: null,
    message: `Remove leftovers: ${current.name}`,
  }));
  return null;
}

/**
 * Into the freezer, or out of it to thaw, on `day`. The cook's own last day
 * was about the place it leaves, so it goes.
 */
export async function moveLeftover(
  ctx: CurationContext,
  id: string,
  place: LeftoverEntry["place"],
  day: string,
): Promise<LeftoverEntry | null> {
  const since = parseInput(PastDaySchema, day);
  return change(ctx, id, "move", (current) => {
    if (current.place === place) return { entry: current, message: "" };
    const { eatBy: _eatBy, thawed: _thawed, ...rest } = current;
    void _eatBy;
    void _thawed;
    return {
      entry: {
        ...rest,
        place,
        since,
        ...(place === "fridge" ? { thawed: true as const } : {}),
      },
      message: `Move leftovers: ${current.name} to the ${place}`,
    };
  });
}

/**
 * A recipe rename's follow-through: every leftover of `previousSlug` names
 * `slug`. Runs inside the rename's own write, so it neither locks nor
 * commits; it returns the paths it wrote for that commit. Best-effort, as
 * the cooked log's is.
 */
export async function repointLeftovers(
  contentDirectory: string,
  previousSlug: string,
  slug: string,
  warn: (message: string) => void = () => {},
): Promise<string[]> {
  if (previousSlug === slug) return [];
  const written: string[] = [];
  try {
    for (const entry of await readLeftovers({ contentDirectory })) {
      if (entry.recipe !== previousSlug) continue;
      const relative = entryFile(entry.id);
      await writeFileAtomic(
        path.join(contentDirectory, relative),
        serialize({ ...entry, recipe: slug }),
      );
      written.push(relative);
    }
  } catch (error) {
    warn(
      `Could not rewrite all of the leftovers, so some still name ${previousSlug}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return written;
}
