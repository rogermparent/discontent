"use client";

import { Button } from "@/components/Button";
import createResume from "@/controller/actions/create";
import { Resume } from "@/controller/types";
import UpdateResumeFields from "@/components/Resume/Form/Update";
import { useResumeForm } from "@/components/Resume/Form/useResumeForm";

export default function CopyResumeForm({ resume }: { resume: Resume }) {
  const { state, formProps } = useResumeForm(createResume);
  const { job, company, date, ...cleanedResume } = resume;
  return (
    <form className="w-full h-full flex flex-col grow" {...formProps}>
      <UpdateResumeFields resume={cleanedResume} state={state} />
      <div id="missing-fields-error" aria-live="polite" aria-atomic="true">
        {state.message && (
          <p className="mt-2 text-sm text-red-500">{state.message}</p>
        )}
      </div>
      <div className="my-1">
        <Button type="submit">
          <span>Submit</span>
        </Button>
      </div>
    </form>
  );
}
