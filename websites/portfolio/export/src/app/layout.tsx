import type { Metadata } from "next";
import "./globals.css";
import { fontVariables } from "portfolio-website-common/components/AppLayout/fonts";
import { getSiteMetadata } from "portfolio-website-common/config/metadata";

export const metadata: Metadata = getSiteMetadata();

/** Keep in sync with the editor's root layout. */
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
