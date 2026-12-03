/**
 * Settings › My days (58e2): read and saved in this editor's
 * `settings.json` (`myDays`), never in the content repository — as 53b's
 * preferred sources are. The shape and its check are `myDaysCheck.ts`.
 */
import { readSettings, updateSettings } from "../../src/settings";
import { ValidationError } from "../curation/errors";
import {
  MY_DAYS_DEFAULTS,
  MyDaysError,
  parseMyDays,
  type MyDays,
} from "./myDaysCheck";

export { MY_DAYS_DEFAULTS, parseMyDays, type MyDays } from "./myDaysCheck";

/**
 * The saved My days, and whether any is saved. None saved, or one that no
 * longer passes the check (or an unreadable file), reads as the defaults:
 * the planner's own, so a plan is as 58e1 made it.
 */
export async function readMyDays(): Promise<{
  myDays: MyDays;
  saved: boolean;
}> {
  try {
    const { myDays } = await readSettings();
    if (myDays !== undefined) {
      return { myDays: parseMyDays(myDays), saved: true };
    }
  } catch {
    /* an unreadable setting reads as unset */
  }
  return { myDays: parseMyDays({ ...MY_DAYS_DEFAULTS }), saved: false };
}

/** Save My days (checked) under the settings lock; answers what was saved. */
export async function writeMyDays(value: unknown): Promise<MyDays> {
  let myDays: MyDays;
  try {
    myDays = parseMyDays(value);
  } catch (error) {
    if (error instanceof MyDaysError) throw new ValidationError(error.message);
    throw error;
  }
  await updateSettings((current) => ({ ...current, myDays }));
  return myDays;
}

/** Forget My days: the planner's defaults again. */
export async function clearMyDays(): Promise<void> {
  await updateSettings((current) => {
    if (current.myDays === undefined) return undefined;
    const { myDays: _myDays, ...rest } = current;
    return rest;
  });
}
