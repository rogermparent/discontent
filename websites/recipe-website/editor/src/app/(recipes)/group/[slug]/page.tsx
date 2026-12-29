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
import type { CookedEntry } from "recipe-website-common/util/cookedEntry";
import { itemVariationView } from "recipe-website-common/util/itemVariation";
import { readVariations } from "recipe-website-common/util/readChoices";
import {
  lookBackHref,
  lookBackOf,
  lookBackRows,
  nextHolidayYear,
  nextPlanHref,
  nextPlanLine,
  planLastDay,
  planOverDay,
} from "recipe-website-common/util/planLookBack";
import { readPlanHoliday } from "recipe-website-common/controller/data/readPlanPage";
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
  changePlanItems,
  deleteGroup,
  readPlanInstead,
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
import { readLookBacks } from "recipe-editor/controller/curation/lookBack";
import { planLog } from "recipe-editor/controller/planLog";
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
import { LookBack, type LookBackProps } from "@/lookBack/LookBack";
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
 * The cooked log on this plan (72a). A log that can't be read leaves the plan
 * with this browser's ticks, as a guest's.
 */
function planCooked(
  log: readonly CookedEntry[],
  slug: string,
  group: Group,
  items: readonly ResolvedGroupItem[],
): PlanCooked {
  const { formerSlugs, ...said } = planLog(log, slug, group, items);
  return {
    ...said,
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

/**
 * "How did it go?" on this plan (72b): its dishes, what was answered before,
 * and what the next plan starts with. Nothing for a plan with no dish of its
 * own, or one still to come.
 */
async function planLookBack(
  email: string,
  log: readonly CookedEntry[],
  slug: string,
  group: Group,
  resolved: readonly ResolvedGroupItem[],
  opened: boolean,
  today: string,
): Promise<LookBackProps | undefined> {
  const lookBacks = await readLookBacks(curationContextFor(email)).catch(
    () => undefined,
  );
  if (!lookBacks) return undefined;
  const formerSlugs = group.formerSlugs ?? [];
  const plans = [slug, ...formerSlugs];
  const mine = log.filter((entry) => plans.includes(entry.plan ?? ""));
  const items = resolved.map(({ item }) => item);
  const holiday = await readPlanHoliday(group.tags);
  const rule = holiday?.rule;
  const when = { date: group.date, ...(rule ? { rule } : {}) };
  const over = planOverDay(when, items, mine[0]?.date);
  if (over !== undefined && today < over) return undefined;
  const asked = lookBackRows(items).flatMap(({ row, recipe, index }) => {
    const found = resolved[index].recipe;
    if (!found) return [];
    const variation = itemVariationView(
      readVariations(found),
      items[index],
    )?.label;
    return [
      {
        row,
        recipe,
        name: variation ? `${found.name} · ${variation}` : found.name,
        entry: mine.find(
          (entry) => entry.row === row && entry.recipe === recipe,
        ),
      },
    ];
  });
  if (asked.length === 0) return undefined;

  const lookBack = lookBackOf(
    lookBacks,
    { slug, formerSlugs },
    planLastDay(when, items),
  );
  const holidayYear = nextHolidayYear(when, today);
  const year = holidayYear ?? Number(today.slice(0, 4));
  return {
    slug,
    rows: asked.map(({ row, name, entry }) => ({
      row,
      name,
      logged: entry !== undefined,
    })),
    answers: Object.fromEntries(
      asked.map(({ row, recipe, entry }) => {
        const dish = lookBack?.dishes.find(
          (each) => each.row === row && each.recipe === recipe,
        );
        return [
          row,
          {
            ...(dish ? { answer: dish.answer } : {}),
            ...(dish?.amount ? { amount: dish.amount } : {}),
            ...(entry?.note ? { note: entry.note } : {}),
          },
        ];
      }),
    ),
    holiday: holidayYear !== undefined,
    ...(over ? { over } : {}),
    opened,
    ...(lookBack
      ? {
          saved: {
            line: nextPlanLine(
              items,
              lookBack,
              Object.fromEntries(
                resolved.flatMap(({ item, recipe }) =>
                  item.recipe && recipe ? [[item.recipe, recipe.name]] : [],
                ),
              ),
            ),
            href: nextPlanHref(slug, year),
            label: holidayYear
              ? `Start a ${year} plan`
              : "Start another from it",
          },
        }
      : {}),
    serverDay: today,
  };
}

export default async function GroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    mode?: string | string[];
    "look-back"?: string | string[];
  }>;
}) {
  const { slug } = await params;
  /* `?mode=cook` from /groups' Cook button: rendered Cook from the start. */
  const { mode, "look-back": lookingBack } = await searchParams;
  const today = dayKey(localDay(new Date()));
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
  let cooked: PlanCooked | undefined;
  let second;
  let lookBack: LookBackProps | undefined;
  if (email) {
    const lists = await readShoppingLists(curationContextFor(email)).catch(
      () => undefined,
    );
    /* 50d: the list made from this plan, newest first. */
    const planList = lists?.find((list) => list.plan === slug);
    const [shopping, saved, log] = await Promise.all([
      shoppingSummary(email, slug, planList, lists),
      readInventory(curationContextFor(email)).catch(() => ({ items: [] })),
      group.kind === "meal-plan"
        ? readCookedLog(curationContextFor(email)).catch(() => undefined)
        : undefined,
    ]);
    cooked = log && planCooked(log, slug, group, items);
    lookBack =
      log &&
      (await planLookBack(
        email,
        log,
        slug,
        group,
        items,
        lookingBack !== undefined,
        today,
      ));
    /* Take it off the list the summary is about. */
    const summaryList = shopping?.list?.id ?? planList?.id ?? "main";
    second = { kind: "saved" as const, items: saved.items };
    editor = {
      saveItems: async (next: GroupItem[], base: string) => {
        "use server";
        return savePlanItems(slug, next, base);
      },
      changeItems: async (next, base, ticks) => {
        "use server";
        return changePlanItems(slug, next, base, ticks);
      },
      readInstead: async (row, base, leaveOut) => {
        "use server";
        return readPlanInstead(slug, row, base, leaveOut);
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
      ...(lookBack ? { lookBackHref: lookBackHref(slug) } : {}),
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
      cooked={cooked}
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
      serverDay={today}
      lookBack={lookBack && <LookBack {...lookBack} />}
    />
  );
}
