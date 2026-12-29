/**
 * Asked by this app's own page: another site's must not be able to. Browsers
 * leave `sec-fetch-site` out on plain `http`, and say the origin all the same.
 */
export function isFromHere({ headers }: Request): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = headers.get("origin");
  return !!origin && URL.parse(origin)?.host === headers.get("host");
}
