/**
 * Settings › My days › Your usual week: read and saved in this editor's
 * `settings.json` (`usualWeek`), as My days is. The lines, their check and
 * what they mean are `common/util/usualWeek.ts`.
 */
import {
  UsualWeekError,
  parseUsualWeek,
  readUsualNight,
  usualDishes,
  type UsualDay,
  type UsualWeek,
} from "recipe-website-common/util/usualWeek";
import {
  readBook,
  type SuggestBook,
} from "recipe-website-common/util/suggestPicker";
import { readSettings, updateSettings } from "../../src/settings";
import type { CurationContext } from "../curation/context";
import { ValidationError } from "../curation/errors";
import { readAllRecipeRows } from "../curation/recipes";
import { listTerms } from "../curation/terms";

/** The saved week; none, or one that no longer passes the check, is empty. */
export async function readUsualWeek(): Promise<UsualWeek> {
  try {
    const { usualWeek } = await readSettings();
    if (usualWeek !== undefined) return parseUsualWeek(usualWeek);
  } catch {
    /* an unreadable setting reads as unset */
  }
  return {};
}

/** Save the week (checked) under the settings lock; answers what was saved. */
export async function writeUsualWeek(value: unknown): Promise<UsualWeek> {
  let week: UsualWeek;
  try {
    week = parseUsualWeek(value);
  } catch (error) {
    if (error instanceof UsualWeekError) {
      throw new ValidationError(error.message);
    }
    throw error;
  }
  await updateSettings((current) => {
    const { usualWeek: _before, ...rest } = current;
    return Object.keys(week).length > 0 ? { ...rest, usualWeek: week } : rest;
  });
  return week;
}

/** Your recipes as a usual night is matched against them. */
export async function usualBook(
  ctx: CurationContext,
  rows?: Awaited<ReturnType<typeof readAllRecipeRows>>,
): Promise<SuggestBook> {
  const [list, terms] = await Promise.all([
    rows ?? readAllRecipeRows(ctx),
    listTerms(ctx).then((found) => found.terms),
  ]);
  return readBook(list, terms);
}

/** How many of your recipes fit each line that names a dish. */
export async function usualFits(
  ctx: CurationContext,
  week: UsualWeek,
): Promise<Partial<Record<UsualDay, number>>> {
  const out: Partial<Record<UsualDay, number>> = {};
  const nights = Object.entries(week) as [UsualDay, string][];
  if (nights.length === 0) return out;
  const book = await usualBook(ctx);
  for (const [day, text] of nights) {
    const night = readUsualNight(text);
    if (night?.is === "dish") out[day] = usualDishes(book, night).length;
  }
  return out;
}
