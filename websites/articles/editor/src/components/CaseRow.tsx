import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@discontent/component-library/components/ui/badge";
import type { Case } from "../../controller/cases";
import type { Choice } from "../../controller/settings";

const labelOf = (choices: Choice[], id: string) =>
  choices.find((choice) => choice.id === id)?.label ?? id;

function Told({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm font-bold">{name}</dt>
      <dd className="break-words whitespace-pre-line">{children}</dd>
    </div>
  );
}

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="underline">
    {children}
  </a>
);

/** How many sources, and how many would be lost if their pages went. */
function sourceCount({ sources }: Case): string {
  if (sources.length === 0) return "No sources";
  const loose = sources.filter(({ archive }) => !archive).length;
  const all = `${sources.length} ${sources.length === 1 ? "source" : "sources"}`;
  return loose ? `${all}, ${loose} not archived` : `${all}, all archived`;
}

/** A case in the overview: the gist, and all of it one press away. */
export function CaseRow({
  one,
  evidence,
  statuses,
  article,
}: {
  one: Case;
  evidence: Choice[];
  statuses: Choice[];
  /** The article it names: `null` when there is none of that address. */
  article?: { name: string; draft: boolean } | null;
}) {
  const { id, title, subject, status, corroborate, looked, sources } = one;
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <h3 className="min-w-0 font-display text-lg font-bold break-words">
          <Link href={`/cases/${id}`} className="hover:underline">
            {title}
          </Link>
        </h3>
        <Badge variant="outline" className="text-sm">
          {status ? labelOf(statuses, status) : "No status"}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {[
          subject || "No subject",
          one.evidence.map((kind) => labelOf(evidence, kind)).join(", ") ||
            "No evidence given",
          sourceCount(one),
        ].join(" · ")}
      </p>
      {one.article && (
        <p className="mt-1 text-sm">
          {article ? (
            <>
              In{" "}
              <Link href={`/article/${one.article}`} className="underline">
                {article.name}
              </Link>
              {article.draft && ", a draft"}
            </>
          ) : (
            `Names an article that isn't there: ${one.article}`
          )}
        </p>
      )}
      {corroborate && (
        <p className="mt-1 break-words">
          <span className="font-bold">Would back it up:</span> {corroborate}
        </p>
      )}
      {(looked || one.notes || sources.length > 0) && (
        <details className="mt-1">
          <summary className="w-fit cursor-pointer py-1 text-sm underline">
            Sources and notes
            <span className="sr-only"> of {title}</span>
          </summary>
          <dl className="mt-2 max-w-prose space-y-3 border-l-2 border-border pl-4">
            {sources.length > 0 && (
              <Told name="Sources">
                <ul className="list-disc pl-5">
                  {sources.map(({ title, url, archive }, at) => (
                    <li key={at}>
                      {url ? <Out href={url}>{title || url}</Out> : title}
                      {archive ? (
                        <>
                          {" ("}
                          <Out href={archive}>archived copy</Out>)
                        </>
                      ) : (
                        " (not archived)"
                      )}
                    </li>
                  ))}
                </ul>
              </Told>
            )}
            {looked && <Told name="Already looked">{looked}</Told>}
            {one.notes && <Told name="Notes">{one.notes}</Told>}
          </dl>
        </details>
      )}
    </li>
  );
}
