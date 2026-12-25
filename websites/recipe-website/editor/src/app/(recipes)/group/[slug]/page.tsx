import { groupMovedOrNotFound } from "../../formerSlugRedirect";
import { getGroupBySlug } from "recipe-website-common/controller/data/readGroups";
import { resolveGroupItems } from "recipe-website-common/controller/data/resolveGroupItems";
import GroupDetailPage from "recipe-website-common/components/GroupDetailPage";
import type { ResolvedGroupItem } from "recipe-website-common/components/GroupDetailPage";
import type {
  PlanCooked,
  PlanEditor,
  PlanShoppingSummary,
} from "recipe-website-common/components/GroupDetailPage/types";
import { secondaryInventory } from "recipe-website-common/controller/secondaryInventory";
import { buildShoppingView } from "recipe-website-common/util/shoppingView";
import { planDocket } from "recipe-website-common/util/planSheet";
import {
  cookedBefore,
  loggedTicks,
} from "recipe-website-common/util/cookedEntry";
import type {
  Group,
  GroupItem,
  GroupItemRef,
} from "recipe-website-common/controller/types";
import {
  tickPlanRow,
  untickPlanRow,
} from "recipe-editor/controller/actions/cooked";
import {
  addPlanItem,
  deleteGroup,
  readPlanItems,
  savePlanItems,
} from "recipe-editor/controller/actions/groups";
import {
  addToShoppingList,
  createSavedShoppingList,
  updateShoppingList,
} from "recipe-editor/controller/actions/shopping";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readCookedLog } from "recipe-editor/controller/curation/cooked";
import { readInventory } from "recipe-editor/controller/curation/inventory";
import {
  createShoppingList,
  readShopping,
  readShoppingLists,
} from "recipe-editor/controller/curation/shopping";
import { toErrorObject } from "recipe-editor/controller/curation/errors";
import { dayKey, localDay } from "recipe-website-common/util/holidays";
import type { ShoppingListSummary } from "recipe-website-common/util/shoppingLists";
import { auth } from "@/auth";
import { TakeWithMe } from "@/taken/TakeWithMe";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  try {
    const group = await getGroupBySlug({ slug });
    return { title: group.name || slug };
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      /* A renamed group's old slug answers with a permanent redirect. */
      return groupMovedOrNotFound(slug, { search: await searchParams });
    }
    throw e;
  }
}

/**
 * What of this plan is on the shopping list: the lines that came through it
 * (`via`, nested plans included), the rows /shopping merges them into, and
 * how many are ticked — `null` when none are — and the run sheet's docket
 * (43p2: rows by aisle, the big ones) from the same view, read-only. A
 * failed read says nothing rather than failing the page.
 *
 * 50d: on the first list holding the plan's lines — its own list (the
 * newest made from it), then the main list, then the others newest first —
 * so a plan added to another list from this page is found there after a
 * reload, not offered again.
 */
async function shoppingSummary(
  email: string,
  slug: string,
  planList: ShoppingListSummary | undefined,
  lists: ShoppingListSummary[] | undefined,
): Promise<PlanShoppingSummary | null> {
  try {
    const ctx = curationContextFor(email);
    const order = [
      ...(planList ? [planList.id] : []),
      "main",
      ...(lists ?? [])
        .filter((each) => !each.main && each.id !== planList?.id)
        .map((each) => each.id),
    ];
    let found;
    for (const id of order) {
      const read = await readShopping({ ...ctx, shoppingList: id });
      const lines = read.items.filter((item) =>
        (item.via ?? []).includes(slug),
      );
      if (lines.length > 0) {
        found = { ...read, mine: lines };
        break;
      }
    }
    if (!found) return null;
    const { settings, list, mine } = found;
    const view = buildShoppingView(mine, settings);
    return {
      lines: mine.length,
      rows: view.counts.rows,
      ticked: mine.filter((item) => item.checked).length,
      docket: planDocket(view),
      list: {
        id: list.id,
        name: list.name,
        ...(list.main ? { main: true as const } : {}),
      },
    };
  } catch {
    return null;
  }
}

/**
 * The cooked log on this plan (72a): each dish's last time and note, and the
 * rows ticked. One read of the log per page. A log that can't be read leaves
 * the plan with this browser's ticks, as a guest's.
 */
async function planCooked(
  email: string,
  slug: string,
  group: Group,
  items: readonly ResolvedGroupItem[],
): Promise<PlanCooked | undefined> {
  const formerSlugs = group.formerSlugs ?? [];
  const log = await readCookedLog(curationContextFor(email)).catch(
    () => undefined,
  );
  if (!log) return undefined;
  return {
    before: cookedBefore(
      log,
      items.flatMap(({ item }) => item.recipe ?? []),
    ),
    ticks: loggedTicks(log, [
      { slug, formerSlugs },
      ...items.flatMap(({ item, group: child }) =>
        item.group && child
          ? [{ slug: item.group, formerSlugs: child.formerSlugs }]
          : [],
      ),
    ]),
    tick: async (tick, date) => {
      "use server";
      return tickPlanRow(slug, tick, date);
    },
    untick: async (tick) => {
      "use server";
      return untickPlanRow(slug, formerSlugs, tick);
    },
  };
}

export default async function GroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ mode?: string | string[] }>;
}) {
  const { slug } = await params;
  /* `?mode=cook` from /groups' Cook button: rendered Cook from the start. */
  const { mode } = await searchParams;
  let group;
  try {
    group = await getGroupBySlug({ slug });
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      return groupMovedOrNotFound(slug, { search: await searchParams });
    }
    throw e;
  }

  /*
   * Each item's recipe, through the *cached* item read — which is what makes a
   * retitle show here without groups declaring a reference (D3). Lifted into
   * `resolveGroupItems` in 22g, when the featured-recipe routes needed the same
   * four lines; that module documents the order and dangling properties.
   */
  const items = await resolveGroupItems(group);

  /*
   * The writes are the signed-in editor's (43p1, 42j's finding): a guest gets
   * the export's page — no Save, no Add, no More menu, no shopping list. The
   * server actions check the session themselves; this is what is offered.
   */
  const email = (await auth())?.user?.email;
  let editor: PlanEditor | undefined;
  let second;
  if (email) {
    const lists = await readShoppingLists(curationContextFor(email)).catch(
      () => undefined,
    );
    /* 50d: the list made from this plan, newest first. */
    const planList = lists?.find((list) => list.plan === slug);
    const [shopping, saved, cooked] = await Promise.all([
      shoppingSummary(email, slug, planList, lists),
      readInventory(curationContextFor(email)).catch(() => ({ items: [] })),
      group.kind === "meal-plan"
        ? planCooked(email, slug, group, items)
        : undefined,
    ]);
    /* Take it off the list the summary is about. */
    const summaryList = shopping?.list?.id ?? planList?.id ?? "main";
    second = { kind: "saved" as const, items: saved.items };
    editor = {
      saveItems: async (next: GroupItem[], base: string) => {
        "use server";
        return savePlanItems(slug, next, base);
      },
      readItems: async () => {
        "use server";
        return readPlanItems(slug);
      },
      addItem: async (ref: GroupItemRef) => {
        "use server";
        return addPlanItem(slug, ref);
      },
      deleteAction: deleteGroup.bind(null, group.date, slug),
      shopping,
      addToShopping: addToShoppingList,
      removeFromShopping: async () => {
        "use server";
        const result = await updateShoppingList(summaryList, {
          removeSource: { group: slug },
        });
        return "error" in result
          ? { error: result.error }
          : { ok: true as const };
      },
      ...(cooked ? { cooked } : {}),
      ...(lists ? { lists } : {}),
      createList: createSavedShoppingList,
      ...(planList ? { planList } : {}),
      makeShoppingList: async () => {
        "use server";
        const signed = (await auth())?.user?.email;
        if (!signed) return { error: "Sign in to make a shopping list." };
        try {
          const made = await createShoppingList(curationContextFor(signed), {
            plan: slug,
          });
          return { ok: true as const, list: made.list.id };
        } catch (error) {
          return { error: toErrorObject(error).error.message };
        }
      },
    };
  } else {
    /* The house list, when this process was built with one (as on /make). */
    const house = await secondaryInventory();
    second = house ? { kind: "house" as const, items: house.items } : undefined;
  }

  return (
    <GroupDetailPage
      group={group}
      slug={slug}
      items={items}
      editor={editor}
      takeAway={
        editor && (
          <TakeWithMe
            slug={slug}
            list={editor.shopping?.list ?? editor.planList}
          />
        )
      }
      second={second}
      mode={typeof mode === "string" ? mode : undefined}
      serverDay={dayKey(localDay(new Date()))}
    />
  );
}
