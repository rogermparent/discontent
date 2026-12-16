import Link from "next/link";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";

/*
 * 64b: what the service worker shows offline for a page it has not kept.
 * Fetched (and its styles cached) when the worker installs and every hour
 * after, so it wears the owner's theme — dark by default — and a reader's
 * own Light/Dark choice, read from this browser before paint.
 */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Offline",
  robots: { index: false },
};

export default function OfflinePage() {
  return (
    <PageMain>
      <PageSection maxWidth="xl" grow>
        <PageHeading>You&apos;re offline</PageHeading>
        <div
          className="mx-2 my-4 flex flex-col gap-3"
          data-testid="offline-page"
        >
          <p>
            This page isn&apos;t saved on this device. The shopping list works
            offline — ticks, typed lines and removals sync when you&apos;re
            back.
          </p>
          <ul className="flex flex-wrap gap-4">
            <li>
              <Link className="underline" href="/shopping">
                Shopping list
              </Link>
            </li>
            <li>
              <Link className="underline" href="/bookmarks">
                Saved recipes
              </Link>
            </li>
            <li>
              <Link className="underline" href="/">
                Home
              </Link>
            </li>
          </ul>
        </div>
      </PageSection>
    </PageMain>
  );
}
