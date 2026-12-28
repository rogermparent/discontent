import type { ReactNode } from "react";
import { readSettings } from "@/settings";
import { ShareSiteProvider } from "recipe-website-common/components/ShoppingPage/ShareSite";

/** A list sent as a link opens on the public site, whose address is a setting. */
export default async function ShoppingLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { siteAddress, editorAddress } = await readSettings();
  return (
    <ShareSiteProvider
      site={{ address: siteAddress, editor: editorAddress, owner: true }}
    >
      {children}
    </ShareSiteProvider>
  );
}
