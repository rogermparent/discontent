/**
 * Meal plans and collections, read and written from plain Node.
 *
 * Groups are the reason this phase exists: the curator's output is a group, and
 * everything else here feeds it. The write path is the ordinary engine one —
 * `createContent` / `updateContent` / `deleteContent` against
 * `groupContentConfig` — with one thing layered on top that the browser form
 * gets for free from its `RecipeSelectInput`: **checking that the recipes named
 * actually exist**.
 *
 * That check is advisory, not structural. Groups declare no `references` (D3),
 * so a dangling item is a legitimate state the detail page renders as "Recipe
 * not found" — which is why `--force` downgrades the error to a warning rather
 * than being refused.
 */
import { seatTags } from "../tagWrite";
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { getContentItemDirectory } from "@discontent/cms/content/filesystem";
import type {
  ContentTypeConfig,
  UploadSpec,
} from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { readFormerSlugMap } from "@discontent/cms/content/formerSlugOwner";
import { exists } from "fs-extra";
import {
  keepOrProposeSlug,
  proposeSlug,
} from "@discontent/cms/util/proposeSlug";
import createDefaultGroupSlug from "recipe-website-common/controller/createGroupSlug";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import type {
  Group,
  GroupEntryKey,
  GroupEntryValue,
  GroupItem,
  GroupItemRef,
  GroupKind,
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import { fetchImageFilePaced, largeImageWarning } from "../imageImport";
import { withBatchCommit } from "./batch";
import {
  batchOptions,
  collectBatch,
  groupPath,
  groupUrl,
  type CurationContext,
} from "./context";
import { untickCooked } from "./cooked";
import {
  GroupCycleError,
  NotFoundError,
  SlugConflictError,
  UnknownGroupError,
  UnknownRecipeError,
  ValidationError,
} from "./errors";
import { followPlanRename, forgetLookBack } from "./lookBack";
import { unfeatureTarget } from "./featured";
import { withoutDanglingFrom } from "recipe-website-common/util/planDayItems";
import {
  GroupInputSchema,
  GroupItemInputSchema,
  GroupItemObjectSchema,
  GroupPatchSchema,
  checkPlanLinks,
  parseInput,
  toGroupItems,
} from "./schema";
import { z } from "zod";
import {
  groupHasRecipe,
  type GroupChoice,
} from "recipe-website-common/util/groupChoices";
import { copiedSlug, copySlugs } from "recipe-website-common/util/copySlugs";
import { readVariations } from "recipe-website-common/util/readChoices";
import {
  parsePickParam,
  unknownPickParts,
  type Picks,
} from "recipe-website-common/util/alternatives";
import { cleanFillValue } from "recipe-website-common/util/fills";
import {
  checkFills,
  checkPicks,
  formatItemPicks,
  parseItemPicks,
  variationsOf,
  type VariationView,
} from "recipe-website-common/util/itemVariation";

/**
 * An item with its target resolved.
 *
 * A `type` intersection rather than an `interface … extends` since 23c, because
 * `GroupItem` became a union and an interface cannot extend one.
 */
export type ResolvedGroupItem = GroupItem & {
  /** The recipe's or the sub-group's own name, when it resolves. */
  name?: string;
  /** A sub-group's kind, so a caller can print the badge without a read. */
  kind?: GroupKind;
  /** Set only when the slug resolves to nothing (D3 leaves these behind). */
  missing?: true;
};

export interface GroupDetail {
  slug: string;
  path: string;
  url: string;
  group: Group;
  items: ResolvedGroupItem[];
}

export interface GroupRow {
  slug: string;
  date: number;
  name: string;
  kind: GroupKind;
  itemCount: number;
  /**
   * Present only when the group carries some (24b). Optional *and* spread at
   * the projection below, because `test/groups.test.ts` and
   * `test/christmasCookies.test.ts` pin whole rows with `toEqual` and an
   * untagged group's row has to keep the exact shape it had (T16).
   */
  tags?: string[];
}

export interface GroupListResult {
  total: number;
  more: boolean;
  groups: GroupRow[];
}

export interface GroupWriteResult {
  slug: string;
  date: number;
  path: string;
  url: string;
  warnings?: string[];
}

async function readGroup(
  ctx: CurationContext,
  slug: string,
): Promise<Group | null> {
  return readContentFileOrNull<Group, GroupEntryValue, GroupEntryKey>({
    config: groupContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
}

async function requireGroup(
  ctx: CurationContext,
  slug: string,
): Promise<Group> {
  const group = await readGroup(ctx, slug);
  if (!group) throw new NotFoundError(`No group at slug "${slug}"`, slug);
  return group;
}

/** Whether a group is stored at `slug` now. */
export function groupStoredAt(
  ctx: Pick<CurationContext, "contentDirectory">,
  slug: string,
): Promise<boolean> {
  return exists(
    getContentItemDirectory(
      /* The engine's own call sites widen the same way; the helper reads two
       * string fields off the config and is generic in nothing. */
      groupContentConfig as unknown as ContentTypeConfig,
      slug,
      ctx.contentDirectory,
    ),
  );
}

/**
 * The first free address after a taken one (`copySlugs`): no group is there,
 * and none was renamed away from it, but for `self`, whose own former slugs
 * are its to go back to. Undefined when a hundred are taken.
 */
export async function freeGroupSlug(
  ctx: Pick<CurationContext, "contentDirectory">,
  slug: string,
  self?: string,
): Promise<string | undefined> {
  const former = await readFormerSlugMap(
    groupContentConfig,
    ctx.contentDirectory,
  );
  const isTaken = async (candidate: string) =>
    (Object.hasOwn(former, candidate) && former[candidate] !== self) ||
    (await groupStoredAt(ctx, candidate));
  const copied = copiedSlug(slug);
  const counted = copied !== undefined && (await isTaken(copied.base));
  for (const candidate of copySlugs(slug, counted)) {
    if (!(await isTaken(candidate))) return candidate;
  }
  return undefined;
}

export async function getGroup(
  ctx: CurationContext,
  slug: string,
): Promise<GroupDetail> {
  const group = await requireGroup(ctx, slug);
  const items: ResolvedGroupItem[] = await Promise.all(
    (group.items ?? []).map(async (item): Promise<ResolvedGroupItem> => {
      /*
       * A sub-group resolves to its name *and* its kind: a caller printing the
       * row — `group show`, the MCP `group_get` — wants to say "meal plan"
       * without a second read, and the kind is the one thing a group has that
       * a recipe does not.
       */
      if (item.group !== undefined) {
        const child = await readGroup(ctx, item.group);
        return child
          ? { ...item, name: child.name, kind: child.kind }
          : { ...item, missing: true as const };
      }
      const recipe = await readContentFileOrNull<
        Recipe,
        RecipeEntryValue,
        RecipeEntryKey
      >({
        config: recipeContentConfig,
        slug: item.recipe,
        contentDirectory: ctx.contentDirectory,
      });
      return recipe
        ? { ...item, name: recipe.name }
        : { ...item, missing: true as const };
    }),
  );
  return {
    slug,
    path: groupPath(ctx, slug),
    url: groupUrl(slug),
    group,
    items,
  };
}

export async function listGroups(
  ctx: CurationContext,
  { limit = 20, offset = 0 }: { limit?: number; offset?: number } = {},
): Promise<GroupListResult> {
  const { entries, total, more } = await readContentIndex<
    GroupEntryValue,
    GroupEntryKey,
    GroupRow
  >({
    config: groupContentConfig,
    limit,
    offset,
    reverse: true,
    contentDirectory: ctx.contentDirectory,
    map: ({ key: [date, slug], value }) => ({
      slug,
      date,
      name: value.name,
      kind: value.kind,
      itemCount: (value.items ?? []).length,
      /* Spread, never assigned — see `GroupRow.tags` (T16). */
      ...(value.tags && value.tags.length > 0 ? { tags: value.tags } : {}),
    }),
  });
  return { total, more, groups: entries };
}

/**
 * The recipe page's "Group" picker (51, Dg1): every group, newest first —
 * the group index's own order, read the way `listGroups` reads it — with its
 * item count and whether `recipe` is already one of its rows. One read of
 * the existing index; no index of its own. Capped at `PICKER_MAX` groups
 * (a plan list that long wants the filter, not the page).
 */
const PICKER_MAX = 500;

export async function readGroupChoices(
  ctx: CurationContext,
  recipe: string,
): Promise<GroupChoice[]> {
  const { entries } = await readContentIndex<
    GroupEntryValue,
    GroupEntryKey,
    GroupChoice
  >({
    config: groupContentConfig,
    limit: PICKER_MAX,
    offset: 0,
    reverse: true,
    contentDirectory: ctx.contentDirectory,
    map: ({ key: [, slug], value }) => ({
      slug,
      name: value.name,
      itemCount: (value.items ?? []).length,
      hasRecipe: groupHasRecipe(value.items, recipe),
    }),
  });
  return entries;
}

/**
 * How deep a chain of groups may go before this layer calls it a mistake.
 *
 * A bound rather than a promise: the DFS below terminates on its visited set
 * alone, and this is what keeps a *legitimate* thirty-deep nesting — which
 * would make the render-time thumbnail walk and the search expansion crawl —
 * from being written in the first place. Thirty-two is far past any plan a
 * person would build by hand.
 */
const MAX_GROUP_DEPTH = 32;

/**
 * Every item's target must exist, unless `force` — and no item may make the
 * group contain itself, force or not (D17).
 *
 * The order of the four passes is the design. Self-reference comes **first**
 * (T30): at create time the group is not on disk yet, so `{group: <own slug>}`
 * checked after the existence pass would surface as a forceable
 * `unknown_group` — an error that names the wrong problem and offers a flag
 * that would write the cycle.
 *
 * The warnings are returned *and* printed to stderr by the CLI, because the
 * JSON contract keeps stdout to exactly one object — a caller parsing stdout
 * sees `warnings`, a human watching the terminal sees the lines.
 */
async function checkItems(
  ctx: CurationContext,
  slug: string,
  items: GroupItem[],
  force: boolean,
): Promise<string[]> {
  /* 1. The cycle of length one, before anything can mistake it for an absence. */
  if (items.some((item) => item.group === slug)) {
    throw new GroupCycleError([slug, slug]);
  }

  const warnings: string[] = [];

  /* 2. Recipes. */
  const unknownRecipes: string[] = [];
  for (const recipeSlug of new Set(
    items
      .map((item) => item.recipe)
      .filter((value): value is string => Boolean(value)),
  )) {
    const recipe = await readContentFileOrNull<
      Recipe,
      RecipeEntryValue,
      RecipeEntryKey
    >({
      config: recipeContentConfig,
      slug: recipeSlug,
      contentDirectory: ctx.contentDirectory,
    });
    if (!recipe) unknownRecipes.push(recipeSlug);
  }
  if (unknownRecipes.length > 0) {
    if (!force) throw new UnknownRecipeError(unknownRecipes);
    warnings.push(...unknownRecipes.map((s) => `Unknown recipe: ${s}`));
  }

  /* 3. Sub-groups. Dangling is legitimate here too, so `--force` gets past it. */
  const subgroups = [
    ...new Set(
      items
        .map((item) => item.group)
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  const unknownGroups: string[] = [];
  const existing: string[] = [];
  for (const groupSlug of subgroups) {
    if (await readGroup(ctx, groupSlug)) existing.push(groupSlug);
    else unknownGroups.push(groupSlug);
  }
  if (unknownGroups.length > 0) {
    if (!force) throw new UnknownGroupError(unknownGroups, { forceHint: true });
    warnings.push(...unknownGroups.map((s) => `Unknown group: ${s}`));
  }

  /* 4. And the cycles that only exist on disk. */
  if (existing.length > 0) await assertNoCycle(ctx, slug, existing);

  return warnings;
}

/** "almonds or pistachios: almonds, pistachios; Then make: Bagels, Pretzels". */
function describeVariations(variations: readonly VariationView[]): string {
  if (variations.length === 0) return "it has no variations";
  return `it has ${variations
    .map(
      (each) =>
        `${each.label}: ${each.options.map((option) => `${option.slug}`).join(", ")} (\`${each.key}\`)`,
    )
    .join("; ")}`;
}

/**
 * 65k: each recipe row's `variation` checked against its recipe and stored
 * in one form — `picks` as an object of set or line key → option or side
 * slug, however it arrived (the `?pick=` text is read against the recipe).
 * A pick the recipe does not have is refused (`validation`, naming what it
 * has), or with `force` kept as given and said — the plan page's Save
 * writes back rows a recipe edit has made stale. An empty variation is
 * dropped. Group rows never carry one (the schema refuses it).
 */
export async function checkVariations(
  ctx: CurationContext,
  items: GroupItem[],
  force: boolean,
): Promise<{ items: GroupItem[]; warnings: string[] }> {
  const warnings: string[] = [];
  const recipes = new Map<string, Recipe | null>();
  const out: GroupItem[] = [];
  for (const [index, item] of items.entries()) {
    if (item.variation === undefined || item.recipe === undefined) {
      out.push(item);
      continue;
    }
    const { variation: _dropped, ...bare } = item;
    void _dropped;
    const raw = item.variation.picks as
      Record<string, string> | string | undefined;
    const rawFills = item.variation.fills ?? {};
    const label = item.variation.label?.trim() ?? "";
    const noPicks =
      raw === undefined ||
      (typeof raw === "string"
        ? raw.trim() === ""
        : Object.keys(raw).length === 0);
    const noFills = Object.keys(rawFills).length === 0;
    /* The row as it goes: only the parts it has. */
    const shaped = (picks: Picks, fills: Record<string, string>) => {
      const variation = {
        ...(Object.keys(picks).length > 0 ? { picks } : {}),
        ...(Object.keys(fills).length > 0 ? { fills } : {}),
        ...(label ? { label } : {}),
      };
      return (
        Object.keys(variation).length > 0 ? { ...bare, variation } : bare
      ) as GroupItem;
    };
    if (noPicks && noFills) {
      out.push(shaped({}, {}));
      continue;
    }
    if (!recipes.has(item.recipe)) {
      recipes.set(
        item.recipe,
        await readContentFileOrNull<Recipe, RecipeEntryValue, RecipeEntryKey>({
          config: recipeContentConfig,
          slug: item.recipe,
          contentDirectory: ctx.contentDirectory,
        }),
      );
    }
    const recipe = recipes.get(item.recipe);
    if (!recipe) {
      /* An unknown recipe was already refused or, forced, warned about. */
      const picks =
        typeof raw === "string" ? parseItemPicks(raw) : { ...(raw ?? {}) };
      out.push(shaped(picks, cleanFills(rawFills)));
      continue;
    }
    const choices = readVariations(recipe);
    const variations = variationsOf(choices);
    let picks: Record<string, string> = {};
    let unknown: string[] = [];
    if (noPicks) {
      /* Fills alone. */
    } else if (typeof raw === "string") {
      picks = parsePickParam(raw, choices);
      unknown = unknownPickParts(raw, choices);
      /* `all` is the page's, never a row's: a row cooks one path. */
      for (const [key, slug] of Object.entries(picks)) {
        if (slug === "all") {
          delete picks[key];
          if (!unknown.includes(`${key}:all`)) unknown.push(`${key}:all`);
        }
      }
    } else if (raw !== undefined) {
      const checked = checkPicks(variations, raw);
      picks = checked.known;
      unknown = checked.stale;
    }
    /* 65k2: fills by the recipe's fill-ins; a value the default is none. */
    const filled = checkFills(choices.fills ?? [], rawFills);
    let fills = filled.known;
    const problems = [
      ...unknown.map((part) => `"${part}"`),
      ...filled.stale.map((key) => `a fill-in "${key}"`),
    ];
    if (problems.length > 0) {
      const has = [
        describeVariations(variations),
        ...(choices.fills?.length
          ? [
              `its fill-ins are ${choices.fills
                .map((def) => `\`${def.key}\` (${def.default})`)
                .join(", ")}`,
            ]
          : []),
      ].join("; ");
      const message = `items.${index}.variation: ${recipe.name} has no ${problems.join(", ")} — ${has}`;
      if (!force) {
        throw new ValidationError(message, [
          { path: `items.${index}.variation`, message },
        ]);
      }
      warnings.push(`${message}. Kept as given (force).`);
      /* Kept as given: the row reads the recipe as written for these. */
      if (typeof raw === "string") picks = { ...picks, ...keptParts(unknown) };
      else if (raw !== undefined && unknown.length > 0) picks = { ...raw };
      fills = { ...fills, ...pickKeys(cleanFills(rawFills), filled.stale) };
    }
    out.push(shaped(picks, fills));
  }
  return { items: out, warnings };
}

/** A row's fill values cleaned, blanks dropped (65k2). */
function cleanFills(fills: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fills)) {
    const clean = cleanFillValue(value);
    if (clean) out[key] = clean;
  }
  return out;
}

function pickKeys(
  record: Record<string, string>,
  keys: readonly string[],
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => keys.includes(key)),
  );
}

/**
 * 65k: forced `?pick=` text's parts the recipe lacks, kept as a record —
 * `key:slug` as itself, a bare "cashews" under `unknown` (`unknown-2`, …)
 * — so "Kept as given" is true and the row says what it no longer finds.
 */
function keptParts(parts: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of parts) {
    const colon = part.indexOf(":");
    if (colon > 0 && colon < part.length - 1) {
      out[part.slice(0, colon)] = part.slice(colon + 1);
      continue;
    }
    let key = "unknown";
    for (let n = 2; out[key] !== undefined; n++) key = `unknown-${n}`;
    out[key] = part;
  }
  return out;
}

/**
 * The cycle half of `checkItems`, on its own (epic 31): no item may be the
 * group itself, and no sub-group may already contain it. Unknown sub-groups are
 * not this function's business — they have nothing to walk. The browser group
 * form (`actions/groups.ts`) runs it before the generic write, since its "Add
 * group" rows can name any group.
 */
export async function assertNoGroupCycle(
  ctx: CurationContext,
  slug: string,
  items: ReadonlyArray<{ group?: string }>,
): Promise<void> {
  if (items.some((item) => item.group === slug)) {
    throw new GroupCycleError([slug, slug]);
  }
  const subgroups = [
    ...new Set(
      items
        .map((item) => item.group)
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  if (subgroups.length > 0) await assertNoCycle(ctx, slug, subgroups);
}

/**
 * Walk down from each sub-group being added and refuse to arrive back at the
 * group doing the adding.
 *
 * Depth-first over the *data files* rather than over an index, because the
 * write that is being validated has not happened yet and because this runs
 * from the CLI and the MCP server, where no cached read may be called (T5).
 * The visited set is what makes it terminate on a content directory that
 * already contains a cycle — hand-edited, or written by an older build — and
 * the depth cap is what keeps a legitimate but absurd chain out.
 *
 * The path it reports reads outermost-first and closes on itself:
 * `["b", "a", "b"]` is "b would contain a, which already contains b".
 */
async function assertNoCycle(
  ctx: CurationContext,
  slug: string,
  subgroups: string[],
): Promise<void> {
  const visited = new Set<string>();

  const walk = async (current: string, path: string[]): Promise<void> => {
    if (path.length >= MAX_GROUP_DEPTH) {
      throw new GroupCycleError(
        [slug, ...path],
        `Groups may not nest deeper than ${MAX_GROUP_DEPTH}: ${[slug, ...path].join(" → ")}.`,
      );
    }
    visited.add(current);
    const group = await readGroup(ctx, current);
    for (const item of group?.items ?? []) {
      if (!item.group) continue;
      if (item.group === slug) {
        throw new GroupCycleError([slug, ...path, slug]);
      }
      if (visited.has(item.group)) continue;
      await walk(item.group, [...path, item.group]);
    }
  };

  for (const subgroup of subgroups) {
    if (visited.has(subgroup)) continue;
    await walk(subgroup, [subgroup]);
  }
}

export async function createGroup(
  ctx: CurationContext,
  raw: unknown,
  {
    force = false,
    reuseFormerSlug,
  }: {
    force?: boolean;
    /**
     * Take a slug another group was renamed away from (its old links then
     * open this one); refused with `slug_conflict` without it.
     */
    reuseFormerSlug?: boolean;
  } = {},
): Promise<GroupWriteResult> {
  const input = parseInput(GroupInputSchema, raw);
  const date = input.date ?? Date.now();
  const slug = proposeSlug(
    input.slug || createDefaultGroupSlug({ name: input.name, date }),
  );
  if (!slug) {
    throw new ValidationError(
      `Could not derive a slug from name "${input.name}" — pass an explicit slug.`,
    );
  }
  const listed = toGroupItems(input.items);
  /* 58e1 (D10): every \`from\` names a cook of the plan. */
  checkPlanLinks(listed);
  const warnings = await checkItems(ctx, slug, listed, force);
  /* 65k: each row's variation, read against its recipe. */
  const checked = await checkVariations(ctx, listed, force);
  const items = checked.items;
  warnings.push(...checked.warnings);

  /*
   * Fetched here, as `buildRecipeWrite` fetches a recipe's (26d): the status and
   * type checks run, and the name stored is the checked, extension-bearing one
   * the `File` carries — the name written. A bad URL throws `ImportError` before
   * anything touches disk. `imageImportUrl` itself never lands on disk: it is an
   * input-only key, and `data` is what gets written.
   */
  const imageFile = input.imageImportUrl
    ? await fetchImageFilePaced(input.imageImportUrl)
    : undefined;
  const image = imageFile?.name;
  const imageWarning =
    imageFile && largeImageWarning(imageFile.size, input.imageImportUrl);
  if (imageWarning) warnings.push(imageWarning);

  /*
   * Resolved here, exactly as the recipe seat does it (`seatTags`), so the
   * two carriers of one vocabulary cannot disagree about what counts as the
   * same term: slugs only, a new one's record in this write's commit (slug
   * refs). Spread only when something survives, so an untagged group's data
   * file is byte-identical to what it was before 24b.
   */
  const seat = await seatTags(ctx, input.tags ?? []);
  const tags = seat.tags ?? [];

  const data: Group = {
    name: input.name,
    date,
    kind: input.kind,
    ...(input.description ? { description: input.description } : {}),
    ...(image ? { image } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    items,
  };

  const result = await createContent<Group, GroupEntryValue, GroupEntryKey>({
    config: groupContentConfig,
    slug,
    data,
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage: `Create group: ${slug}`,
    ...(seat.alongside ? { alongside: seat.alongside } : {}),
    ...(reuseFormerSlug ? { reuseFormerSlug: true } : {}),
    /*
     * Only when an URL was given. Declaring the field with nothing in it would
     * ask `processUploadChanges` to carry a file forward that does not exist —
     * the same reason `buildRecipeData`'s curation twin declares `image` and
     * nothing else.
     */
    ...(imageFile ? { uploads: { image: { file: imageFile } } } : {}),
  });
  ctx.onWrite?.({
    contentType: groupContentConfig.contentType,
    kind: "create",
    result,
    slug,
  });

  return {
    slug,
    date,
    path: groupPath(ctx, slug),
    url: groupUrl(slug),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

/**
 * Rename, retitle, re-describe, re-picture — everything about a group except
 * its items (D4).
 *
 * Modelled on `updateRecipe` rather than on `writeItems`, because this is the
 * one group write that may *move* the slug: `writeItems` always writes the same
 * slug back and so needs neither a conflict pre-check nor a `previousSlug`.
 * Both are here for the same reasons they are there — `updateContent` has no
 * conflict guard of its own, so a rename onto an occupied directory would fail
 * as a raw `ENOTEMPTY` after the uploads had already been processed; and the
 * old URL is a page that now 404s, which only the event can tell a cache.
 *
 * The featured→group reference follows the rename on its own: `group` is a
 * scalar `dataField` on `featuredRecipeContentConfig`, so `updateDependents`
 * rewrites every feature pointing at the old slug. That is engine behaviour,
 * pinned here by a test rather than re-implemented.
 */
export async function updateGroup(
  ctx: CurationContext,
  currentSlug: string,
  rawPatch: unknown,
  {
    reuseFormerSlug,
  }: {
    /** A rename onto another group's former slug: see `createGroup`. */
    reuseFormerSlug?: boolean;
  } = {},
): Promise<GroupWriteResult> {
  const patch = parseInput(GroupPatchSchema, rawPatch);
  await requireGroup(ctx, currentSlug);
  /* The picture first (the network, never under the lock), then the read, the
   * patch and the write in one lock scope, as `setItems`: a patch laid over
   * the record as it was before the wait would put back the items, tags or
   * links another write had just changed. */
  const imageFile = patch.imageImportUrl
    ? await fetchImageFilePaced(patch.imageImportUrl)
    : undefined;
  return withWriteLock(
    ctx.contentDirectory,
    `update group ${currentSlug}`,
    () =>
      updateGroupLocked(ctx, currentSlug, patch, imageFile, reuseFormerSlug),
  );
}

async function updateGroupLocked(
  ctx: CurationContext,
  currentSlug: string,
  patch: z.infer<typeof GroupPatchSchema>,
  imageFile: File | undefined,
  reuseFormerSlug: boolean | undefined,
): Promise<GroupWriteResult> {
  const current = await requireGroup(ctx, currentSlug);

  const slug = keepOrProposeSlug(patch.slug, currentSlug);
  if (!slug) {
    throw new ValidationError(`"${patch.slug}" does not slugify to anything.`);
  }
  if (slug !== currentSlug && (await groupStoredAt(ctx, slug))) {
    throw new SlugConflictError(slug);
  }

  const date = patch.date ?? current.date ?? Date.now();

  /*
   * Spread the record that is on disk, so every key this patch does not name —
   * `items` above all — survives verbatim. `null` clears, `undefined` leaves
   * alone; the same contract `buildRecipeWrite` states for recipes.
   */
  const data: Group = { ...current, date };
  if (patch.name !== undefined) data.name = patch.name;
  if (patch.kind !== undefined) data.kind = patch.kind;
  if (patch.description === null) delete data.description;
  else if (patch.description !== undefined) {
    data.description = patch.description;
  }

  /* `null` clears, an array replaces, `undefined` leaves alone — the contract
   * `buildRecipeWrite` states for a recipe's tags, restated for a group's. */
  const seat = await seatTags(ctx, patch.tags);
  if (seat.tags === null) {
    delete data.tags;
  } else if (seat.tags !== undefined) {
    if (seat.tags.length > 0) data.tags = seat.tags;
    else delete data.tags;
  }

  const imageWarning =
    imageFile &&
    largeImageWarning(imageFile.size, patch.imageImportUrl ?? undefined);
  const image = imageFile
    ? imageFile.name
    : patch.imageImportUrl === null
      ? undefined
      : current.image;
  if (image) data.image = image;
  else delete data.image;

  /* Never on disk: input-only keys, and the slug, which is the directory name. */
  delete data.slug;
  delete data.imageImportUrl;

  const uploads: Record<string, UploadSpec> = {
    image: {
      file: imageFile,
      clearFile: patch.imageImportUrl === null,
      existingFile: current.image,
    },
  };

  const result = await updateContent<Group, GroupEntryValue, GroupEntryKey>({
    config: groupContentConfig,
    slug,
    currentSlug,
    currentIndexKey: [current.date, currentSlug],
    data,
    uploads,
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage: `Update group: ${slug}`,
    onRename: followPlanRename,
    ...(seat.alongside ? { alongside: seat.alongside } : {}),
    ...(reuseFormerSlug ? { reuseFormerSlug: true } : {}),
    ...batchOptions(ctx),
  });
  collectBatch(ctx, result);
  ctx.onWrite?.({
    contentType: groupContentConfig.contentType,
    kind: "update",
    result,
    slug,
    /* Only on a real rename: the old URL is a page that now 404s. */
    ...(slug !== currentSlug ? { previousSlug: currentSlug } : {}),
  });

  return {
    slug,
    date,
    path: groupPath(ctx, slug),
    url: groupUrl(slug),
    ...(imageWarning ? { warnings: [imageWarning] } : {}),
  };
}

/** One write seat for every item mutation, so the index key handling is stated once. */
async function writeItems(
  ctx: CurationContext,
  slug: string,
  current: Group,
  items: GroupItem[],
  warnings: string[],
  commitMessage: string,
): Promise<GroupWriteResult> {
  const result = await updateContent<Group, GroupEntryValue, GroupEntryKey>({
    config: groupContentConfig,
    slug,
    currentSlug: slug,
    currentIndexKey: [current.date, slug],
    data: { ...current, items },
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage,
  });
  /*
   * Every item mutation lands here — `setItems`, `addItem`, `removeItem` — so
   * one hook covers all three. Never a rename: this seat writes the same slug
   * back, which is why there is no `previousSlug`.
   */
  ctx.onWrite?.({
    contentType: groupContentConfig.contentType,
    kind: "update",
    result,
    slug,
  });
  return {
    slug,
    date: current.date,
    path: groupPath(ctx, slug),
    url: groupUrl(slug),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

export async function setItems(
  ctx: CurationContext,
  slug: string,
  rawItems: unknown,
  {
    force = false,
    unchanged,
    changedMessage = "The group's items changed since they were read.",
  }: {
    force?: boolean;
    /**
     * The plan page's check (43p1): `false` for the stored items means they
     * are not the ones the caller's list was made over, and nothing is
     * written — a `validation` error saying `changedMessage`.
     */
    unchanged?: (current: readonly GroupItem[]) => boolean;
    changedMessage?: string;
  } = {},
): Promise<GroupWriteResult> {
  const parsed = parseInput(z.array(GroupItemInputSchema), rawItems);
  const items = toGroupItems(parsed);
  checkPlanLinks(items);
  /*
   * The read, the `unchanged` guard, the checks and the write in one lock
   * scope (65j review): a write that lands between the read and the write —
   * an agent's `group_add_item`, a rename's link rewrite — would otherwise
   * pass the guard and be overwritten. Re-entrant, so `updateContent`'s own
   * lock inside `writeItems` nests.
   */
  return withWriteLock(
    ctx.contentDirectory,
    `set items on group ${slug}`,
    async () => {
      const current = await requireGroup(ctx, slug);
      if (unchanged && !unchanged(current.items ?? [])) {
        throw new ValidationError(changedMessage);
      }
      const warnings = await checkItems(ctx, slug, items, force);
      /* 65k: each row's variation, read against its recipe. */
      const checked = await checkVariations(ctx, items, force);
      warnings.push(...checked.warnings);
      return writeItems(
        ctx,
        slug,
        current,
        checked.items,
        warnings,
        `Set items on group: ${slug}`,
      );
    },
  );
}

/**
 * How a commit message and a `not_found` name the thing an item points at:
 * `first-recipe`, or `group week-of-may-4`.
 *
 * The recipe form is bare because it is what every message said before 23c and
 * the history is worth not churning; the group form is qualified because
 * "Remove week-of-may-4 from group: spring-menus" would not say which of the
 * two kinds of row went.
 */
function describeRef(ref: GroupItemRef): string {
  return ref.group !== undefined ? `group ${ref.group}` : ref.recipe;
}

/** What `addItem` takes besides the ref. */
export interface AddItemOptions {
  label?: string;
  note?: string;
  scale?: string;
  /**
   * 65k: the row's variation — `{picks}`, an object of key → slug or the
   * recipe page's `?pick=` text; stored as the object.
   */
  variation?: {
    picks?: Record<string, string> | string;
    /** 65k2: fill-in key → this row's value. */
    fills?: Record<string, string>;
    /** 65k2: the batch's own name. */
    label?: string;
  };
  force?: boolean;
  /** 58e1 (D10): a whole-day plan's row — its day, meal, portions, cook id and the cook it eats from. */
  day?: number;
  meal?: string;
  portions?: number;
  cook?: string;
  from?: string;
}

/**
 * Append one item.
 *
 * Duplicates are allowed and deliberate: a meal plan that cooks the same thing
 * Monday and Thursday is two items with two labels, and `groupsByRecipe` folds
 * one "Appears in" entry per *item* precisely so both labels survive.
 */
export async function addItem(
  ctx: CurationContext,
  slug: string,
  ref: GroupItemRef,
  {
    label,
    note,
    scale,
    variation,
    force = false,
    ...plan
  }: AddItemOptions = {},
): Promise<GroupWriteResult> {
  /*
   * Through the item schema, so `scale` (epic 32, D4) is validated — and
   * refused on a sub-group row — by the one rule every other write path uses.
   * The schema keeps the ref keys optional (its XOR is a refine), so the
   * result is asserted back to the union it has just been checked to be.
   * 58e1: a day plan's five fields too, and the new row's `cook` / `from`
   * checked against the plan's (`checkPlanLinks`, below).
   */
  const item = parseInput(GroupItemObjectSchema, {
    ...ref,
    ...(label ? { label } : {}),
    ...(note ? { note } : {}),
    ...(scale ? { scale } : {}),
    ...(variation !== undefined ? { variation } : {}),
    ...(plan.day !== undefined ? { day: plan.day } : {}),
    ...(plan.meal !== undefined ? { meal: plan.meal } : {}),
    ...(plan.portions !== undefined ? { portions: plan.portions } : {}),
    ...(plan.cook !== undefined ? { cook: plan.cook } : {}),
    ...(plan.from !== undefined ? { from: plan.from } : {}),
  }) as GroupItem;
  /* Read and write in one lock scope, as `setItems` (65j review). */
  return withWriteLock(
    ctx.contentDirectory,
    `add to group ${slug}`,
    async () => {
      const current = await requireGroup(ctx, slug);
      checkPlanLinks([...(current.items ?? []), item]);
      const warnings = await checkItems(ctx, slug, [item], force);
      /* 65k: the row's variation, read against its recipe. */
      const checked = await checkVariations(ctx, [item], force);
      warnings.push(...checked.warnings);
      const next = [...(current.items ?? []), ...checked.items];
      return writeItems(
        ctx,
        slug,
        current,
        next,
        warnings,
        `Add ${describeRef(ref)} to group: ${slug}`,
      );
    },
  );
}

/** Removes *every* row naming that target — the inverse of `addItem`'s duplicates. */
export async function removeItem(
  ctx: CurationContext,
  slug: string,
  ref: GroupItemRef,
  options: { variation?: { picks?: Record<string, string> | string } } = {},
): Promise<GroupWriteResult> {
  /* Read and write in one lock scope, as `setItems`: two dishes taken off at
   * once would otherwise each put the other back. */
  return withWriteLock(ctx.contentDirectory, `remove from group ${slug}`, () =>
    removeItemLocked(ctx, slug, ref, options),
  );
}

async function removeItemLocked(
  ctx: CurationContext,
  slug: string,
  ref: GroupItemRef,
  options: { variation?: { picks?: Record<string, string> | string } },
): Promise<GroupWriteResult> {
  const current = await requireGroup(ctx, slug);
  const wanted = options.variation?.picks;
  if (wanted !== undefined && ref.group !== undefined) {
    throw new ValidationError(
      "`variation` names a recipe row's pick; a group row has none",
    );
  }
  /*
   * Matched on the *same* key the ref names, so removing a recipe leaves a
   * sub-group of the same slug alone and vice versa — the two namespaces are
   * separate and a group may legitimately be in both. 65k: with a
   * `variation`, only the rows of the recipe that pick it — "the pistachio
   * batch", not every batch.
   */
  const kept = (current.items ?? []).filter((item) =>
    ref.group !== undefined
      ? item.group !== ref.group
      : item.recipe !== ref.recipe ||
        (wanted !== undefined && !picksMatch(item.variation?.picks, wanted)),
  );
  if (wanted !== undefined && kept.length === (current.items ?? []).length) {
    const rows = (current.items ?? [])
      .filter((item) => item.recipe === ref.recipe)
      .map((item) => formatItemPicks(item.variation?.picks) || "as written");
    if (rows.length > 0) {
      throw new NotFoundError(
        `Group "${slug}" has no row of ${ref.recipe} picking ${
          typeof wanted === "string" ? wanted : formatItemPicks(wanted)
        }; its rows of it pick: ${rows.join("; ")}`,
        slug,
      );
    }
  }
  /* 58e1 (D10): a row that ate from a cook taken off is its own row again. */
  const items = withoutDanglingFrom(kept);
  if (items.length === (current.items ?? []).length) {
    throw new NotFoundError(
      `Group "${slug}" has no item for ${describeRef(ref)}`,
      slug,
    );
  }
  return writeItems(
    ctx,
    slug,
    current,
    items,
    [],
    `Remove ${describeRef(ref)} from group: ${slug}`,
  );
}

/**
 * 65k: does a row's picks hold `wanted` — every `key:slug` it names, or,
 * for a bare slug ("pistachios"), any pick of that option or side?
 */
export function picksMatch(
  picks: Record<string, string> | undefined,
  wanted: Record<string, string> | string,
): boolean {
  const have = picks ?? {};
  const parts =
    typeof wanted === "string"
      ? wanted
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean)
      : Object.entries(wanted).map(([key, value]) => `${key}:${value}`);
  if (parts.length === 0) return Object.keys(have).length === 0;
  return parts.every((part) => {
    const colon = part.indexOf(":");
    if (colon < 0) return Object.values(have).includes(part);
    return have[part.slice(0, colon)] === part.slice(colon + 1);
  });
}

export interface GroupDeleteResult {
  slug: string;
  deleted: true;
  /** Featured entries of the group, taken off the strip (epic 32, D1). */
  unfeatured: string[];
}

/**
 * Delete a group, and take its featured entries off the strip (epic 32, D1):
 * a feature of nothing is the nameless card `feature` refuses to make. Group
 * items naming it stay, shown as missing (T31) — a plan row is a legitimate
 * dangling state; a feature is not.
 *
 * What the cooked log says of it goes too (72a, 72b): its ticks are let go and
 * its answers deleted, or a new plan at its slug would open with them. One
 * commit, whole or not at all, so `git_revert` brings all of it back.
 */
export async function deleteGroup(
  ctx: CurationContext,
  slug: string,
): Promise<GroupDeleteResult> {
  const unfeatured = await withBatchCommit(
    ctx,
    `Delete group: ${slug}`,
    async (batchCtx) => {
      const current = await requireGroup(ctx, slug);
      const result = await deleteContent<Group, GroupEntryValue, GroupEntryKey>(
        {
          config: groupContentConfig,
          slug,
          indexKey: [current.date, slug],
          contentDirectory: ctx.contentDirectory,
          author: ctx.author,
          ...batchOptions(batchCtx),
        },
      );
      collectBatch(batchCtx, result);
      ctx.onWrite?.({
        contentType: groupContentConfig.contentType,
        kind: "delete",
        result,
        slug,
      });
      const features = await unfeatureTarget(batchCtx, { group: slug });
      const plans = [slug, ...(current.formerSlugs ?? [])];
      await untickCooked(batchCtx, { plans });
      await forgetLookBack(batchCtx, plans);
      return features;
    },
    { whole: true },
  );
  return { slug, deleted: true, unfeatured };
}
