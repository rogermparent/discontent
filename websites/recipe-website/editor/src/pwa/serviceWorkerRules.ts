/*
 * 64b: the registrar's rules (`ServiceWorker.tsx`), pure so they are tested
 * on their own (`test/editorServiceWorker.test.ts`).
 */

/** The worker's URL for a build. */
export function scriptUrl(build: string): string {
  return `/sw.js?build=${encodeURIComponent(build)}`;
}

/** The build a worker was registered for (its `?build=`). */
export function workerBuild(
  worker: Pick<ServiceWorker, "scriptURL"> | null | undefined,
): string | undefined {
  if (!worker) return undefined;
  try {
    return new URL(worker.scriptURL).searchParams.get("build") ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether this page registers its own build's worker (the export's 66d
 * rule): when no worker runs yet, when the running one is this build's, or
 * when the host says this page is the newest build. Never an old page (a
 * copy served offline, a tab left open) bringing its older worker back.
 */
export function shouldRegister(
  active: string | undefined,
  page: string,
  latest: string | undefined,
): boolean {
  return active === undefined || active === page || latest === page;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Where the editor registers its worker: the installed app's HTTPS origin
 * (the LAN address, "The LAN HTTPS address" in agent-epic-64.md), or
 * loopback when the server says so (`allowLoopback`: TEST_MODE, the
 * Playwright suite). Never plain `http://<host>:3000` — no browser allows it
 * there (not a secure context), and none is tried — nor the workstation's
 * own `http://localhost:3000`, which is no installed app.
 */
export function canRegister(
  where: { protocol: string; hostname: string; secure: boolean },
  allowLoopback: boolean,
): boolean {
  if (!where.secure) return false;
  if (where.protocol === "https:") return true;
  return allowLoopback && where.protocol === "http:"
    ? LOOPBACK.has(where.hostname)
    : false;
}

/** The caches `public/sw.js` makes, in any version (its `OWN`). */
export const OWN_CACHE =
  /^(?:(?:static|pages|meta|saved|search|library|taken)-v\d+|shell-.+)$/;

/**
 * The pages the worker keeps for offline use — `sw-routes.js`'s
 * `isKeptPage`, which the unit test holds this to: a soft navigation to one
 * of them asks the worker to keep it.
 */
export function isKeptPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/search" ||
    pathname === "/bookmarks" ||
    pathname === "/shopping" ||
    /^\/recipe\/[^/]+\/?$/.test(pathname)
  );
}

/** Written before a purge, replaced once the worker says it is done. */
export const PURGE_PENDING = "pending";

/**
 * Who a page was rendered for: `guest`, or `owner:<key>` where the key is a
 * hash of the user's id (the root layout's), so another account is another
 * session.
 */
export function sessionMarker(key: string | undefined): string {
  return key ? `owner:${key}` : "guest";
}

/**
 * Whether the kept copies must go: the page was rendered for another
 * session than the one before it — signed out (from here, from Settings'
 * "Sign out everywhere" on another device, or a session that ran out),
 * signed in, or as someone else — or a purge was started and never
 * confirmed (`PURGE_PENDING`). Nothing recorded yet is no change: nothing
 * was kept for anyone else.
 */
export function sessionChanged(
  before: string | null | undefined,
  now: string,
): boolean {
  return before !== null && before !== undefined && before !== now;
}
