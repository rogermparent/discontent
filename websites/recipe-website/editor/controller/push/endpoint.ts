/**
 * 69n review: which push endpoints this editor will ever POST to. A
 * subscription's endpoint comes from a browser, so it is the browsers' push
 * services only — https on the default port, no credentials, one of these
 * hosts — never an address on the LAN or this machine. Checked when a
 * subscription is saved, when one is read back (a record that fails is
 * dropped), and again before each send; the connection itself refuses a
 * private address (`pushAgent`).
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { Agent } from "node:https";
import type { LookupFunction } from "node:net";
import { isBlockedAddress } from "@discontent/url-guard/urlGuard";

/** Exact hosts: Chrome / Edge (FCM), Firefox, Safari. */
const PUSH_HOSTS: ReadonlySet<string> = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);

/** Any host under these: Firefox's regional hosts, Windows (WNS), Apple's. */
const PUSH_HOST_SUFFIXES: readonly string[] = [
  ".push.services.mozilla.com",
  ".notify.windows.com",
  ".push.apple.com",
];

/** TEST_MODE only, with the test sender on: Playwright's stand-in endpoints. */
const TEST_HOST_SUFFIX = ".invalid";

export interface EndpointOptions {
  /** Allow `https://*.invalid/…` (TEST_MODE's recording sender). */
  testHosts?: boolean;
}

/** Whether `endpoint` is a browser push service's URL this editor may POST to. */
export function allowedPushEndpoint(
  endpoint: string,
  { testHosts = false }: EndpointOptions = {},
): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  /* `URL` empties the port when it is the scheme's default (443). */
  if (url.port !== "") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (PUSH_HOSTS.has(host)) return true;
  if (
    PUSH_HOST_SUFFIXES.some(
      (suffix) => host.endsWith(suffix) && host.length > suffix.length,
    )
  ) {
    return true;
  }
  return (
    testHosts &&
    host.endsWith(TEST_HOST_SUFFIX) &&
    host.length > TEST_HOST_SUFFIX.length
  );
}

/**
 * A DNS step that refuses a name resolving to any private, loopback,
 * link-local or reserved address — whatever the allowlist said.
 */
export const guardedLookup = ((hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    const all = (options as { all?: boolean }).all === true;
    const list = (addresses ?? []) as LookupAddress[];
    let failure: NodeJS.ErrnoException | null = error;
    if (
      !failure &&
      (list.length === 0 ||
        list.some(({ address }) => isBlockedAddress(address)))
    ) {
      failure = Object.assign(
        new Error(`push refused: ${hostname} is not a public address`),
        { code: "EPUSHREFUSED" },
      );
    }
    if (failure) {
      if (all)
        (callback as (e: Error, a: LookupAddress[]) => void)(failure, []);
      else callback(failure, "", 4);
      return;
    }
    if (all) {
      (callback as (e: null, a: LookupAddress[]) => void)(null, list);
    } else {
      callback(null, list[0].address, list[0].family);
    }
  });
}) as LookupFunction;

let agent: Agent | undefined;

/** The connection every real send goes through (keep-alive, guarded DNS). */
export function pushAgent(): Agent {
  agent ??= new Agent({ keepAlive: true, lookup: guardedLookup });
  return agent;
}
