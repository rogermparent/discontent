import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppLayout } from "recipe-website-common/components/AppLayout";
import {
  getSiteConfig,
  getSiteTheme,
  getSiteFooter,
} from "recipe-website-common/config/site";
import { themeColorMeta } from "../pwa/themeColor";
import { appNames } from "../pwa/identity";
import { ServiceWorker } from "../pwa/ServiceWorker";
import { SavedOffline } from "../pwa/SavedOffline";

const { title, description } = getSiteConfig();

export const metadata: Metadata = {
  title,
  description,
  /* 66d: iOS's "Add to Home Screen" title; Android reads the manifest. */
  appleWebApp: { capable: true, title: appNames().shortName },
};

/**
 * 66d: the status bar matches the masthead (the site theme, both modes), and
 * `viewport-fit=cover` lets the installed app draw edge to edge, as the
 * editor's does (64a).
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: themeColorMeta(getSiteTheme()),
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Baked at build time from SITE_THEME (see editor exportAction). Static
  // prerender inlines <style data-theme-default>; the pre-paint script +
  // ThemeVarsProvider still let visitors override it.
  return (
    <AppLayout theme={getSiteTheme()} footer={getSiteFooter()}>
      {/* 66d: installable and offline — the worker, its "Update ready",
          and saved recipes kept on this device. */}
      <ServiceWorker />
      <SavedOffline />
      {children}
    </AppLayout>
  );
}
