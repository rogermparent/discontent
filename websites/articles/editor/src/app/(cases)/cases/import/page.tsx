import type { Metadata } from "next";
import { signedIn } from "@/auth";
import { ImportForm } from "@/components/ImportForm";
import { readSettings } from "../../../../../controller/settings";

export const metadata: Metadata = { title: "Import cases" };

export default async function ImportPage() {
  await signedIn("/cases/import");
  const { evidence, statuses } = await readSettings();
  const labels = (choices: { label: string }[]) =>
    choices.map(({ label }) => label).join(", ") || "none yet";
  const COLUMNS = [
    ["title", "The only one there must be."],
    ["subject", ""],
    ["evidence", `One or more, with ; between: ${labels(evidence)}.`],
    ["status", `${labels(statuses)}.`],
    ["corroborate", "What would back it up."],
    ["looked", "Where someone already looked."],
    ["sources", "A line each: what it is | its link | its archived copy."],
    ["notes", ""],
    ["article", "The end of the article's address."],
  ];
  return (
    <div className="max-w-2xl">
      <h1 className="font-display text-3xl font-bold">Import a list</h1>
      <p className="mt-3">
        A spreadsheet saved as CSV, a case to a row, or the same as JSON. You
        see what it holds before anything is saved.
      </p>
      <ImportForm />
      <h2 className="mt-8 font-bold">The columns, in any order</h2>
      <dl className="mt-2 space-y-1">
        {COLUMNS.map(([name, says]) => (
          <div key={name} className="flex flex-wrap gap-x-3">
            <dt className="w-28 font-mono">{name}</dt>
            <dd className="min-w-0 flex-1 basis-60">{says}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
