import { tabTitle } from "recipe-website-common/components/AppShell/pageTitle";
import { defineShell } from "recipe-website-common/shell/appShell";

/** Names the shell's lock, channel and records. */
export const SHELL_NAME = "recipe-shell";

/** The manifest's `start_url`. */
export const START_URL = "/";

/*
 * 70f: the reader site's shell is the editor's (`common/shell/`), with
 * nobody signed in: no form pages, and one session per device, nobody's.
 */
defineShell(() => ({
  name: SHELL_NAME,
  startUrl: START_URL,
  skipPrefixes: ["/uploads/", "/image/", "/_next/", "/icons/"],
  resolve: (url) => url.pathname + url.search + url.hash,
  title: tabTitle,
  /* A line typed on `/shopping` is seen as it is typed (`work.ts`). */
  holdsWork: () => false,
  navigate: (url) => location.assign(url),
}));
