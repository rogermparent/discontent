import { notFound } from "next/navigation";
import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import {
  curatorSetup,
  listCuratorRuns,
} from "recipe-editor/controller/agent/curator";
import { CuratorBar } from "@/curator/CuratorBar";
import { RecentRuns } from "@/curator/RecentRuns";
import { withQuery } from "@/curator/withQuery";

export const dynamic = "force-dynamic";

export const metadata = { title: "Curator history" };

/** How many conversations the history lists. */
const HISTORY_RUNS = 50;

/**
 * `/curator/history` (66c): the curator's past runs, off the main view so
 * they don't distract from the ask and its results (Roger, 2026-12-18).
 * The list is 44d's and 48b's (`RecentRuns`: All / To review / Changed,
 * each row's pill, its time and cost), read server-side from the job
 * store as `/curator` read it before — no new endpoint. A row opens
 * `/curator?run=<id>`. `?show=review` or `?show=changed` opens the list on
 * that filter (`/curator?show=changed` lands here).
 *
 * A page, not a modal: linkable, Back works, and nothing is read until
 * it is opened. Signed in only, and only with a model set up, as
 * `/curator` itself.
 */
export default async function CuratorHistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  const query = await searchParams;
  if (!session?.user?.email) {
    return redirectToLogin(withQuery("/curator/history", query));
  }
  if (!curatorSetup()) notFound();
  const show = Array.isArray(query.show) ? query.show[0] : query.show;
  const runs = await listCuratorRuns({ limit: HISTORY_RUNS });
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-6xl">
        <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-6">
          <CuratorBar view="history" />
          <div data-testid="curator-main" className="min-w-0">
            <RecentRuns
              runs={runs}
              {...(show === "review" || show === "changed"
                ? { initialFilter: show }
                : {})}
            />
          </div>
        </div>
      </PageSection>
    </PageMain>
  );
}
