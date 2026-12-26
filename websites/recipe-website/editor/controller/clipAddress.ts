/**
 * The address a page saved with the "Save recipe" bookmark is credited to.
 *
 * The person was signed in, or followed a link from their mail, so the
 * address bar can hold what is theirs — a gift or sign-in token, their
 * email — and a recipe's source is shown on the public site. The page's own
 * canonical address wins when it is on the same site; either way the
 * fragment, any user name and password, and every part of the query that
 * doesn't name the page go.
 */
import { registrableDomain } from "recipe-website-common/util/roundupPage";

/**
 * The query names that say which page it is; every other one goes. A list of
 * what to drop can't be complete: each newsletter has its own name for its
 * reader.
 */
const PAGE_QUERY =
  /^(p|v|id|page_?id|post|post_?id|article|article_?id|recipe|recipe_?id|slug)$/i;

/** The same site: `m.food.test` and `www.food.test`, never another blog. */
function sameSite(one: URL, other: URL): boolean {
  const site = registrableDomain(one.hostname);
  return (
    one.host === other.host ||
    (!!site && site === registrableDomain(other.hostname))
  );
}

function webUrl(raw: string | undefined): URL | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

/** The address to keep, or nothing when `raw` is no web page's. */
export function clipAddress(
  raw: string,
  canonical?: string,
): string | undefined {
  const page = webUrl(raw);
  if (!page) return undefined;
  const own = webUrl(canonical);
  /* A canonical that is the site's front page is a site's mistake. */
  const named =
    own &&
    sameSite(own, page) &&
    (own.pathname !== "/" || own.search !== "" || page.pathname === "/")
      ? own
      : page;
  named.hash = "";
  named.username = "";
  named.password = "";
  for (const name of [...named.searchParams.keys()]) {
    if (!PAGE_QUERY.test(name)) named.searchParams.delete(name);
  }
  return named.href;
}
