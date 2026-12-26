import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { readHistoryPage } from "@discontent/cms/git/historyActions";
import { SiteHistoryPage } from "@discontent/component-library/components/History/SiteHistoryPage";
import {
  backUpNow,
  keepOutsideChanges,
  putBackVersion,
  setBackup,
  startHistory,
  stopBackup,
} from "@/controller/actions/history";
import { resumeHistoryKinds } from "@/controller/history";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "History" };

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const data = await readHistoryPage(resumeHistoryKinds, await searchParams);
  if (!data) notFound();
  return (
    /* The app is dark by hand; `dark` gives the shared parts their dark colors. */
    <main className="dark mx-auto w-full max-w-xl grow bg-slate-950 p-2 text-foreground">
      <SiteHistoryPage
        data={data}
        things="resumes"
        actions={{
          start: startHistory,
          keepOutside: keepOutsideChanges,
          putBack: putBackVersion,
          setBackup,
          backUp: backUpNow,
          stopBackup,
        }}
      />
    </main>
  );
}
