import type { Metadata } from "next";
import {
  requireUsableSiteAddress,
  siteAddress,
} from "@discontent/publish/siteAddress";
import "./globals.css";
import { fontVariables } from "portfolio-website-common/components/AppLayout/fonts";

/* An address nobody else could open stops the build here, not after Deploy. */
if (process.env.NODE_ENV === "production") requireUsableSiteAddress();

const address = siteAddress();

export const metadata: Metadata = {
  title: "Portfolio",
  description: "A portfolio built on Discontent.",
  /* Each page names its own address (`./` is read against the page's path). */
  ...(address && {
    metadataBase: new URL(address),
    alternates: { canonical: "./" },
  }),
};

/** Keep in sync with the editor's root layout, which has no site address. */
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${fontVariables} scroll-smooth`}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col bg-background text-foreground">
        {children}
      </body>
    </html>
  );
}
