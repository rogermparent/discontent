import Link from "next/link";
import type { ReactNode } from "react";
import type { ArticleEntry } from "../controller/articles";
import { siteTitle, type SiteDetails } from "../controller/site";

/** What is around every page: a way past the top, the top and the foot. */
export function SiteFrame({
  site,
  about = [],
  nav,
  wide,
  children,
}: {
  site: SiteDetails;
  /** The pages about the site itself, linked at the foot. */
  about?: ArticleEntry[];
  /** The editor's own links; a reader has none. */
  nav?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const width = wide ? "max-w-6xl" : "max-w-2xl";
  return (
    <>
      <a
        href="#content"
        className="sr-only z-50 bg-background p-3 underline focus:not-sr-only focus:absolute"
      >
        Skip to the content
      </a>
      <header className="border-b border-border print:hidden">
        <div
          className={`mx-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 ${width}`}
        >
          <Link href="/" className="py-1 font-display text-lg font-bold">
            {siteTitle(site)}
          </Link>
          {nav}
        </div>
      </header>
      {/* Focusable, so the skip link moves the keyboard and not just the view. */}
      <main
        id="content"
        tabIndex={-1}
        className={`mx-auto w-full grow px-4 py-8 outline-none ${width}`}
      >
        {children}
      </main>
      {about.length > 0 && (
        <footer className="border-t border-border print:hidden">
          <nav
            aria-label="About this site"
            className={`mx-auto flex flex-wrap gap-x-6 px-4 py-4 ${width}`}
          >
            {about.map(({ slug, name }) => (
              <Link
                key={slug}
                href={`/article/${slug}`}
                className="py-1 underline"
              >
                {name}
              </Link>
            ))}
          </nav>
        </footer>
      )}
    </>
  );
}
