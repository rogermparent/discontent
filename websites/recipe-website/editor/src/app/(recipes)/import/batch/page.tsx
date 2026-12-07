import Link from "next/link";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { listLinkBatchViews } from "recipe-editor/controller/linkBatch";
import { countLine } from "recipe-editor/controller/linkBatchWords";
import {
  aiModels,
  publicAiModels,
} from "recipe-editor/controller/llm/aiModels";
import { readImportModelSetting } from "recipe-editor/controller/llm/importModelSetting";
import { LinkBatchStart } from "./LinkBatchStart";

export const dynamic = "force-dynamic";

export const metadata = { title: "Import several links" };

/** How many recent batches the page lists. */
const RECENT = 15;

const WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * `/import/batch` (62m): drop in a bunch of links and import them in turn,
 * on the server — then each batch's own page (`/import/batch/<id>`) says
 * how every link went and which need you. The batches are listed here,
 * newest first, so one can be come back to. Signed in only.
 */
export default async function LinkBatchesPage() {
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/import/batch");
  const ctx = curationContextFor(session.user.email, getContentDirectory());
  const [batches, modelDefault] = await Promise.all([
    listLinkBatchViews(ctx, { limit: RECENT }),
    readImportModelSetting(),
  ]);
  return (
    <PageMain>
      <PageSection maxWidth="4xl" className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-3xl font-semibold tracking-[-0.025em]">
            Import several links
          </h1>
          <p className="text-sm text-muted-foreground">
            Drop in links to recipes. What a page&apos;s own recipe data says is
            saved as it is; anything a model read, a taken slug or a recipe like
            one you have waits for you in the list. One link?{" "}
            <Link href="/new-recipe" className="underline">
              New recipe
            </Link>
            .
          </p>
        </div>
        <section
          aria-label="New batch"
          className="rounded-lg border border-border bg-card p-4 sm:px-5"
        >
          <LinkBatchStart
            aiModels={publicAiModels(aiModels())}
            modelDefault={modelDefault}
          />
        </section>
        {batches.length ? (
          <section
            aria-labelledby="link-batches-heading"
            className="flex flex-col gap-2"
          >
            <h2
              id="link-batches-heading"
              className="font-display text-xl font-semibold"
            >
              Recent batches
            </h2>
            <ul className="flex flex-col gap-1.5" data-testid="link-batches">
              {batches.map((batch) => (
                <li key={batch.id}>
                  <Link
                    href={`/import/batch/${batch.id}`}
                    className={
                      batch.counts.needsYou
                        ? "flex flex-wrap items-baseline gap-x-2 rounded-md border-l-4 border-warning bg-card px-3 py-2 hover:bg-accent"
                        : "flex flex-wrap items-baseline gap-x-2 rounded-md border border-border bg-card px-3 py-2 hover:bg-accent"
                    }
                  >
                    <time
                      dateTime={new Date(batch.createdAt).toISOString()}
                      className="font-mono text-xs text-muted-foreground"
                    >
                      {WHEN.format(batch.createdAt)}
                    </time>
                    <span className="font-medium">
                      {batch.counts.total} link
                      {batch.counts.total === 1 ? "" : "s"}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {countLine(batch.counts)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </PageSection>
    </PageMain>
  );
}
