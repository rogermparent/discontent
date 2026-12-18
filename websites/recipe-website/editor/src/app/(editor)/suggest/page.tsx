import { notFound } from "next/navigation";
import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { recipeTagReads } from "recipe-website-common/controller/data/readRecipeTagIndex";
import { tagTermReads } from "recipe-website-common/controller/data/readTagTerms";
import {
  dayNumber,
  rotate,
} from "recipe-website-common/controller/homepageDay";
import { tonightCandidates } from "recipe-website-common/controller/homepageTonight";
import { localDay, nextSeasonal } from "recipe-website-common/util/holidays";
import { curatorSetup } from "recipe-editor/controller/agent/curator";
import { readMyDays } from "recipe-editor/controller/agent/myDays";
import { SuggestBuilder } from "@/suggest/SuggestBuilder";
import { SuggestIdeas } from "@/suggest/SuggestIdeas";

export const dynamic = "force-dynamic";

export const metadata = { title: "Suggestions" };

/** Quick dinners shown, and warm drinks (the old Tonight row's two each). */
const QUICK_SHOWN = 2;
const WARM_SHOWN = 2;

/**
 * `/suggest` (66b, Roger 2026-12-18: "all suggestions features should just
 * be on their own page maybe along with the week plan sharing a UI to
 * construct a suggestion request prompt"): one ask built from choices —
 * tonight, a few new dishes, a week of dinners or whole days — handed to
 * `/curator` filled in, beside what the homepage's Tonight row offered and
 * the way to What can I make?.
 *
 * `/curator`'s rule: signed in, and a 404 without a model set up — the
 * ask's only way out is the curator. The day's turn through the quick
 * dinners is the server's day (an editor page renders per request), as the
 * homepage's was before the browser took it over.
 */
export default async function SuggestPage() {
  const session = await auth();
  if (!session?.user?.email) {
    return redirectToLogin("/suggest");
  }
  if (!curatorSetup()) notFound();
  const [{ myDays }, byRecipeTag, termTree] = await Promise.all([
    readMyDays(),
    recipeTagReads.byTerm.read(),
    tagTermReads.tree.read(),
  ]);
  const candidates = tonightCandidates({
    tree: termTree,
    recipeRows: (key) => byRecipeTag?.[key],
  });
  const today = localDay(new Date());
  const seed = dayNumber(today);
  const quick = rotate(candidates.quick, seed, QUICK_SHOWN);
  const quickShown = new Set(quick.map((recipe) => recipe.slug));
  const warm = nextSeasonal(candidates.warmHolidays, today)
    ? rotate(
        candidates.warm.filter((recipe) => !quickShown.has(recipe.slug)),
        seed,
        WARM_SHOWN,
      )
    : [];

  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-6xl">
        <header className="mb-6 flex flex-col gap-1.5">
          <h1 className="m-0 font-display text-3xl font-bold tracking-tight">
            Suggestions
          </h1>
          <p className="text-muted-foreground">
            Say what you&rsquo;re after and the curator finds it, or start from
            tonight&rsquo;s ideas.
          </p>
        </header>
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-10">
          <SuggestBuilder people={myDays.people} meals={myDays.slots} />
          <SuggestIdeas
            quick={quick}
            quickTotal={candidates.quick.length}
            warm={warm}
            warmTotal={candidates.warm.length}
          />
        </div>
      </PageSection>
    </PageMain>
  );
}
