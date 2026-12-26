import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmDeleteButton } from "@discontent/component-library/components/ConfirmDelete";
import { ResumeChecks } from "@/components/Resume/Checks";
import { unlinkedAddresses } from "@/components/Resume/links";
import { resumeTitle } from "@/components/Resume/title";
import { ResumeView } from "@/components/Resume/View";
import getResumeBySlug from "@/controller/data/read";
import deleteResume from "@/controller/actions/delete";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  try {
    return { title: resumeTitle(await getResumeBySlug(slug)) };
  } catch (e) {
    /* The page itself answers a missing resume with the 404. */
    if ((e as { code: string }).code === "ENOENT") return {};
    throw e;
  }
}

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
  const { date, company } = resume;

  const deleteResumeWithId = deleteResume.bind(null, date, slug);

  return (
    <main className="flex flex-col items-center w-full h-full grow print:block">
      {/*
        Which company this resume is aimed at — the list and the edit page
        name it, the resume itself doesn't. Screen only: the printed resume
        goes to that company and stays as it was.
      */}
      {company && (
        <p className="w-full px-2 py-1 text-sm print:hidden">
          Resume for <span className="font-semibold">{company}</span>
        </p>
      )}
      <ResumeView id="resume" resume={resume} />
      <hr className="w-full border-slate-700 print:hidden" />
      <ResumeChecks
        resumeId="resume"
        title={resumeTitle(resume)}
        unlinked={unlinkedAddresses(resume)}
      />
      <div className="flex flex-row items-center justify-center m-1 print:hidden">
        <form id="delete-resume-form" action={deleteResumeWithId} />
        <ConfirmDeleteButton
          formId="delete-resume-form"
          itemLabel="resume"
          description={`This removes "${resume.job}" for ${company}.`}
        />
        <Link
          href={`/resume/${slug}/edit`}
          className="underline bg-slate-700 rounded-md text-sm py-1 px-2 mx-1"
        >
          Edit
        </Link>
        <Link
          href={`/resume/${slug}/copy`}
          className="underline bg-slate-700 rounded-md text-sm py-1 px-2 mx-1"
        >
          Copy
        </Link>
        <Link
          href={`/resume/${slug}/match`}
          className="underline bg-slate-700 rounded-md text-sm py-1 px-2 mx-1"
        >
          Match a job ad
        </Link>
      </div>
    </main>
  );
}
