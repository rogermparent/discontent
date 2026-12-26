import { notFound } from "next/navigation";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import {
  addShoppingListLayer,
  addToShoppingList,
  createSavedShoppingList,
  decideShoppingListMerge,
  editSavedShoppingList,
  loadShoppingList,
  promoteShoppingListLayer,
  refreshShoppingList,
  removeShoppingListLayer,
  removeShoppingListRule,
  setShoppingListLayer,
  setShoppingListLeaveOff,
  setShoppingListRule,
  splitShoppingListMerge,
  updateShoppingList,
  updateShoppingListSettings,
} from "recipe-editor/controller/actions/shopping";
import { updateShoppingUsuals } from "recipe-editor/controller/actions/shoppingUsuals";
import { readShoppingUsuals } from "recipe-editor/controller/curation/shoppingUsuals";
import { NO_USUALS } from "recipe-website-common/util/shoppingUsuals";
import { readInventory } from "recipe-editor/controller/curation/inventory";
import { readGramsBank } from "recipe-editor/controller/curation/conversions";
import { gramsBankOrSeed } from "recipe-website-common/controller/data/readGramsBank";
import { groupItems } from "recipe-website-common/controller/data/readGroupItem";
import {
  readShopping,
  readShoppingLists,
  readShoppingPlanNames,
  readShoppingVersion,
  readTidyRuns,
  resolveShoppingList,
} from "recipe-editor/controller/curation/shopping";
import { listGroups } from "recipe-editor/controller/curation/groups";
import { NotFoundError } from "recipe-editor/controller/curation/errors";
import {
  readTidyModels,
  tidyModelAsk,
} from "recipe-editor/controller/llm/shoppingTidy";
import { plansAhead } from "recipe-website-common/util/shoppingPlansAhead";
import {
  TIDY_RUNS_SHOWN,
  tidyRunView,
} from "recipe-website-common/util/shoppingTidy";
import { editModels } from "recipe-editor/controller/llm/askEdit";
import {
  modelsForTask,
  publicAiModels,
} from "recipe-editor/controller/llm/aiModels";
import { readTaskModelSetting } from "recipe-editor/controller/llm/importModelSetting";
import { startingChoice } from "recipe-editor/controller/llm/modelChoice";
import { readerLabel } from "recipe-editor/controller/llm/readerLabel";
import { sessionKeyOf } from "@/pwa/sessionKey";
import ShoppingWithModel from "./ShoppingWithModel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Shopping list" };

/**
 * `/shopping` (epic 35, 35d): the shared shopping list, signed-in only — the
 * list lives in the content repository and nothing else serves it. The page
 * reads the stored items, the settings and the on-hand list; the browser
 * builds the view (D3) and batches ticks to `PATCH /api/shopping` (D9).
 * 49b: where this editor has a model (Edit with AI's), the page can ask it
 * about the merges (`ShoppingWithModel`).
 *
 * 50d: `?list=<id>` is the list shown (the main list without one, unless
 * this browser used another last — the page itself goes there, Dd5). Every
 * action is bound to that list's id; the switcher reads every list.
 */
/** When the list was read (a request's time: this page is never cached). */
function readAt(): number {
  return Date.now();
}

export default async function ShoppingListPage({
  searchParams,
}: {
  searchParams: Promise<{ list?: string | string[] }>;
}) {
  const session = await auth();
  const { list: asked } = await searchParams;
  const named = typeof asked === "string" && asked.trim() ? asked : undefined;
  if (!session?.user?.email) {
    return redirectToLogin(
      named ? `/shopping?list=${encodeURIComponent(named)}` : "/shopping",
    );
  }
  const base = { contentDirectory: getContentDirectory() };
  let scope;
  try {
    scope = await resolveShoppingList(base, named);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const listId = scope.id;
  const ctx = { ...base, shoppingList: listId };
  /* Before the list: a write while it is read is then still to come. */
  const version = await readShoppingVersion(ctx);
  const [{ items, settings, merges, layers, rules, list }, inventory, grams] =
    await Promise.all([
      readShopping(ctx),
      readInventory(ctx),
      /* 51f: the totals' densities; a failed read is the built-in seed, logged. */
      readGramsBank(ctx).catch(gramsBankOrSeed),
    ]);
  const [plans, tidyModels, tidyRuns, lists, groups] = await Promise.all([
    readShoppingPlanNames(ctx, items),
    readTidyModels(),
    readTidyRuns(ctx),
    readShoppingLists(ctx),
    listGroups(ctx, { limit: 100 }).catch(() => ({ groups: [] })),
  ]);
  const ahead = await plansAhead(
    groups.groups,
    async (slug) => (await groupItems.read(slug))?.items,
    readAt(),
  );
  const models = editModels();
  /* 61b: Tidy's model on the shared registry — Auto / Local / Claude — its
   * Local being Tidy's own default local model (`RECIPE_LLM_TIDY_MODEL`). */
  const [tidyAsk, taskModel] = await Promise.all([
    tidyModelAsk(undefined),
    readTaskModelSetting(),
  ]);
  const tidyLocals = tidyModels.choices.models
    .filter((each) => each.api === "local")
    .sort((a, b) => Number(!!b.default) - Number(!!a.default))
    .map((each) => each.id);
  const tidyRegistry = publicAiModels(
    modelsForTask("tidy", tidyAsk.local ? { local: tidyAsk.local } : {}),
  );
  const tidyChoice = {
    registry: tidyRegistry,
    locals: tidyLocals,
    /* 61b review: Settings' choice only while it can be picked here — the
     * Walkthrough posts this value as the run's model. */
    initial: startingChoice(taskModel, tidyRegistry),
  };
  const usuals = await readShoppingUsuals(ctx).catch(() => NO_USUALS);
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="print:p-0">
        <ShoppingWithModel
          key={listId}
          list={listId}
          listNamed={named !== undefined}
          lists={lists}
          mealPlans={groups.groups.map(({ slug, name }) => ({
            slug,
            name: name || slug,
          }))}
          plansAhead={ahead}
          listActions={{
            create: createSavedShoppingList,
            edit: editSavedShoppingList,
          }}
          owner={sessionKeyOf(session.user.id)}
          usuals={{
            usuals,
            change: updateShoppingUsuals,
          }}
          initial={{
            /* 64d: when this was read, against the copy the device kept. */
            at: readAt(),
            version,
            items,
            settings,
            inventory: inventory.items,
            plans,
            merges,
            layers,
            rules,
            list,
            ...(grams.length ? { grams } : {}),
          }}
          actions={{
            load: loadShoppingList.bind(null, listId),
            add: addToShoppingList.bind(null, listId),
            update: updateShoppingList.bind(null, listId),
            saveSettings: updateShoppingListSettings,
            decideMerge: decideShoppingListMerge.bind(null, listId),
            splitMerge: splitShoppingListMerge,
            addLayer: addShoppingListLayer.bind(null, listId),
            setLayer: setShoppingListLayer.bind(null, listId),
            removeLayer: removeShoppingListLayer.bind(null, listId),
            leaveOff: setShoppingListLeaveOff,
            setRule: setShoppingListRule.bind(null, listId),
            removeRule: removeShoppingListRule.bind(null, listId),
            promoteLayer: promoteShoppingListLayer.bind(null, listId),
            refresh: refreshShoppingList.bind(null, listId),
          }}
          tidyModels={tidyModels.choices}
          tidyChoice={tidyChoice}
          tidyRuns={tidyRuns
            .slice(0, TIDY_RUNS_SHOWN)
            .map((run) => tidyRunView(run, items))}
          models={{
            ...(models.local ? { local: readerLabel(models.local) } : {}),
            ...(models.claude ? { claude: readerLabel(models.claude) } : {}),
          }}
        />
      </PageSection>
    </PageMain>
  );
}
