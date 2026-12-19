import { redirect } from "next/navigation";
import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import {
  curatorSetup,
  listCuratorRuns,
  withCostRanges,
} from "recipe-editor/controller/agent/curator";
import { AGENT_PROMPT_MAX } from "recipe-editor/controller/agent/follow";
import { isAgentIntent } from "recipe-editor/controller/agent/intents/guess";
import { DEFAULT_AGENT_BUDGETS } from "recipe-editor/controller/agent/loop";
import {
  addToShoppingList,
  createSavedShoppingList,
} from "recipe-editor/controller/actions/shopping";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readShoppingLists } from "recipe-editor/controller/curation/shopping";
import { readMyDays } from "recipe-editor/controller/agent/myDays";
import {
  BUILD_OPENS,
  buildParam,
} from "recipe-editor/controller/agent/askComposer";
import { recipeTagReads } from "recipe-website-common/controller/data/readRecipeTagIndex";
import { tagTermReads } from "recipe-website-common/controller/data/readTagTerms";
import { tonightCandidates } from "recipe-website-common/controller/homepageTonight";
import { localDay } from "recipe-website-common/util/holidays";
import { CuratorApp } from "@/curator/CuratorApp";
import { TonightIdeas } from "@/curator/TonightIdeas";
import { withQuery } from "@/curator/withQuery";

export const dynamic = "force-dynamic";

export const metadata = { title: "Curator" };

/** How many conversations the cost ranges are read over (48b, Db5). */
const RECENT_RUNS = 20;

/** One query parameter as a string (the first, if it is repeated). */
function param(value: string | string[] | undefined): string | undefined {
  const one = Array.isArray(value) ? value[0] : value;
  return one?.trim() ? one.trim() : undefined;
}

/**
 * `/curator` (epic 44, 44d): ask the editor's agent to find, fetch, import
 * and tag recipes — the same tools Claude Code's curator uses (E1), run as
 * an `agent` job (44c). Signed in only, like every editor page that writes.
 * With no model set up (68s, Roger's f02; a 404 before, 43-Dq2's rule)
 * the Ask step is the Build it panel's week of dinners, picked by the
 * no-AI picker and held as a plan run's plan is (`PickerAsk`,
 * `pickerRun.ts`); runs, "Waiting on you" and History work as ever.
 *
 * `?run=<id>` opens a run (linkable; Back goes back), `?prompt=` fills the
 * ask without starting it — ⌘K's hand-off (Ed6), the home search bar's
 * Ask (66a) — with `?intent=` picking its intent (66a: the guess the
 * hand-off made; the person can change it, and editing the ask lets it
 * go). Since 66c `?ask=` is the same as `?prompt=`. `?show=waiting` opens
 * "Waiting on you" (65e); ⌘K's `?show=review` (48b, several runs waiting)
 * lands there too, and `?show=changed` on the runs' History, filtered
 * (66c: the runs list moved to `/curator/history`) — unless it carries an
 * ask, which the ask keeps. `?intent=` without an ask is ignored.
 *
 * Since 66e `?build=` opens the Build it panel (66b's Suggestions builder,
 * moved here; `/suggest` redirects to `?build=plan`): `plan`, `online` or
 * `pantry`, the chip that opens it, or a choice by name (`week`, `days`,
 * `dishes`, `tonight`). With no ask handed, its choices write the box;
 * with one, it opens paused over it — unless the ask's `?intent=` is a
 * kind the panel doesn't build, when `?build=` is ignored. Nothing runs
 * until Start. The Ask step's empty box shows Tonight's ideas
 * (66b's, the homepage's old Tonight row), read here from tags.
 */
export default async function CuratorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  const query = await searchParams;
  if (!session?.user?.email) {
    return redirectToLogin(withQuery("/curator", query));
  }
  const setup = curatorSetup();
  const show = param(query.show);
  const run = param(query.run);
  const prompt = param(query.prompt) ?? param(query.ask);
  if (show === "changed" && !run && !prompt) {
    redirect("/curator/history?show=changed");
  }
  /* 51d: a mine card adds a recipe to a list (50d's picker, as the recipe
   * page's); a failed read offers the main list. Read beside the runs. */
  const [runs, lists, { myDays }, byRecipeTag, termTree] = await Promise.all([
    listCuratorRuns({ limit: RECENT_RUNS }),
    readShoppingLists(curationContextFor(session.user.email)).catch(
      () => undefined,
    ),
    /* 66e: the Build it panel's people and meals, and Tonight's ideas. */
    readMyDays(),
    recipeTagReads.byTerm.read(),
    tagTermReads.tree.read(),
  ]);
  const intent = param(query.intent);
  const handed =
    prompt && isAgentIntent(intent) && intent !== "any" ? intent : undefined;
  /* A handed ask of a kind the panel doesn't build (Organize, say) is
   * never put under Plan meals: its `?build=` is ignored. */
  const build =
    !setup || (handed && !BUILD_OPENS[handed])
      ? undefined
      : buildParam(param(query.build));
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-6xl">
        <CuratorApp
          {...(setup ? { setup: withCostRanges(setup, runs) } : {})}
          {...(run ? { run } : {})}
          {...(setup && prompt
            ? { prompt: prompt.slice(0, AGENT_PROMPT_MAX) }
            : {})}
          {...(setup && handed ? { promptIntent: handed } : {})}
          {...(show === "waiting" || show === "review"
            ? { view: "waiting" as const }
            : {})}
          {...(build ? { build } : {})}
          people={myDays.people}
          meals={myDays.slots}
          ideas={
            <TonightIdeas
              candidates={tonightCandidates({
                tree: termTree,
                recipeRows: (key) => byRecipeTag?.[key],
              })}
              today={localDay(new Date())}
            />
          }
          maxPrompt={AGENT_PROMPT_MAX}
          maxTurns={DEFAULT_AGENT_BUDGETS.maxTurns}
          shopping={{
            add: addToShoppingList,
            createList: createSavedShoppingList,
            ...(lists ? { lists } : {}),
          }}
        />
      </PageSection>
    </PageMain>
  );
}
