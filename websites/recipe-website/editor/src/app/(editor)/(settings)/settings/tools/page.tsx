import Link from "next/link";
import { auth, redirectToLogin } from "@/auth";
import { readSettings } from "@/settings";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { SettingsCard } from "../../SettingsCard";
import { SettingsForm } from "../SettingsForm";
import { CuratorAdvanced } from "./CuratorAdvanced";
import { LocalModelStatus } from "./LocalModelStatus";
import { NoteSelectors } from "./NoteSelectors";
import { PreferredSources } from "./PreferredSources";
import { SaveBookmark } from "./SaveBookmark";
import {
  readPreferredSources,
  readPreferredSourcesAutoImport,
} from "recipe-editor/controller/agent/preferredSources";
import { readRenameTakenSlugs } from "recipe-editor/controller/agent/takenSlugs";
import { readClaudeSearch } from "recipe-editor/controller/agent/searchSetting";
import { CuratorSearch } from "./CuratorSearch";
import { curatorSetup } from "recipe-editor/controller/agent/curator";
import { readCuratorModelSetting } from "recipe-editor/controller/llm/curatorModelSetting";
import { whoAnswers } from "@/curator/whoIsSet";
import { CuratorModelSetting } from "./CuratorModelSetting";
import {
  aiModels,
  publicAiModels,
} from "recipe-editor/controller/llm/aiModels";
import {
  readImportModelSetting,
  readLastTaskPick,
  readTaskModelSetting,
} from "recipe-editor/controller/llm/importModelSetting";
import { dollarText } from "recipe-editor/controller/llm/cost";
import { claudeSpend } from "recipe-editor/controller/jobs/views";
import { monthSpendWords } from "recipe-editor/controller/jobs/monthSpendWords";
import { ImportModelSetting } from "./ImportModelSetting";

export default async function ToolsPage() {
  const user = await auth();
  if (!user) {
    return redirectToLogin(`/settings/tools`);
  }
  const settings = await readSettings();
  const preferredSources = await readPreferredSources();
  const autoImport = await readPreferredSourcesAutoImport();
  const renameTakenSlugs = await readRenameTakenSlugs();
  const claudeSearch = await readClaudeSearch();
  const [importModel, taskModel, spend, lastPick] = await Promise.all([
    readImportModelSetting(),
    readTaskModelSetting(),
    claudeSpend(),
    readLastTaskPick(),
  ]);
  const models = publicAiModels(aiModels());
  const curator = curatorSetup();
  const savedCurator = await readCuratorModelSetting();
  const curatorNow = curator && whoAnswers(curator, savedCurator);
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>Tools</PageHeading>
        <div className="space-y-6">
          <SettingsCard
            title="Media downloader"
            description="Configure yt-dlp for importing recipes from video links."
          >
            <SettingsForm settings={settings} />
          </SettingsCard>
          <SettingsCard
            title="Local model"
            description="A local model — or the Claude API — reads recipe pages that carry no recipe data, pasted text and photos (epics 36, 38). Configured in the editor's environment, not here."
          >
            <LocalModelStatus />
          </SettingsCard>
          {curator && curatorNow && (
            <div id="who-answers" className="scroll-mt-24">
              <SettingsCard
                title="Who answers the curator"
                description="Which model answers what you ask on the Curator page, on every device that opens this editor. A follow-up stays with the model that answered first, and the command line picks its own."
              >
                <CuratorModelSetting
                  setup={curator}
                  initial={{
                    ...(curatorNow.option
                      ? { model: curatorNow.option.id }
                      : {}),
                    newerWebTools: curatorNow.newerWebTools,
                  }}
                />
                {curatorNow.problem && (
                  <p
                    role="alert"
                    className="mt-3 border-l-2 border-destructive pl-2 text-sm"
                  >
                    {curatorNow.problem} Pick who should answer.
                  </p>
                )}
              </SettingsCard>
            </div>
          )}
          <SettingsCard
            title="AI model for imports"
            description="Which model reads a page with no recipe data, pasted text, a video and photos. Auto uses the local model while the GPU is free and Claude when it's busy: a transcription running, the model sitting partly on the CPU, or a wait in the GPU queue past about 30 seconds. Each import can still pick its own."
          >
            <ImportModelSetting models={models} initial={importModel} />
            {/* 65d: the month's running total, which outlives the jobs. */}
            <p
              className="mt-3 text-sm text-muted-foreground"
              data-testid="claude-spend-month"
            >
              {monthSpendWords(spend.month)}
            </p>
            <p
              className="mt-1 text-sm text-muted-foreground"
              data-testid="claude-spend"
            >
              {spend.usd > 0
                ? `Claude spend in the jobs kept here (the last 14 days): ${spend.usd < 0.01 ? "under $0.01" : `about ${dollarText(spend.usd)}`}, over ${spend.jobs} ${spend.jobs === 1 ? "job" : "jobs"} — imports, other AI tasks and curator runs.`
                : "No Claude spend in the jobs kept here (the last 14 days)."}{" "}
              <Link href="/jobs" className="underline underline-offset-2">
                See the jobs
              </Link>
            </p>
          </SettingsCard>
          <SettingsCard
            title="AI model for other tasks"
            description="Which model the other AI tasks use — fill gaps, step uses, Edit with AI, grams, Add nutrition, look for alternatives, the shopping list's Tidy and asks, and Ask. Auto uses the model you last picked for one of them (Local or Claude), and the other when that one can't — the GPU busy, or no Claude key; with no pick yet, Claude where a key is set up. Step uses ask Claude first unless you last picked Local."
          >
            <ImportModelSetting
              models={models}
              initial={taskModel}
              kind="task"
              {...(lastPick ? { lastPick: lastPick.choice } : {})}
            />
          </SettingsCard>
          <SettingsCard
            title="Recipe notes"
            description="Where a site with no known recipe-card plugin keeps a recipe's notes, as a selector the model picked once (47j). Forget one and the next import from that site learns it again."
          >
            <NoteSelectors />
          </SettingsCard>
          <SettingsCard
            title="Preferred sources"
            description="Sites the curator's “find new recipes online” plan searches first, in this order, before the open web (a result counts only when its title names the dish). An empty list searches the open web only."
          >
            <PreferredSources
              initial={preferredSources}
              initialAutoImport={autoImport}
            />
          </SettingsCard>
          <SettingsCard
            title="Save recipe bookmark"
            description="Saves the recipe page you have open, as you see it: for a site the editor can't read by itself, like one you're signed in to. Menus, forms, comments and scripts are left out, and the rest goes to this editor only."
          >
            <SaveBookmark />
          </SettingsCard>
          <SettingsCard
            title="Import jobs"
            description="Every import, inspect and roundup runs as a job with a step log, and waits in one queue for the GPU, yt-dlp and each site."
          >
            <Link href="/jobs" className="text-sm underline underline-offset-2">
              See the jobs and the queue
            </Link>
          </SettingsCard>
          {/* 54a: what most people never change, after everything else. */}
          <section aria-labelledby="tools-advanced" className="space-y-3">
            <h2
              id="tools-advanced"
              className="font-display text-lg font-semibold"
            >
              Advanced
            </h2>
            <SettingsCard
              title="Taken slugs"
              description="What the curator does with a recipe it would import whose slug — its address, /recipe/<slug> — is already one of yours."
            >
              <CuratorAdvanced initial={renameTakenSlugs} />
            </SettingsCard>
            {/* 63g: which web search the curator's plans use on Claude. */}
            <SettingsCard
              title="Curator web search"
              description="Where the curator's “find new recipes online” plan searches the web. A run on the local model always searches through SearXNG."
            >
              <CuratorSearch initial={claudeSearch} />
            </SettingsCard>
          </section>
        </div>
      </PageSection>
    </PageMain>
  );
}
