import type { ReactNode } from "react";
import { readSettings } from "@/settings";
import { ShareSiteProvider } from "recipe-website-common/components/ShoppingPage/ShareSite";

/** A list sent as a link opens on the public site, whose address is a setting. */
export default async function ShoppingLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { siteAddress } = await readSettings();
  return (
    <ShareSiteProvider site={{ address: siteAddress, owner: true }}>
      {children}
    </ShareSiteProvider>
  );
}
