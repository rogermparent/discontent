/** The overview of the cases: what is asked of it in the address, and counts. */
import { sameSubject } from "articles-website-common/controller/bySubject";
import type { Case } from "./cases";
import type { Choice, Settings } from "./settings";

export const SORTS = [
  { id: "changed", label: "Last changed" },
  { id: "title", label: "Title" },
  { id: "subject", label: "Subject" },
  { id: "status", label: "Status" },
] as const;

export interface Asked {
  /** Words that must all be somewhere in the case. */
  q: string;
  subject: string;
  evidence: string;
  /** `1`: that kind of evidence and no other. */
  only: string;
  status: string;
  sort: string;
}

/** What stands for "none given" in the address: no id or subject is this. */
export const NONE = "-";

export function readAsked(
  params: Record<string, string | string[] | undefined>,
): Asked {
  const one = (name: string) => String([params[name] ?? ""].flat()[0]);
  return {
    q: one("q").trim(),
    subject: one("subject"),
    evidence: one("evidence"),
    only: one("only"),
    status: one("status"),
    sort: one("sort"),
  };
}

/** The overview's address with these changes made to what is asked. */
export function overviewHref(asked: Asked, change: Partial<Asked> = {}) {
  const params = new URLSearchParams(
    Object.entries({ ...asked, ...change }).filter(([, value]) => value),
  );
  return params.size > 0 ? `/cases?${params}` : "/cases";
}

type Facet = "subject" | "evidence" | "status";

const valuesOf: Record<Facet, (one: Case) => string[]> = {
  subject: ({ subject }) => [sameSubject(subject) || NONE],
  evidence: ({ evidence }) => (evidence.length > 0 ? evidence : [NONE]),
  status: ({ status }) => [status || NONE],
};

function hasWords(one: Case, q: string): boolean {
  const everything = [
    one.title,
    one.subject,
    one.corroborate,
    one.looked,
    one.notes,
    ...one.sources.flatMap(({ title, url }) => [title, url]),
  ]
    .join("\n")
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => everything.includes(word));
}

/** Whether a case is asked for, but for what is asked of one facet. */
function isAsked(one: Case, asked: Asked, but?: Facet): boolean {
  if (asked.q && !hasWords(one, asked.q)) return false;
  for (const facet of ["subject", "evidence", "status"] as const) {
    if (facet === but || !asked[facet]) continue;
    const values = valuesOf[facet](one);
    if (!values.includes(asked[facet])) return false;
    if (facet === "evidence" && asked.only && values.length > 1) return false;
  }
  return true;
}

export interface Count {
  value: string;
  label: string;
  count: number;
  /** Of evidence: the cases with this kind and no other. */
  alone?: number;
}

export interface Overview {
  shown: Case[];
  counts: Record<Facet, Count[]>;
}

const byLabel = new Intl.Collator("en", { numeric: true });

export function overviewOf(
  cases: readonly Case[],
  asked: Asked,
  { evidence, statuses }: Pick<Settings, "evidence" | "statuses">,
): Overview {
  const count = (facet: Facet, values: { value: string; label: string }[]) => {
    /* What each would show if it were picked, beside what else is asked. */
    const among = cases.filter((one) => isAsked(one, asked, facet));
    const having = (value: string) =>
      among.filter((one) => valuesOf[facet](one).includes(value));
    return [...values, { value: NONE, label: "Not given" }]
      .map(({ value, label }) => ({
        value,
        label,
        count: having(value).length,
        ...(facet === "evidence" && value !== NONE
          ? {
              alone: having(value).filter((c) => c.evidence.length === 1)
                .length,
            }
          : {}),
      }))
      .filter(
        ({ value, count }) =>
          count > 0 ||
          value === asked[facet] ||
          (facet !== "subject" && value !== NONE),
      );
  };
  /* A choice cases still have and the settings lost is counted by its id. */
  const choices = (known: Choice[], used: string[]) => [
    ...known.map(({ id, label }) => ({ value: id, label })),
    ...[...new Set(used)]
      .filter((id) => id && !known.some((choice) => choice.id === id))
      .map((id) => ({ value: id, label: id })),
  ];
  const subjects = new Map<string, string>();
  for (const { subject } of cases) {
    if (subject) subjects.set(sameSubject(subject), subject);
  }
  const order = statuses.map(({ id }) => id);
  const sorts: Record<string, (a: Case, b: Case) => number> = {
    title: () => 0,
    subject: (a, b) => byLabel.compare(a.subject, b.subject),
    status: (a, b) => order.indexOf(a.status) - order.indexOf(b.status),
    changed: (a, b) => b.changed - a.changed,
  };
  const sort = sorts[asked.sort] ?? sorts.changed;
  return {
    shown: cases
      .filter((one) => isAsked(one, asked))
      .sort((a, b) => sort(a, b) || byLabel.compare(a.title, b.title)),
    counts: {
      subject: count(
        "subject",
        [...subjects]
          .map(([value, label]) => ({ value, label }))
          .sort((a, b) => byLabel.compare(a.label, b.label)),
      ),
      evidence: count(
        "evidence",
        choices(
          evidence,
          cases.flatMap((one) => one.evidence),
        ),
      ),
      status: count(
        "status",
        choices(
          statuses,
          cases.map(({ status }) => status),
        ),
      ),
    },
  };
}
