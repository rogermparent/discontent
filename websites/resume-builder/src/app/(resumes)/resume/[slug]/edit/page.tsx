import getResumeBySlug from "@/controller/data/read";
import { resumeHistoryKinds } from "@/controller/history";
import { EarlierVersions } from "@discontent/component-library/components/History/EarlierVersions";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import EditForm from "./EditResumeForm";
import { notFound } from "next/navigation";

export default async function Resume({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let resume;
  try {
    resume = await getResumeBySlug(slug);
  } catch (e) {
    if ((e as { code: string }).code === "ENOENT") {
      notFound();
    }
    throw e;
  }
  const { company } = resume;
  return (
    <main className="flex flex-col items-center px-2 grow max-w-xl w-full h-full mx-auto">
      <h1 className="text-2xl font-bold my-2">Editing resume: {company}</h1>
      <EarlierVersions
        kinds={resumeHistoryKinds}
        item={{ kind: "resume", slug }}
      />
      <EditForm resume={resume} slug={slug} version={contentVersion(resume)} />
    </main>
  );
}
