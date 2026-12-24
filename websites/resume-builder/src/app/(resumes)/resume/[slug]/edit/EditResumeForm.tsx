"use client";
import Link from "next/link";
import { Button } from "@/components/Button";
import UpdateResumeFields from "@/components/Resume/Form/Update";
import { useResumeForm } from "@/components/Resume/Form/useResumeForm";
import updateResume from "@/controller/actions/update";
import { Resume } from "@/controller/types";

export default function EditResumeForm({
  resume,
  slug,
}: {
  slug: string;
  resume: Resume;
}) {
  const { date } = resume;
  const { state, formProps } = useResumeForm(
    updateResume.bind(null, date, slug),
  );
  return (
    <form className="w-full h-full flex flex-col grow" {...formProps}>
      <UpdateResumeFields resume={resume} slug={slug} state={state} />
      <div aria-live="polite" aria-atomic="true">
        {state.message && (
          <p className="mt-2 text-sm text-red-500">{state.message}</p>
        )}
      </div>
      <div className="flex flex-row flex-nowrap items-center gap-2 my-1">
        <Button type="submit">Submit</Button>
        {/* Back to the resume, discarding the edits: nothing is saved. */}
        <Link
          href={`/resume/${slug}`}
          className="rounded-md px-2 py-1 underline hover:bg-slate-700"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
