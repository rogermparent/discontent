import { SITE_ADDRESS_ENV, siteAddress } from "@discontent/publish/siteAddress";
import type { Metadata } from "next";

/** What the owner says about the site, in the editor's Settings. */
export interface SiteDetails {
  title?: string;
  description?: string;
  /** `https://…`, where visitors open it. */
  address?: string;
}

/**
 * The only things a build is told. The export has no settings of its own to
 * read, so nothing else the editor keeps can reach it.
 */
export function siteEnv(site: SiteDetails): Record<string, string> {
  return {
    ARTICLES_SITE: JSON.stringify({
      title: site.title,
      description: site.description,
    }),
    ...(site.address ? { [SITE_ADDRESS_ENV]: site.address } : {}),
  };
}

export const siteTitle = (site: SiteDetails) => site.title || "Articles";

/** The export's side of `siteEnv`. */
export function siteFromEnv(): SiteDetails {
  const given = process.env.ARTICLES_SITE;
  return { ...(given ? JSON.parse(given) : {}), address: siteAddress() };
}

export function siteMetadata(site: SiteDetails): Metadata {
  const title = siteTitle(site);
  return {
    title: { default: title, template: `%s · ${title}` },
    description: site.description,
    openGraph: { type: "website", siteName: title },
    ...(site.address ? { metadataBase: new URL(site.address) } : {}),
  };
}

/** A day as readers see it, the same wherever the page is made. */
export const longDate = (date: number) =>
  new Date(date).toLocaleDateString("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export const isoDay = (date: number) =>
  new Date(date).toISOString().slice(0, 10);
