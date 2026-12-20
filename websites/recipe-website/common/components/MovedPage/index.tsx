import Link from "next/link";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { GoOn } from "./GoOn";

/**
 * The static export's answer at a former slug (the former-slug redirects):
 * a static host cannot send a 301 per page from the build, so the page at
 * the old address sends the reader on — a meta refresh that works with no
 * script, the canonical link that tells a search engine where the item
 * lives, a `location.replace` for a reader who arrived by the app's own
 * navigation (a meta added after load does not fire), and a plain link.
 *
 * React hoists the `<meta>` and `<link>` into the document's head.
 */
export function MovedPage({ href, what }: { href: string; what: string }) {
  return (
    <PageMain>
      <meta httpEquiv="refresh" content={`0; url=${href}`} />
      <link rel="canonical" href={href} />
      <GoOn href={href} />
      <PageSection>
        <p className="py-8 text-center" data-testid="moved-page">
          This {what} has moved: <Link href={href}>{href}</Link>
        </p>
      </PageSection>
    </PageMain>
  );
}

export default MovedPage;
