import Link from "next/link";
import { notFound } from "next/navigation";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { recheckLinkBatch } from "recipe-editor/controller/linkBatch";
import { LinkBatchPanel } from "../LinkBatchPanel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Batch of links" };

const WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * `/import/batch/<id>` (62m): one batch of links, read back from the
 * server — so it can be closed and come back to, from any device. Signed
 * in only; a batch of another content directory is not found.
 */
export default async function LinkBatchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.email) {
    return redirectToLogin(`/import/batch/${encodeURIComponent(id)}`);
  }
  const ctx = curationContextFor(session.user.email, getContentDirectory());
  const batch = await recheckLinkBatch(ctx, id);
  if (!batch) notFound();
  return (
    <PageMain>
      <PageSection maxWidth="4xl" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Link
            href="/import/batch"
            className="text-sm text-muted-foreground underline"
          >
            Import several links
          </Link>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.025em]">
            Batch of {batch.counts.total} link
            {batch.counts.total === 1 ? "" : "s"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Started{" "}
            <time dateTime={new Date(batch.createdAt).toISOString()}>
              {WHEN.format(batch.createdAt)}
            </time>
          </p>
        </div>
        <LinkBatchPanel initial={batch} />
      </PageSection>
    </PageMain>
  );
}
