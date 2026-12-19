/**
 * The editor's SSRF guard (46a; 44b's Eb4/Eb9, moved here from
 * `agent/tools/`): which URLs this server may fetch.
 *
 * Every fetch of a URL someone else chose goes through it: the importer's
 * page, image and probe fetches, roundups, a video's followed link, 45b's
 * fill and the save-time `imageImportUrl` (all through `guardedFetch`,
 * `guardedFetch.ts`), yt-dlp's URL, the import API routes' up-front check,
 * and the agent's `web_fetch` and tool arguments (which wrap a refusal in
 * `toolError`).
 *
 * A URL is refused when it is not http(s), when its host is local or private
 * by name or literal (`isPrivateHost`, plus `isBlockedAddress` for every
 * literal form), or when any address its name resolves to is (a DNS lookup).
 * `checkUrl` also hands back the addresses it checked, and `guardedFetch`
 * connects to those and nothing else (47a, `pinnedDispatcher.ts`): the name
 * is not resolved again, so DNS rebinding between the check and the connect
 * (Eb4, Da3) is closed.
 *
 * **Since 47b the checks live in `@discontent/url-guard`** (`urlGuard.ts`
 * there), which the portfolio editor uses too; this module re-exports them
 * and keeps what is the recipe editor's own: the test allowance below.
 *
 * **The test allowance.** `allowHosts` exempts named hosts — a test's
 * fixture server. Callers pass it explicitly (the agent's
 * `AgentToolsetTesting`, tests); the importer reads `fetchGuardOptions()`,
 * which is empty in the editor: only `setFetchGuardTesting` (tests and
 * `scripts/agent-measure.ts`) or, under `TEST_MODE` / `VITEST` only,
 * `RECIPE_TEST_FETCH_ALLOW` and `RECIPE_TEST_DNS` fill it. A source scan
 * (`test/urlGuard.test.ts`) keeps every production path from naming them.
 * Since 68r the curator's toolsets take `curatorTestAllowance()`: under
 * `TEST_MODE` only, and only the `RECIPE_TEST_FETCH_ALLOW` entries that are
 * this server's own loopback origin (`<name>:<PORT>`), and there only
 * paths under `/uploads/`.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import {
  hostAllowed,
  type UrlGuardOptions,
} from "@discontent/url-guard/urlGuard";

export {
  DEFAULT_LOOKUP_OPTIONS,
  checkUrl,
  hostAllowed,
  isBlockedAddress,
  urlRefusal,
  type UrlCheck,
  type UrlGuardOptions,
  type UrlRefusal,
  type UrlRefusalReason,
} from "@discontent/url-guard/urlGuard";

/* ------------------------------------------------------------------ */
/* The test allowance (46a)                                            */
/* ------------------------------------------------------------------ */

/** What a test lets through the importer's guard. */
export interface FetchGuardTesting {
  allowHosts?: readonly string[];
  lookup?: (host: string) => Promise<string[]>;
}

/** Host names (any port) or `host:port` pairs, comma-separated. */
export const TEST_FETCH_ALLOW_ENV = "RECIPE_TEST_FETCH_ALLOW";
/**
 * A stand-in resolver, `name=address` pairs, comma-separated; `*=address`
 * answers every other name. A name may be listed twice for two addresses.
 */
export const TEST_DNS_ENV = "RECIPE_TEST_DNS";

let testing: FetchGuardTesting | undefined;

/**
 * **Tests and `scripts/agent-measure.ts` only** (a source scan in
 * `test/urlGuard.test.ts` says so): what the importer's guard lets through
 * in this process, in place of the environment's test allowance.
 * `undefined` goes back to the environment's.
 */
export function setFetchGuardTesting(value: FetchGuardTesting | undefined) {
  testing = value;
}

/** A test run: Playwright's server (`TEST_MODE`) or vitest and its children. */
function isTestRun(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.TEST_MODE || env.VITEST);
}

function listOf(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function stubLookup(spec: string): (host: string) => Promise<string[]> {
  const table = new Map<string, string[]>();
  for (const entry of listOf(spec)) {
    const at = entry.indexOf("=");
    if (at <= 0) continue;
    const name = entry.slice(0, at).trim().toLowerCase();
    const address = entry.slice(at + 1).trim();
    table.set(name, [...(table.get(name) ?? []), address]);
  }
  return async (host) => {
    const found = table.get(host.toLowerCase()) ?? table.get("*");
    if (!found) throw new Error(`no ${TEST_DNS_ENV} entry for ${host}`);
    return found;
  };
}

/**
 * The importer's guard options: nothing in the editor. Under a test run
 * only, `setFetchGuardTesting`'s value, else the environment's
 * (`RECIPE_TEST_FETCH_ALLOW`, `RECIPE_TEST_DNS`) — held to a curator call's
 * path rule inside its `withImporterPathScope` (68r).
 */
export function fetchGuardOptions(
  env: NodeJS.ProcessEnv = process.env,
): UrlGuardOptions {
  if (testing) return withinImporterPathScope(testing);
  if (!isTestRun(env)) return {};
  const allowHosts = listOf(env[TEST_FETCH_ALLOW_ENV]);
  const dns = env[TEST_DNS_ENV]?.trim();
  return withinImporterPathScope({
    ...(allowHosts.length ? { allowHosts } : {}),
    ...(dns ? { lookup: stubLookup(dns), checkOnlyLookup: true } : {}),
  });
}

/*
 * 68r: a curator tool call made under its test allowance's path rule
 * (`/uploads/`) runs inside this scope, so the importer's own fetches for
 * that call — the page, its images, each redirect hop — are held to the
 * same rule: the test allowance's hosts count only under the prefix. On
 * `globalThis`, as the agent's other stores are (`llm/agentContext.ts`):
 * Next bundles a module once per route.
 */
interface ImporterPathScopeGlobal {
  __discontentImporterPathScope?: AsyncLocalStorage<string>;
}

function importerPathScope(): AsyncLocalStorage<string> {
  const global = globalThis as ImporterPathScopeGlobal;
  global.__discontentImporterPathScope ??= new AsyncLocalStorage<string>();
  return global.__discontentImporterPathScope;
}

/**
 * Runs `fn` with the importer's test allowance held to paths under
 * `prefix` (68r); no prefix: just runs it. Only the curator's bridge calls
 * it, with its guard's `allowPathPrefix`.
 */
export function withImporterPathScope<T>(
  prefix: string | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  return prefix === undefined ? fn() : importerPathScope().run(prefix, fn);
}

function withinImporterPathScope(options: UrlGuardOptions): UrlGuardOptions {
  const prefix = importerPathScope().getStore();
  return prefix !== undefined && options.allowHosts?.length
    ? { ...options, allowPathPrefix: prefix }
    : options;
}

/**
 * The only paths of that origin the curator may fetch (68r review): the
 * fixture pages. Never `/settings/test-*` (the TEST_MODE-only routes that
 * point the model elsewhere, change the editor's role, hold writes…), `/`
 * or `/api/*`.
 */
export const CURATOR_TEST_PATH_PREFIX = "/uploads/";

/** The loopback names a curator test origin may use (68r): the specs' two. */
const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1"]);

/**
 * 68r (Roger's r04 on the 67 confirm page): the curator's test allowance —
 * the Playwright server's own origin, so a curator run can hold and apply an
 * import of a fixture page this server serves (`/uploads/naan.html`).
 *
 * Only when **all** of these hold, else `undefined` (no allowance):
 *
 * - `TEST_MODE` is set — Playwright's `start:test` / `dev:test` and nothing
 *   else: not vitest (`VITEST` alone gives nothing here), not the
 *   workstation unit, not the Pi image;
 * - `PORT`, which `next start` / `next dev` set to the port this server
 *   listens on, is a number;
 * - and `RECIPE_TEST_FETCH_ALLOW` names this server's own origin as
 *   `<loopback name>:<PORT>`.
 *
 * What it returns is only those `host:port` entries: a bare host (any port),
 * another port, or a name that is not loopback is dropped. So the allowance
 * is this server and no other loopback service (a local model, SearXNG),
 * and never a LAN or public host — and on it only paths under `/uploads/`
 * (`allowPathPrefix`): the guard refuses any other path there, a redirect
 * hop's included, and the bridge holds the importer's own fetches for the
 * call to the same rule (`withImporterPathScope`). Every other guard rule
 * stands: other hosts are checked and pinned as before (46a, 47a).
 */
export function curatorTestAllowance(
  env: NodeJS.ProcessEnv = process.env,
): { allowHosts: string[]; allowPathPrefix: string } | undefined {
  if (!env.TEST_MODE) return undefined;
  const port = env.PORT?.trim() ?? "";
  if (!/^\d{1,5}$/.test(port)) return undefined;
  const allowHosts = listOf(env[TEST_FETCH_ALLOW_ENV]).filter((entry) => {
    if (!URL.canParse(`http://${entry}`)) return false;
    const url = new URL(`http://${entry}`);
    return (
      url.host === entry.toLowerCase() &&
      url.port === port &&
      LOOPBACK_NAMES.has(url.hostname)
    );
  });
  return allowHosts.length > 0
    ? {
        allowHosts: allowHosts.map((entry) => entry.toLowerCase()),
        allowPathPrefix: CURATOR_TEST_PATH_PREFIX,
      }
    : undefined;
}

/**
 * `url`'s host is in the test allowance — how a roundup page served by a
 * test's fixture server keeps its loopback links (46a: a private page's
 * private links are otherwise dropped). Always `false` in the editor.
 */
export function isTestAllowedUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  return hostAllowed(new URL(url), fetchGuardOptions().allowHosts);
}
