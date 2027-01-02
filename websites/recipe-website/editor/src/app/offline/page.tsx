import { PaletteFiles } from "recipe-website-common/components/CommandPalette/loadPalette";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";

/*
 * 64b: what the service worker shows offline for a page it has not kept
 * (`public/sw.js`). Fetched with its styles when a worker installs, and again
 * after signing out or in, so it wears the owner's theme. Served signed out
 * too: it says nothing private. The pages it links are the ones the worker
 * keeps when visited online, by a full load or a soft navigation. It names
 * ⌘K's files, which no other page does, so the worker keeps them too.
 */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Offline",
  robots: { index: false },
};

const KEPT = [
  { href: "/shopping", name: "Shopping list" },
  { href: "/bookmarks", name: "Saved recipes" },
  { href: "/search", name: "Search" },
  { href: "/make", name: "What can I make" },
  { href: "/", name: "Home" },
];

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
            This page needs the editor. Your recipes, plans and tags, Saved, the
            shopping list, search and What can I make open without it once
            you&apos;ve used the app signed in, until you sign out.
          </p>
          <ul className="flex flex-wrap gap-4">
            {KEPT.map(({ href, name }) => (
              <li key={href}>
                {/* A full load, never a soft one: the worker answers it. */}
                <a className="underline" href={href}>
                  {name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </PageSection>
    </PageMain>
  );
}
