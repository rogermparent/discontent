/**
 * The editor's shared shopping list (epic 35, D1/D7): one committed file per
 * item, `<content>/shopping/items/<ulid>.json`, and the switches in
 * `<content>/shopping/settings.json`.
 *
 * **One file per item, and no timestamps**, so the Pi and the workstation
 * merge in git without conflicts: two devices adding items, or ticking
 * different ones, never touch the same file — and ticking the same item on
 * both writes the same bytes.
 *
 * **Not a content type**, like the inventory (`inventory.ts`): no config, no
 * index, no registry entry, so no rebuild and no export build ever sees it.
 * 49a adds `<content>/shopping/merges/<id>.json`: one file per merge
 * decision ("same thing, different names"), on the same rules. 50a adds
 * this list's layers (`layers/<ulid>.json`, one per change) and the rules
 * for every list (`rules/<id>.json`, leave-off) — every path in
 * `SHOPPING_LIST_PATHS` / `SHOPPING_RULE_PATHS` below, which 50d moves
 * under a directory per list.
 * A boundary test pins that nothing under `common/` or `export/` names the
 * item directory. What the list *shows* — merged rows, amounts, aisles,
 * stores, the on-hand fold — is `common/util/shoppingView.ts`, computed on
 * every read (D3); this module stores raw lines and flags only.
 *
 * Every write is one write-lock scope (34-D6) that refuses mid-merge before
 * touching a file, writes atomically (34-D8) and lands as exactly one commit
 * — "Update shopping list: +Chili ×2 (12 items)" — through the engine's
 * `commitContentChanges` with the literal paths it wrote or deleted. A write
 * that changes nothing commits nothing.
 */
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import {
  assertNoMergeInProgress,
  commitContentChanges,
} from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { ulid } from "@discontent/cms/util/ulid";
import type { z } from "zod";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import type {
  Group,
  GroupEntryKey,
  GroupEntryValue,
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import { AISLES } from "recipe-website-common/util/aisles";
import { walkGroupRecipes } from "recipe-website-common/util/groupShoppingWalk";
import { DEFAULT_STAPLES } from "recipe-website-common/util/makeable";
import { expandRecipeLines } from "recipe-website-common/util/shoppingLines";
import type { Picks } from "recipe-website-common/util/alternatives";
import { parseScale } from "recipe-website-common/util/scale";
import { rowDays, scheduleRow } from "recipe-website-common/util/planCalendar";
import { readPrepSteps } from "recipe-website-common/util/prepSteps";
import { recipeOnPath } from "recipe-website-common/util/readChoices";
import {
  canonicalShoppingItem,
  normalizeShoppingSettings,
  parseShoppingItem,
  type ShoppingItem,
  type ShoppingSettings,
} from "recipe-website-common/util/shoppingTypes";
import {
  findShoppingProposals,
  type ShoppingProposal,
} from "recipe-website-common/util/shoppingConsolidate";
import {
  MERGE_ID_PATTERN,
  activeMerges,
  canonicalShoppingMerge,
  mergeIdOf,
  normalizeMergeKeys,
  parseShoppingMerge,
  type ShoppingMerge,
} from "recipe-website-common/util/shoppingMerges";
import {
  canonicalShoppingLayer,
  canonicalShoppingRule,
  BUILT_IN_LEAVE_OFF,
  MAX_SHOPPING_LAYERS,
  isStaleLayer,
  parseShoppingLayer,
  parseShoppingRule,
  ruleIdOf,
  type ShoppingLayer,
  type ShoppingRule,
} from "recipe-website-common/util/shoppingLayers";
import { listLayers } from "recipe-website-common/util/shoppingChanges";
import {
  isEdited,
  promoteLayer,
  sameShape,
} from "recipe-website-common/util/shoppingWalk";
import {
  TIDY_RUN_ID_PATTERN,
  opsSignature,
  parseTidyRun,
  runIdOfSuggestion,
  serializeTidyRun,
  sortTidyRuns,
  tidyStatusOf,
  type TidyRun,
  type TidySuggestion,
} from "recipe-website-common/util/shoppingTidy";
import {
  buildShoppingView,
  formatShoppingText,
  itemsForSubRecipe,
  orParents,
  shoppingNameOf,
  viewForStore,
  type ShoppingView,
} from "recipe-website-common/util/shoppingView";
import {
  MAIN_SHOPPING_LIST,
  MAIN_SHOPPING_LIST_NAME,
  MAX_SHOPPING_LISTS,
  SHOPPING_LIST_ID_PATTERN,
  canonicalShoppingListRecord,
  cleanListName,
  isMainListName,
  parseShoppingListRecord,
  sortListSummaries,
  type ShoppingListRecord,
  type ShoppingListSummary,
} from "recipe-website-common/util/shoppingLists";
import {
  planShoppingRefresh,
  refreshSummary,
  type RefreshMissing,
  type RefreshRemoval,
  type RefreshUpdate,
} from "recipe-website-common/util/shoppingRefresh";
import { committedBefore, isChangeId } from "./committedBefore";
import type { CurationContext } from "./context";
import {
  NotFoundError,
  UnknownGroupError,
  UnknownRecipeError,
  ValidationError,
} from "./errors";
import { INVENTORY_FILE, readInventory } from "./inventory";
import { readGramsBank } from "./conversions";
import {
  gramsPerCupTable,
  gramsTableOf,
} from "recipe-website-common/util/gramsBank";
import {
  ShoppingAddSchema,
  ShoppingClearSchema,
  ShoppingLayerAddSchema,
  ShoppingLayerPromoteSchema,
  ShoppingLayerRemoveSchema,
  ShoppingLayerSetSchema,
  ShoppingLeaveOffSchema,
  ShoppingListCreateSchema,
  ShoppingListEditSchema,
  ShoppingListFromSchema,
  ShoppingListIdSchema,
  ShoppingRuleRemoveSchema,
  ShoppingRuleSetSchema,
  TidyAcceptEditSchema,
  ShoppingMergeSchema,
  ShoppingPatchSchema,
  ShoppingPutBackSchema,
  ShoppingReplaceSchema,
  ShoppingRefreshSchema,
  ShoppingSettingsPatchSchema,
  ShoppingSplitSchema,
  parseInput,
  type ShoppingAddInput,
  type ShoppingMergeInput,
  type ShoppingPatchInput,
  type ShoppingSettingsPatch,
} from "./schema";
import {
  foldersVersion,
  noteShoppingWrite,
  watchFolders,
} from "./shoppingWatch";
import { readShoppingAt, readShoppingTimeline } from "./shoppingRewind";
import { putBackItems } from "recipe-website-common/util/shoppingRewind";
import type { Timeline } from "@discontent/cms/git/timelineView";

/** Relative to the content directory — the paths `git add` is given. */
export const SHOPPING_DIRECTORY = "shopping";
export const SHOPPING_ITEMS_DIRECTORY = path.join(SHOPPING_DIRECTORY, "items");
export const SHOPPING_SETTINGS_FILE = path.join(
  SHOPPING_DIRECTORY,
  "settings.json",
);
/** 49a: one file per merge decision, `<id>.json`. */
export const SHOPPING_MERGES_DIRECTORY = path.join(
  SHOPPING_DIRECTORY,
  "merges",
);
/** Decisions the list may hold: far more than a person ever makes. */
export const MAX_SHOPPING_MERGES = 1000;
/** 50a: this list's layers, one file per change, `<ulid>.json`. */
export const SHOPPING_LAYERS_DIRECTORY = path.join(
  SHOPPING_DIRECTORY,
  "layers",
);
/**
 * 50b (Db5): this list's "Tidy with the model" runs, one file per run,
 * `<ulid>.json` — kept, newest first, so a later run never loses an
 * earlier one.
 */
export const SHOPPING_TIDY_DIRECTORY = path.join(SHOPPING_DIRECTORY, "tidy");
/** 50b: runs a list keeps; the oldest goes in the commit that adds one more. */
export const MAX_TIDY_RUNS = 100;
/** 50a: the rules for every list (leave-off), one file per rule, `<id>.json`. */
export const SHOPPING_RULES_DIRECTORY = path.join(SHOPPING_DIRECTORY, "rules");
/**
 * 50a (Da6): every path that belongs to **this** list — its items and its
 * layers — in one place, so 50d's saved lists move them under a directory
 * per list together. The rules, merges and settings are every list's.
 *
 * 50d (Dd1): these are the **main** list's paths, where they always were —
 * no migration, no churn on the Pi's sync. A saved list keeps the same
 * three under `shopping/lists/<id>/` (`shoppingListPaths`), beside its
 * record, `list.json`.
 */
export const SHOPPING_LIST_PATHS = {
  items: SHOPPING_ITEMS_DIRECTORY,
  layers: SHOPPING_LAYERS_DIRECTORY,
  tidy: SHOPPING_TIDY_DIRECTORY,
} as const;
/** 50d: the saved lists, one directory each, `<ulid>/`. */
export const SHOPPING_LISTS_DIRECTORY = path.join(SHOPPING_DIRECTORY, "lists");

export type ShoppingListPaths = {
  readonly [K in keyof typeof SHOPPING_LIST_PATHS]: string;
};

/** 50d (Dd1): a list's own paths — the main list's are the old ones. */
export function shoppingListPaths(id: string): ShoppingListPaths {
  if (id === MAIN_SHOPPING_LIST) return SHOPPING_LIST_PATHS;
  if (!SHOPPING_LIST_ID_PATTERN.test(id)) {
    throw new ValidationError(`A shopping list's id is a ULID, not "${id}".`);
  }
  const base = path.join(SHOPPING_LISTS_DIRECTORY, id);
  return {
    items: path.join(base, "items"),
    layers: path.join(base, "layers"),
    tidy: path.join(base, "tidy"),
  };
}

function listRecordFile(id: string): string {
  return path.join(SHOPPING_LISTS_DIRECTORY, id, "list.json");
}

/** 50d: the list one call reads and writes, resolved (`resolveShoppingList`). */
export interface ShoppingListScope {
  id: string;
  /** A saved list's record; none for the main list. */
  record?: ShoppingListRecord;
  paths: ShoppingListPaths;
}

const MAIN_SCOPE: ShoppingListScope = {
  id: MAIN_SHOPPING_LIST,
  paths: SHOPPING_LIST_PATHS,
};
export const SHOPPING_RULE_PATHS = {
  merges: SHOPPING_MERGES_DIRECTORY,
  rules: SHOPPING_RULES_DIRECTORY,
  settings: SHOPPING_SETTINGS_FILE,
} as const;
/** 50a: leave-off rules the list may hold. */
export const MAX_SHOPPING_RULES = 1000;

/**
 * Caps (35c review). A plan walk counts repeats (D6), so a plan listing a
 * sub-plan twice at every level fans out as 2^depth — 2^31 rows at the depth
 * limit, inside the write lock. The walk stops at `MAX_WALKED_RECIPES` recipe
 * rows or `MAX_WALKED_GROUPS` group visits and the add is refused; and no add
 * may take the list past `MAX_SHOPPING_ITEMS`. A real week is ~20 recipes and
 * ~100 lines; the real-content check's plan was 7 recipes, 86 lines.
 */
export const MAX_WALKED_RECIPES = 500;
export const MAX_WALKED_GROUPS = 2000;
export const MAX_SHOPPING_ITEMS = 5000;
/** Entries each override map may hold. */
export const MAX_SHOPPING_OVERRIDES = 1000;

/**
 * Test seams, unset in production. `beforeFile` runs before each item file is
 * written or deleted, so a test can fail a write part-way. `maxItems` stands
 * in for `MAX_SHOPPING_ITEMS`, so a test reaches the cap with a handful of
 * files instead of laying down 5 000 and reading them back on every add —
 * which took 60 s under a loaded machine (40f).
 */
export const shoppingTestHooks: {
  beforeFile?: (relativePath: string, index: number) => Promise<void> | void;
  maxItems?: number;
} = {};

/** An item file's stem: a ULID, as this module writes it, or close enough. */
const ITEM_FILE = /^([0-9a-z]{10,64})\.json$/i;

export interface ShoppingResult {
  /** In the order they were added (by id). */
  items: ShoppingItem[];
  settings: ShoppingSettings;
  /** 49a: the merge decisions, by id. */
  merges: ShoppingMerge[];
  /** 50a: this list's layers, in the order they apply (by id). */
  layers: ShoppingLayer[];
  /** 50a: the leave-off rules, by id. */
  rules: ShoppingRule[];
  /** Absolute path of the `shopping/` directory (which may not exist yet). */
  path: string;
  /** 50d: the list this is — the main list, or a saved one. */
  list: ShoppingListRef;
}

/** 50d: which list a read or write was about. */
export interface ShoppingListRef {
  id: string;
  name: string;
  main?: true;
  plan?: string;
  archived?: true;
}

export interface ShoppingViewResult extends ShoppingResult {
  view: ShoppingView;
  /** `formatShoppingText(view)`: what a person copies. */
  text: string;
  /** 49a: the open "same thing, different names" proposals (whole list). */
  proposals: ShoppingProposal[];
  /**
   * 50a: the view is the base — no merges, rules or layers — as the page's
   * "As written" shows it (`shopping list --as-written`).
   */
  asWritten?: boolean;
}

/** 50a: a layer written, switched or removed. */
export interface ShoppingLayerResult {
  layers: ShoppingLayer[];
  changed: boolean;
  /** The layer written (absent for a removal). */
  layer?: ShoppingLayer;
  /** Ids of layers this call deleted. */
  removed: string[];
}

/** 50a: a leave-off rule written or deleted. */
export interface ShoppingRuleResult {
  rules: ShoppingRule[];
  changed: boolean;
  /** The rule as stored now (absent when the built-in set says it). */
  rule?: ShoppingRule;
}

/** 49a: a merge decision written or deleted. */
export interface ShoppingMergeResult {
  merges: ShoppingMerge[];
  changed: boolean;
  /** The decision written (absent for a split). */
  decision?: ShoppingMerge;
  /** Ids of decisions this call deleted: split, or replaced by a wider one. */
  removed: string[];
}

export interface ShoppingAddResult {
  /** The items this call put on the list. */
  added: ShoppingItem[];
  items: ShoppingItem[];
  /** False when there was nothing to add: nothing written or committed. */
  changed: boolean;
  /** A plan's recipes or sub-groups that do not exist, skipped. */
  missing?: { recipes: string[]; groups: string[] };
  /** A plan's cycles, each the path that closes it; skipped. */
  cycles?: string[][];
  warnings?: string[];
  /**
   * 64d (D2): ids a device sent that are on the list already — a replayed
   * add — and were left as they are.
   */
  existing?: string[];
  /**
   * 64d (D3): ids a device sent that were on the list and have been removed
   * since: removal wins, so they are not put back.
   */
  gone?: string[];
}

export interface ShoppingPatchResult {
  items: ShoppingItem[];
  changed: boolean;
  /** Ids of items this call rewrote (ticked, unticked, flagged, moved). */
  updated: string[];
  /** Ids of items this call removed. */
  removed: string[];
  /** Ids the call named that are not on the list (already removed, say). */
  unknown?: string[];
  /** Names that match no item on the list. */
  unmatched?: string[];
  /** 50a: layers deleted with their last items (Da4). */
  removedLayers?: string[];
}

export interface ShoppingClearResult {
  items: ShoppingItem[];
  changed: boolean;
  removed: string[];
  /** 50a: layers deleted with their last items (Da4). */
  removedLayers?: string[];
}

export interface ShoppingSettingsResult {
  settings: ShoppingSettings;
  path: string;
  changed?: boolean;
}

export function shoppingPath(ctx: CurationContext): string {
  return path.join(ctx.contentDirectory, SHOPPING_DIRECTORY);
}

function itemFile(scope: ShoppingListScope, id: string): string {
  return path.join(scope.paths.items, `${id}.json`);
}

function mergeFile(id: string): string {
  return path.join(SHOPPING_MERGES_DIRECTORY, `${id}.json`);
}

function layerFile(scope: ShoppingListScope, id: string): string {
  return path.join(scope.paths.layers, `${id}.json`);
}

function ruleFile(id: string): string {
  return path.join(SHOPPING_RULE_PATHS.rules, `${id}.json`);
}

function absolute(ctx: CurationContext, relative: string): string {
  return path.join(ctx.contentDirectory, relative);
}

// --- reads -----------------------------------------------------------------

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

// --- which list (50d) ---------------------------------------------------------

/**
 * 50d: `ctx` on the list an input names (a body's or a tool's `list`), else
 * on the one it already names.
 */
export function onList(
  ctx: CurationContext,
  list: string | undefined,
): CurationContext {
  return list === undefined || list === ctx.shoppingList
    ? ctx
    : { ...ctx, shoppingList: list };
}

/** 50d: a saved list's record, or `null` when there is none (or it is unread). */
async function readListRecord(
  ctx: CurationContext,
  id: string,
): Promise<ShoppingListRecord | null> {
  try {
    return parseShoppingListRecord(
      JSON.parse(
        await readFile(absolute(ctx, listRecordFile(id)), "utf8"),
      ) as unknown,
      id,
    );
  } catch (error) {
    if (isMissing(error) || error instanceof SyntaxError) return null;
    throw error;
  }
}

/** 50d: every saved list's record, deleted ones too, oldest first. */
export async function readShoppingListRecords(
  ctx: CurationContext,
): Promise<ShoppingListRecord[]> {
  let names: string[];
  try {
    names = await readdir(absolute(ctx, SHOPPING_LISTS_DIRECTORY));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const records = await Promise.all(
    names
      .filter((name) => SHOPPING_LIST_ID_PATTERN.test(name))
      .map((name) => readListRecord(ctx, name)),
  );
  return records
    .filter((record): record is ShoppingListRecord => record !== null)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * 50d (Dd2): the list a reference names — `main` (or nothing, or "Main
 * list"), a saved list's id, or its name (case and spacing aside; a list
 * not deleted first). `not_found` when none does; `validation` when two
 * lists not deleted share the name.
 */
export async function resolveShoppingList(
  ctx: CurationContext,
  ref: string | undefined = ctx.shoppingList,
): Promise<ShoppingListScope> {
  const wanted = ref === undefined ? "" : cleanListName(ref);
  if (!wanted || isMainListName(wanted)) return MAIN_SCOPE;
  const id = wanted.toLowerCase();
  if (SHOPPING_LIST_ID_PATTERN.test(id)) {
    const record = await readListRecord(ctx, id);
    if (!record) {
      throw new NotFoundError(
        `No shopping list "${ref}". \`shopping lists\` lists them.`,
      );
    }
    return { id, record, paths: shoppingListPaths(id) };
  }
  const named = (await readShoppingListRecords(ctx)).filter(
    (record) => record.name.toLowerCase() === id,
  );
  const live = named.filter((record) => !record.archived);
  const pick = live.length > 0 ? live : named;
  if (pick.length > 1) {
    throw new ValidationError(
      `${pick.length} shopping lists are named "${wanted}": name one by its id (${pick.map((record) => record.id).join(", ")}).`,
    );
  }
  if (pick.length === 0) {
    throw new NotFoundError(
      `No shopping list "${ref}". \`shopping lists\` lists them.`,
    );
  }
  return {
    id: pick[0].id,
    record: pick[0],
    paths: shoppingListPaths(pick[0].id),
  };
}

/**
 * 50d: a write to a saved list re-reads its record under the lock — a list
 * deleted (archived) since is refused, so nothing lands where nobody looks.
 */
async function assertListWritable(
  ctx: CurationContext,
  scope: ShoppingListScope,
): Promise<void> {
  if (scope.id === MAIN_SHOPPING_LIST) return;
  const record = await readListRecord(ctx, scope.id);
  if (!record) {
    throw new NotFoundError(`No shopping list "${scope.id}".`);
  }
  if (record.archived) {
    throw new ValidationError(
      `The shopping list "${record.name}" is deleted: restore it first (\`shopping lists restore ${record.id}\`).`,
    );
  }
}

/**
 * 50d: a commit subject for one list's write. The main list's read as they
 * always did ("Update shopping list: +eggs"); a saved list's name it
 * ("Update shopping list "Thanksgiving": +eggs").
 */
function listSubject(scope: ShoppingListScope, message: string): string {
  if (!scope.record) return message;
  const name = JSON.stringify(scope.record.name);
  return message.replace(
    /^(Update|Clear|Refresh) shopping list(?=:)/,
    (_match, verb: string) => `${verb} shopping list ${name}`,
  );
}

/** Every item of one list, as `readShoppingItems` reads them. */
async function itemsOf(
  ctx: CurationContext,
  scope: ShoppingListScope,
): Promise<ShoppingItem[]> {
  let names: string[];
  try {
    names = await readdir(absolute(ctx, scope.paths.items));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const items: ShoppingItem[] = [];
  for (const name of names) {
    const match = ITEM_FILE.exec(name);
    if (!match) continue;
    try {
      const raw = JSON.parse(
        await readFile(absolute(ctx, itemFile(scope, match[1])), "utf8"),
      ) as unknown;
      const item = parseShoppingItem(raw, match[1]);
      if (item) items.push({ ...item, id: match[1] });
    } catch (error) {
      if (isMissing(error)) continue;
      if (error instanceof SyntaxError) continue;
      throw error;
    }
  }
  return items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Every item, sorted by id. A file that does not parse — a hand edit gone
 * wrong, or conflict markers mid-merge — is skipped rather than failing the
 * list. The file name is the item's id, whatever the file says. 50d: the
 * items of the list `ctx.shoppingList` names (the main list without one).
 */
export async function readShoppingItems(
  ctx: CurationContext,
): Promise<ShoppingItem[]> {
  return itemsOf(ctx, await resolveShoppingList(ctx));
}

/**
 * 49a: every merge decision, sorted by id. A file that does not parse is
 * skipped, as an item's is; the file name is the decision's id.
 */
export async function readShoppingMerges(
  ctx: CurationContext,
): Promise<ShoppingMerge[]> {
  let names: string[];
  try {
    names = await readdir(absolute(ctx, SHOPPING_MERGES_DIRECTORY));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const merges: ShoppingMerge[] = [];
  for (const name of names) {
    const match = /^([0-9a-f]{16})\.json$/.exec(name);
    if (!match) continue;
    try {
      const raw = JSON.parse(
        await readFile(absolute(ctx, mergeFile(match[1])), "utf8"),
      ) as unknown;
      const merge = parseShoppingMerge(raw, match[1]);
      if (merge) merges.push(merge);
    } catch (error) {
      if (isMissing(error)) continue;
      if (error instanceof SyntaxError) continue;
      throw error;
    }
  }
  return merges.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * 50a: every file of one directory a parse reads, by its stem — a file that
 * does not parse is skipped, as an item's is.
 */
async function readRecords<T>(
  ctx: CurationContext,
  directory: string,
  stem: RegExp,
  parse: (raw: unknown, id: string) => T | null,
): Promise<T[]> {
  let names: string[];
  try {
    names = await readdir(absolute(ctx, directory));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const out: { id: string; record: T }[] = [];
  for (const name of names) {
    const match = stem.exec(name);
    if (!match) continue;
    try {
      const raw = JSON.parse(
        await readFile(absolute(ctx, path.join(directory, name)), "utf8"),
      ) as unknown;
      const record = parse(raw, match[1]);
      if (record) out.push({ id: match[1], record });
    } catch (error) {
      if (isMissing(error)) continue;
      if (error instanceof SyntaxError) continue;
      throw error;
    }
  }
  return out
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((entry) => entry.record);
}

function layersOf(
  ctx: CurationContext,
  scope: ShoppingListScope,
): Promise<ShoppingLayer[]> {
  return readRecords(
    ctx,
    scope.paths.layers,
    /^([0-9a-hjkmnp-tv-z]{26})\.json$/,
    parseShoppingLayer,
  );
}

/** 50a: this list's layers, in the order they apply (by id). */
export async function readShoppingLayers(
  ctx: CurationContext,
): Promise<ShoppingLayer[]> {
  return layersOf(ctx, await resolveShoppingList(ctx));
}

/** 50a: the leave-off rules, by id. */
export function readShoppingRules(
  ctx: CurationContext,
): Promise<ShoppingRule[]> {
  return readRecords(
    ctx,
    SHOPPING_RULE_PATHS.rules,
    /^([0-9a-f]{16})\.json$/,
    parseShoppingRule,
  );
}

/** The settings over the defaults; the defaults when there is no file. */
export async function readShoppingSettings(
  ctx: CurationContext,
): Promise<ShoppingSettings> {
  try {
    return normalizeShoppingSettings(
      JSON.parse(
        await readFile(absolute(ctx, SHOPPING_SETTINGS_FILE), "utf8"),
      ) as unknown,
    );
  } catch (error) {
    if (isMissing(error) || error instanceof SyntaxError) {
      return normalizeShoppingSettings(undefined);
    }
    throw error;
  }
}

export async function readShopping(
  ctx: CurationContext,
): Promise<ShoppingResult> {
  const scope = await resolveShoppingList(ctx);
  const [items, settings, merges, layers, rules] = await Promise.all([
    itemsOf(ctx, scope),
    readShoppingSettings(ctx),
    readShoppingMerges(ctx),
    layersOf(ctx, scope),
    readShoppingRules(ctx),
  ]);
  return {
    items,
    settings,
    merges,
    layers,
    rules,
    path: shoppingPath(ctx),
    list: listOfScope(scope),
  };
}

/** Every folder that holds something `/shopping` shows for one list. */
function shoppingFolders(scope: ShoppingListScope): string[] {
  return [
    SHOPPING_DIRECTORY,
    SHOPPING_MERGES_DIRECTORY,
    SHOPPING_RULES_DIRECTORY,
    scope.paths.items,
    scope.paths.layers,
    ...(scope.record ? [path.join(SHOPPING_LISTS_DIRECTORY, scope.id)] : []),
    path.dirname(INVENTORY_FILE),
  ];
}

/**
 * The list's version (`shoppingWatch.ts`). Read it **before** the list: a
 * write between the two then reads as a change still to come, never as one
 * already shown.
 */
export async function readShoppingVersion(
  ctx: CurationContext,
): Promise<string> {
  const scope = await resolveShoppingList(ctx);
  return foldersVersion(ctx.contentDirectory, shoppingFolders(scope));
}

/** Hear the list's version now and at each change; the answer stops it. */
export async function watchShopping(
  ctx: CurationContext,
  listener: (version: string) => void,
): Promise<() => void> {
  const scope = await resolveShoppingList(ctx);
  return watchFolders(ctx.contentDirectory, shoppingFolders(scope), listener);
}

/** 50d: which list a read answered. */
function listOfScope(scope: ShoppingListScope): ShoppingListRef {
  return scope.record
    ? {
        id: scope.id,
        name: scope.record.name,
        ...(scope.record.plan ? { plan: scope.record.plan } : {}),
        ...(scope.record.archived ? { archived: true as const } : {}),
      }
    : { id: MAIN_SHOPPING_LIST, name: MAIN_SHOPPING_LIST_NAME, main: true };
}

/**
 * 42g: the names of the meal plans the list's lines came through (each
 * item's outermost plan, `via[0]`), for the page's "What's on it". Items
 * keep plan slugs only; a plan deleted since reads as missing here, and the
 * page names it from its slug.
 */
export async function readShoppingPlanNames(
  ctx: CurationContext,
  items: readonly ShoppingItem[],
): Promise<Record<string, string>> {
  const slugs = [
    ...new Set(items.flatMap((item) => (item.via?.[0] ? [item.via[0]] : []))),
  ];
  const groups = await Promise.all(slugs.map((slug) => readGroup(ctx, slug)));
  const names: Record<string, string> = {};
  slugs.forEach((slug, index) => {
    const name = groups[index]?.name;
    if (name) names[slug] = name;
  });
  return names;
}

/**
 * The list as a person reads it: the stored items and settings, the view
 * (`buildShoppingView` over the shared on-hand list and the staples) and its
 * copy text. `store` narrows to one store's list — with stores switched on
 * for this answer, so "what's left at Market Basket" works whatever the
 * page's switch says.
 *
 * 50a: the view is composed — the merges, the leave-off rules and this
 * list's layers over the base rows. `asWritten` answers the base instead.
 */
export async function readShoppingView(
  ctx: CurationContext,
  {
    store,
    asWritten = false,
    list,
  }: { store?: string; asWritten?: boolean; list?: string } = {},
): Promise<ShoppingViewResult> {
  const [shopping, inventory, bank] = await Promise.all([
    readShopping(onList(ctx, list)),
    readInventory(ctx),
    readGramsBank(ctx),
  ]);
  const { items, settings, layers, rules } = shopping;
  const merges = asWritten ? [] : shopping.merges;
  const compose = asWritten ? undefined : { layers, rules };
  /* 51f: the totals' densities are the gram bank's. */
  const grams = gramsPerCupTable(gramsTableOf(bank));
  let view: ShoppingView;
  if (store !== undefined) {
    if (!settings.stores.some((known) => known.id === store)) {
      throw new ValidationError(
        `No store "${store}". Stores: ${settings.stores.map((known) => known.id).join(", ")}.`,
      );
    }
    view = viewForStore(
      buildShoppingView(
        items,
        { ...settings, features: { ...settings.features, stores: true } },
        inventory.items,
        DEFAULT_STAPLES,
        merges,
        compose,
        grams,
      ),
      store,
    );
  } else {
    view = buildShoppingView(
      items,
      settings,
      inventory.items,
      DEFAULT_STAPLES,
      merges,
      compose,
      grams,
    );
  }
  return {
    ...shopping,
    view,
    text: formatShoppingText(view),
    proposals: findShoppingProposals(items, settings, shopping.merges, grams),
    ...(asWritten ? { asWritten: true } : {}),
  };
}

// --- writes ----------------------------------------------------------------

function serializeItem(item: ShoppingItem): string {
  return `${JSON.stringify(canonicalShoppingItem(item), null, 2)}\n`;
}

/** A file's bytes before a write touched it; `null` when it did not exist. */
async function backup(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Put files back as `backup` read them. Best effort: errors are swallowed. */
async function restore(
  ctx: CurationContext,
  backups: Map<string, string | null>,
): Promise<void> {
  for (const [relative, bytes] of backups) {
    const file = absolute(ctx, relative);
    await (
      bytes === null ? rm(file, { force: true }) : writeFileAtomic(file, bytes)
    ).catch(() => undefined);
  }
}

/**
 * Write and delete item files, then commit exactly those paths — one commit,
 * or none when there was nothing to do. Called under the write lock.
 *
 * A failure never leaves files behind uncommitted (35c review). One part-way
 * through the files commits what was done as `<message> (partial)` and
 * rethrows, as `withBatchCommit` does (F34/D3), so `git_revert` undoes
 * exactly what landed. A commit that fails — the final one, or that partial
 * one — puts every touched file back as it was, so the tree is as before the
 * call.
 */
async function applyItems(
  ctx: CurationContext,
  scope: ShoppingListScope,
  {
    write = [],
    remove = [],
    removeLayers = [],
  }: { write?: ShoppingItem[]; remove?: string[]; removeLayers?: string[] },
  message: string,
): Promise<boolean> {
  return applyFiles(
    ctx,
    [
      ...write.map((item) => ({
        relative: itemFile(scope, item.id),
        bytes: serializeItem(item),
      })),
      ...remove.map((id) => ({ relative: itemFile(scope, id), bytes: null })),
      /* 50a: a layer goes with its last items, in the same commit (Da4). */
      ...removeLayers.map((id) => ({
        relative: layerFile(scope, id),
        bytes: null,
      })),
    ],
    listSubject(scope, message),
  );
}

/**
 * 50a (Da4): the layers none of whose items would be left once `removed`
 * goes — "Done shopping" and Clear take this list's changes with its lines.
 */
async function layersGoingWith(
  ctx: CurationContext,
  scope: ShoppingListScope,
  items: readonly ShoppingItem[],
  removed: ReadonlySet<string>,
): Promise<string[]> {
  if (removed.size === 0) return [];
  const layers = await layersOf(ctx, scope);
  if (layers.length === 0) return [];
  const left = new Set(
    items.filter((item) => !removed.has(item.id)).map((item) => item.id),
  );
  return layers
    .filter((layer) => isStaleLayer(layer, left))
    .map((layer) => layer.id);
}

/**
 * `applyItems`' body, for any of the list's files: each step writes its
 * bytes atomically, or deletes the file (`bytes: null`), in order; then one
 * commit of exactly those paths. 49a's merge decisions go through it too.
 */
async function applyFiles(
  ctx: CurationContext,
  steps: { relative: string; bytes: string | null }[],
  message: string,
): Promise<boolean> {
  const done: string[] = [];
  const backups = new Map<string, string | null>();
  const commit = async (subject: string) => {
    try {
      await commitContentChanges(
        subject,
        ctx.author,
        done,
        ctx.contentDirectory,
      );
    } catch (error) {
      await restore(ctx, backups);
      throw error;
    }
  };
  const step = async (
    relative: string,
    run: (file: string) => Promise<void>,
  ) => {
    await shoppingTestHooks.beforeFile?.(relative, done.length);
    const file = absolute(ctx, relative);
    backups.set(relative, await backup(file));
    await run(file);
    done.push(relative);
  };
  try {
    for (const { relative, bytes } of steps) {
      /* Atomic (D8): a reader never sees half an item, a crash never leaves one. */
      await step(relative, (file) =>
        bytes === null
          ? rm(file, { force: true })
          : writeFileAtomic(file, bytes),
      );
    }
  } catch (error) {
    if (done.length > 0) {
      /* The partial commit's own failure restored the files; the first error is the one to report. */
      await commit(`${message} (partial)`).catch(() => undefined);
    } else {
      await restore(ctx, backups);
    }
    noteShoppingWrite(ctx.contentDirectory);
    throw error;
  }
  if (done.length === 0) return false;
  try {
    await commit(message);
  } finally {
    /* Committed, or put back: the pages open on a list look again. */
    noteShoppingWrite(ctx.contentDirectory);
  }
  return true;
}

/** "+eggs +lemons ✓flour", shortened to fit a commit subject. */
function describe(parts: string[]): string {
  const unique = [...new Set(parts)];
  let text = "";
  for (let i = 0; i < unique.length; i++) {
    const next = text ? `${text} ${unique[i]}` : unique[i];
    if (text && next.length > 56) return `${text} (+${unique.length - i} more)`;
    text = next;
  }
  return text;
}

function count(n: number): string {
  return `${n} ${n === 1 ? "item" : "items"}`;
}

function clip(text: string): string {
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}

/** How an item reads in a commit subject: its name, else its line. */
function labelOf(item: ShoppingItem): string {
  const { key, label } = shoppingNameOf(item.text);
  return clip(key.startsWith("text:") ? item.text.trim() : label);
}

/** A multiplier as stored: `"2"`, `"1/2"`; absent for 1. */
type Scale = NonNullable<ReturnType<typeof parseScale>>;

function scaleText(scale: Scale | null): string | undefined {
  return scale && !scale.equals(1) ? scale.toFraction() : undefined;
}

function readRecipe(ctx: CurationContext, slug: string) {
  return readContentFileOrNull<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
}

function readGroup(ctx: CurationContext, slug: string) {
  return readContentFileOrNull<Group, GroupEntryValue, GroupEntryKey>({
    config: groupContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
}

function newId(): string {
  return ulid().toLowerCase();
}

/**
 * 64d (D3): of `ids` (a device's own, not on the list now), those whose item
 * file the list's history has — it was added, then removed: removal wins.
 * One `git log` over the paths, read back only to the oldest id's time
 * (a ULID says when it was minted), so a fresh offline add costs a walk of
 * the last few days, and none ever more than 90 days (`committedBefore`).
 * `--full-history`: a removal on a branch since merged still counts.
 */
function removedSince(
  ctx: CurationContext,
  scope: ShoppingListScope,
  ids: readonly string[],
): Promise<string[]> {
  return committedBefore(ctx, ids, (id) => itemFile(scope, id));
}

/** One add's sub-recipe expansion: the switch, and reads shared across it. */
interface Expansion {
  expand: boolean;
  readRecipe(slug: string): Promise<Recipe | null>;
  cache: Map<string, Promise<Recipe | null>>;
  warnings: string[];
}

/**
 * The day a dish's shopping has to be home: the day it is eaten, or the day
 * before for one that marinates overnight (`shoppingTrips.ts`).
 */
function neededBy(eat: string, recipe: Recipe, picks?: Picks): string {
  const waits = readPrepSteps(recipeOnPath(recipe, picks)).filter(
    (step) => step.kind !== "thaw",
  );
  return scheduleRow({ eat, recipe: { slug: "", name: "" }, prep: waits })
    .filter((task) => !task.easy)
    .reduce((first, { start }) => (start < first ? start : first), eat);
}

/**
 * A recipe's lines as items, at `scale` (`null`: 1). With sub-recipes on
 * (38-D4), a line that is another recipe goes on as that recipe's lines,
 * each scaled by the batches it asks for and carrying the path in `for`;
 * what had to stay as written is a warning on the add.
 */
async function itemsFor(
  slug: string,
  recipe: Recipe,
  scale: Scale | null,
  expansion: Expansion,
  via?: string[],
  picks?: Picks,
  /** 65k2: a plan row's (or the page's) fill-ins. */
  fills?: Record<string, string>,
  /** The day the plan cooks it for. */
  eat?: string,
): Promise<ShoppingItem[]> {
  const { lines, warnings } = await expandRecipeLines(slug, recipe, {
    readRecipe: expansion.readRecipe,
    expand: expansion.expand,
    scale: scale ?? undefined,
    cache: expansion.cache,
    picks,
    fills,
  });
  for (const warning of warnings) {
    if (!expansion.warnings.includes(warning)) {
      expansion.warnings.push(warning);
    }
  }
  const day = eat && neededBy(eat, recipe, picks);
  return lines.map(({ text, line, optional, factor, for: path, pick, fill }) =>
    canonicalShoppingItem({
      id: newId(),
      text,
      recipe: slug,
      recipeName: recipe.name,
      line,
      scale: scaleText(scale ? scale.mul(factor) : factor),
      via,
      optional,
      for: path,
      /* 65k: a line on one side of its "X or Y" (only the recipe's own). */
      pick: path.length === 0 ? pick : undefined,
      /* 65k2: a filled line, so a refresh reads it filled again. */
      fills: path.length === 0 ? fill : undefined,
      day,
    }),
  );
}

/**
 * Put a recipe's lines, a meal plan's (through its nested plans, D6) or
 * typed lines on the list — one commit. Adding the same recipe twice adds
 * it twice: two lots of cooking. With `change`, a device's id for this add,
 * the same one sent again adds nothing (`existing`, or `gone` when its lines
 * have been removed since).
 */
export async function addToShopping(
  ctx: CurationContext,
  raw: unknown,
  { change }: { change?: string } = {},
): Promise<ShoppingAddResult> {
  const input = parseInput(ShoppingAddSchema, raw);
  if (change !== undefined && !isChangeId(change)) {
    throw new ValidationError(`Not a change's id: ${change}`);
  }
  const scope = await resolveShoppingList(onList(ctx, input.list));
  return withWriteLock(ctx.contentDirectory, "shopping: add", () =>
    addLocked(ctx, scope, input, change),
  );
}

/**
 * A line's id in the add a device calls `change` (`docs/away-changes.md`):
 * the change's own, its last four characters the line's place. The same add
 * sent twice makes the same ids, so the second is seen and adds nothing.
 */
function changeLineId(change: string, at: number): string {
  let place = "";
  for (let rest = at, i = 0; i < 4; i++, rest = Math.floor(rest / 32)) {
    place = "0123456789abcdefghjkmnpqrstvwxyz"[rest % 32] + place;
  }
  return change.slice(0, -4) + place;
}

async function addLocked(
  ctx: CurationContext,
  scope: ShoppingListScope,
  input: ShoppingAddInput,
  change?: string,
): Promise<ShoppingAddResult> {
  /* Refuse mid-merge before any file is written (34-D6). */
  await assertNoMergeInProgress(ctx.contentDirectory);
  await assertListWritable(ctx, scope);
  const collected = await collectAdd(ctx, input);
  const { result, warnings } = collected;
  let { added, message } = collected;
  const before = await itemsOf(ctx, scope);
  if (change !== undefined) {
    added = added.map((item, at) => ({
      ...item,
      id: changeLineId(change, at),
    }));
  }
  /*
   * 64d (D2, D3): a device's own ids — a replayed add. One on the list is
   * there already; one that was and has been removed since stays removed.
   */
  const clientIds =
    change !== undefined
      ? added.map((item) => item.id)
      : (input.items ?? []).flatMap((line) =>
          typeof line === "string" ? [] : [line.id],
        );
  const onList = new Set(before.map((item) => item.id.toLowerCase()));
  const already = clientIds.filter((id) => onList.has(id));
  const gone = await removedSince(
    ctx,
    scope,
    clientIds.filter((id) => !onList.has(id)),
  );
  if (already.length > 0 || gone.length > 0) {
    /* One line of a change here means all of it was added: a recipe edited
     * since gets no more lines from a second sending. */
    const skip = new Set(change ? clientIds : [...already, ...gone]);
    added = added.filter((item) => !skip.has(item.id));
    message = describe(added.map((item) => `+${clip(item.text.trim())}`));
    if (already.length > 0) result.existing = already;
    if (gone.length > 0) result.gone = gone;
  }
  const existing = before.length;
  const cap = shoppingTestHooks.maxItems ?? MAX_SHOPPING_ITEMS;
  if (existing + added.length > cap) {
    throw new ValidationError(
      `The list would hold ${existing + added.length} items; it holds at most ${cap}.${
        added.some((item) => item.for?.length)
          ? " Sub-recipes went on as their own lines — turn off features.subRecipes to add them as written."
          : ""
      } Clear what was bought first. Nothing was added.`,
    );
  }

  const changed = await applyItems(
    ctx,
    scope,
    { write: added },
    `Update shopping list: ${message}`,
  );
  return {
    added,
    items: await itemsOf(ctx, scope),
    changed,
    ...result,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

/**
 * What an add puts on a list, worked out and not written: the items, the
 * commit subject's words, the plan's missing parts and the warnings. 50d:
 * a list made from a meal plan writes these in its own first commit.
 */
async function collectAdd(
  ctx: CurationContext,
  input: Omit<ShoppingAddInput, "list">,
): Promise<{
  added: ShoppingItem[];
  message: string;
  result: Partial<ShoppingAddResult>;
  warnings: string[];
}> {
  const scale = parseScale(input.scale);
  const factor = scale && !scale.equals(1) ? ` ×${scale.toFraction()}` : "";

  let added: ShoppingItem[] = [];
  let message: string;
  const result: Partial<ShoppingAddResult> = {};
  const warnings: string[] = [];
  const expansion: Expansion = {
    expand:
      input.items === undefined &&
      (await readShoppingSettings(ctx)).features.subRecipes,
    readRecipe: (slug) => readRecipe(ctx, slug),
    cache: new Map(),
    warnings: [],
  };

  if (input.recipe !== undefined) {
    const recipe = await readRecipe(ctx, input.recipe);
    if (!recipe) {
      throw new UnknownRecipeError([input.recipe], { forceHint: false });
    }
    /* The reader's pick among its alternatives (45e); else the defaults. */
    added = await itemsFor(
      input.recipe,
      recipe,
      scale,
      expansion,
      undefined,
      input.picks,
      input.fills,
    );
    if (added.length === 0) {
      warnings.push(`${recipe.name} has no ingredient lines.`);
    }
    message = `+${recipe.name}${factor} (${count(added.length)})`;
  } else if (input.group !== undefined) {
    const root = await readGroup(ctx, input.group);
    if (!root) throw new UnknownGroupError([input.group]);
    const walk = await walkGroupRecipes(
      input.group,
      (slug) =>
        slug === input.group ? Promise.resolve(root) : readGroup(ctx, slug),
      {
        maxRecipes: MAX_WALKED_RECIPES,
        maxVisits: MAX_WALKED_GROUPS,
        daysOf: ({ date, items }) => rowDays({ date }, items ?? [], Date.now()),
      },
    );
    if (walk.truncated) {
      throw new ValidationError(
        `${root.name} expands to more than ${MAX_WALKED_RECIPES} recipe rows ` +
          `(or ${MAX_WALKED_GROUPS} sub-plan visits): a sub-plan listed more ` +
          "than once at several levels multiplies. Nothing was added.",
      );
    }
    const recipes = new Map<string, Recipe | null>();
    const missingRecipes: string[] = [];
    for (const walked of walk.recipes) {
      if (!recipes.has(walked.slug)) {
        recipes.set(walked.slug, await readRecipe(ctx, walked.slug));
      }
      const recipe = recipes.get(walked.slug);
      if (!recipe) {
        if (!missingRecipes.includes(walked.slug)) {
          missingRecipes.push(walked.slug);
        }
        continue;
      }
      const effective = scale ? walked.scale.mul(scale) : walked.scale;
      added.push(
        ...(await itemsFor(
          walked.slug,
          recipe,
          effective,
          expansion,
          walked.via,
          /* 65k: the row's own variation (a pick it lacks reads as written). */
          walked.picks,
          /* 65k2: and its fill-ins: apricot jam for the apricot batch. */
          walked.fills,
          walked.day,
        )),
      );
    }
    if (missingRecipes.length > 0 || walk.missing.length > 0) {
      result.missing = { recipes: missingRecipes, groups: walk.missing };
    }
    if (walk.cycles.length > 0) result.cycles = walk.cycles;
    if (missingRecipes.length > 0) {
      warnings.push(
        `Skipped recipes that do not exist: ${missingRecipes.join(", ")}.`,
      );
    }
    if (walk.missing.length > 0) {
      warnings.push(
        `Skipped sub-groups that do not exist: ${walk.missing.join(", ")}.`,
      );
    }
    for (const cycle of walk.cycles) {
      warnings.push(`Skipped a cycle: ${cycle.join(" → ")}.`);
    }
    for (const cut of walk.tooDeep) {
      warnings.push(`Skipped a plan nested too deep: ${cut.join(" → ")}.`);
    }
    if (walk.recipes.length === 0) {
      warnings.push(`${root.name} lists no recipes.`);
    }
    message = `+${root.name}${factor} (${count(added.length)})`;
  } else {
    /* 64d (D2): a line a device added offline keeps the id it minted. */
    added = (input.items ?? []).map((line) =>
      typeof line === "string"
        ? canonicalShoppingItem({ id: newId(), text: line, manual: true })
        : canonicalShoppingItem({ id: line.id, text: line.text, manual: true }),
    );
    /* As typed: `+eggs`, not the singular name key. */
    message = describe(added.map((item) => `+${clip(item.text.trim())}`));
  }
  warnings.push(...expansion.warnings);
  return { added, message, result, warnings };
}

/** Several sources' items, in order, as `collectAdd` works out each. */
async function collectSources(
  ctx: CurationContext,
  sources: readonly ShoppingAddInput[],
): Promise<Awaited<ReturnType<typeof collectAdd>>> {
  const added: ShoppingItem[] = [];
  const messages: string[] = [];
  const warnings: string[] = [];
  const recipes: string[] = [];
  const groups: string[] = [];
  const cycles: string[][] = [];
  for (const source of sources) {
    const one = await collectAdd(ctx, source);
    added.push(...one.added);
    messages.push(one.message);
    for (const warning of one.warnings) {
      if (!warnings.includes(warning)) warnings.push(warning);
    }
    recipes.push(...(one.result.missing?.recipes ?? []));
    groups.push(...(one.result.missing?.groups ?? []));
    cycles.push(...(one.result.cycles ?? []));
  }
  return {
    added,
    message: describe(messages),
    result: {
      ...(recipes.length + groups.length > 0
        ? {
            missing: {
              recipes: [...new Set(recipes)],
              groups: [...new Set(groups)],
            },
          }
        : {}),
      ...(cycles.length > 0 ? { cycles } : {}),
    },
    warnings,
  };
}

/**
 * Each meal plan with lines on a list, and that list's name: a page that
 * offers to add a plan says it is there instead of adding it twice.
 */
export async function plansOnLists(
  ctx: CurationContext,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const lists = await readShoppingLists(ctx);
  const items = await Promise.all(
    lists.map((list) => readShoppingItems(onList(ctx, list.id))),
  );
  lists.forEach((list, at) => {
    for (const item of items[at]) {
      const plan = item.via?.[0];
      if (plan && !(plan in out)) out[plan] = list.name;
    }
  });
  return out;
}

/** One row of a list, as "Replace my shopping list" compares it. */
export interface ShoppingCompareRow {
  /** The ingredient it is, so one row can be found in the other list. */
  key: string;
  /** The row as the list shows it: "2 cups flour". */
  text: string;
  /** Ticked already (before only). */
  checked?: true;
}

export interface ShoppingReplacePreview {
  list: { id: string; name: string };
  /** The list's items as they stand, for the write's `expect`. */
  expect: string[];
  before: ShoppingCompareRow[];
  after: ShoppingCompareRow[];
  warnings: string[];
}

/** A view's rows for a comparison: what is left to buy first, ticked last. */
function compareRows(view: ShoppingView): ShoppingCompareRow[] {
  const left = [
    ...view.stores.flatMap((store) =>
      store.sections.flatMap((section) => section.rows),
    ),
    ...view.onHand,
  ];
  return [
    ...left.map((row) => ({ key: row.nameKey, text: row.label })),
    ...view.checked.map((row) => ({
      key: row.nameKey,
      text: row.label,
      checked: true as const,
    })),
  ];
}

/**
 * What replacing a list with `sources` would leave, worked out and not
 * written: the list's rows now and after, read the same way (its merges, its
 * rules, its own changes that would stay), so only real changes differ.
 */
export async function previewShoppingReplace(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingReplacePreview> {
  const input = parseInput(ShoppingReplaceSchema, raw);
  const on = onList(ctx, input.list);
  const scope = await resolveShoppingList(on);
  const [shopping, inventory, bank, collected] = await Promise.all([
    readShopping(on),
    readInventory(ctx),
    readGramsBank(ctx),
    collectSources(ctx, input.sources),
  ]);
  const { items, settings, merges, rules } = shopping;
  const grams = gramsPerCupTable(gramsTableOf(bank));
  const gone = new Set(
    await layersGoingWith(
      ctx,
      scope,
      items,
      new Set(items.map((item) => item.id)),
    ),
  );
  const view = (own: ShoppingItem[], layers: ShoppingLayer[]) =>
    buildShoppingView(
      own,
      settings,
      inventory.items,
      DEFAULT_STAPLES,
      merges,
      { layers, rules },
      grams,
    );
  return {
    list: {
      id: scope.id,
      name: scope.record?.name ?? MAIN_SHOPPING_LIST_NAME,
    },
    expect: items.map((item) => item.id),
    before: compareRows(view(items, shopping.layers)),
    after: compareRows(
      view(
        collected.added,
        shopping.layers.filter((layer) => !gone.has(layer.id)),
      ),
    ),
    warnings: collected.warnings,
  };
}

/**
 * Put `sources` in place of everything on a list — one commit, so one undo
 * brings the old list back. With `expect`, a list that no longer holds
 * exactly those items is left alone: someone added to it, or bought and
 * cleared something, since the two were compared.
 */
export async function replaceShopping(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingAddResult & { removed: string[] }> {
  const input = parseInput(ShoppingReplaceSchema, raw);
  const scope = await resolveShoppingList(onList(ctx, input.list));
  return withWriteLock(ctx.contentDirectory, "shopping: replace", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    const before = await itemsOf(ctx, scope);
    if (input.expect) {
      const expected = new Set(input.expect);
      if (
        expected.size !== before.length ||
        before.some((item) => !expected.has(item.id))
      ) {
        throw new ValidationError(
          `The shopping list changed since this was compared (${count(input.expect.length)} then, ${count(before.length)} now), so nothing was written. Ask again to see it as it is.`,
        );
      }
    }
    const { added, message, result, warnings } = await collectSources(
      ctx,
      input.sources,
    );
    if (added.length === 0) {
      throw new ValidationError(
        "Nothing would be on the new list, so the old one was left as it is.",
      );
    }
    const cap = shoppingTestHooks.maxItems ?? MAX_SHOPPING_ITEMS;
    if (added.length > cap) {
      throw new ValidationError(
        `The list would hold ${added.length} items; it holds at most ${cap}. Nothing was changed.`,
      );
    }
    const removed = before.map((item) => item.id);
    const changed = await applyItems(
      ctx,
      scope,
      {
        write: added,
        remove: removed,
        removeLayers: await layersGoingWith(
          ctx,
          scope,
          before,
          new Set(removed),
        ),
      },
      `Replace shopping list: ${message}, in place of ${count(before.length)}`,
    );
    return {
      added,
      items: await itemsOf(ctx, scope),
      changed,
      ...result,
      removed,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  });
}

/** Every save of one list, for Rewind (`shoppingRewind.ts`). */
export async function readShoppingHistory(
  ctx: CurationContext,
): Promise<Timeline> {
  const scope = await resolveShoppingList(ctx);
  return readShoppingTimeline(ctx, scope.paths);
}

/** What `putBackShopping` answers. */
export interface ShoppingPutBackResult {
  items: ShoppingItem[];
  /** False when every line was on the list already: nothing written. */
  changed: boolean;
  /** The lines on the list again, to buy. */
  back: ShoppingItem[];
}

/**
 * Rewind (`docs/shopping-rewind.md`): lines as they were after one save of
 * this list's history, on the list again to buy, in one commit. Read from the
 * history here, never taken from the page. A change to how lines read (50a)
 * that went with the last of its lines comes back with them.
 */
export async function putBackShopping(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingPutBackResult> {
  const input = parseInput(ShoppingPutBackSchema, raw);
  const scope = await resolveShoppingList(onList(ctx, input.list));
  return withWriteLock(ctx.contentDirectory, "shopping: put back", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    const wanted = new Set(input.ids);
    const past = await readShoppingAt(ctx, scope.paths, input.save);
    const then = past.items.filter((item) => wanted.has(item.id));
    if (then.length === 0) {
      throw new NotFoundError("Those lines were not on the list then.");
    }
    const before = await itemsOf(ctx, scope);
    const back = putBackItems(then, before);
    const held = new Set(before.map((item) => item.id));
    const again = new Set(
      back.filter((item) => !held.has(item.id)).map((item) => item.id),
    );
    const cap = shoppingTestHooks.maxItems ?? MAX_SHOPPING_ITEMS;
    if (before.length + again.size > cap) {
      throw new ValidationError(
        `The list would hold ${before.length + again.size} items; it holds at most ${cap}. Nothing was changed.`,
      );
    }
    const here = new Set((await layersOf(ctx, scope)).map(({ id }) => id));
    const layers = past.layers.filter(
      (layer) => !here.has(layer.id) && !isStaleLayer(layer, again),
    );
    const changed = await applyFiles(
      ctx,
      [
        ...back.map((item) => ({
          relative: itemFile(scope, item.id),
          bytes: serializeItem(item),
        })),
        ...layers.map((layer) => ({
          relative: layerFile(scope, layer.id),
          bytes: serializeLayer(layer),
        })),
      ],
      listSubject(
        scope,
        `Update shopping list: ${describe(back.map((item) => `+${labelOf(item)}`))} (put back)`,
      ),
    );
    return { items: await itemsOf(ctx, scope), changed, back };
  });
}

/**
 * Each item → the `OR:` items folded into its row (38d), through a chain of
 * `OR:` lines too.
 */
function orAlternatives(
  items: readonly ShoppingItem[],
): Map<string, ShoppingItem[]> {
  const parents = orParents(items);
  const byId = new Map(items.map((item) => [item.id, item]));
  const out = new Map<string, ShoppingItem[]>();
  for (const [child, parent] of parents) {
    const item = byId.get(child)!;
    for (let at: string | undefined = parent; at; at = parents.get(at)) {
      out.set(at, [...(out.get(at) ?? []), item]);
    }
  }
  return out;
}

/**
 * Tick, untick, flag, move or remove items already on the list — one commit,
 * or none when nothing changes. Removal wins over every other change in the
 * same call. Ids not on the list are reported, not refused: a page's batched
 * ticks may name an item another device has just cleared.
 */
export async function patchShopping(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingPatchResult> {
  const input = parseInput(ShoppingPatchSchema, raw);
  const scope = await resolveShoppingList(onList(ctx, input.list));
  return withWriteLock(ctx.contentDirectory, "shopping: update", () =>
    patchLocked(ctx, scope, input),
  );
}

async function patchLocked(
  ctx: CurationContext,
  scope: ShoppingListScope,
  input: ShoppingPatchInput,
): Promise<ShoppingPatchResult> {
  await assertNoMergeInProgress(ctx.contentDirectory);
  await assertListWritable(ctx, scope);
  const [items, settings] = await Promise.all([
    itemsOf(ctx, scope),
    readShoppingSettings(ctx),
  ]);
  const byId = new Map(items.map((item) => [item.id.toLowerCase(), item]));
  const next = new Map<string, ShoppingItem>();
  const removed = new Set<string>();
  const unknown: string[] = [];
  const unmatched: string[] = [];
  /* Each part names the item it describes, so a net no-op drops out. */
  const parts: { id?: string; text: string }[] = [];

  const current = (item: ShoppingItem) => next.get(item.id) ?? item;
  const lookup = (ids: string[] | undefined): ShoppingItem[] =>
    (ids ?? []).flatMap((id) => {
      const item = byId.get(id.trim().toLowerCase());
      if (!item) {
        if (!unknown.includes(id)) unknown.push(id);
        return [];
      }
      return [current(item)];
    });
  const change = (
    item: ShoppingItem,
    patch: Partial<ShoppingItem>,
    part: string,
  ) => {
    const updated = canonicalShoppingItem({ ...item, ...patch });
    if (serializeItem(updated) === serializeItem(current(item))) return;
    next.set(item.id, updated);
    parts.push({ id: item.id, text: part });
  };
  /* 38d: an `OR:` item ticks with the line it folds into, as on the page. */
  const alternatives = orAlternatives(items);
  /*
   * 49a: a merged row ticks by any of its names, or by its merged name —
   * "I bought flour" ticks the white flour beside the all-purpose — as a
   * tap on the row does.
   */
  const mergedKeys = await mergedKeysFor(ctx, items, settings);
  const named = (names: string[] | undefined) =>
    (names ?? []).map((name) => {
      const key = shoppingNameOf(name).key;
      const keys = mergedKeys.get(key) ?? new Set([key]);
      const matches = items.filter((item) =>
        keys.has(shoppingNameOf(item.text).key),
      );
      if (matches.length === 0) unmatched.push(name);
      const ids = new Set(matches.map((item) => item.id));
      const folded = matches.flatMap((item) =>
        (alternatives.get(item.id) ?? []).filter((alt) => !ids.has(alt.id)),
      );
      return {
        name: name.trim(),
        matches: [...matches, ...new Set(folded)].map(current),
      };
    });

  for (const item of lookup(input.check)) {
    change(item, { checked: true }, `✓${labelOf(item)}`);
  }
  for (const { name, matches } of named(input.names)) {
    for (const item of matches) change(item, { checked: true }, `✓${name}`);
  }
  for (const item of lookup(input.uncheck)) {
    change(item, { checked: false }, `☐${labelOf(item)}`);
  }
  for (const { name, matches } of named(input.uncheckNames)) {
    for (const item of matches) change(item, { checked: false }, `☐${name}`);
  }
  for (const item of lookup(input.need)) {
    change(item, { need: true }, `need:${labelOf(item)}`);
  }
  for (const item of lookup(input.unneed)) {
    change(item, { need: false }, `-need:${labelOf(item)}`);
  }
  if (input.set) {
    const { store } = input.set;
    if (
      store !== null &&
      !settings.stores.some((known) => known.id === store)
    ) {
      throw new ValidationError(
        `No store "${store}". Stores: ${settings.stores.map((known) => known.id).join(", ")}.`,
      );
    }
    for (const item of lookup(input.set.ids)) {
      change(
        item,
        { store: store ?? undefined },
        `${labelOf(item)}→${store ?? "any store"}`,
      );
    }
  }
  if (input.buyOn) {
    const { day } = input.buyOn;
    for (const item of lookup(input.buyOn.ids)) {
      change(
        item,
        { buyOn: day ?? undefined },
        `${labelOf(item)}→${day ?? "this trip"}`,
      );
    }
  }

  for (const item of lookup(input.remove)) {
    if (removed.has(item.id)) continue;
    removed.add(item.id);
    parts.push({ id: item.id, text: `−${labelOf(item)}` });
  }
  if (input.removeSource) {
    const { recipe, group, for: sub } = input.removeSource;
    const source = (recipe ?? group ?? sub) as string;
    let from: ShoppingItem[];
    let label: string;
    if (sub !== undefined) {
      /*
       * 39c, undo a sub-recipe expansion: every item whose `for` path names
       * it, whole — a merged row keeps the recipe's own line of that name.
       */
      from = itemsForSubRecipe(items, sub);
      const name = from
        .flatMap((item) => item.for ?? [])
        .find((entry) => entry.slug === sub)?.name;
      label = `for ${name ?? sub}`;
    } else if (recipe !== undefined) {
      from = items.filter((item) => item.recipe === recipe);
      label = from.find((item) => item.recipeName)?.recipeName ?? recipe;
    } else {
      from = items.filter((item) => (item.via ?? []).includes(source));
      label = (await readGroup(ctx, source))?.name ?? source;
    }
    const fresh = from.filter((item) => !removed.has(item.id));
    for (const item of fresh) removed.add(item.id);
    if (from.length === 0) unmatched.push(source);
    else if (fresh.length > 0) {
      parts.push({ text: `-${label} (${count(fresh.length)})` });
    }
  }

  /*
   * Only items that end up different from what is stored: `{check: [x],
   * uncheck: [x]}` changes nothing, so it writes and reports nothing.
   */
  const stored = new Map(items.map((item) => [item.id, serializeItem(item)]));
  const write = [...next.values()].filter(
    (item) =>
      !removed.has(item.id) && serializeItem(item) !== stored.get(item.id),
  );
  const touched = new Set([...write.map((item) => item.id), ...removed]);
  const removeLayers = await layersGoingWith(ctx, scope, items, removed);
  const changed = await applyItems(
    ctx,
    scope,
    { write, remove: [...removed], removeLayers },
    `Update shopping list: ${describe(
      parts
        .filter((part) => part.id === undefined || touched.has(part.id))
        .map((part) => part.text),
    )}`,
  );
  return {
    items: changed ? await itemsOf(ctx, scope) : items,
    changed,
    updated: write.map((item) => item.id),
    removed: [...removed],
    ...(unknown.length > 0 ? { unknown } : {}),
    ...(unmatched.length > 0 ? { unmatched } : {}),
    ...(changed && removeLayers.length > 0
      ? { removedLayers: removeLayers }
      : {}),
  };
}

/**
 * 49a: name key → every name key of the merged row it is in, for the merged
 * decisions that apply to these items — keyed by each name and by the
 * merged row's own name ("all-purpose flour").
 */
async function mergedKeysFor(
  ctx: CurationContext,
  items: readonly ShoppingItem[],
  settings: ShoppingSettings,
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!settings.features.merge) return out;
  const merges = await readShoppingMerges(ctx);
  if (merges.length === 0) return out;
  const parents = orParents(items);
  const present = new Set(
    items
      .filter((item) => !parents.has(item.id))
      .map((item) => shoppingNameOf(item.text).key),
  );
  const byKey = activeMerges(merges, present);
  const rows = new Map<string, Set<string>>();
  for (const [key, merge] of byKey) {
    let keys = rows.get(merge.id);
    if (!keys) {
      keys = new Set();
      rows.set(merge.id, keys);
    }
    keys.add(key);
  }
  for (const [key, merge] of byKey) out.set(key, rows.get(merge.id)!);
  /* The merged row's own name, as the view labels it. */
  const view = buildShoppingView([...items], settings, [], [], merges);
  for (const row of [
    ...view.stores.flatMap((list) =>
      list.sections.flatMap((section) => section.rows),
    ),
    ...view.checked,
  ]) {
    if (row.merge && !out.has(row.nameKey)) {
      out.set(row.nameKey, rows.get(row.merge.id) ?? new Set(row.merge.keys));
    }
  }
  return out;
}

/** Clear what was bought (`checked`, the default) or everything — one commit. */
export async function clearShopping(
  ctx: CurationContext,
  raw: unknown = {},
): Promise<ShoppingClearResult> {
  const { scope = "checked", list: listRef } = parseInput(
    ShoppingClearSchema,
    raw,
  );
  const list = await resolveShoppingList(onList(ctx, listRef));
  return withWriteLock(ctx.contentDirectory, "shopping: clear", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, list);
    const items = await itemsOf(ctx, list);
    const gone = items.filter((item) => scope === "all" || item.checked);
    /* 38d: an `OR:` item goes with the line it folds into — never left as
     * a row of its own. */
    const goneIds = new Set(gone.map((item) => item.id));
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const [child, parent] of orParents(items)) {
      if (goneIds.has(parent) && !goneIds.has(child)) {
        goneIds.add(child);
        gone.push(byId.get(child)!);
      }
    }
    const message =
      scope === "all"
        ? `Clear shopping list: all ${count(gone.length)}`
        : `Clear shopping list: ${gone.length} checked`;
    const removeLayers = await layersGoingWith(ctx, list, items, goneIds);
    const changed = await applyItems(
      ctx,
      list,
      { remove: gone.map((item) => item.id), removeLayers },
      message,
    );
    return {
      items: changed ? await itemsOf(ctx, list) : items,
      changed,
      removed: gone.map((item) => item.id),
      ...(changed && removeLayers.length > 0
        ? { removedLayers: removeLayers }
        : {}),
    };
  });
}

// --- refresh from the recipes (52d) -------------------------------------------

/** What `shopping refresh` answers. */
export interface ShoppingRefreshResult {
  items: ShoppingItem[];
  /** False when nothing changed, or on a dry run: nothing written. */
  changed: boolean;
  /** Worked out, not written. */
  dryRun?: true;
  /** Lines whose words changed in their recipes. */
  updated: RefreshUpdate[];
  /** Lines gone from their recipes: their items dropped. */
  removed: RefreshRemoval[];
  /** Recipes that no longer exist: their items kept as they were. */
  missing: RefreshMissing[];
  /** Ids of every item rewritten (words, position, names or optional). */
  rewritten: string[];
  /** 50a: layers dropped with their last items (Da4). */
  removedLayers?: string[];
  /** Recipe-sourced items read again. */
  sourced: number;
  /** "3 lines updated, 1 gone" — the page's notice and the CLI's line. */
  summary: string;
}

/**
 * 52d: "Refresh from the recipes" — every recipe-sourced item of one list
 * read again from its recipe as it is now (`planShoppingRefresh`): words
 * that changed are rewritten under the same id, at the same scale, so
 * ticks and layers by id stay; a line gone from its recipe drops its item
 * (and a layer left with no items, Da4); a recipe that no longer exists
 * keeps its items. Typed lines are not touched, and lines new in a recipe
 * are not added. One commit, or none; `dryRun` writes nothing.
 */
export async function refreshShopping(
  ctx: CurationContext,
  raw: unknown = {},
): Promise<ShoppingRefreshResult> {
  const { list: listRef, dryRun } = parseInput(ShoppingRefreshSchema, raw);
  const scope = await resolveShoppingList(onList(ctx, listRef));
  const work = async (write: boolean): Promise<ShoppingRefreshResult> => {
    const items = await itemsOf(ctx, scope);
    const plan = await planShoppingRefresh(items, (slug) =>
      readRecipe(ctx, slug),
    );
    const summary = refreshSummary(plan);
    const answer = {
      updated: plan.updated,
      removed: plan.removed,
      missing: plan.missing,
      rewritten: plan.rewrite.map((item) => item.id),
      sourced: plan.sourced,
      summary,
    };
    if (!write) {
      return { items, changed: false, dryRun: true, ...answer };
    }
    const gone = new Set(plan.removed.map((entry) => entry.id));
    const removeLayers = await layersGoingWith(ctx, scope, items, gone);
    const changed = await applyItems(
      ctx,
      scope,
      { write: plan.rewrite, remove: [...gone], removeLayers },
      `Refresh shopping list: ${summary}`,
    );
    return {
      items: changed ? await itemsOf(ctx, scope) : items,
      changed,
      ...answer,
      ...(changed && removeLayers.length > 0
        ? { removedLayers: removeLayers }
        : {}),
    };
  };
  if (dryRun) return work(false);
  return withWriteLock(ctx.contentDirectory, "shopping: refresh", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    return work(true);
  });
}

// --- settings --------------------------------------------------------------

export async function getShoppingSettings(
  ctx: CurationContext,
): Promise<ShoppingSettingsResult> {
  return {
    settings: await readShoppingSettings(ctx),
    path: absolute(ctx, SHOPPING_SETTINGS_FILE),
  };
}

/** Override maps sorted by key, so the file diffs line by line. */
function sortedRecord<T>(record: Record<string, T>): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

function serializeSettings(settings: ShoppingSettings): string {
  const ordered: ShoppingSettings = {
    features: settings.features,
    aisleOrder: settings.aisleOrder,
    stores: settings.stores,
    defaultStore: settings.defaultStore,
    storeByAisle: Object.fromEntries(
      AISLES.flatMap((aisle) =>
        settings.storeByAisle[aisle]
          ? [[aisle, settings.storeByAisle[aisle]]]
          : [],
      ),
    ),
    aisleOverrides: sortedRecord(settings.aisleOverrides),
    storeOverrides: sortedRecord(settings.storeOverrides),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** An override's key: the name key the view routes rows by ("Eggs" → `egg`). */
function overrideKey(name: string): string {
  return shoppingNameOf(name).key;
}

function applySettingsPatch(
  current: ShoppingSettings,
  patch: ShoppingSettingsPatch,
): ShoppingSettings {
  const next: ShoppingSettings = structuredClone(current);
  if (patch.features) {
    for (const [name, value] of Object.entries(patch.features)) {
      if (typeof value === "boolean") {
        next.features[name as keyof ShoppingSettings["features"]] = value;
      }
    }
  }
  if (patch.aisleOrder) next.aisleOrder = [...patch.aisleOrder];
  if (patch.stores) {
    next.stores = patch.stores.map((store) => ({ ...store }));
    /* A store taken away takes its routes with it. */
    const kept = new Set(next.stores.map((store) => store.id));
    for (const aisle of AISLES) {
      const store = next.storeByAisle[aisle];
      if (store && !kept.has(store)) delete next.storeByAisle[aisle];
    }
    for (const [key, store] of Object.entries(next.storeOverrides)) {
      if (!kept.has(store)) delete next.storeOverrides[key];
    }
    if (!kept.has(next.defaultStore)) next.defaultStore = next.stores[0].id;
  }

  const known = new Set(next.stores.map((store) => store.id));
  const unknownStores = new Set<string>();
  const checkStore = (store: string) => {
    if (!known.has(store)) unknownStores.add(store);
  };
  if (patch.defaultStore !== undefined) {
    checkStore(patch.defaultStore);
    next.defaultStore = patch.defaultStore;
  }
  for (const [aisle, store] of Object.entries(patch.storeByAisle ?? {})) {
    const key = aisle as keyof ShoppingSettings["storeByAisle"];
    if (store === null || store === undefined) delete next.storeByAisle[key];
    else {
      checkStore(store);
      next.storeByAisle[key] = store;
    }
  }
  for (const [name, aisle] of Object.entries(patch.aisleOverrides ?? {})) {
    const key = overrideKey(name);
    if (aisle === null) delete next.aisleOverrides[key];
    else next.aisleOverrides[key] = aisle;
  }
  for (const [name, store] of Object.entries(patch.storeOverrides ?? {})) {
    const key = overrideKey(name);
    if (store === null) delete next.storeOverrides[key];
    else {
      checkStore(store);
      next.storeOverrides[key] = store;
    }
  }
  for (const [name, map] of [
    ["aisleOverrides", next.aisleOverrides],
    ["storeOverrides", next.storeOverrides],
  ] as const) {
    if (Object.keys(map).length > MAX_SHOPPING_OVERRIDES) {
      throw new ValidationError(
        `\`${name}\` would hold more than ${MAX_SHOPPING_OVERRIDES} entries.`,
      );
    }
  }
  if (unknownStores.size > 0) {
    throw new ValidationError(
      `No ${unknownStores.size === 1 ? "store" : "stores"} ${[...unknownStores].map((id) => `"${id}"`).join(", ")}. Stores: ${[...known].join(", ")}.`,
    );
  }
  return normalizeShoppingSettings(next);
}

/**
 * Change the switches, the stores and the routes — merged into what is
 * stored, validated, one commit ("Update shopping list settings"), none when
 * nothing changes.
 */
export async function updateShoppingSettings(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingSettingsResult> {
  const patch = parseInput(ShoppingSettingsPatchSchema, raw);
  return withWriteLock(ctx.contentDirectory, "shopping: settings", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const current = await readShoppingSettings(ctx);
    const settings = applySettingsPatch(current, patch);
    const file = absolute(ctx, SHOPPING_SETTINGS_FILE);
    if (serializeSettings(settings) === serializeSettings(current)) {
      return { settings: current, path: file, changed: false };
    }
    const before = await backup(file);
    await writeFileAtomic(file, serializeSettings(settings));
    try {
      await commitContentChanges(
        "Update shopping list settings",
        ctx.author,
        [SHOPPING_SETTINGS_FILE],
        ctx.contentDirectory,
      );
    } catch (error) {
      /* Never leave the change behind uncommitted (35c review). */
      await restore(ctx, new Map([[SHOPPING_SETTINGS_FILE, before]]));
      throw error;
    }
    return { settings, path: file, changed: true };
  });
}

// --- merge decisions (49a) ---------------------------------------------------

function serializeMerge(merge: ShoppingMerge): string {
  return `${JSON.stringify(canonicalShoppingMerge(merge), null, 2)}\n`;
}

/** A decision's bytes without its time: what "nothing changed" compares. */
function mergeSubstance(merge: ShoppingMerge): string {
  return serializeMerge({ ...merge, decidedAt: "" });
}

/** "white flour + all purpose flour", shortened to fit a commit subject. */
function keysText(keys: readonly string[]): string {
  return describe([keys.join(" + ")]);
}

function overlaps(a: readonly string[], b: readonly string[]): boolean {
  return a.some((key) => b.includes(key));
}

/**
 * Answer a "same thing, different names" proposal (49a, Da4) — or change a
 * merge already made — as one commit.
 *
 * - `{id}` names an open proposal (`findShoppingProposals` over the list
 *   now) or a stored decision; `{keys}` names the set directly.
 * - **merged**: the rows show as one from now on. A merged decision that
 *   shares a name with this one is folded in and its file deleted, and an
 *   `apart` decision whose names this one covers goes too — the wider
 *   answer replaces the narrower. `name` labels the row; `amount` is held
 *   for exactly the items the merged row covers now (Da4: when they change,
 *   the row falls back to the sum and says so). Fields left out keep what a
 *   stored decision of the same id said.
 * - **apart**: that proposal never shows again. An `apart` decision whose
 *   names this one covers is replaced.
 *
 * Nothing changes — and nothing commits — when the stored decision already
 * says the same.
 */
export async function decideShoppingMerge(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingMergeResult> {
  const input = parseInput(ShoppingMergeSchema, raw);
  return withWriteLock(ctx.contentDirectory, "shopping: merge", () =>
    decideLocked(ctx, input),
  );
}

async function decideLocked(
  ctx: CurationContext,
  input: ShoppingMergeInput,
): Promise<ShoppingMergeResult> {
  await assertNoMergeInProgress(ctx.contentDirectory);
  const [items, settings, onDisk] = await Promise.all([
    readShoppingItems(ctx),
    readShoppingSettings(ctx),
    readShoppingMerges(ctx),
  ]);
  /*
   * 49b: the decision this answer replaces (a merged row the model split or
   * kept apart) is gone before anything else is worked out — so it neither
   * absorbs the new keys back nor carries its name — and its file goes in
   * the same commit.
   */
  const replaced = input.replaces
    ? onDisk.find((merge) => merge.id === input.replaces)
    : undefined;
  /*
   * 49b review: a `replaces` that names no merged row sharing a name with
   * this answer is stale (another device split or regrew it) or made up —
   * refused, so it can neither delete an unrelated decision nor be absorbed
   * back into a merge it did not see.
   */
  if (
    input.replaces &&
    (!replaced ||
      replaced.status !== "merged" ||
      (input.keys !== undefined &&
        !overlaps(replaced.keys, normalizeMergeKeys(input.keys))))
  ) {
    throw new ValidationError(
      "The merged row this answer replaces has changed since the model was asked: ask again.",
    );
  }
  const merges = replaced
    ? onDisk.filter((merge) => merge.id !== replaced.id)
    : onDisk;

  let keys: string[];
  if (input.keys) {
    keys = normalizeMergeKeys(input.keys);
    if (keys.length < 2) {
      throw new ValidationError("A merge needs two different names.");
    }
  } else {
    const id = input.id!;
    const stored = merges.find((merge) => merge.id === id);
    const proposal = findShoppingProposals(items, settings, merges).find(
      (each) => each.id === id,
    );
    if (stored) keys = stored.keys;
    else if (proposal) {
      keys = normalizeMergeKeys(proposal.rows.map((row) => row.key));
    } else {
      throw new NotFoundError(
        `No proposal or merge "${id}" on the shopping list. \`shopping merges\` lists them.`,
      );
    }
  }

  if (input.status === "merged") {
    /* A merge sharing a name is part of this one now (Da4). */
    let grown = true;
    while (grown) {
      grown = false;
      for (const merge of merges) {
        if (
          merge.status === "merged" &&
          merge.on !== false &&
          overlaps(merge.keys, keys) &&
          merge.keys.some((key) => !keys.includes(key))
        ) {
          keys = normalizeMergeKeys([...keys, ...merge.keys]);
          grown = true;
        }
      }
    }
  }
  const id = mergeIdOf(keys);
  /* Replacing a decision with itself (the same names) is an update of it. */
  const previous =
    replaced?.id === id ? replaced : merges.find((merge) => merge.id === id);
  const removed = new Set<string>(
    replaced && replaced.id !== id ? [replaced.id] : [],
  );
  for (const merge of merges) {
    if (merge.id === id) continue;
    /*
     * The wider answer replaces the narrower: an apart decision this one
     * covers, and (merging) every merged one it absorbed. Keeping a wider
     * set apart leaves a narrower merge as it is.
     */
    const covered =
      merge.status === "apart" && merge.keys.every((key) => keys.includes(key));
    const absorbed =
      input.status === "merged" &&
      merge.status === "merged" &&
      overlaps(merge.keys, keys);
    if (covered || absorbed) removed.add(merge.id);
  }
  if (onDisk.length - removed.size + (previous ? 0 : 1) > MAX_SHOPPING_MERGES) {
    throw new ValidationError(
      `The list holds at most ${MAX_SHOPPING_MERGES} merge decisions.`,
    );
  }

  const carried = previous?.status === input.status ? previous : undefined;
  /*
   * 49a review: a merge that grows (a third name joining) keeps what the
   * person said of the merge it absorbs — its name and note; its amount was
   * for the old items, so it goes.
   */
  const absorbedMerges = merges.filter(
    (merge) => removed.has(merge.id) && merge.status === "merged",
  );
  const absorbedName = absorbedMerges.find((merge) => merge.name)?.name;
  const absorbedNote = absorbedMerges.find((merge) => merge.note)?.note;
  const decision: ShoppingMerge = {
    id,
    keys,
    status: input.status,
    decidedAt: new Date().toISOString(),
  };
  if (input.status === "merged") {
    const name =
      input.name ??
      carried?.name ??
      (input.status === "merged" ? absorbedName : undefined);
    if (name) decision.name = name;
    if (input.amount !== undefined) {
      /* The items the merged row covers once this decision applies. */
      const others = merges.filter(
        (merge) => merge.id !== id && !removed.has(merge.id),
      );
      const view = buildShoppingView(
        items,
        settings,
        [],
        [],
        [...others, decision],
      );
      const row = [
        ...view.stores.flatMap((list) =>
          list.sections.flatMap((section) => section.rows),
        ),
        ...view.onHand,
        ...view.checked,
      ].find((each) => each.key === `merge:${id}`);
      if (!row) {
        throw new ValidationError(
          "An amount needs two or more of these names on the list (with merge switched on).",
        );
      }
      /* 49c review: an ask's sum holds to the lines it was worked out for. */
      decision.amount = {
        text: input.amount,
        ids: [...new Set(input.amountFor ?? row.ids)].sort(),
      };
    } else if (carried?.amount) {
      decision.amount = carried.amount;
    }
  }
  const note =
    input.note ??
    carried?.note ??
    (input.status === "merged" ? absorbedNote : undefined);
  if (note) decision.note = note;

  const unchanged =
    previous !== undefined &&
    mergeSubstance(previous) === mergeSubstance(decision) &&
    removed.size === 0;
  if (unchanged) {
    return { merges: onDisk, changed: false, decision: previous, removed: [] };
  }
  const verb =
    input.status === "merged"
      ? `merge ${keysText(keys)}${decision.name ? ` → ${decision.name}` : ""}`
      : `keep apart ${keysText(keys)}`;
  const changed = await applyFiles(
    ctx,
    [
      { relative: mergeFile(id), bytes: serializeMerge(decision) },
      ...[...removed].map((gone) => ({
        relative: mergeFile(gone),
        bytes: null,
      })),
    ],
    `Update shopping list: ${verb}`,
  );
  return {
    merges: changed ? await readShoppingMerges(ctx) : onDisk,
    changed,
    decision: canonicalShoppingMerge(decision),
    removed: [...removed],
  };
}

/**
 * Split (49a, Da5): delete a decision — a merged one shows its rows apart
 * again (and the proposal comes back), an apart one lets the proposal show
 * again. One commit; none when no such decision is stored.
 */
export async function splitShoppingMerge(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingMergeResult> {
  const { id } = parseInput(ShoppingSplitSchema, raw);
  if (!MERGE_ID_PATTERN.test(id)) {
    throw new ValidationError("A merge id is 16 hex characters.");
  }
  return withWriteLock(ctx.contentDirectory, "shopping: split", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const merges = await readShoppingMerges(ctx);
    const stored = merges.find((merge) => merge.id === id);
    if (!stored) return { merges, changed: false, removed: [] };
    const verb = stored.status === "merged" ? "split" : "ask again about";
    const changed = await applyFiles(
      ctx,
      [{ relative: mergeFile(id), bytes: null }],
      `Update shopping list: ${verb} ${stored.name ?? keysText(stored.keys)}`,
    );
    return {
      merges: changed ? await readShoppingMerges(ctx) : merges,
      changed,
      removed: changed ? [id] : [],
    };
  });
}

// --- this list's layers, and the rules for every list (50a) -------------------

function serializeLayer(layer: ShoppingLayer): string {
  return `${JSON.stringify(canonicalShoppingLayer(layer), null, 2)}\n`;
}

function serializeRule(rule: ShoppingRule): string {
  return `${JSON.stringify(canonicalShoppingRule(rule), null, 2)}\n`;
}

/** A layer in a commit subject: its ops in words, shortened. */
function layerText(
  layer: ShoppingLayer,
  items: readonly ShoppingItem[],
): string {
  return describe([listLayers([layer], items)[0].text]);
}

/**
 * 50a (Da2): put a change on this list — one layer of ops tied to item ids,
 * on from now (unless `on: false`) — one commit. Every id must be on the
 * list now: a change is about the list as it is.
 */
export async function addShoppingLayer(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingLayerResult> {
  const input = parseInput(ShoppingLayerAddSchema, raw);
  const scope = await resolveShoppingList(ctx);
  return withWriteLock(ctx.contentDirectory, "shopping: change", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    const [items, layers] = await Promise.all([
      itemsOf(ctx, scope),
      layersOf(ctx, scope),
    ]);
    const present = new Set(items.map((item) => item.id));
    const unknown = [...new Set(input.ops.flatMap((op) => op.ids))].filter(
      (id) => !present.has(id),
    );
    if (unknown.length > 0) {
      throw new ValidationError(
        `Not on the shopping list: ${unknown.slice(0, 5).join(", ")}${unknown.length > 5 ? ` (+${unknown.length - 5} more)` : ""}. A change names items on the list now (\`shopping list --json\` lists their ids).`,
      );
    }
    if (layers.length >= MAX_SHOPPING_LAYERS) {
      throw new ValidationError(
        `The list holds at most ${MAX_SHOPPING_LAYERS} changes: remove some first.`,
      );
    }
    const id = newId();
    const layer = parseShoppingLayer(
      {
        id,
        ops: input.ops,
        reason: input.reason,
        note: input.note,
        by: input.by ?? { kind: "you" },
        at: new Date().toISOString(),
        on: input.on ?? true,
        from: input.from,
      },
      id,
    );
    /* The stored form must read back as it was given (a merge of one id). */
    if (!layer || layer.ops.length !== input.ops.length) {
      throw new ValidationError(
        "A merge names two or more different items; every op names at least one.",
      );
    }
    await applyFiles(
      ctx,
      [{ relative: layerFile(scope, id), bytes: serializeLayer(layer) }],
      listSubject(
        scope,
        `Update shopping list: change: ${layerText(layer, items)}`,
      ),
    );
    return {
      layers: await layersOf(ctx, scope),
      changed: true,
      layer,
      removed: [],
    };
  });
}

/** 50a: turn a change off (undo: the file stays) or on again — one commit. */
export async function setShoppingLayer(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingLayerResult> {
  const { id, on } = parseInput(ShoppingLayerSetSchema, raw);
  const scope = await resolveShoppingList(ctx);
  return withWriteLock(ctx.contentDirectory, "shopping: change", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    const [items, layers] = await Promise.all([
      itemsOf(ctx, scope),
      layersOf(ctx, scope),
    ]);
    const stored = layers.find((layer) => layer.id === id);
    if (!stored) {
      throw new NotFoundError(
        `No change "${id}" on the shopping list. \`shopping changes\` lists them.`,
      );
    }
    if (stored.on === on) {
      return { layers, changed: false, layer: stored, removed: [] };
    }
    const layer = canonicalShoppingLayer({ ...stored, on });
    await applyFiles(
      ctx,
      [{ relative: layerFile(scope, id), bytes: serializeLayer(layer) }],
      listSubject(
        scope,
        `Update shopping list: change ${on ? "on" : "off"}: ${layerText(layer, items)}`,
      ),
    );
    return {
      layers: await layersOf(ctx, scope),
      changed: true,
      layer,
      removed: [],
    };
  });
}

/** 50a: remove a change (its file) — one commit; none when it is not stored. */
export async function removeShoppingLayer(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingLayerResult> {
  const { id } = parseInput(ShoppingLayerRemoveSchema, raw);
  const scope = await resolveShoppingList(ctx);
  return withWriteLock(ctx.contentDirectory, "shopping: change", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    const [items, layers] = await Promise.all([
      itemsOf(ctx, scope),
      layersOf(ctx, scope),
    ]);
    const stored = layers.find((layer) => layer.id === id);
    if (!stored) return { layers, changed: false, removed: [] };
    await applyFiles(
      ctx,
      [{ relative: layerFile(scope, id), bytes: null }],
      listSubject(
        scope,
        `Update shopping list: remove change: ${layerText(stored, items)}`,
      ),
    );
    return {
      layers: await layersOf(ctx, scope),
      changed: true,
      removed: [id],
    };
  });
}

/**
 * 50a (Da3): leave a name off every list, or bring one back (Restore) — one
 * commit, none when nothing changes. A built-in name (water) brought back is
 * a rule saying so; a rule that would only repeat the built-in set (or a
 * person's own leave-off restored) is deleted instead.
 */
export async function setShoppingLeaveOff(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingRuleResult> {
  const input = parseInput(ShoppingLeaveOffSchema, raw);
  /* A name is keyed as the list keys rows; a `key` (Restore's) is taken as is. */
  const named =
    input.name !== undefined ? shoppingNameOf(input.name) : undefined;
  const key = named?.key ?? input.key!;
  const label = named?.label ?? key;
  const typed = input.name ?? key;
  const id = ruleIdOf("leave-off", key);
  return withWriteLock(ctx.contentDirectory, "shopping: rule", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const rules = await readShoppingRules(ctx);
    const stored = rules.find((rule) => rule.id === id);
    const builtIn = BUILT_IN_LEAVE_OFF.has(key);
    const name = key.startsWith("text:") ? typed.trim() : label;
    const verb = input.leaveOff ? `leave off ${name}` : `buy ${name} again`;
    if (input.leaveOff === builtIn && !(input.leaveOff && input.reason)) {
      /* The built-in set says it already: no rule. */
      if (!stored) return { rules, changed: false };
      await applyFiles(
        ctx,
        [{ relative: ruleFile(id), bytes: null }],
        `Update shopping list: ${verb}`,
      );
      return { rules: await readShoppingRules(ctx), changed: true };
    }
    const rule = canonicalShoppingRule({
      id,
      kind: "leave-off",
      key,
      name,
      leaveOff: input.leaveOff,
      ...(input.reason ? { reason: input.reason } : {}),
      decidedAt: new Date().toISOString(),
    });
    if (
      stored &&
      serializeRule({ ...stored, decidedAt: "" }) ===
        serializeRule({ ...rule, decidedAt: "" })
    ) {
      return { rules, changed: false, rule: stored };
    }
    if (!stored && rules.length >= MAX_SHOPPING_RULES) {
      throw new ValidationError(
        `The list holds at most ${MAX_SHOPPING_RULES} rules.`,
      );
    }
    await applyFiles(
      ctx,
      [{ relative: ruleFile(id), bytes: serializeRule(rule) }],
      `Update shopping list: ${verb}`,
    );
    return { rules: await readShoppingRules(ctx), changed: true, rule };
  });
}

// --- 50c: the rules tier, and "Always do this" --------------------------------

export interface ShoppingRulesResult {
  rules: ShoppingRule[];
  merges: ShoppingMerge[];
  settings: ShoppingSettings;
  layers: ShoppingLayer[];
  changed: boolean;
}

/** 50d: `scope` is the list whose layers the answer carries back. */
async function rulesState(
  ctx: CurationContext,
  changed: boolean,
  scope: ShoppingListScope,
): Promise<ShoppingRulesResult> {
  const [rules, merges, settings, layers] = await Promise.all([
    readShoppingRules(ctx),
    readShoppingMerges(ctx),
    readShoppingSettings(ctx),
    layersOf(ctx, scope),
  ]);
  return { rules, merges, settings, layers, changed };
}

/** A rule in a commit subject. */
function ruleText(rule: ShoppingRule): string {
  return rule.kind === "rename"
    ? `call ${rule.name ?? rule.key} ${rule.label}`
    : rule.leaveOff
      ? `leave off ${rule.name ?? rule.key}`
      : `buy ${rule.name ?? rule.key}`;
}

/**
 * 50c: switch a rule for every list off or on, keeping its file (Dc7) — a
 * rule's (`rules/`) or a 49a decision's (`merges/`); one commit, none when
 * it is so already. Off applies nothing: a merge's rows show apart and its
 * proposal comes back; a kept-apart pair may be proposed again.
 */
export async function setShoppingRuleOn(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingRulesResult> {
  const input = parseInput(ShoppingRuleSetSchema, raw);
  /* 50d: resolved first, so a list that isn't there writes nothing. */
  const scope = await resolveShoppingList(ctx);
  return withWriteLock(ctx.contentDirectory, "shopping: rule", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    if (input.kind === "merge") {
      const merges = await readShoppingMerges(ctx);
      const stored = merges.find((merge) => merge.id === input.id);
      if (!stored) {
        throw new NotFoundError(
          `No merge rule "${input.id}". \`shopping merges\` lists them.`,
        );
      }
      if ((stored.on !== false) === input.on)
        return rulesState(ctx, false, scope);
      const { on: _on, ...rest } = stored;
      void _on;
      const next = canonicalShoppingMerge(
        input.on ? rest : { ...rest, on: false },
      );
      await applyFiles(
        ctx,
        [{ relative: mergeFile(input.id), bytes: serializeMerge(next) }],
        `Update shopping list: rule ${input.on ? "on" : "off"}: ${stored.status === "merged" ? "merge" : "keep apart"} ${keysText(stored.keys)}`,
      );
      return rulesState(ctx, true, scope);
    }
    const rules = await readShoppingRules(ctx);
    const stored = rules.find((rule) => rule.id === input.id);
    if (!stored) {
      throw new NotFoundError(
        `No rule "${input.id}" for the shopping list. \`shopping rules\` lists them.`,
      );
    }
    if ((stored.on !== false) === input.on)
      return rulesState(ctx, false, scope);
    const { on: _on, ...rest } = stored;
    void _on;
    const next = canonicalShoppingRule(
      (input.on ? rest : { ...rest, on: false }) as ShoppingRule,
    );
    await applyFiles(
      ctx,
      [{ relative: ruleFile(input.id), bytes: serializeRule(next) }],
      `Update shopping list: rule ${input.on ? "on" : "off"}: ${ruleText(stored)}`,
    );
    return rulesState(ctx, true, scope);
  });
}

/**
 * 50c: remove a rule for every list (Dc7) — a rule's file, or an aisle by
 * name from the settings' `aisleOverrides` — one commit; none when it is
 * not stored. A merge decision's removal is 49a's Split.
 */
export async function removeShoppingRule(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingRulesResult> {
  const input = parseInput(ShoppingRuleRemoveSchema, raw);
  const scope = await resolveShoppingList(ctx);
  return withWriteLock(ctx.contentDirectory, "shopping: rule", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    if (input.kind === "aisle") {
      const settings = await readShoppingSettings(ctx);
      if (!(input.key in settings.aisleOverrides)) {
        return rulesState(ctx, false, scope);
      }
      const next = structuredClone(settings);
      delete next.aisleOverrides[input.key];
      await applyFiles(
        ctx,
        [
          {
            relative: SHOPPING_SETTINGS_FILE,
            bytes: serializeSettings(normalizeShoppingSettings(next)),
          },
        ],
        `Update shopping list: remove rule: ${input.key} in its own aisle`,
      );
      return rulesState(ctx, true, scope);
    }
    const rules = await readShoppingRules(ctx);
    const stored = rules.find((rule) => rule.id === input.id);
    if (!stored) return rulesState(ctx, false, scope);
    await applyFiles(
      ctx,
      [{ relative: ruleFile(stored.id), bytes: null }],
      `Update shopping list: remove rule: ${ruleText(stored)}`,
    );
    return rulesState(ctx, true, scope);
  });
}

/**
 * 50c (Dc5): "Always do this" — a change of this list said again as rules
 * for every list, by its items' names: a merge (49a's decision), a rename
 * and a leave-off (rules), an aisle (`aisleOverrides`). The change itself
 * goes, since the rules now do it — all in one commit. Refused for an
 * amount, a note, a merge's own amount, "Check at home first", and a merge
 * whose names a rule merges with others already.
 */
export async function promoteShoppingLayer(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingRulesResult> {
  const { id } = parseInput(ShoppingLayerPromoteSchema, raw);
  const scope = await resolveShoppingList(ctx);
  return withWriteLock(ctx.contentDirectory, "shopping: rule", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    const [items, layers, rules, merges, settings] = await Promise.all([
      itemsOf(ctx, scope),
      layersOf(ctx, scope),
      readShoppingRules(ctx),
      readShoppingMerges(ctx),
      readShoppingSettings(ctx),
    ]);
    const layer = layers.find((each) => each.id === id);
    if (!layer) {
      throw new NotFoundError(
        `No change "${id}" on the shopping list. \`shopping changes\` lists them.`,
      );
    }
    const promotion = promoteLayer(layer, items);
    if (!promotion.ok) throw new ValidationError(promotion.why);
    const decidedAt = new Date().toISOString();
    const steps: { relative: string; bytes: string | null }[] = [];
    const nextSettings = structuredClone(settings);
    let settingsChanged = false;
    const written = new Map<string, ShoppingRule>();
    for (const rule of promotion.rules) {
      switch (rule.kind) {
        case "merge": {
          const keys = normalizeMergeKeys(rule.keys);
          const mergeId = mergeIdOf(keys);
          const clash = merges.find(
            (merge) =>
              merge.id !== mergeId &&
              merge.status === "merged" &&
              merge.on !== false &&
              overlaps(merge.keys, keys),
          );
          if (clash) {
            throw new ValidationError(
              `${keysText(clash.keys)} are merged by a rule already: split that row first, or merge on this list only.`,
            );
          }
          steps.push({
            relative: mergeFile(mergeId),
            bytes: serializeMerge(
              canonicalShoppingMerge({
                id: mergeId,
                keys,
                status: "merged",
                ...(rule.name ? { name: rule.name } : {}),
                decidedAt,
              }),
            ),
          });
          break;
        }
        case "rename":
        case "leave-off": {
          const ruleId = ruleIdOf(rule.kind, rule.key);
          const record: ShoppingRule =
            rule.kind === "rename"
              ? {
                  id: ruleId,
                  kind: "rename",
                  key: rule.key,
                  name: rule.name,
                  label: rule.label,
                  decidedAt,
                }
              : {
                  id: ruleId,
                  kind: "leave-off",
                  key: rule.key,
                  name: rule.name,
                  leaveOff: true,
                  reason: rule.reason,
                  decidedAt,
                };
          if (!rules.some((each) => each.id === ruleId)) {
            if (rules.length + written.size >= MAX_SHOPPING_RULES) {
              throw new ValidationError(
                `The list holds at most ${MAX_SHOPPING_RULES} rules.`,
              );
            }
          }
          written.set(ruleId, record);
          break;
        }
        case "aisle":
          nextSettings.aisleOverrides[rule.key] = rule.aisle;
          settingsChanged = true;
          break;
      }
    }
    for (const [ruleId, record] of written) {
      steps.push({ relative: ruleFile(ruleId), bytes: serializeRule(record) });
    }
    if (settingsChanged) {
      if (
        Object.keys(nextSettings.aisleOverrides).length > MAX_SHOPPING_OVERRIDES
      ) {
        throw new ValidationError(
          `\`aisleOverrides\` would hold more than ${MAX_SHOPPING_OVERRIDES} entries.`,
        );
      }
      steps.push({
        relative: SHOPPING_SETTINGS_FILE,
        bytes: serializeSettings(normalizeShoppingSettings(nextSettings)),
      });
    }
    steps.push({ relative: layerFile(scope, layer.id), bytes: null });
    await applyFiles(
      ctx,
      steps,
      listSubject(
        scope,
        `Update shopping list: always: ${layerText(layer, items)}`,
      ),
    );
    return rulesState(ctx, true, scope);
  });
}

// --- 50b: tidy runs ----------------------------------------------------------

function tidyFile(scope: ShoppingListScope, id: string): string {
  return path.join(scope.paths.tidy, `${id}.json`);
}

async function tidyRunsOf(
  ctx: CurationContext,
  scope: ShoppingListScope,
): Promise<TidyRun[]> {
  return sortTidyRuns(
    await readRecords(
      ctx,
      scope.paths.tidy,
      /^([0-9a-hjkmnp-tv-z]{26})\.json$/,
      parseTidyRun,
    ),
  );
}

/** 50b: this list's tidy runs, newest first. */
export async function readTidyRuns(ctx: CurationContext): Promise<TidyRun[]> {
  return tidyRunsOf(ctx, await resolveShoppingList(ctx));
}

/** 50b: one run, or `not_found`. */
export async function readTidyRun(
  ctx: CurationContext,
  id: string,
): Promise<TidyRun> {
  const runId = id.trim().toLowerCase();
  const run = TIDY_RUN_ID_PATTERN.test(runId)
    ? (await readTidyRuns(ctx)).find((each) => each.id === runId)
    : undefined;
  if (!run) {
    throw new NotFoundError(
      `No tidy run "${id}" on the shopping list. \`shopping suggestions\` lists the latest.`,
    );
  }
  return run;
}

function tidyModelText(run: TidyRun): string {
  return run.model;
}

/**
 * 50b (Db5): keep a run — one commit, "Update shopping list: tidy with
 * qwen3:8b: 7 suggestions". The oldest run goes in the same commit past
 * `MAX_TIDY_RUNS`.
 */
export async function writeTidyRun(
  ctx: CurationContext,
  run: TidyRun,
): Promise<TidyRun> {
  if (!TIDY_RUN_ID_PATTERN.test(run.id)) {
    throw new ValidationError(`A tidy run's id is a ULID, not "${run.id}".`);
  }
  const scope = await resolveShoppingList(ctx);
  return withWriteLock(ctx.contentDirectory, "shopping: tidy", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    const runs = await tidyRunsOf(ctx, scope);
    const others = runs.filter((each) => each.id !== run.id);
    const dropped = others.slice(MAX_TIDY_RUNS - 1);
    const n = run.suggestions.length;
    await applyFiles(
      ctx,
      [
        { relative: tidyFile(scope, run.id), bytes: serializeTidyRun(run) },
        ...dropped.map((each) => ({
          relative: tidyFile(scope, each.id),
          bytes: null,
        })),
      ],
      listSubject(
        scope,
        `Update shopping list: tidy with ${tidyModelText(run)} (${run.on}): ${n === 1 ? "1 suggestion" : `${n} suggestions`}`,
      ),
    );
    return run;
  });
}

/** The run and suggestion a suggestion id names, or `not_found`. */
function findSuggestion(
  runs: readonly TidyRun[],
  id: string,
): { run: TidyRun; suggestion: TidySuggestion } {
  const wanted = id.trim().toLowerCase();
  const runId = runIdOfSuggestion(wanted);
  const run = runId ? runs.find((each) => each.id === runId) : undefined;
  const suggestion = run?.suggestions.find((each) => each.id === wanted);
  if (!run || !suggestion) {
    throw new NotFoundError(
      `No suggestion "${id}" on the shopping list. \`shopping suggestions\` lists them.`,
    );
  }
  return { run, suggestion };
}

export interface TidyDecisionResult {
  run: TidyRun;
  suggestion: TidySuggestion;
  changed: boolean;
  /** Accept: the layer written. */
  layer?: ShoppingLayer;
}

/**
 * 50b (Db5): **Accept** writes the suggestion as one layer of this list
 * (`from` its id, `by` the run's model, the title as its reason) and marks
 * it accepted; **Skip** marks it skipped — each one commit. A suggestion
 * already decided answers unchanged; a stale one (an item has left the
 * list) is refused.
 */
export async function decideTidySuggestion(
  ctx: CurationContext,
  id: string,
  action: "accept" | "skip",
  /**
   * 50c (Dc4): Accept as the person edited it — the same ops on the same
   * rows, with other names, amounts or notes. The layer keeps the model's.
   */
  options: { ops?: unknown } = {},
): Promise<TidyDecisionResult> {
  const typed =
    options.ops === undefined
      ? undefined
      : parseInput(TidyAcceptEditSchema, options.ops);
  if (typed && action !== "accept") {
    throw new ValidationError("Only an Accept can carry an edit.");
  }
  const scope = await resolveShoppingList(ctx);
  return withWriteLock(ctx.contentDirectory, "shopping: tidy", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    const [runs, items, layers] = await Promise.all([
      tidyRunsOf(ctx, scope),
      itemsOf(ctx, scope),
      layersOf(ctx, scope),
    ]);
    const { run, suggestion } = findSuggestion(runs, id);
    const present = new Set(items.map((item) => item.id));
    const status = tidyStatusOf(run, suggestion, present);
    const wanted = action === "accept" ? "accepted" : "skipped";
    if (status === wanted) return { run, suggestion, changed: false };
    if (status === "accepted") {
      throw new ValidationError(
        `"${suggestion.title}" is accepted already: turn its change off or remove it in Changes.`,
      );
    }
    if (status === "stale" && action === "accept") {
      throw new ValidationError(
        `"${suggestion.title}" names lines no longer on the list: run Tidy again.`,
      );
    }
    const at = new Date().toISOString();
    if (action === "skip") {
      const next: TidyRun = {
        ...run,
        status: { ...run.status, [suggestion.id]: { status: "skipped", at } },
      };
      await applyFiles(
        ctx,
        [{ relative: tidyFile(scope, run.id), bytes: serializeTidyRun(next) }],
        listSubject(scope, `Update shopping list: skip: ${suggestion.title}`),
      );
      return { run: next, suggestion, changed: true };
    }
    if (layers.length >= MAX_SHOPPING_LAYERS) {
      throw new ValidationError(
        `The list holds at most ${MAX_SHOPPING_LAYERS} changes: remove some first.`,
      );
    }
    const edited = typed && isEdited(suggestion.ops, typed) ? typed : undefined;
    if (edited && !sameShape(suggestion.ops, edited)) {
      throw new ValidationError(
        `An edit of "${suggestion.title}" changes names, amounts and notes only: the same changes on the same lines.`,
      );
    }
    const ops = edited ?? suggestion.ops;
    /* Review 1: the same change twice would add its amounts twice. */
    const signature = opsSignature(ops);
    if (
      layers.some((each) => each.on && opsSignature(each.ops) === signature)
    ) {
      throw new ValidationError(
        `"${suggestion.title}" is on this list already as a change: skip it, or turn that change off in Changes first.`,
      );
    }
    /* The seat's own check on a layer, as a person's would be (Da2). */
    const input = parseInput(ShoppingLayerAddSchema, {
      ops,
      reason: suggestion.title.slice(0, 300),
      /* 53c: a rename the recipe's own words gave is the person's call,
       * not the model's. */
      by:
        suggestion.by === "recipe"
          ? { kind: "you" }
          : { kind: "model", model: run.model },
      from: suggestion.id,
    });
    const layerId = newId();
    const layer = parseShoppingLayer(
      {
        id: layerId,
        ops: input.ops,
        reason: input.reason,
        by: input.by,
        at,
        on: true,
        from: input.from,
        ...(edited ? { edited: { at, ops: suggestion.ops } } : {}),
      },
      layerId,
    );
    if (!layer || layer.ops.length !== input.ops.length) {
      throw new ValidationError(
        `"${suggestion.title}" does not read back as a change: skip it.`,
      );
    }
    const next: TidyRun = {
      ...run,
      status: {
        ...run.status,
        [suggestion.id]: {
          status: "accepted",
          at,
          layer: layerId,
          ...(edited ? { edited: true as const } : {}),
        },
      },
    };
    await applyFiles(
      ctx,
      [
        { relative: layerFile(scope, layerId), bytes: serializeLayer(layer) },
        { relative: tidyFile(scope, run.id), bytes: serializeTidyRun(next) },
      ],
      listSubject(
        scope,
        `Update shopping list: accept${edited ? " (edited)" : ""}: ${suggestion.title} (${suggestion.by === "recipe" ? "from the recipe" : run.model})`,
      ),
    );
    return { run: next, suggestion, changed: true, layer };
  });
}

/**
 * 50b (Db6): a card asked again with a note — its answer takes the old
 * suggestion's place (same id, `revised`), pending again; one commit.
 * Refused once it is accepted.
 */
export async function reviseTidySuggestion(
  ctx: CurationContext,
  revised: TidySuggestion,
): Promise<TidyRun> {
  const scope = await resolveShoppingList(ctx);
  return withWriteLock(ctx.contentDirectory, "shopping: tidy", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    await assertListWritable(ctx, scope);
    const runs = await tidyRunsOf(ctx, scope);
    const { run, suggestion } = findSuggestion(runs, revised.id);
    if (run.status[suggestion.id]?.status === "accepted") {
      throw new ValidationError(
        `"${suggestion.title}" was accepted while the model was asked: turn its change off first.`,
      );
    }
    const { [suggestion.id]: _old, ...status } = run.status;
    void _old;
    const next: TidyRun = {
      ...run,
      suggestions: run.suggestions.map((each) =>
        each.id === suggestion.id ? revised : each,
      ),
      status,
    };
    await applyFiles(
      ctx,
      [{ relative: tidyFile(scope, run.id), bytes: serializeTidyRun(next) }],
      listSubject(
        scope,
        `Update shopping list: revise: ${suggestion.title} → ${revised.title}`,
      ),
    );
    return next;
  });
}

// --- saved lists (50d) ---------------------------------------------------------

/** 50d: a list made, renamed, deleted or restored. */
export interface ShoppingListResult {
  /** The list as it is now. */
  list: ShoppingListSummary;
  /** Every list not deleted, the main list first. */
  lists: ShoppingListSummary[];
  changed: boolean;
  /** A list made from a meal plan: the lines it put on it. */
  added?: ShoppingItem[];
  missing?: { recipes: string[]; groups: string[] };
  cycles?: string[][];
  warnings?: string[];
}

function serializeListRecord(record: ShoppingListRecord): string {
  return `${JSON.stringify(canonicalShoppingListRecord(record), null, 2)}\n`;
}

async function summaryOf(
  ctx: CurationContext,
  scope: ShoppingListScope,
  planNames: Map<string, string | undefined>,
): Promise<ShoppingListSummary> {
  const items = await itemsOf(ctx, scope);
  const left = items.filter((item) => !item.checked).length;
  if (!scope.record) {
    return {
      id: MAIN_SHOPPING_LIST,
      name: MAIN_SHOPPING_LIST_NAME,
      main: true,
      items: items.length,
      left,
    };
  }
  const { id, name, created, plan, archived } = scope.record;
  const planName = plan ? planNames.get(plan) : undefined;
  return {
    id,
    name,
    created,
    ...(plan ? { plan } : {}),
    ...(planName ? { planName } : {}),
    ...(archived ? { archived: true as const } : {}),
    items: items.length,
    left,
  };
}

/**
 * 50d: the lists — the main list first, then the saved ones newest first,
 * each with its counts and its plan's name. `all` includes deleted ones.
 */
export async function readShoppingLists(
  ctx: CurationContext,
  { all = false }: { all?: boolean } = {},
): Promise<ShoppingListSummary[]> {
  const records = (await readShoppingListRecords(ctx)).filter(
    (record) => all || !record.archived,
  );
  const plans = [
    ...new Set(records.flatMap((record) => (record.plan ? [record.plan] : []))),
  ];
  const groups = await Promise.all(
    plans.map((slug) => readGroup(ctx, slug).catch(() => null)),
  );
  const planNames = new Map(
    plans.map((slug, index) => [slug, groups[index]?.name]),
  );
  const scopes: ShoppingListScope[] = [
    MAIN_SCOPE,
    ...records.map((record) => ({
      id: record.id,
      record,
      paths: shoppingListPaths(record.id),
    })),
  ];
  return sortListSummaries(
    await Promise.all(scopes.map((scope) => summaryOf(ctx, scope, planNames))),
  );
}

/** A saved list by its id (not a name): the record, or `not_found`. */
async function savedList(
  ctx: CurationContext,
  ref: string,
): Promise<ShoppingListScope> {
  const scope = await resolveShoppingList(ctx, ref);
  if (!scope.record) {
    throw new ValidationError(
      "The main list keeps its name and can't be deleted.",
    );
  }
  return scope;
}

/** A name no list not deleted has yet, as typed; `validation` when one has. */
function checkName(
  name: string,
  records: readonly ShoppingListRecord[],
  except?: string,
): void {
  if (isMainListName(name)) {
    throw new ValidationError(
      `"${name}" is the main list's name: pick another.`,
    );
  }
  const taken = records.find(
    (record) =>
      !record.archived &&
      record.id !== except &&
      record.name.toLowerCase() === name.toLowerCase(),
  );
  if (taken) {
    throw new ValidationError(
      `A shopping list is named "${taken.name}" already (${taken.id}): pick another name.`,
    );
  }
}

/** A plan's name made free: "Thanksgiving", then "Thanksgiving (2)"… */
function freeName(
  name: string,
  records: readonly ShoppingListRecord[],
): string {
  const taken = new Set(
    records
      .filter((record) => !record.archived)
      .map((record) => record.name.toLowerCase()),
  );
  const base = isMainListName(name) ? `${name} (plan)` : name;
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const next = `${base} (${n})`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

/**
 * 50d (Dd6): make a list — blank and named, or from a meal plan (`plan`, a
 * group's slug): named after the plan unless a name is given, holding the
 * plan's recipes as `shopping add --group` adds them (nested plans, each at
 * its row's scale, times `scale`), with `plan` on its record. One commit,
 * the record and the lines together.
 */
export async function createShoppingList(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingListResult> {
  return createList(ctx, parseInput(ShoppingListCreateSchema, raw));
}

/**
 * A new list made of `sources` (recipes, plans, typed lines), one commit:
 * what "Save as a new list" writes when a list was to be replaced.
 */
export async function createShoppingListFrom(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingListResult> {
  const { name, sources } = parseInput(ShoppingListFromSchema, raw);
  return createList(ctx, { name }, sources);
}

async function createList(
  ctx: CurationContext,
  input: z.infer<typeof ShoppingListCreateSchema>,
  sources?: readonly ShoppingAddInput[],
): Promise<ShoppingListResult> {
  return withWriteLock(ctx.contentDirectory, "shopping: lists", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const records = await readShoppingListRecords(ctx);
    if (records.length >= MAX_SHOPPING_LISTS) {
      throw new ValidationError(
        `The content holds at most ${MAX_SHOPPING_LISTS} shopping lists, deleted ones included.`,
      );
    }
    let name = input.name ? cleanListName(input.name) : "";
    let collected: Awaited<ReturnType<typeof collectAdd>> | undefined;
    if (sources) {
      collected = await collectSources(ctx, sources);
      /* A name in use gets a number, as a plan's own list does. */
      name = freeName(name, records);
    } else if (input.plan !== undefined) {
      collected = await collectAdd(ctx, {
        group: input.plan,
        ...(input.scale !== undefined ? { scale: input.scale } : {}),
      });
      if (!name) {
        const group = await readGroup(ctx, input.plan);
        name = freeName(
          cleanListName(group?.name ?? input.plan).slice(0, 80) || input.plan,
          records,
        );
      }
    }
    if (!name) throw new ValidationError("A new list needs a name.");
    checkName(name, records);
    const cap = shoppingTestHooks.maxItems ?? MAX_SHOPPING_ITEMS;
    const added = collected?.added ?? [];
    if (added.length > cap) {
      throw new ValidationError(
        `The list would hold ${added.length} items; it holds at most ${cap}. Nothing was made.`,
      );
    }
    const id = newId();
    const record: ShoppingListRecord = canonicalShoppingListRecord({
      id,
      name,
      created: new Date().toISOString(),
      ...(input.plan !== undefined ? { plan: input.plan } : {}),
    });
    const scope: ShoppingListScope = {
      id,
      record,
      paths: shoppingListPaths(id),
    };
    await applyFiles(
      ctx,
      [
        { relative: listRecordFile(id), bytes: serializeListRecord(record) },
        ...added.map((item) => ({
          relative: itemFile(scope, item.id),
          bytes: serializeItem(item),
        })),
      ],
      `New shopping list: ${clip(name)}${collected ? ` (${collected.message})` : ""}`,
    );
    const lists = await readShoppingLists(ctx);
    const warnings = collected?.warnings ?? [];
    return {
      list: lists.find((each) => each.id === id)!,
      lists,
      changed: true,
      ...(collected ? { added } : {}),
      ...(collected?.result.missing
        ? { missing: collected.result.missing }
        : {}),
      ...(collected?.result.cycles ? { cycles: collected.result.cycles } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  });
}

/**
 * 50d (Dd4): rename a saved list, or delete it (`archived: true` — hidden
 * from the switcher, its files kept) or bring it back (`archived: false`).
 * One commit; none when nothing changes. The main list is neither renamed
 * nor deleted.
 */
export async function editShoppingList(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingListResult> {
  const input = parseInput(ShoppingListEditSchema, raw);
  const scope = await savedList(ctx, input.id);
  return withWriteLock(ctx.contentDirectory, "shopping: lists", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const stored = await readListRecord(ctx, scope.id);
    if (!stored) {
      throw new NotFoundError(`No shopping list "${input.id}".`);
    }
    const records = await readShoppingListRecords(ctx);
    const name =
      input.name !== undefined ? cleanListName(input.name) : stored.name;
    const archived = input.archived ?? Boolean(stored.archived);
    /* A rename, or a list coming back, must not take a name in use. */
    if (!archived && (name !== stored.name || stored.archived)) {
      checkName(name, records, stored.id);
    }
    const next = canonicalShoppingListRecord({
      ...stored,
      name,
      archived,
    });
    const before = serializeListRecord(stored);
    if (serializeListRecord(next) !== before) {
      const items = await itemsOf(ctx, scope);
      const subject =
        archived && !stored.archived
          ? `Delete shopping list: ${clip(stored.name)} (${count(items.length)} kept)`
          : !archived && stored.archived
            ? `Restore shopping list: ${clip(name)}`
            : `Rename shopping list: ${clip(stored.name)} → ${clip(name)}`;
      await applyFiles(
        ctx,
        [
          {
            relative: listRecordFile(stored.id),
            bytes: serializeListRecord(next),
          },
        ],
        subject,
      );
    }
    const lists = await readShoppingLists(ctx, { all: true });
    return {
      list: lists.find((each) => each.id === stored.id)!,
      lists: lists.filter((each) => !each.archived),
      changed: serializeListRecord(next) !== before,
    };
  });
}

/** 50d (Dd4): Delete is an archive — the record says so, the files stay. */
export function deleteShoppingList(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingListResult> {
  const { id } = parseInput(ShoppingListIdSchema, raw);
  return editShoppingList(ctx, { id, archived: true });
}

/**
 * 50d: the saved lists made from a plan, not deleted, newest first — what
 * the plan's page links ("Shopping list: Thanksgiving").
 */
export async function shoppingListsForPlan(
  ctx: CurationContext,
  plan: string,
): Promise<ShoppingListSummary[]> {
  return (await readShoppingLists(ctx)).filter((list) => list.plan === plan);
}

// --- a recipe rename (52b) ----------------------------------------------------

/**
 * 52b: a recipe rename's follow-through on every list — the main list and
 * each saved one, deleted (archived) ones too, since a restore brings them
 * back: an item whose `recipe`, or one of whose `for` steps' `slug`, names
 * `previousSlug` names `slug` instead. Nothing else moves: the text, the
 * name it was added under, its id (so ticks and layers by id survive).
 *
 * Runs inside the rename's own write — `updateContent`'s `onRename`, under
 * its lock — so it neither locks nor commits: it writes each changed item
 * atomically and returns those paths (relative to the content directory)
 * for the rename's commit. Returns `[]` when no list names the recipe.
 *
 * Best-effort (Db6): a list it cannot read, or an item it cannot read or
 * write, is skipped and said through `warn` — the rename and every item it
 * did repoint still commit, and a skipped item keeps the old slug.
 */
export async function repointShoppingRecipe(
  contentDirectory: string,
  previousSlug: string,
  slug: string,
  warn: (message: string) => void = () => {},
): Promise<string[]> {
  if (previousSlug === slug) return [];
  const ctx: CurationContext = { contentDirectory };
  const reason = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
  const scopes: ShoppingListScope[] = [MAIN_SCOPE];
  try {
    for (const record of await readShoppingListRecords(ctx)) {
      scopes.push({
        id: record.id,
        record,
        paths: shoppingListPaths(record.id),
      });
    }
  } catch (error) {
    warn(
      `Could not read the saved shopping lists, so only the main list's items now name ${slug}: ${reason(error)}`,
    );
  }
  const written: string[] = [];
  for (const scope of scopes) {
    const list = scope.record ? `"${scope.record.name}"` : "the main list";
    let names: string[];
    try {
      names = await readdir(
        /*turbopackIgnore: true*/ absolute(ctx, scope.paths.items),
      );
    } catch (error) {
      if (isMissing(error)) continue;
      warn(
        `Could not read ${list}, so its items still name ${previousSlug}: ${reason(error)}`,
      );
      continue;
    }
    for (const name of names.sort()) {
      const match = ITEM_FILE.exec(name);
      if (!match) continue;
      const relative = itemFile(scope, match[1]);
      try {
        let raw: unknown;
        try {
          raw = JSON.parse(
            await readFile(
              /*turbopackIgnore: true*/ absolute(ctx, relative),
              "utf8",
            ),
          );
        } catch (error) {
          /* Skipped as `readShoppingItems` skips it: not an item. */
          if (isMissing(error) || error instanceof SyntaxError) continue;
          throw error;
        }
        const item = parseShoppingItem(raw, match[1]);
        if (!item) continue;
        let moved = false;
        const next: ShoppingItem = { ...item, id: match[1] };
        if (next.recipe === previousSlug) {
          next.recipe = slug;
          moved = true;
        }
        if (next.for?.some((step) => step.slug === previousSlug)) {
          next.for = next.for.map((step) =>
            step.slug === previousSlug ? { ...step, slug } : step,
          );
          moved = true;
        }
        if (!moved) continue;
        await writeFileAtomic(absolute(ctx, relative), serializeItem(next));
        written.push(relative);
      } catch (error) {
        warn(
          `Could not repoint the item ${match[1]} on ${list}, so it still names ${previousSlug}: ${reason(error)}`,
        );
      }
    }
  }
  return written;
}
