/**
 * The cooked log (71f, "Made it"): one committed JSON file per cooking,
 * `<content>/cooked/<ulid>.json` = `{recipe, name, date, note?}`.
 *
 * **Not a content type, on purpose**, like the inventory and the shopping
 * list: no config, no index, no registry entry, so no rebuild, no aggregate
 * and no export build ever sees it. The log and its notes are the cook's own:
 * the only readers are this module and the signed-in recipe page, and
 * `test/exportInventoryGuard.test.ts` pins that the static export reaches
 * neither.
 *
 * One file each, so two devices logging at once (the workstation and the Pi)
 * never touch the same file and git merges them by itself. `cooked/` is one
 * of `UNINDEXED_DIRECTORIES`: a synced entry costs no reindex.
 *
 * Every write is one write-lock scope and one commit, so the log has a
 * history and `git_revert` can undo it. A rename rewrites the entries in its
 * own commit (`repointCooked`); a delete leaves them, since the dish was
 * still cooked.
 *
 * `readCookedLog` is the whole log, newest first: what a planner that skips
 * what was just eaten would read.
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
import {
  COOKED_NOTE_MAX,
  isCookedDay,
  newestCookedFirst,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";
import { isChangeId } from "./committedBefore";
import type { CurationContext } from "./context";
import { NotFoundError, UnknownRecipeError } from "./errors";
import { parseInput } from "./schema";

/** Relative to the content directory. */
export const COOKED_DIRECTORY = "cooked";

const ENTRY_ID = /^[0-9a-hjkmnp-tv-z]{26}$/;
const ENTRY_FILE = /^([0-9a-hjkmnp-tv-z]{26})\.json$/;

/** Files read at once: a long log must not open thousands of them. */
const READ_AT_ONCE = 32;

const DAY_MS = 24 * 60 * 60_000;

/**
 * Not in the future. The day is the cook's own calendar's, which may be a day
 * ahead of the server's UTC one.
 */
const CookedDaySchema = z
  .string()
  .refine(isCookedDay, "A date is YYYY-MM-DD")
  .refine(
    (day) => day <= new Date(Date.now() + DAY_MS).toISOString().slice(0, 10),
    "The date is in the future",
  );

const CookedNoteSchema = z
  .string()
  .trim()
  .max(COOKED_NOTE_MAX, `A note is at most ${COOKED_NOTE_MAX} characters`);

export const CookedAddSchema = z.strictObject({
  /** A device's own: `logCookedOnce`'s (`cookedOnce.ts`). */
  id: z.string().refine(isChangeId, "Not an entry's id").optional(),
  recipe: z.string().min(1),
  date: CookedDaySchema,
  note: CookedNoteSchema.optional(),
});

/** Both are optional: what is absent stays, an empty note goes. */
export const CookedUpdateSchema = z.strictObject({
  date: CookedDaySchema.optional(),
  note: CookedNoteSchema.optional(),
});

/** What a file holds, read strictly: anything else is no entry. */
const StoredEntrySchema = z.object({
  recipe: z.string().min(1),
  name: z.string(),
  date: z.string().refine(isCookedDay),
  note: z.string().optional(),
});

function entryFile(id: string): string {
  return path.join(COOKED_DIRECTORY, `${id}.json`);
}

function absolute(contentDirectory: string, relative: string): string {
  return path.join(contentDirectory, relative);
}

function serialize({ recipe, name, date, note }: CookedEntry): string {
  return `${JSON.stringify({ recipe, name, date, ...(note ? { note } : {}) }, null, 2)}\n`;
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

/**
 * One entry, or null: gone, or a file that is no entry (a hand edit gone
 * wrong, conflict markers mid-merge), which must not fail the page.
 */
async function readEntry(
  contentDirectory: string,
  id: string,
): Promise<CookedEntry | null> {
  try {
    const parsed = StoredEntrySchema.safeParse(
      JSON.parse(
        await readFile(
          /*turbopackIgnore: true*/ absolute(contentDirectory, entryFile(id)),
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

/** Every cooking, newest first. Empty when nothing was ever logged. */
export async function readCookedLog(
  ctx: Pick<CurationContext, "contentDirectory">,
): Promise<CookedEntry[]> {
  let names: string[];
  try {
    names = await readdir(
      /*turbopackIgnore: true*/ absolute(
        ctx.contentDirectory,
        COOKED_DIRECTORY,
      ),
    );
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const ids = names.flatMap((name) => ENTRY_FILE.exec(name)?.[1] ?? []);
  const entries: CookedEntry[] = [];
  for (let at = 0; at < ids.length; at += READ_AT_ONCE) {
    const read = await Promise.all(
      ids
        .slice(at, at + READ_AT_ONCE)
        .map((id) => readEntry(ctx.contentDirectory, id)),
    );
    for (const entry of read) if (entry) entries.push(entry);
  }
  return entries.sort(newestCookedFirst);
}

/**
 * One recipe's cookings, newest first. `formerSlugs`: an entry logged on
 * another device under the old name, and synced in after the rename, still
 * names the old slug.
 */
export async function readCooked(
  ctx: Pick<CurationContext, "contentDirectory">,
  slug: string,
  formerSlugs: readonly string[] = [],
): Promise<CookedEntry[]> {
  const slugs = new Set([slug, ...formerSlugs]);
  return (await readCookedLog(ctx)).filter(({ recipe }) => slugs.has(recipe));
}

/**
 * Write one entry's file (`null` deletes it) and commit it. A commit that
 * fails puts the file back as it was, so nothing is left uncommitted.
 */
async function commitEntry(
  ctx: CurationContext,
  id: string,
  { before, after }: { before: string | null; after: string | null },
  message: string,
): Promise<void> {
  const relative = entryFile(id);
  const file = absolute(ctx.contentDirectory, relative);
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

/** Log one cooking of a recipe that exists. */
export async function addCooked(
  ctx: CurationContext,
  raw: unknown,
): Promise<CookedEntry> {
  const input = parseInput(CookedAddSchema, raw);
  return withWriteLock(ctx.contentDirectory, "cooked: add", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const recipe = await readContentFileOrNull<
      Recipe,
      RecipeEntryValue,
      RecipeEntryKey
    >({
      config: recipeContentConfig,
      slug: input.recipe,
      contentDirectory: ctx.contentDirectory,
    });
    if (!recipe) {
      throw new UnknownRecipeError([input.recipe], { forceHint: false });
    }
    const entry: CookedEntry = {
      id: input.id ?? ulid().toLowerCase(),
      recipe: input.recipe,
      name: recipe.name,
      date: input.date,
      ...(input.note ? { note: input.note } : {}),
    };
    await commitEntry(
      ctx,
      entry.id,
      { before: null, after: serialize(entry) },
      `Made it: ${entry.name} (${entry.date})`,
    );
    return entry;
  });
}

async function existing(
  ctx: CurationContext,
  id: string,
): Promise<CookedEntry> {
  const entry = ENTRY_ID.test(id)
    ? await readEntry(ctx.contentDirectory, id)
    : null;
  if (!entry) {
    throw new NotFoundError("That entry is gone from the cooked log.");
  }
  return entry;
}

/** Change an entry's day or note. No commit when nothing moved. */
export async function updateCooked(
  ctx: CurationContext,
  id: string,
  raw: unknown,
): Promise<CookedEntry> {
  const input = parseInput(CookedUpdateSchema, raw);
  return withWriteLock(ctx.contentDirectory, "cooked: update", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const current = await existing(ctx, id);
    const { note: _note, ...rest } = current;
    void _note;
    const note = input.note === undefined ? current.note : input.note;
    const next: CookedEntry = {
      ...rest,
      date: input.date ?? current.date,
      ...(note ? { note } : {}),
    };
    const before = serialize(current);
    const after = serialize(next);
    if (before !== after) {
      await commitEntry(
        ctx,
        id,
        { before, after },
        `Update made it: ${next.name} (${next.date})`,
      );
    }
    return next;
  });
}

/** Take an entry out of the log; git keeps it. */
export async function removeCooked(
  ctx: CurationContext,
  id: string,
): Promise<CookedEntry> {
  return withWriteLock(ctx.contentDirectory, "cooked: remove", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const entry = await existing(ctx, id);
    await commitEntry(
      ctx,
      id,
      { before: serialize(entry), after: null },
      `Remove made it: ${entry.name} (${entry.date})`,
    );
    return entry;
  });
}

/**
 * A recipe rename's follow-through on the log: every entry of `previousSlug`
 * names `slug`. Runs inside the rename's own write (`onRename`), so it
 * neither locks nor commits; it returns the paths it wrote for that commit.
 * Best-effort, as the shopping list's is: what it can't rewrite is said
 * through `warn`, and still reads through the recipe's former slugs.
 */
export async function repointCooked(
  contentDirectory: string,
  previousSlug: string,
  slug: string,
  warn: (message: string) => void = () => {},
): Promise<string[]> {
  if (previousSlug === slug) return [];
  const written: string[] = [];
  try {
    for (const entry of await readCookedLog({ contentDirectory })) {
      if (entry.recipe !== previousSlug) continue;
      const relative = entryFile(entry.id);
      await writeFileAtomic(
        absolute(contentDirectory, relative),
        serialize({ ...entry, recipe: slug }),
      );
      written.push(relative);
    }
  } catch (error) {
    warn(
      `Could not rewrite all of the cooked log, so some of it still names ${previousSlug}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return written;
}
