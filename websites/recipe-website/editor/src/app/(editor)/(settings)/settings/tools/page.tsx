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
import {
  readPreferredSources,
  readPreferredSourcesAutoImport,
} from "recipe-editor/controller/agent/preferredSources";
import { readRenameTakenSlugs } from "recipe-editor/controller/agent/takenSlugs";

export default async function ToolsPage() {
  const user = await auth();
  if (!user) {
    return redirectToLogin(`/settings/tools`);
  }
  const settings = await readSettings();
  const preferredSources = await readPreferredSources();
  const autoImport = await readPreferredSourcesAutoImport();
  const renameTakenSlugs = await readRenameTakenSlugs();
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
          </section>
        </div>
      </PageSection>
    </PageMain>
  );
}
