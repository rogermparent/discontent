import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { readHistoryPage } from "@discontent/cms/git/historyActions";
import { SiteHistoryPage } from "@discontent/component-library/components/History/SiteHistoryPage";
import { auth, redirectToLogin } from "@/auth";
import {
  backUpNow,
  keepOutsideChanges,
  putBackVersion,
  setBackup,
  startHistory,
  stopBackup,
} from "../../../../../controller/actions/history";
import { portfolioHistoryKinds } from "../../../../../controller/history";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "History" };

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const email = (await auth())?.user?.email;
  if (!email) return redirectToLogin("/history");
  const data = await readHistoryPage(
    portfolioHistoryKinds,
    await searchParams,
    email,
  );
  if (!data) notFound();
  return (
    <main className="mx-auto w-full max-w-3xl grow p-4">
      <SiteHistoryPage
        data={data}
        things="projects, pages, menus and site details"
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
