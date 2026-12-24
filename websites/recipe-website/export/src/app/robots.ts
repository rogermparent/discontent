import type { MetadataRoute } from "next";
import { siteAddress } from "recipe-website-common/config/siteAddress";

export const dynamic = "force-static";

/** `/robots.txt`: open to every crawler, and where the sitemap is. */
export default function robots(): MetadataRoute.Robots {
  const address = siteAddress();
  return {
    rules: { userAgent: "*", allow: "/" },
    ...(address ? { sitemap: `${address}/sitemap.xml` } : {}),
  };
}
