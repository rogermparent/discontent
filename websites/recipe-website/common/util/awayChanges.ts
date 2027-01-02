import type { RecipeDraft } from "../components/Form/recipeDraft";
import type { Recipe } from "../controller/types";
import type { LeftoverAct } from "./leftovers";
import type { ShelfPatch } from "./shelfAfter";

/**
 * Changes made while the editor is out of reach (`docs/away-changes.md`): what
 * the device keeps, what it asks the editor for, and what the editor answers.
 * Pure: the device, the editor and the tests read the same shapes. The service
 * worker's `sw-outbox.js` writes a `share` and sends every kind, in plain
 * JavaScript.
 *
 * Each has an id the device makes, a lowercase ULID. The editor names what it
 * writes by it, so the same change sent twice is made once.
 */

/** A recipe, a whole plan, or lines worked out on a page, onto a shopping list. */
export interface ListAdd {
  kind: "list";
  /** The list's id. */
  list: string;
  listName: string;
  recipe?: string;
  group?: string;
  /** The lines themselves: what a party needs bought. */
  items?: string[];
  /** The recipe's or plan's name, as it was shown; what the lines are for. */
  name: string;
  scale?: string;
  picks?: unknown;
  fills?: Record<string, string>;
}

/** A recipe onto a plan or group. */
export interface PlanAdd {
  kind: "plan";
  group: string;
  groupName: string;
  recipe: string;
  name: string;
}

/** What another app shared, as it sent it. */
export interface Share {
  kind: "share";
  title?: string;
  text?: string;
  url?: string;
}

/** "Made it", with the day, the note for next time and how long it took. */
export interface Made {
  kind: "made";
  recipe: string;
  name: string;
  /** YYYY-MM-DD, the cook's own day. */
  date: string;
  note?: string;
  /** How long it took. */
  minutes?: number;
}

/** A recipe's edit form, saved. */
export interface Edit {
  kind: "edit";
  /** The address the form was opened at. */
  recipe: string;
  /** Its name, as typed. */
  name: string;
  /** The recipe the form was opened on, and its version. */
  base: Recipe;
  over: string;
  /** What the form posted: words, never a file. */
  form: [name: string, value: string][];
  /** The form to open again when the editor has to ask; the device's own. */
  draft: Omit<RecipeDraft, "base" | "away">;
}

/** Something eaten, moved, put away or put right on the leftovers. */
export interface LeftoverChange {
  kind: "leftover";
  name: string;
  act: LeftoverAct;
}

/** What went on the saved list of what's on hand, or off it. */
export interface ShelfChange extends ShelfPatch {
  kind: "shelf";
}

/** An entry of the kitchen diary put right, or taken out. */
export interface DiaryChange {
  kind: "diary";
  entry: string;
  recipe: string;
  name: string;
  date: string;
  note?: string;
  /** `null` takes the time off; absent leaves it. */
  minutes?: number | null;
  remove?: true;
}

export type AwayChange =
  | ListAdd
  | PlanAdd
  | Share
  | Made
  | Edit
  | LeftoverChange
  | ShelfChange
  | DiaryChange;

export interface KeptChange {
  id: string;
  /** When it was made, by this device's clock. */
  at: number;
  /** Whose (`sessionKeyOf`); none for a share kept before anyone signed in. */
  owner?: string;
  change: AwayChange;
  /** Why the editor couldn't make it: it waits for the person. */
  why?: string;
  /** The page where the person settles it. */
  open?: string;
}

/** A change that reached the editor, kept a while to say how it went. */
export interface SentChange {
  id: string;
  /** When it was sent. */
  at: number;
  owner?: string;
  /** What came of it, in the editor's words. */
  said: string;
  href?: string;
}

/** The most changes one request carries; the rest go in the next. */
export const AWAY_CHANGES_MAX = 50;

/** The most characters of each part of a share that are kept. */
export const SHARE_PART_MAX = 4000;

/**
 * How one change went. `done`: made, now or by an earlier sending. `refused`:
 * it can't be made as it is, so it stays on the device with why. `later`:
 * nothing is wrong with it; send it again.
 */
export type AwayResult =
  | { id: string; state: "done"; said: string; href?: string }
  | { id: string; state: "refused"; why: string; open?: string }
  | { id: string; state: "later" };

/** "Pie on Main list", "Pie ×2 on Main list". */
export function listAddText({ name, scale, listName }: ListAdd): string {
  return `${name}${scale && scale !== "1" ? ` ×${scale}` : ""} on ${listName}`;
}
