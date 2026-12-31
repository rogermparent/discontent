import Link from "next/link";
import type { ReactNode } from "react";
import type { SubjectSection } from "../controller/bySubject";
import {
  isoDay,
  longDate,
  siteTitle,
  type SiteDetails,
} from "../controller/site";

/** The front page: every article, under its subject. */
export function FrontPage({
  site,
  sections,
  children,
}: {
  site: SiteDetails;
  sections: SubjectSection[];
  /** What the editor puts above the articles. */
  children?: ReactNode;
}) {
  return (
    <>
      <h1 className="font-display text-4xl font-bold text-balance">
        {siteTitle(site)}
      </h1>
      {site.description && (
        <p className="mt-3 text-lg text-muted-foreground">{site.description}</p>
      )}
      {children}
      {sections.length === 0 && (
        <p className="mt-8">Nothing is published yet.</p>
      )}
      {sections.map(({ id, subject, articles }) => (
        <section key={id} aria-labelledby={id} className="mt-10">
          <h2
            id={id}
            className="border-b-2 border-foreground pb-1 font-display text-2xl font-bold"
          >
            {subject}
          </h2>
          <ul className="divide-y divide-border">
            {articles.map(({ slug, name, summary, date }) => (
              <li key={slug} className="py-4">
                <h3 className="font-display text-xl font-semibold">
                  <Link
                    href={`/article/${slug}`}
                    className="underline decoration-border decoration-2 underline-offset-4 hover:decoration-foreground"
                  >
                    {name}
                  </Link>
                </h3>
                {summary && <p className="mt-1">{summary}</p>}
                <p className="mt-1 text-sm text-muted-foreground">
                  <time dateTime={isoDay(date)}>{longDate(date)}</time>
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
