import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import { AppLayout } from "recipe-website-common/components/AppLayout";
import { getSiteConfig } from "recipe-website-common/config/site";
import { readSettings } from "@/settings";
import { auth } from "@/auth";
import { AskBanner } from "@/ask/AskBanner";
import { PaletteAsk } from "@/ask/PaletteAsk";
import { JobsLiveChip } from "@/jobs/JobsLiveChip";
import { askAvailable } from "recipe-editor/controller/ask/available";
import { OwnerFooterLinks } from "./OwnerFooterLinks";
import { PaletteAuthItem } from "./PaletteAuthItem";
import { themeColorMeta } from "@/pwa/themeColor";
import { editorDefaultMode, editorTheme } from "@/pwa/editorTheme";
import { ServiceWorker } from "@/pwa/ServiceWorker";
import { APP_SHORT_NAME } from "@/pwa/identity";

const { title, description } = getSiteConfig();

export const metadata: Metadata = {
  title,
  description,
  /* 64a: iOS's "Add to Home Screen" title; Android reads the manifest. */
  appleWebApp: { capable: true, title: APP_SHORT_NAME },
};

/**
 * 64a: the status bar matches the masthead (the owner's theme, both modes),
 * and `viewport-fit=cover` lets the installed app draw edge to edge — the
 * bottom bars already pad themselves with `env(safe-area-inset-bottom)`,
 * which is 0 without it; `globals.css` pads the sides for a landscape cutout.
 */
export async function generateViewport(): Promise<Viewport> {
  const { theme } = await readSettings();
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor: themeColorMeta(editorTheme(theme)),
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { theme, footerNote, contact } = await readSettings();
  const session = await auth();
  const isOwner = !!session;
  /* Ask (43q): a signed-in editor with a model set up; never the export. */
  const ask = isOwner && askAvailable();
  return (
    <AppLayout
      theme={theme}
      /* 64d: dark unless a saved choice says otherwise. */
      defaultMode={editorDefaultMode(theme)}
      footer={{ note: footerNote, contact }}
      footerNavItems={<OwnerFooterLinks />}
      isOwner={isOwner}
      commandPaletteAuth={<PaletteAuthItem isOwner={isOwner} />}
      commandPaletteAsk={ask ? <PaletteAsk /> : undefined}
      /* 48c: "2 running · 1 queued" in the masthead while a job is live. */
      liveStatus={
        isOwner
          ? {
              desktop: <JobsLiveChip />,
              phone: <JobsLiveChip compact />,
            }
          : undefined
      }
    >
      {/* "Filled in from" over a page Ask opened (`?ask=`). */}
      <Suspense fallback={null}>
        <AskBanner />
      </Suspense>
      {children}
      {/* 64b: the service worker, and "Update ready" when a new build is up. */}
      <ServiceWorker />
    </AppLayout>
  );
}
