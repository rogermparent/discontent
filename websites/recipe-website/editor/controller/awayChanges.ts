/**
 * The changes a device kept while this editor was out of reach, made now
 * (`docs/away-changes.md`): `POST /api/outbox`'s work. Each goes through the
 * seat its button uses, one commit each, and is answered on its own, so one
 * that can't be made holds up nothing.
 *
 * **Once each.** A device sends again when it never heard the answer. A
 * change's id names what it writes (a shopping line's id, a cooked entry's
 * file, a link batch's record, an edit's commit), and a recipe already on a
 * plan is not added again. One request at a time (`inTurn`): a second sending
 * never overtakes the first.
 *
 * **Clashes lose nothing.** What has been renamed since is followed. A
 * shopping list deleted since gives way to the main one, and the answer says
 * so. A change whose recipe or plan is gone is refused with the reason, and
 * the device keeps it for the person, and so is an edit to a line that was
 * changed at home too (`awayEdit.ts`).
 */
import { z } from "zod";
import { sharedLink } from "@/pwa/shareTarget";
import { listFromLink } from "recipe-website-common/util/listLink";
import {
  AWAY_CHANGES_MAX,
  SHARE_PART_MAX,
  type AwayResult,
} from "recipe-website-common/util/awayChanges";
import { cookedDayText } from "recipe-website-common/util/cookedEntry";
import { groupHasRecipe } from "recipe-website-common/util/groupChoices";
import {
  MAIN_SHOPPING_LIST,
  MAIN_SHOPPING_LIST_NAME,
  shoppingListHref,
} from "recipe-website-common/util/shoppingLists";
import { movedGroupSlug, movedRecipeSlug } from "./formerSlugs";
import { saveAwayEdit } from "./awayEdit";
import { jobsDirectory } from "./jobs/location";
import { startLinkBatch } from "./linkBatch";
import { isChangeId } from "./curation/committedBefore";
import type { CurationContext } from "./curation/context";
import { addCookedOnce } from "./curation/cookedOnce";
import {
  NotFoundError,
  toErrorObject,
  type CurationErrorCode,
} from "./curation/errors";
import { addItem, getGroup } from "./curation/groups";
import { getRecipe } from "./curation/recipes";
import { listLinkBatches, type LinkBatch } from "./curation/linkBatchStore";
import { parseInput } from "./curation/schema";
import { addToShopping, resolveShoppingList } from "./curation/shopping";

const Id = z.string().refine(isChangeId, "Not a change's id");
const Slug = z.string().min(1).max(300);
const Part = z.string().max(SHARE_PART_MAX).optional();

/** What only the device reads (most names, an edit's draft) is dropped here. */
const ChangeSchema = z.object({
  id: Id,
  change: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("list"),
      list: z.string().min(1).max(100),
      listName: z.string().max(200),
      recipe: Slug.optional(),
      group: Slug.optional(),
      items: z.array(z.string().min(1)).min(1).optional(),
      name: z.string().max(1000).optional(),
      scale: z.unknown().optional(),
      picks: z.unknown().optional(),
      fills: z.unknown().optional(),
    }),
    z.object({ kind: z.literal("plan"), group: Slug, recipe: Slug }),
    z.object({ kind: z.literal("share"), title: Part, text: Part, url: Part }),
    z.object({
      kind: z.literal("made"),
      recipe: Slug,
      date: z.string(),
      note: z.string().optional(),
      minutes: z.number().optional(),
    }),
    z.object({
      kind: z.literal("edit"),
      recipe: Slug,
      name: z.string().max(1000).optional(),
      base: z.record(z.string(), z.unknown()),
      form: z.array(z.tuple([z.string(), z.string()])).max(10_000),
    }),
  ]),
});
type Sent = z.infer<typeof ChangeSchema>;
type Of<K extends Sent["change"]["kind"]> = Extract<
  Sent["change"],
  { kind: K }
>;
type Done = Omit<Extract<AwayResult, { state: "done" }>, "id" | "state">;

export const AwayChangesSchema = z.strictObject({
  changes: z.array(z.unknown()).min(1).max(AWAY_CHANGES_MAX),
});

/** Nothing is wrong with the change: the editor could not write just now. */
const LATER: ReadonlySet<CurationErrorCode> = new Set([
  "busy",
  "git_conflict",
  "dirty_tree",
  "not_a_repo",
  "no_git_identity",
  "internal",
]);

/** A refusal in this module's own words. */
class Refused extends Error {}

/** Gone, and not merely unreadable just now. */
function missing(error: unknown): undefined {
  if (error instanceof NotFoundError) return undefined;
  throw error;
}

async function recipeNow(ctx: CurationContext, slug: string) {
  const read = (at?: string) =>
    at ? getRecipe(ctx, at).catch(missing) : undefined;
  const found =
    (await read(slug)) ?? (await read(await movedRecipeSlug(ctx, slug)));
  if (!found) throw new Refused("The recipe has been deleted.");
  return { slug: found.slug, name: found.recipe.name };
}

async function planNow(ctx: CurationContext, slug: string) {
  const read = (at?: string) =>
    at ? getGroup(ctx, at).catch(missing) : undefined;
  const found =
    (await read(slug)) ?? (await read(await movedGroupSlug(ctx, slug)));
  if (!found) throw new Refused("The plan has been deleted.");
  const { name, items } = found.group;
  return { slug: found.slug, name, items };
}

/** The list it was meant for, or the main one when that is gone. */
async function listNow(ctx: CurationContext, id: string) {
  const main = { id: MAIN_SHOPPING_LIST, name: MAIN_SHOPPING_LIST_NAME };
  if (id === MAIN_SHOPPING_LIST) return { ...main, gone: false };
  const record = (await resolveShoppingList(ctx, id).catch(missing))?.record;
  return record && !record.archived
    ? { id: record.id, name: record.name, gone: false }
    : { ...main, gone: true };
}

/** "Drinks for a party: 8 things". */
function linesText(what: string | undefined, count: number): string {
  const things = count === 1 ? "1 thing" : `${count} things`;
  return what ? `${what}: ${things}` : things;
}

async function addList(
  ctx: CurationContext,
  id: string,
  change: Of<"list">,
): Promise<Done> {
  const { items } = change;
  const what = items
    ? { name: linesText(change.name, items.length), slug: "" }
    : change.recipe
      ? await recipeNow(ctx, change.recipe)
      : await planNow(ctx, change.group ?? "");
  const list = await listNow(ctx, change.list);
  const { warnings } = await addToShopping(
    ctx,
    {
      ...(items
        ? { items }
        : change.recipe
          ? { recipe: what.slug }
          : { group: what.slug }),
      ...(change.scale !== undefined ? { scale: change.scale } : {}),
      ...(change.picks !== undefined ? { picks: change.picks } : {}),
      ...(change.fills !== undefined ? { fills: change.fills } : {}),
      list: list.id,
    },
    { change: id },
  );
  const said = list.gone
    ? `${what.name} went on ${list.name}, since ${JSON.stringify(change.listName)} has been deleted.`
    : `${what.name} ${items && items.length > 1 ? "are" : "is"} on ${list.name}.`;
  return {
    said: [said, ...(warnings ?? [])].join(" "),
    href:
      list.id === MAIN_SHOPPING_LIST ? "/shopping" : shoppingListHref(list.id),
  };
}

async function addPlan(
  ctx: CurationContext,
  change: Of<"plan">,
): Promise<Done> {
  const recipe = await recipeNow(ctx, change.recipe);
  const plan = await planNow(ctx, change.group);
  const href = `/group/${plan.slug}`;
  if (groupHasRecipe(plan.items, recipe.slug)) {
    return { said: `${recipe.name} is already in ${plan.name}.`, href };
  }
  await addItem(ctx, plan.slug, { recipe: recipe.slug });
  return { said: `${recipe.name} is in ${plan.name}.`, href };
}

async function logMade(
  ctx: CurationContext,
  id: string,
  change: Of<"made">,
): Promise<Done> {
  const recipe = await recipeNow(ctx, change.recipe);
  await addCookedOnce(ctx, {
    id,
    recipe: recipe.slug,
    date: change.date,
    ...(change.note ? { note: change.note } : {}),
    ...(change.minutes ? { minutes: change.minutes } : {}),
  });
  return {
    said: `${recipe.name} is logged for ${cookedDayText(change.date)}.`,
    href: `/recipe/${recipe.slug}`,
  };
}

/**
 * The shared links, as one batch of the "Import several links" page: a page
 * with its own recipe data is saved, and anything else waits there. No model
 * reads one, since nobody is there to choose it.
 */
async function importShares(
  ctx: CurationContext,
  shares: readonly { id: string; link: string }[],
): Promise<{ results: AwayResult[]; running?: Promise<void> }> {
  const dir = jobsDirectory();
  const batches = await listLinkBatches(dir, ctx.contentDirectory);
  const inBatch = new Map<string, LinkBatch>();
  const add = (batch: LinkBatch) => {
    for (const change of batch.changes ?? []) inBatch.set(change, batch);
  };
  batches.forEach(add);
  const fresh = shares.filter(({ id }) => !inBatch.has(id));
  let running: Promise<void> | undefined;
  if (fresh.length > 0) {
    const started = await startLinkBatch(
      ctx,
      {
        links: fresh.map(({ link }) => link),
        llm: "off",
        changes: fresh.map(({ id }) => id),
      },
      { dir },
    );
    running = started.running;
    add(started.batch);
  }
  return {
    results: shares.map(({ id, link }) => {
      const batch = inBatch.get(id);
      const site = new URL(link).hostname.replace(/^www\./, "");
      const have = batch?.items.find(
        ({ url, state }) => url === link && state === "existing",
      );
      return have
        ? {
            id,
            state: "done",
            said: `You already have the recipe you shared from ${site}.`,
            href: `/recipe/${have.slug}`,
          }
        : {
            id,
            state: "done",
            said: `The link you shared from ${site} is being imported.`,
            href: `/import/batch/${batch?.id}`,
          };
    }),
    ...(running ? { running } : {}),
  };
}

function failed(id: string, error: unknown): AwayResult {
  if (error instanceof Refused) {
    return { id, state: "refused", why: error.message };
  }
  const { code, message, issues } = toErrorObject(error).error;
  if (LATER.has(code)) return { id, state: "later" };
  return { id, state: "refused", why: issues?.[0]?.message ?? message };
}

interface TurnGlobal {
  __discontentAwayChanges?: Promise<unknown>;
}

function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const global = globalThis as TurnGlobal;
  const next = (global.__discontentAwayChanges ?? Promise.resolve()).then(run);
  global.__discontentAwayChanges = next.catch(() => undefined);
  return next;
}

/**
 * Make each change, in the order sent. `running` is the import of what was
 * shared, which goes on after the answer (`after()`).
 */
export async function makeAwayChanges(
  ctx: CurationContext,
  raw: unknown,
): Promise<{ results: AwayResult[]; running?: Promise<void> }> {
  const { changes } = parseInput(AwayChangesSchema, raw);
  return inTurn(async () => {
    const results: AwayResult[] = [];
    const shares: { id: string; link: string }[] = [];
    for (const each of changes) {
      const id = z.object({ id: Id }).safeParse(each).data?.id;
      if (!id) continue;
      const parsed = ChangeSchema.safeParse(each);
      if (!parsed.success) {
        results.push({ id, state: "refused", why: "This can't be read." });
        continue;
      }
      const { change } = parsed.data;
      try {
        if (change.kind === "share") {
          const link = sharedLink(change);
          if (!link) throw new Refused("There is no link in it to import.");
          /* Its row then has "Open it": the lines are picked by a person. */
          if (listFromLink(link)) {
            throw new Refused(
              "It’s a shopping list. Open it to pick what goes on yours.",
            );
          }
          shares.push({ id, link });
          continue;
        }
        if (change.kind === "edit") {
          results.push({
            id,
            ...(await saveAwayEdit(
              ctx,
              id,
              change,
              async () => (await recipeNow(ctx, change.recipe)).slug,
            )),
          });
          continue;
        }
        const done =
          change.kind === "list"
            ? await addList(ctx, id, change)
            : change.kind === "plan"
              ? await addPlan(ctx, change)
              : await logMade(ctx, id, change);
        results.push({ id, state: "done", ...done });
      } catch (error) {
        results.push(failed(id, error));
      }
    }
    if (shares.length === 0) return { results };
    try {
      const imported = await importShares(ctx, shares);
      return { ...imported, results: [...results, ...imported.results] };
    } catch (error) {
      return {
        results: [...results, ...shares.map(({ id }) => failed(id, error))],
      };
    }
  });
}
