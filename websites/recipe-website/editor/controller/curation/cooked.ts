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
 * An entry may name the plan row it was ticked off (72a: `plan`, `row`); it
 * is that row's tick then, on every device. `ticked` says the tick alone made
 * it; the cook's own hand on it (logged, or changed) takes that off, so an
 * untick only ever deletes what a tick wrote.
 *
 * An entry may have a photo (72c, `cookedPhoto.ts`): two files under
 * `cooked/photos/`, written and deleted in the entry's own commit. They never
 * go through the site's image transforms, whose output the public site
 * carries.
 *
 * `readCookedLog` is the whole log, newest first: what the planner reads to
 * leave out what was just eaten (`recentDishes.ts`).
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
  COOKED_MINUTES_MAX,
  COOKED_NOTE_MAX,
  COOKED_PHOTO,
  COOKED_ROW_MAX,
  isCookedDay,
  newestCookedFirst,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";
import { isChangeId } from "./committedBefore";
import type { CurationContext } from "./context";
import { cookedPhotoFiles, type CookedPhoto } from "./cookedPhoto";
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
export const CookedDaySchema = z
  .string()
  .refine(isCookedDay, "A date is YYYY-MM-DD")
  .refine(
    (day) => day <= new Date(Date.now() + DAY_MS).toISOString().slice(0, 10),
    "The date is in the future",
  );

export const CookedNoteSchema = z
  .string()
  .trim()
  .max(COOKED_NOTE_MAX, `A note is at most ${COOKED_NOTE_MAX} characters`);

const CookedMinutesSchema = z
  .int("Minutes are whole")
  .min(1, "It took at least a minute")
  .max(COOKED_MINUTES_MAX, "That is over two days");

export const CookedAddSchema = z.strictObject({
  /** A device's own: `logCookedOnce`'s (`cookedOnce.ts`). */
  id: z.string().refine(isChangeId, "Not an entry's id").optional(),
  recipe: z.string().min(1),
  date: CookedDaySchema,
  note: CookedNoteSchema.optional(),
  minutes: CookedMinutesSchema.optional(),
});

/** All optional: what is absent stays; an empty note and `null` minutes go. */
export const CookedUpdateSchema = z.strictObject({
  date: CookedDaySchema.optional(),
  note: CookedNoteSchema.optional(),
  minutes: CookedMinutesSchema.nullable().optional(),
});

const PlanRowSchema = z.strictObject({
  /** The plan's slug. */
  plan: z.string().min(1),
  /** The row's tick key (`tickKeys`). */
  row: z.string().min(1).max(COOKED_ROW_MAX),
});

/** A plan's row ticked made (72a). */
export const CookedTickSchema = PlanRowSchema.extend({
  recipe: z.string().min(1),
  date: CookedDaySchema,
});

/** What a file holds, read strictly: anything else is no entry. */
const StoredEntrySchema = z.object({
  recipe: z.string().min(1),
  name: z.string(),
  date: z.string().refine(isCookedDay),
  note: z.string().optional(),
  plan: z.string().optional(),
  row: z.string().optional(),
  ticked: z.literal(true).optional().catch(undefined),
  /* A name that is none is no photo; the entry stands. */
  photo: z.string().regex(COOKED_PHOTO).optional().catch(undefined),
  applied: z.string().refine(isCookedDay).optional().catch(undefined),
  minutes: CookedMinutesSchema.optional().catch(undefined),
});

/** An entry's file, relative to the content directory. */
export function cookedFile(id: string): string {
  return path.join(COOKED_DIRECTORY, `${id}.json`);
}

function absolute(contentDirectory: string, relative: string): string {
  return path.join(contentDirectory, relative);
}

/** An entry's file as it is written. */
export function serializeCooked({
  recipe,
  name,
  date,
  note,
  plan,
  row,
  ticked,
  photo,
  applied,
  minutes,
}: CookedEntry): string {
  const stored = {
    recipe,
    name,
    date,
    ...(note ? { note } : {}),
    ...(plan && row ? { plan, row, ...(ticked ? { ticked } : {}) } : {}),
    ...(photo ? { photo } : {}),
    /* It is about the note, so it goes with it. */
    ...(note && applied ? { applied } : {}),
    ...(minutes ? { minutes } : {}),
  };
  return `${JSON.stringify(stored, null, 2)}\n`;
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
          /*turbopackIgnore: true*/ absolute(contentDirectory, cookedFile(id)),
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

/** One file under `cooked/`, before and after; `null` is no file. */
export interface CookedFileChange {
  /** Relative to the content directory. */
  file: string;
  before: string | Uint8Array | null;
  after: string | Uint8Array | null;
}

/**
 * Write files under `cooked/` (`null` deletes one) as one commit, inside the
 * caller's write lock. A commit that fails puts every file back as it was, so
 * nothing is left uncommitted.
 */
export async function commitCookedFiles(
  ctx: CurationContext,
  changes: readonly CookedFileChange[],
  message: string,
): Promise<void> {
  const put = (relative: string, bytes: string | Uint8Array | null) => {
    const file = absolute(ctx.contentDirectory, relative);
    return bytes === null
      ? rm(file, { force: true })
      : writeFileAtomic(file, bytes);
  };
  try {
    for (const { file, after } of changes) await put(file, after);
    await commitContentChanges(
      message,
      ctx.author,
      changes.map(({ file }) => file),
      ctx.contentDirectory,
    );
  } catch (error) {
    for (const { file, before } of changes) await put(file, before);
    throw error;
  }
}

async function commitEntry(
  ctx: CurationContext,
  id: string,
  { before, after }: Omit<CookedFileChange, "file">,
  message: string,
  photos: readonly CookedFileChange[] = [],
): Promise<void> {
  await commitCookedFiles(
    ctx,
    [...photos, { file: cookedFile(id), before, after }],
    message,
  );
}

/** A new photo's two files. */
function photoAdded({ name, full, small }: CookedPhoto): CookedFileChange[] {
  const files = cookedPhotoFiles(name);
  return [
    { file: files.full, before: null, after: full },
    { file: files.small, before: null, after: small },
  ];
}

/** An entry's photo deleted, git keeping it; nothing for one without. */
async function photoRemoved(
  ctx: CurationContext,
  photo: string | undefined,
): Promise<CookedFileChange[]> {
  if (!photo) return [];
  const changes: CookedFileChange[] = [];
  for (const file of Object.values(cookedPhotoFiles(photo))) {
    try {
      changes.push({
        file,
        before: await readFile(absolute(ctx.contentDirectory, file)),
        after: null,
      });
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  return changes;
}

/** The recipe as stored, for an entry's name; one that is gone is refused. */
export async function cookedRecipe(
  ctx: CurationContext,
  slug: string,
): Promise<Recipe> {
  const recipe = await readContentFileOrNull<
    Recipe,
    RecipeEntryValue,
    RecipeEntryKey
  >({
    config: recipeContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
  if (!recipe) throw new UnknownRecipeError([slug], { forceHint: false });
  return recipe;
}

/** The entry once the cook has a hand in it: no longer the tick's alone. */
export function byHand({
  ticked: _ticked,
  ...entry
}: CookedEntry): CookedEntry {
  void _ticked;
  return entry;
}

/**
 * Log one cooking of a recipe that exists. A dish ticked off a plan and then
 * logged from its own page the same day is one cooking (72a): the plan's
 * entry takes the note, the photo and the time, and is the cook's own from
 * then on.
 */
export async function addCooked(
  ctx: CurationContext,
  raw: unknown,
  photo?: CookedPhoto,
): Promise<CookedEntry> {
  const input = parseInput(CookedAddSchema, raw);
  return withWriteLock(ctx.contentDirectory, "cooked: add", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const recipe = await cookedRecipe(ctx, input.recipe);
    const ticked = (await readCooked(ctx, input.recipe)).find(
      (each) =>
        each.date === input.date &&
        each.plan &&
        !each.note &&
        !(each.photo && photo) &&
        !(each.minutes && input.minutes),
    );
    const added = {
      ...(input.note ? { note: input.note } : {}),
      ...(photo ? { photo: photo.name } : {}),
      ...(input.minutes ? { minutes: input.minutes } : {}),
    };
    const photos = photo ? photoAdded(photo) : [];
    if (ticked) {
      if (Object.keys(added).length === 0 && !ticked.ticked) return ticked;
      const noted = { ...byHand(ticked), ...added };
      await commitEntry(
        ctx,
        ticked.id,
        { before: serializeCooked(ticked), after: serializeCooked(noted) },
        `Update made it: ${noted.name} (${noted.date})`,
        photos,
      );
      return noted;
    }
    const entry: CookedEntry = {
      id: input.id ?? ulid().toLowerCase(),
      recipe: input.recipe,
      name: recipe.name,
      date: input.date,
      ...added,
    };
    await commitEntry(
      ctx,
      entry.id,
      { before: null, after: serializeCooked(entry) },
      `Made it: ${entry.name} (${entry.date})`,
      photos,
    );
    return entry;
  });
}

/**
 * Tick a plan's row made (72a): the log's entry is the tick. A row already
 * ticked stays as it is; a cooking logged that day from the recipe's own page
 * becomes the row's, so one dinner is never two entries.
 */
export async function tickCooked(
  ctx: CurationContext,
  raw: unknown,
): Promise<CookedEntry> {
  const input = parseInput(CookedTickSchema, raw);
  const { plan, row } = input;
  return withWriteLock(ctx.contentDirectory, "cooked: tick", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const recipe = await cookedRecipe(ctx, input.recipe);
    const mine = await readCooked(ctx, input.recipe);
    const already = mine.find((each) => each.plan === plan && each.row === row);
    if (already) return already;
    const loose = mine.find(({ date, plan }) => date === input.date && !plan);
    const entry: CookedEntry = loose
      ? { ...loose, plan, row }
      : {
          id: ulid().toLowerCase(),
          recipe: input.recipe,
          name: recipe.name,
          date: input.date,
          plan,
          row,
          ticked: true,
        };
    await commitEntry(
      ctx,
      entry.id,
      {
        before: loose ? serializeCooked(loose) : null,
        after: serializeCooked(entry),
      },
      `Made it: ${entry.name} (${entry.date}), off a plan`,
    );
    return entry;
  });
}

const PlanRowsSchema = z.strictObject({
  /** The plan's slug and the ones it was renamed from. */
  plans: z.array(z.string().min(1)).min(1),
  /**
   * One tick: the row and the recipe it holds. A cook row keeps its key when
   * its dish is swapped, so the row alone may name two cookings. Absent, all
   * of them ("Start over").
   */
  tick: z
    .strictObject({
      recipe: z.string().min(1),
      row: z.string().min(1).max(COOKED_ROW_MAX),
    })
    .optional(),
});

/**
 * Take a plan's tick back, or all of them. One row unticked was ticked by
 * mistake, so the entry it made goes — unless the cook logged it by hand,
 * changed it or left a note, a photo or a time: that entry stays in the log and only
 * leaves the plan. "Start over" is the plan cooked again, so every entry stays
 * and leaves the plan. One commit.
 */
export async function untickCooked(
  ctx: CurationContext,
  raw: unknown,
  /** All of them: the commit's words. */
  allMessage = "Start a plan over: its cookings stay in the log",
): Promise<{ removed: number; kept: number }> {
  const { plans, tick } = parseInput(PlanRowsSchema, raw);
  return withWriteLock(ctx.contentDirectory, "cooked: untick", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const ticks = (await readCookedLog(ctx)).filter(
      (entry) =>
        entry.plan !== undefined &&
        plans.includes(entry.plan) &&
        (tick === undefined ||
          (entry.row === tick.row && entry.recipe === tick.recipe)),
    );
    const changes = ticks.map((entry) => {
      const { plan: _plan, row: _row, ...loose } = byHand(entry);
      void _plan;
      void _row;
      const goes =
        tick !== undefined &&
        entry.ticked &&
        !entry.note &&
        !entry.photo &&
        !entry.minutes;
      return {
        file: cookedFile(entry.id),
        before: serializeCooked(entry),
        after: goes ? null : serializeCooked(loose),
      };
    });
    const removed = changes.filter(({ after }) => after === null).length;
    if (changes.length > 0) {
      await commitCookedFiles(
        ctx,
        changes,
        tick === undefined
          ? allMessage
          : `Untick made it: ${ticks[0].name} (${ticks[0].date})`,
      );
    }
    return { removed, kept: changes.length - removed };
  });
}

const RetickSchema = z.strictObject({
  plan: z.string().min(1),
  /** Each row's key before and after; all at once, so two can trade. */
  rows: z
    .array(
      z.tuple([
        z.string().min(1).max(COOKED_ROW_MAX),
        z.string().min(1).max(COOKED_ROW_MAX),
      ]),
    )
    .max(500),
});

/**
 * A plan's rows changed places (`planMove.ts`), so the keys its ticks are kept
 * under did (`tickRenames`): the entries follow their rows, in one commit.
 */
export async function retickCooked(
  ctx: CurationContext,
  raw: unknown,
): Promise<{ moved: number }> {
  const { plan, rows } = parseInput(RetickSchema, raw);
  const now = new Map(rows);
  if (now.size === 0) return { moved: 0 };
  return withWriteLock(ctx.contentDirectory, "cooked: retick", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const changes = (await readCookedLog(ctx)).flatMap((entry) => {
      const row = entry.row === undefined ? undefined : now.get(entry.row);
      if (entry.plan !== plan || row === undefined || row === entry.row) {
        return [];
      }
      return [
        {
          file: cookedFile(entry.id),
          before: serializeCooked(entry),
          after: serializeCooked({ ...entry, row }),
        },
      ];
    });
    if (changes.length > 0) {
      await commitCookedFiles(
        ctx,
        changes,
        `Keep a plan's ticks on their dishes: ${plan}`,
      );
    }
    return { moved: changes.length };
  });
}

/**
 * A deleted plan's cookings leave it and stay in the log: a new plan at its
 * slug must not open with them ticked. `plans` as `untickCooked`'s.
 */
export async function releaseDeletedPlan(
  ctx: CurationContext,
  plans: readonly string[],
): Promise<void> {
  await untickCooked(
    ctx,
    { plans },
    `Delete group: ${plans[0]}: its cookings stay in the log`,
  );
}

/** The entry, or a `NotFoundError`. Inside the caller's write lock. */
export async function existingCooked(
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

/**
 * Change an entry's day, note, time or photo (`null` takes either off). No commit
 * when nothing moved.
 */
export async function updateCooked(
  ctx: CurationContext,
  id: string,
  raw: unknown,
  photo?: CookedPhoto | null,
): Promise<CookedEntry> {
  const input = parseInput(CookedUpdateSchema, raw);
  return withWriteLock(ctx.contentDirectory, "cooked: update", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const { applied, ...current } = await existingCooked(ctx, id);
    const { note: _note, photo: had, minutes: took, ...rest } = current;
    void _note;
    const has = photo === undefined ? had : photo?.name;
    const note = input.note === undefined ? current.note : input.note;
    const minutes =
      input.minutes === undefined ? took : (input.minutes ?? undefined);
    const changed =
      minutes !== took ||
      (input.date ?? current.date) !== current.date ||
      (note || undefined) !== current.note ||
      has !== had;
    const next: CookedEntry = {
      ...(changed ? byHand(rest) : rest),
      date: input.date ?? current.date,
      ...(note ? { note } : {}),
      ...(has ? { photo: has } : {}),
      /* Other words are a new wish. */
      ...(applied && note === current.note ? { applied } : {}),
      ...(minutes ? { minutes } : {}),
    };
    const before = serializeCooked({
      ...current,
      ...(applied ? { applied } : {}),
    });
    const after = serializeCooked(next);
    if (before !== after) {
      await commitEntry(
        ctx,
        id,
        { before, after },
        `Update made it: ${next.name} (${next.date})`,
        [
          ...(photo ? photoAdded(photo) : []),
          ...(photo === undefined ? [] : await photoRemoved(ctx, had)),
        ],
      );
    }
    return next;
  });
}

/** Take an entry out of the log, its photo with it; git keeps both. */
export async function removeCooked(
  ctx: CurationContext,
  id: string,
): Promise<CookedEntry> {
  return withWriteLock(ctx.contentDirectory, "cooked: remove", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const entry = await existingCooked(ctx, id);
    await commitEntry(
      ctx,
      id,
      { before: serializeCooked(entry), after: null },
      `Remove made it: ${entry.name} (${entry.date})`,
      await photoRemoved(ctx, entry.photo),
    );
    return entry;
  });
}

/** A plan row's tick key names its recipe (`recipe:pie~crust:oat#1`). */
export function repointRow(
  row: string,
  previousSlug: string,
  slug: string,
): string {
  const head = `recipe:${previousSlug}`;
  return row.startsWith(head) && !/^[a-z0-9-]/.test(row.slice(head.length))
    ? `recipe:${slug}${row.slice(head.length)}`
    : row;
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
      const relative = cookedFile(entry.id);
      await writeFileAtomic(
        absolute(contentDirectory, relative),
        serializeCooked({
          ...entry,
          recipe: slug,
          ...(entry.row
            ? { row: repointRow(entry.row, previousSlug, slug) }
            : {}),
        }),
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

/** A plan rename's follow-through, as `repointCooked` is a recipe's: every
 * entry ticked off `previousSlug` is `slug`'s. */
export async function repointCookedPlan(
  contentDirectory: string,
  previousSlug: string,
  slug: string,
  warn: (message: string) => void = () => {},
): Promise<string[]> {
  if (previousSlug === slug) return [];
  const written: string[] = [];
  try {
    for (const entry of await readCookedLog({ contentDirectory })) {
      if (entry.plan !== previousSlug) continue;
      const relative = cookedFile(entry.id);
      await writeFileAtomic(
        absolute(contentDirectory, relative),
        serializeCooked({ ...entry, plan: slug }),
      );
      written.push(relative);
    }
  } catch (error) {
    warn(
      `Could not rewrite all of the cooked log, so some of it still names the plan ${previousSlug}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return written;
}
