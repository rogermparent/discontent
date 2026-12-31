"use client";

import { useState, useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  importCases,
  previewImport,
  type ImportPreview,
} from "@/actions/cases";
import { Said } from "./Said";

function Named({ says, names }: { says: string; names: string[] }) {
  if (names.length === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer py-1 underline">{says}</summary>
      <ul className="list-disc pl-6">
        {names.map((name, at) => (
          <li key={at}>{name}</li>
        ))}
      </ul>
    </details>
  );
}

const cases = (count: number) => `${count} ${count === 1 ? "case" : "cases"}`;

/** Pick a file, see what it would add, then add it. */
export function ImportForm() {
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<ImportPreview>();
  const [problem, setProblem] = useState<string>();
  const [pending, start] = useTransition();

  const read = (file: File | undefined) =>
    start(async () => {
      setPreview(undefined);
      setProblem(undefined);
      if (!file) return;
      const text = await file.text();
      setText(text);
      setPreview(await previewImport(text));
    });

  const found = preview && !("problem" in preview) ? preview : undefined;
  return (
    <div className="mt-6 space-y-4">
      <div>
        <label htmlFor="file" className="block font-semibold">
          The file
        </label>
        <input
          id="file"
          type="file"
          accept=".csv,.tsv,.txt,.json"
          disabled={pending}
          onChange={(event) => read(event.target.files?.[0])}
          className="mt-1 max-w-full"
        />
      </div>
      <Said
        message={
          problem ??
          (preview && "problem" in preview ? preview.problem : undefined)
        }
      />
      <div role="status" className="space-y-2">
        {pending && <p>Reading…</p>}
        {found && (
          <>
            <p className="font-bold">
              {cases(found.titles.length)} to add. Nothing is saved yet.
            </p>
            <Named says="Their titles" names={found.titles} />
            <Named
              says={`${cases(found.already.length)} left out: there is one of that name`}
              names={found.already}
            />
            {found.newChoices.length > 0 && (
              <p>
                These kinds or statuses are new, and go in Settings:{" "}
                {found.newChoices.join(", ")}.
              </p>
            )}
            {found.unknownColumns.length > 0 && (
              <p>
                Not read, since no column is called that here:{" "}
                {found.unknownColumns.join(", ")}.
              </p>
            )}
            {found.problems.length > 0 && (
              <div>
                <p className="font-bold text-destructive">
                  {found.problems.length}{" "}
                  {found.problems.length === 1 ? "row" : "rows"} can’t be read:
                </p>
                <ul className="list-disc pl-6">
                  {found.problems.map(({ row, title, problem }) => (
                    <li key={row}>
                      Row {row}
                      {title && `, “${title}”`}: {problem}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
      {found && found.titles.length > 0 && (
        <Button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const answer = await importCases(text);
              setProblem(answer?.problem);
            })
          }
        >
          Add {cases(found.titles.length)}
        </Button>
      )}
    </div>
  );
}
