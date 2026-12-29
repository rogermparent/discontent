import type { Metadata } from "next";
import { getSiteConfig } from "./site";

/**
 * Every page's defaults, for both apps' root layouts. The template puts the
 * owner's name on a case study's browser tab and on its card when the link is
 * shared: "Recipe editor · Ada Lovelace" rather than "Recipe editor" alone.
 */
export function getSiteMetadata(): Metadata {
  const { title, description } = getSiteConfig();
  return {
    title: { default: title, template: `%s · ${title}` },
    description,
    openGraph: { type: "website", siteName: title },
  };
}
