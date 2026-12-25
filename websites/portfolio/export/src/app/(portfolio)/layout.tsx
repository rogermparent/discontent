import type { Metadata } from "next";
import {
  requireUsableSiteAddress,
  siteAddress,
} from "@discontent/publish/siteAddress";
import { AppLayout } from "portfolio-website-common/components/AppLayout";

/* An address nobody else could open stops the build here, not after Deploy. */
if (process.env.NODE_ENV === "production") requireUsableSiteAddress();

const address = siteAddress();

/** Each page names its own address (`./` is read against the page's path). */
export const metadata: Metadata = address
  ? { metadataBase: new URL(address), alternates: { canonical: "./" } }
  : {};

/**
 * Reader-facing chrome in the static export. The same AppLayout the editor
 * renders, without the owner slot — `next-auth` is editor-only, so nothing in
 * this tree may reach for it.
 */
export default async function PortfolioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppLayout>{children}</AppLayout>;
}
