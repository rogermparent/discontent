import type { Metadata } from "next";
import { signedIn } from "@/auth";
import { saveCase } from "@/actions/cases";
import { CaseForm } from "@/components/CaseForm";
import { caseFormChoices } from "../../../../../controller/caseFormChoices";

export const metadata: Metadata = { title: "New case" };

export default async function NewCasePage() {
  await signedIn("/cases/new");
  return (
    <>
      <h1 className="mb-4 font-display text-3xl font-bold">New case</h1>
      <CaseForm save={saveCase.bind(null, null)} {...await caseFormChoices()} />
    </>
  );
}
