import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { readArticles } from "articles-website-common/controller/articles";
import { signedIn } from "@/auth";
import { CaseRow } from "@/components/CaseRow";
import { Counts } from "@/components/Counts";
import { readCases } from "../../../../controller/cases";
import {
  overviewHref,
  overviewOf,
  readAsked,
  SORTS,
} from "../../../../controller/overview";
import { readSettings } from "../../../../controller/settings";

export const metadata: Metadata = { title: "Cases" };

/**
 * Every case, published or not. What is picked is in the address, so it works
 * without a script, and Back goes back.
 */
export default async function CasesPage({ searchParams }: PageProps<"/cases">) {
  const asked = readAsked(await searchParams);
  await signedIn(overviewHref(asked));
  const settings = await readSettings();
  const { cases, unreadable } = await readCases();
  const { shown, counts } = overviewOf(cases, asked, settings);
  const named = async (draft: boolean) =>
    (await readArticles({ drafts: draft })).map(
      ({ slug, name }) => [slug, { name, draft }] as const,
    );
  const articles = new Map([...(await named(false)), ...(await named(true))]);
  const { subject, evidence, only, status, q } = asked;
  const narrowed = Boolean(subject || evidence || status || q);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">Cases</h1>
        <div className="flex gap-2">
          <Button asChild>
            <Link href="/cases/new">New case</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/cases/import">Import a list</Link>
          </Button>
        </div>
      </div>
      <p className="mt-1 text-muted-foreground">
        Only you see these. They are never on the public site.
      </p>
      {unreadable.length > 0 && (
        <p role="alert" className="mt-3 font-medium text-destructive">
          These files in the cases folder can’t be read, so they are missing
          here: {unreadable.join(", ")}
        </p>
      )}
      {cases.length === 0 ? (
        <p className="mt-8">
          There are no cases yet. Add one, or import a list you have.
        </p>
      ) : (
        <>
          <div className="mt-5 grid gap-4 lg:grid-cols-3">
            <Counts
              label="Status"
              facet="status"
              counts={counts.status}
              asked={asked}
            />
            <Counts
              label="Evidence"
              facet="evidence"
              counts={counts.evidence}
              asked={asked}
            />
            <Counts
              label="Subject"
              facet="subject"
              counts={counts.subject}
              asked={asked}
            />
          </div>
          <form
            action="/cases"
            role="search"
            className="mt-5 flex flex-wrap items-end gap-3"
          >
            {Object.entries({ subject, evidence, only, status }).map(
              ([name, value]) =>
                value && (
                  <input key={name} type="hidden" name={name} value={value} />
                ),
            )}
            <div className="min-w-40 grow sm:max-w-sm">
              <label htmlFor="q" className="text-sm font-bold">
                Words in it
              </label>
              <Input id="q" name="q" type="search" defaultValue={q} key={q} />
            </div>
            <div>
              <label htmlFor="sort" className="block text-sm font-bold">
                Sort by
              </label>
              <select
                id="sort"
                name="sort"
                defaultValue={asked.sort}
                key={asked.sort}
                className="h-9 rounded-md border border-input bg-background px-2 text-base md:text-sm"
              >
                {SORTS.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" variant="secondary">
              Show
            </Button>
          </form>
          <p role="status" className="mt-5 border-b-2 border-foreground pb-1">
            <span className="font-bold">
              {narrowed
                ? `${shown.length} of ${cases.length} cases`
                : `${cases.length} ${cases.length === 1 ? "case" : "cases"}`}
            </span>
            {narrowed && (
              <>
                {" · "}
                <Link
                  href={overviewHref(readAsked({ sort: asked.sort }))}
                  className="underline"
                >
                  Show all
                </Link>
              </>
            )}
          </p>
          <h2 className="sr-only">The cases</h2>
          <ul className="divide-y divide-border">
            {shown.map((one) => (
              <CaseRow
                key={one.id}
                one={one}
                evidence={settings.evidence}
                statuses={settings.statuses}
                article={articles.get(one.article) ?? null}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
