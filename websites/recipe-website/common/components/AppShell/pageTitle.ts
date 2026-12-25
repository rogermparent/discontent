import { getSiteConfig } from "../../config/site";

/**
 * What a tab is called (70e). Most pages say their own title; the forms, the
 * search and Settings have only the site's, which would make every such tab
 * read the same.
 */

const NAMED: [RegExp, string][] = [
  [/^\/$/, "Home"],
  [/^\/recipes(\/\d+)?$/, "Recipes"],
  [/^\/featured-recipes(\/\d+)?$/, "Featured"],
  [/^\/featured-recipe\/new$/, "Feature a recipe"],
  [/^\/featured-recipe\/[^/]+\/edit$/, "Edit a feature"],
  [/^\/search$/, "Search"],
  [/^\/make$/, "What can I make?"],
  [/^\/new-recipe$/, "New recipe"],
  [/^\/group\/new$/, "New plan"],
  [/^\/tags$/, "Tags"],
  [/^\/tags\/new$/, "New tag"],
  [/^\/jobs\/[^/]+$/, "Job"],
];

/** A slug as words: `onion-soup` is "onion soup". */
export const words = (slug: string): string => {
  try {
    return decodeURIComponent(slug).replaceAll("-", " ");
  } catch {
    return slug;
  }
};
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** `title` as the page says it, or, when that is only the site's, a name. */
export function pageTitle(title: string, url: string, site: string): string {
  if (title && title !== site) return title;
  const { pathname, searchParams } = new URL(url, "https://app.invalid");
  const query = searchParams.get("q")?.trim();
  if (pathname === "/search" && query) return `Search: ${query}`;
  if (pathname === "/new-recipe" && searchParams.has("import")) {
    return "Import a recipe";
  }
  const named = NAMED.find(([path]) => path.test(pathname));
  if (named) return named[1];
  const form = /^\/(?:recipe|group|tags)\/([^/]+)\/(edit|copy)$/.exec(pathname);
  if (form) return `${sentence(form[2])} ${words(form[1])}`;
  /* `/settings/my-days`: "Settings: my days". */
  const [first, ...rest] = pathname.split("/").filter(Boolean).map(words);
  return sentence([first, rest.join(" ")].filter(Boolean).join(": "));
}

/**
 * The page on screen is the service worker's "You're offline", in place of a
 * page this device has no copy of.
 */
export const offlinePageShown = (): boolean =>
  document.querySelector('[data-testid="offline-page"]') !== null;

/** `pageTitle` in this document: a page that couldn't be shown says nothing. */
export function tabTitle(title: string, url: string): string {
  if (title === document.title && offlinePageShown()) return "";
  return pageTitle(title, url, getSiteConfig().title);
}
