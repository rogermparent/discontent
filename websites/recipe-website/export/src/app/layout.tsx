import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import { AppLayout } from "recipe-website-common/components/AppLayout";
import {
  getSiteConfig,
  getSiteTheme,
  getSiteFooter,
} from "recipe-website-common/config/site";
import { requireUsableSiteAddress } from "recipe-website-common/config/siteAddress";
import {
  publicSiteDescription,
  siteShareMetadata,
} from "recipe-website-common/controller/data/readShareMetadata";
import { ThemeColorSync } from "recipe-website-common/components/AppLayout/ThemeColorSync";
import { appColors, themeColorMeta } from "../pwa/themeColor";
import { exportDefaultMode, exportTheme } from "../pwa/exportTheme";
import { appNames } from "../pwa/identity";
import { ServiceWorker } from "../pwa/ServiceWorker";
import { SavedOffline } from "../pwa/SavedOffline";
import { KeepRecipes } from "../pwa/KeepRecipes";
import { KeptNote } from "../pwa/KeptNote";
import { InstallCard } from "../pwa/InstallCard";
import { installPromptScript } from "../pwa/installPrompt";
import { BarShoppingCount } from "../shopping/BarShoppingCount";
import {
  AppShell,
  PhoneTabs,
  RecipeItemActions,
  ShellProvider,
  TabStrip,
} from "../pwa/shell";
import { SHELL_NAME, START_URL } from "../pwa/shellInstance";
import { appWindowPrePaintScript } from "recipe-website-common/shell/capture";
import { resumePrePaintScript } from "recipe-website-common/shell/session";

const { title } = getSiteConfig();

/* A localhost address stops the build here, not after it is published. */
if (process.env.NODE_ENV === "production") requireUsableSiteAddress();

export const metadata: Metadata = {
  title,
  description: publicSiteDescription(),
  /* What a shared link shows, on every page that says nothing of its own. */
  ...siteShareMetadata(),
  /* 66d: iOS's "Add to Home Screen" title; Android reads the manifest. */
  appleWebApp: { capable: true, title: appNames().shortName },
};

/**
 * 66d: the status bar matches the masthead (the site theme, both modes), and
 * `viewport-fit=cover` lets the installed app draw edge to edge, as the
 * editor's does (64a). 67b: dark unless the baked theme says otherwise.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: themeColorMeta(exportTheme(getSiteTheme())),
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Baked at build time from SITE_THEME (see editor exportAction). Static
  // prerender inlines <style data-theme-default>; the pre-paint script +
  // ThemeVarsProvider still let visitors override it. 67b: dark by default
  // (`exportDefaultMode`), set by next-themes' own script before first paint.
  const theme = getSiteTheme();
  const mode = exportDefaultMode(theme);
  const colors = appColors(exportTheme(theme));
  return (
    <AppLayout
      theme={theme}
      defaultMode={mode}
      footer={getSiteFooter()}
      phoneTabs={<PhoneTabs />}
      shoppingCount={<BarShoppingCount />}
    >
      {/* 70f: the installed app's tabs, as the editor's (70e): under the
          masthead, with their room there from the first paint. Nothing in
          a browser tab. */}
      <script dangerouslySetInnerHTML={{ __html: appWindowPrePaintScript() }} />
      <TabStrip />
      {/* Opened from the icon with a page to go back to, the start page
          isn't shown on the way (`shell.css`, `data-resuming`). */}
      <script
        dangerouslySetInnerHTML={{
          __html: resumePrePaintScript(SHELL_NAME, START_URL),
        }}
      />
      {/* 66d: installable and offline — the worker, its "Update ready",
          and saved recipes kept on this device. */}
      <ServiceWorker mode={mode} />
      <ThemeColorSync light={colors.light.chrome} dark={colors.dark.chrome} />
      <SavedOffline />
      <KeepRecipes />
      <script dangerouslySetInnerHTML={{ __html: installPromptScript() }} />
      {/* Over a page shown from this device: how old it is. */}
      <KeptNote />
      {/* What a page keeps, and the kitchen timers above every page. */}
      <ShellProvider>{children}</ShellProvider>
      <InstallCard />
      {/* The one window, its tabs and resuming (70b, 70c). Nobody signs in
          here, so the session is nobody's and never cleared. */}
      <Suspense fallback={null}>
        <AppShell session={null} />
      </Suspense>
      {/* Cook and save, in the app's menu on a recipe's link. */}
      <RecipeItemActions />
    </AppLayout>
  );
}
