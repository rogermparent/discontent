import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageCount } from "@/components/Resume/Checks";
import { JobMatch } from "@/components/Resume/JobMatch";
import { ResumeView } from "@/components/Resume/View";
import { getResumesToMatch } from "@/controller/data/readForMatch";
import getResumeBySlug from "@/controller/data/read";

export const metadata = { title: "Match a job ad" };

export default async function MatchJobAd({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  /* Read on each visit: a save to any resume can change the answer. */
  await connection();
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
  const { job, company } = resume;
  const { asked, others } = await getResumesToMatch(slug, resume);
  return (
    <main className="w-full grow p-2 lg:grid lg:grid-cols-2 lg:gap-4 print:block print:p-0">
      <div className="mx-auto w-full max-w-xl print:hidden">
        <h1 className="text-2xl font-bold my-2">Match a job ad</h1>
        <p className="my-2">
          See what an ad asks for that{" "}
          <Link href={`/resume/${slug}`} className="underline">
            {job} for {company}
          </Link>{" "}
          doesn’t say.
        </p>
        <JobMatch resume={asked} others={others} company={company} />
      </div>
      <section aria-label="This resume" className="mt-6 lg:mt-0">
        <p className="my-2 text-sm print:hidden">
          The resume as it is now. <PageCount resumeId="resume" />
        </p>
        <ResumeView id="resume" resume={resume} />
      </section>
    </main>
  );
}
