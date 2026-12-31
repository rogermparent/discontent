import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ConfirmDeleteButton } from "@discontent/component-library/components/ConfirmDelete";
import { signedIn } from "@/auth";
import { deleteCase, saveCase } from "@/actions/cases";
import { CaseForm } from "@/components/CaseForm";
import { caseFormChoices } from "../../../../../controller/caseFormChoices";
import { caseVersion, readCase } from "../../../../../controller/cases";

export const metadata: Metadata = { title: "Case" };

export default async function CasePage({ params }: PageProps<"/cases/[id]">) {
  const { id } = await params;
  await signedIn(`/cases/${id}`);
  const stored = await readCase(id);
  if (!stored) notFound();
  return (
    <>
      <h1 className="mb-4 font-display text-3xl font-bold break-words">
        {stored.title}
      </h1>
      <CaseForm
        save={saveCase.bind(null, id)}
        stored={stored}
        version={caseVersion(stored)}
        {...await caseFormChoices()}
      />
      <div className="mt-8 border-t border-border pt-4">
        <form id="delete-case" action={deleteCase.bind(null, id)} />
        <ConfirmDeleteButton formId="delete-case" itemLabel="case" />
      </div>
    </>
  );
}
