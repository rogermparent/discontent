import Link from "next/link";
import { PaletteFiles } from "recipe-website-common/components/CommandPalette/loadPalette";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";

/*
 * 66d: what the service worker shows offline for a page this device has not
 * kept. Kept with the shell at install, so it wears the site's theme and a
 * reader's own Light/Dark choice. Recipes you have saved, and pages you
 * have visited, open offline as they were; with every recipe kept (the
 * installed app, or Saved's button) few pages are left for this one. Also shown
 * for a signal too weak to bring a page in half a minute.
 * It names ⌘K's files, which no other page does, so the worker keeps them too.
 */
export const metadata = {
  title: "Offline",
  robots: { index: false },
};

const LINK =
  "inline-flex min-h-11 items-center rounded-md underline underline-offset-4 hover:text-primary";

export default function OfflinePage() {
  return (
    <PageMain>
      <PaletteFiles />
      <PageSection maxWidth="xl" grow>
        <PageHeading>You&apos;re offline</PageHeading>
        <div
          className="mx-2 my-4 flex flex-col gap-3"
          data-testid="offline-page"
        >
          <p>
            Or the signal is too weak, and this page isn&apos;t kept on this
            device. Recipes you&apos;ve saved and pages you&apos;ve opened
            before still work, and so do search and your shopping lists.
          </p>
          <ul className="flex flex-wrap gap-x-6">
            <li>
              <Link className={LINK} href="/bookmarks">
                Saved recipes
              </Link>
            </li>
            <li>
              <Link className={LINK} href="/shopping">
                Shopping lists
              </Link>
            </li>
            <li>
              <Link className={LINK} href="/search">
                Search
              </Link>
            </li>
            <li>
              <Link className={LINK} href="/">
                Home
              </Link>
            </li>
          </ul>
        </div>
      </PageSection>
    </PageMain>
  );
}
