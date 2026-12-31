import type { ReactNode } from "react";
import { SiteFrame } from "articles-website-common/components/SiteFrame";
import { readArticles } from "articles-website-common/controller/articles";
import { bySubject } from "articles-website-common/controller/bySubject";
import {
  siteFromEnv,
  siteMetadata,
} from "articles-website-common/controller/site";
import "./globals.css";

export const metadata = siteMetadata(siteFromEnv());

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { about } = bySubject(await readArticles());
  return (
    <html lang="en">
      <body>
        <SiteFrame site={siteFromEnv()} about={about}>
          {children}
        </SiteFrame>
      </body>
    </html>
  );
}
