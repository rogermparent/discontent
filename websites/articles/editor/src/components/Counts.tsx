import Link from "next/link";
import {
  NONE,
  overviewHref,
  type Asked,
  type Count,
} from "../../controller/overview";

/** How many cases there are of each, and a press to see only those. */
export function Counts({
  label,
  facet,
  counts,
  asked,
}: {
  label: string;
  facet: "subject" | "evidence" | "status";
  counts: Count[];
  asked: Asked;
}) {
  const picked = counts.find(({ value }) => value === asked[facet]);
  return (
    <section aria-labelledby={`count-${facet}`}>
      <h2 id={`count-${facet}`} className="text-sm font-bold">
        {label}
      </h2>
      <ul className="mt-1 flex flex-wrap gap-1.5">
        {counts.map(({ value, label, count }) => {
          const current = value === asked[facet];
          return (
            <li key={value}>
              <Link
                href={overviewHref(asked, {
                  [facet]: current ? "" : value,
                  ...(facet === "evidence" ? { only: "" } : {}),
                })}
                aria-current={current || undefined}
                className={`inline-flex min-h-9 items-center gap-2 rounded-md border px-2.5 text-sm ${
                  current
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card hover:border-foreground"
                }`}
              >
                {label}
                <span className="font-bold tabular-nums">{count}</span>
                {current && (
                  <span className="sr-only">, press to show all</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {facet === "evidence" && picked && picked.value !== NONE && (
        <p className="mt-1.5 text-sm">
          <Link
            href={overviewHref(asked, { only: asked.only ? "" : "1" })}
            className="underline"
          >
            {asked.only
              ? `Show those with other kinds too (${picked.count - picked.alone!} more)`
              : `Only those with no other kind (${picked.alone})`}
          </Link>
        </p>
      )}
    </section>
  );
}
