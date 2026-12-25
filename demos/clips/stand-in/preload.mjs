/*
 * Loaded into the deploy script and wrangler (`bin/pnpm`): their requests to
 * Cloudflare's API go to the practice host instead. Without one named, they
 * go nowhere.
 */
const API = "https://api.cloudflare.com/client/v4";
const practice = process.env.PRACTICE_HOST_API;
if (!practice) throw new Error("PRACTICE_HOST_API is not set.");

/* What wrangler reads. */
process.env.CLOUDFLARE_API_BASE_URL = practice;
process.env.WRANGLER_HIDE_BANNER = "true";

/* What `deploy-pages.mjs` uses. */
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith(API)) throw new Error(`Not in a demo clip: ${url}`);
  return realFetch(url.replace(API, practice), init);
};
