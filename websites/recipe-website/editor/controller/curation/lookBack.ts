/**
 * "How did it go?" (72b): the answers a plan's page asks for once the plan is
 * over, and what the next plan starts from.
 *
 * One committed JSON file per plan, `<content>/cooked/plans/<plan>.json` =
 * `{at, dishes: [{row, recipe, answer, amount?}]}`, beside the cooked log and
 * for the log's reasons (`cooked.ts`): no content type, no index, no reindex,
 * and nothing on the public site, whose plan pages show every word a plan's
 * own rows and description hold.
 *
 * **A dish's words go to the cooked log**, as its note for next time, so the
 * recipe's page, the next plan and the log all say the same thing and there
 * is one place to change it. A dish to make again, or to change, was made: a
 * row not ticked off is logged by the save, on the day it was eaten.
 *
 * A save is one write-lock scope and one commit, merged into what was saved
 * since its form was opened (`saveLookBack`). A recipe's rename rewrites the
 * answers in its own commit (`repointLookBacks`), and a plan's moves them
 * (`followPlanRename`).
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { readAggregate } from "@discontent/cms/aggregates/readAggregate";
import type { RenameContext } from "@discontent/cms/content/types";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import { assertNoMergeInProgress } from "@discontent/cms/git/commit";
import { removeFolder } from "@discontent/cms/git/journal";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { termTreeAggregate } from "@discontent/cms/taxonomies/tree";
import { ulid } from "@discontent/cms/util/ulid";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";
import type {
  Group,
  GroupEntryKey,
  GroupEntryValue,
} from "recipe-website-common/controller/types";
import {
  COOKED_NOTE_MAX,
  COOKED_ROW_MAX,
  isCookedDay,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";
import { rowDays } from "recipe-website-common/util/planCalendar";
import {
  LOOK_BACK_AMOUNTS,
  LOOK_BACK_ANSWERS,
  lookBackOf,
  lookBackRows,
  planLastDay,
  type LookBackDish,
  type PlanLookBack,
} from "recipe-website-common/util/planLookBack";
import { planHoliday } from "recipe-website-common/util/planPageBuild";
import type { CurationContext } from "./context";
import {
  COOKED_DIRECTORY,
  CookedDaySchema,
  CookedNoteSchema,
  byHand,
  commitCookedFiles,
  cookedFile,
  cookedRecipe,
  readCookedLog,
  repointCookedPlan,
  repointRow,
  serializeCooked,
  type CookedFileChange,
} from "./cooked";
import { NotFoundError, ValidationError } from "./errors";
import { parseInput } from "./schema";

/** Relative to the content directory. */
export const LOOK_BACK_DIRECTORY = path.join(COOKED_DIRECTORY, "plans");

const DishSchema = z.object({
  row: z.string().min(1).max(COOKED_ROW_MAX),
  recipe: z.string().min(1),
  answer: z.enum(LOOK_BACK_ANSWERS),
  amount: z.enum(LOOK_BACK_AMOUNTS).optional(),
});

/** What a file holds: anything else is no look back. */
const StoredSchema = z.object({
  at: z.string().refine(isCookedDay),
  dishes: z.array(DishSchema),
});

/** What the form was opened on, a dish at a time. */
const WasSchema = z.strictObject({
  answer: z.enum(LOOK_BACK_ANSWERS).optional(),
  amount: z.enum(LOOK_BACK_AMOUNTS).optional(),
  note: CookedNoteSchema.optional(),
});

export const LookBackSchema = z.strictObject({
  plan: z.string().min(1),
  /** The day it is answered, by the cook's calendar. */
  at: CookedDaySchema,
  dishes: z
    .array(
      DishSchema.omit({ recipe: true })
        .extend({
          note: CookedNoteSchema.optional(),
          was: WasSchema.optional(),
        })
        .strict(),
    )
    .min(1, "Answer for at least one dish."),
});

function lookBackFile(plan: string): string {
  return path.join(LOOK_BACK_DIRECTORY, `${plan}.json`);
}

function serialize({ at, dishes }: Omit<PlanLookBack, "plan">): string {
  return `${JSON.stringify({ at, dishes }, null, 2)}\n`;
}

async function readText(
  contentDirectory: string,
  file: string,
): Promise<string | null> {
  try {
    return await readFile(
      /*turbopackIgnore: true*/ path.join(contentDirectory, file),
      "utf8",
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Every plan looked back on. A file that can't be read as one is skipped. */
export async function readLookBacks(
  ctx: Pick<CurationContext, "contentDirectory">,
): Promise<PlanLookBack[]> {
  let names: string[];
  try {
    names = await readdir(
      /*turbopackIgnore: true*/ path.join(
        ctx.contentDirectory,
        LOOK_BACK_DIRECTORY,
      ),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const found: PlanLookBack[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const plan = name.slice(0, -".json".length);
    const text = await readText(ctx.contentDirectory, lookBackFile(plan));
    let value: unknown;
    try {
      value = JSON.parse(text ?? "null");
    } catch {
      continue;
    }
    const parsed = StoredSchema.safeParse(value);
    if (parsed.success) found.push({ plan, ...parsed.data });
  }
  return found;
}

/** The rule of the holiday a plan is filed under, which dates one that has no
 * day of its own. */
async function holidayRuleOf(
  { contentDirectory }: Pick<CurationContext, "contentDirectory">,
  tags: readonly string[] | undefined,
): Promise<string | undefined> {
  if (!tags?.length) return undefined;
  const tree = await readAggregate({
    config: tagTermContentConfig,
    aggregateConfig: termTreeAggregate(),
    contentDirectory,
  });
  return planHoliday(tags, tree)?.rule;
}

/** The note already in the log, then the one typed now; one that already
 * holds the other, once. */
function bothNotes(said = "", typed = ""): string {
  if (!said || !typed) return said || typed;
  if (`\n${said}\n`.includes(`\n${typed}\n`)) return said;
  if (`\n${typed}\n`.includes(`\n${said}\n`)) return typed;
  return `${said}\n${typed}`;
}

/** The note a save leaves: as typed where the form was opened on the one in
 * the log, else the log's, with what was typed since under it. */
function mergedNote(
  said: string | undefined,
  typed: string | undefined,
  seen: string | undefined,
): string {
  if (typed === undefined || typed === (seen ?? "")) return said ?? "";
  return (said ?? "") === (seen ?? "") ? typed : bothNotes(said, typed);
}

type Answer = Pick<LookBackDish, "answer" | "amount">;

/** An amount is a change's alone. */
const answerOf = ({ answer, amount }: Answer): Answer => ({
  answer,
  ...(answer === "change" && amount ? { amount } : {}),
});

/**
 * Save a plan's answers. The form may be days old: a tab left open, a draft,
 * another phone. So it says what it was opened on (`was`), and what has been
 * saved since stands wherever the form didn't change it: a dish's answer, a
 * dish it says nothing of, a note.
 */
export async function saveLookBack(
  ctx: CurationContext,
  raw: unknown,
): Promise<PlanLookBack> {
  const { plan, at, dishes: given } = parseInput(LookBackSchema, raw);
  return withWriteLock(ctx.contentDirectory, "look back: save", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const group = await readContentFileOrNull<
      Group,
      GroupEntryValue,
      GroupEntryKey
    >({
      config: groupContentConfig,
      slug: plan,
      contentDirectory: ctx.contentDirectory,
    });
    if (!group) throw new NotFoundError(`No plan at slug "${plan}"`, plan);
    const items = group.items ?? [];
    const rule = await holidayRuleOf(ctx, group.tags);
    const rows = new Map(lookBackRows(items).map((each) => [each.row, each]));
    const when = { date: group.date, ...(rule ? { rule } : {}) };
    const days = rowDays(when, items);
    const plans = [plan, ...(group.formerSlugs ?? [])];
    const log = await readCookedLog(ctx);
    const lastTick = log.find((entry) => plans.includes(entry.plan ?? ""));

    const stored = lookBackOf(
      await readLookBacks(ctx),
      { slug: plan, formerSlugs: group.formerSlugs },
      planLastDay(when, items),
    );

    const changes: CookedFileChange[] = [];
    const taken = new Set<string>();
    const answers = new Map(stored?.dishes.map((dish) => [dish.row, dish]));
    for (const { row, note, was, ...sent } of given) {
      const asked = rows.get(row);
      if (!asked) {
        throw new ValidationError("The plan changed. Reload to see it.");
      }
      const { recipe, index } = asked;
      const kept = answers.get(row);
      const { answer, amount } = answerOf(sent);
      /* A note typed now is of a dish that was made, whatever is saved. */
      const noted = note !== undefined && note !== (was?.note ?? "");
      const untouched =
        was?.answer === answer &&
        (answer !== "change" || was.amount === amount);
      const dish: LookBackDish =
        untouched &&
        kept?.recipe === recipe &&
        !(noted && kept.answer === "skip")
          ? kept
          : { row, recipe, answer, ...(amount ? { amount } : {}) };
      answers.set(row, dish);
      if (dish.answer === "skip") continue;

      const day = days[index] ?? lastTick?.date ?? at;
      const date = day > at ? at : day;
      const mine = log.filter(
        (entry) => entry.recipe === recipe && !taken.has(entry.id),
      );
      const ticked = mine.find(
        (entry) => entry.row === row && plans.includes(entry.plan ?? ""),
      );
      /* Logged that day from the recipe's own page: the same cooking. */
      const loose =
        ticked ??
        mine.find(
          (entry) =>
            entry.date === date &&
            !entry.plan &&
            mergedNote(entry.note, note, was?.note).length <= COOKED_NOTE_MAX,
        );
      const {
        note: said,
        applied,
        ...entry
      }: CookedEntry = loose ?? {
        id: ulid().toLowerCase(),
        recipe,
        name: (await cookedRecipe(ctx, recipe)).name,
        date,
      };
      taken.add(entry.id);
      const words = mergedNote(said, note, was?.note);
      if (words.length > COOKED_NOTE_MAX) {
        throw new ValidationError(
          `${entry.name} has a newer note, and the two are too long to keep as one. Shorten yours.`,
        );
      }
      const before = loose ? serializeCooked(loose) : null;
      /* An answer is the cook saying it was made, no longer only a tick. */
      const after = serializeCooked({
        ...byHand(entry),
        plan,
        row,
        ...(words ? { note: words } : {}),
        ...(applied && words === said ? { applied } : {}),
      });
      if (before !== after) {
        changes.push({ file: cookedFile(entry.id), after });
      }
    }

    const place = (row: string) => rows.get(row)?.index ?? items.length;
    const lookBack: PlanLookBack = {
      plan,
      at: stored && stored.at > at ? stored.at : at,
      dishes: [...answers.values()].sort((a, b) => place(a.row) - place(b.row)),
    };
    for (const name of plans) {
      const file = lookBackFile(name);
      const before = await readText(ctx.contentDirectory, file);
      const after = name === plan ? serialize(lookBack) : null;
      if (before !== after) changes.push({ file, after });
    }
    if (changes.length > 0) {
      await commitCookedFiles(ctx, changes, `How it went: ${group.name}`);
    }
    return lookBack;
  });
}

/**
 * A deleted plan's answers go with it, so a new plan at its slug is asked
 * about afresh. The notes stay, in the log. `plans`: its slug, then the ones
 * it was renamed from.
 */
export async function forgetLookBack(
  ctx: CurationContext,
  plans: readonly string[],
): Promise<void> {
  await withWriteLock(ctx.contentDirectory, "look back: forget", async () => {
    const changes: CookedFileChange[] = [];
    for (const plan of plans) {
      const file = lookBackFile(plan);
      if ((await readText(ctx.contentDirectory, file)) !== null) {
        changes.push({ file, after: null });
      }
    }
    if (changes.length === 0) return;
    await assertNoMergeInProgress(ctx.contentDirectory);
    await commitCookedFiles(
      ctx,
      changes,
      `Delete group: ${plans[0]}: how it went goes with it`,
    );
  });
}

/**
 * A recipe rename's follow-through on the answers, as `repointCooked` is on
 * the log: inside the rename's own write, so it neither locks nor commits.
 */
export async function repointLookBacks(
  contentDirectory: string,
  previousSlug: string,
  slug: string,
  warn: (message: string) => void = () => {},
): Promise<string[]> {
  if (previousSlug === slug) return [];
  const written: string[] = [];
  try {
    for (const { plan, at, dishes } of await readLookBacks({
      contentDirectory,
    })) {
      if (!dishes.some(({ recipe }) => recipe === previousSlug)) continue;
      const file = lookBackFile(plan);
      /* First: one that fails may be on the disk all the same. */
      written.push(file);
      await writeFileAtomic(
        path.join(contentDirectory, file),
        serialize({
          at,
          dishes: dishes.map((dish) =>
            dish.recipe === previousSlug
              ? {
                  ...dish,
                  recipe: slug,
                  row: repointRow(dish.row, previousSlug, slug),
                }
              : dish,
          ),
        }),
      );
    }
  } catch (error) {
    warn(
      `Could not rewrite every plan's answers, so some still name ${previousSlug}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return written;
}

/**
 * A plan rename's follow-through: its answers and its ticks go by the new
 * name, so a plan made later at the old one starts with neither. Inside the
 * rename's own write (`onRename`), so it neither locks nor commits.
 */
export async function followPlanRename({
  contentDirectory,
  previousSlug,
  slug,
  warn,
}: RenameContext): Promise<string[]> {
  const written = await repointCookedPlan(
    contentDirectory,
    previousSlug,
    slug,
    warn,
  );
  const from = lookBackFile(previousSlug);
  const answers = await readText(contentDirectory, from);
  if (answers === null) return written;
  const to = lookBackFile(slug);
  await writeFileAtomic(path.join(contentDirectory, to), answers);
  /* Put back with the rest, should the rename fail after this. */
  await removeFolder(path.join(contentDirectory, from));
  return [...written, to, from];
}
