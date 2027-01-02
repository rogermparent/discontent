import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import { AppLayout } from "recipe-website-common/components/AppLayout";
import { getSiteConfig } from "recipe-website-common/config/site";
import { awaySettingsNow, readSettings } from "@/settings";
import { auth } from "@/auth";
import { AskBanner } from "@/ask/AskBanner";
import { PaletteAsk } from "@/ask/PaletteAsk";
import { CookingLink } from "@/cooking/CookingLink";
import { JobsLiveChip } from "@/jobs/JobsLiveChip";
import { CuratorNavLink } from "@/curator/CuratorNavLink";
import { askAvailable } from "recipe-editor/controller/ask/available";
import { curatorSetup } from "recipe-editor/controller/agent/curator";
import { OwnerFooterLinks } from "./OwnerFooterLinks";
import { PaletteAuthItem } from "./PaletteAuthItem";
import { appColors, themeColorMeta } from "@/pwa/themeColor";
import { ThemeColorSync } from "recipe-website-common/components/AppLayout/ThemeColorSync";
import { editorDefaultMode, editorTheme } from "@/pwa/editorTheme";
import { APP_SHORT_NAME } from "@/pwa/identity";
import { AppBadge } from "@/pwa/AppBadge";
import { ShoppingCount } from "@/shopping/ShoppingCount";
import {
  AppShell,
  PhoneTabs,
  RecipeItemActions,
  ShellProvider,
  TabStrip,
} from "@/pwa/shell";
import { appWindowPrePaintScript } from "recipe-website-common/shell/capture";
import { SHELL_NAME, START_URL } from "@/pwa/shellInstance";
import { resumePrePaintScript } from "recipe-website-common/shell/session";
import { OwnerItemActions } from "@/pwa/OwnerItemActions";
import { ServiceWorker } from "@/pwa/ServiceWorker";
import { OutboxBar } from "@/outbox/OutboxBar";
import { OutboxProvider } from "@/outbox/OutboxProvider";
import { sessionKeyOf } from "@/pwa/sessionKey";
import { SignOutGuard } from "@/pwa/SignOutGuard";
import { SavedEverywhere } from "@/saved/SavedEverywhere";
import { SavedOffline } from "@/pwa/SavedOffline";
import { DinnerPush } from "@/pwa/DinnerPush";
import { TakenPlans } from "@/taken/TakenPlans";
import { TimerPush } from "@/pwa/TimerPush";
import { pushEnabled } from "recipe-editor/controller/push/config";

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
    /* 69x: dark unless a saved choice says otherwise. */
    themeColor: themeColorMeta(editorTheme(theme)),
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const settings = await readSettings();
  const { theme, footerNote, contact, siteAddress } = settings;
  const session = await auth();
  const isOwner = !!session;
  /* 72a: what its pages go by with the editor out of reach. */
  const away = isOwner ? awaySettingsNow(settings) : undefined;
  /* Ask (43q): a signed-in editor with a model set up; never the export. */
  const ask = isOwner && askAvailable();
  /* 65f review: the curator's own rule, `/curator`'s — a Claude key beside
   * no local model sets up Ask but not the curator (`curatorModels`). */
  const curator = isOwner && !!curatorSetup();
  /* 69x review: the status bar follows the mode the page shows. */
  const colors = appColors(editorTheme(theme));
  return (
    <AppLayout
      theme={theme}
      /* 69x: dark unless a saved choice says otherwise (`editorTheme`);
       * next-themes' own script sets it before first paint. */
      defaultMode={editorDefaultMode(theme)}
      footer={{ note: footerNote, contact }}
      footerNavItems={<OwnerFooterLinks />}
      isOwner={isOwner}
      commandPaletteAuth={<PaletteAuthItem isOwner={isOwner} />}
      commandPaletteAsk={ask ? <PaletteAsk /> : undefined}
      /* 67r: the browser's search documents follow new content (the
       * stamp is `search/version/route.ts`). */
      contentVersionUrl="/search/version"
      /* 48c: "2 running · 1 queued" in the masthead while a job is live. */
      liveStatus={
        isOwner
          ? {
              desktop: <JobsLiveChip />,
              phone: <JobsLiveChip compact />,
            }
          : undefined
      }
      /* 65f: the curator in the masthead, phone included — when its page
       * exists (`curatorSetup`, the page's own rule; else a 404). */
      ownerAction={curator ? <CuratorNavLink /> : undefined}
      phoneTabs={<PhoneTabs />}
      shoppingCount={isOwner ? <ShoppingCount /> : undefined}
    >
      {/* What is done away from home waits on the device
          (`docs/away-changes.md`): the pages and the app's menu add to it. */}
      <OutboxProvider owner={session ? sessionKeyOf(session.user.id) : null}>
        {/* 70e: the installed app's tabs, right under the masthead; its room
          is there from the first paint. Nothing in a browser tab. */}
        <script
          dangerouslySetInnerHTML={{ __html: appWindowPrePaintScript() }}
        />
        <TabStrip />
        {/* 70c: opened from the icon with a page to go back to, the start page
          isn't shown on the way (`shell.css`, `data-resuming`). */}
        <script
          dangerouslySetInnerHTML={{
            __html: resumePrePaintScript(SHELL_NAME, START_URL),
          }}
        />
        {/* 69x review (as the export's 67b): the status bar follows the mode
          the page shows — the reader's own Light or Dark, or the system's. */}
        <ThemeColorSync light={colors.light.chrome} dark={colors.dark.chrome} />
        {/* 65h: the installed app's icon badge — what waits on you, where
          the curator is set up; cleared signed out (or without one). */}
        <AppBadge signedIn={curator} />
        {/* 64d (D8): signing out with unsynced shopping changes asks first. */}
        {isOwner && session && (
          <SignOutGuard owner={sessionKeyOf(session.user.id)} />
        )}
        {/* "Filled in from" over a page Ask opened (`?ask=`). */}
        <Suspense fallback={null}>
          <AskBanner />
        </Suspense>
        {/* 69n: kitchen timers tell the editor when they end, for a push to
          a device that gets notifications (signed in, push set up); a
          meal plan's Eat at, when each dish is to start. Around them, what
          is cooking on the person's other screens. */}
        {session ? (
          <CookingLink owner={sessionKeyOf(session.user.id)}>
            {pushEnabled() ? (
              <TimerPush testSeam={!!process.env.TEST_MODE}>
                <DinnerPush>
                  <ShellProvider>{children}</ShellProvider>
                </DinnerPush>
              </TimerPush>
            ) : (
              <ShellProvider>{children}</ShellProvider>
            )}
          </CookingLink>
        ) : (
          <ShellProvider>{children}</ShellProvider>
        )}
        {/* 64b: the service worker (the HTTPS origin; loopback under
          TEST_MODE), "New version — Reload", and kept copies cleared when
          the session changes: a hash of the user's id, never the id. */}
        {/* `useSearchParams` (a kept `/shopping?list=…`) wants a boundary. */}
        <Suspense fallback={null}>
          <ServiceWorker
            session={
              session
                ? {
                    key: sessionKeyOf(session.user.id),
                    until: session.session.expiresAt.getTime(),
                  }
                : null
            }
            /* 72a: where the app reads the recipes with the editor out of
             * reach; the public address, but an owner's app alone uses it. */
            publicSite={isOwner ? siteAddress : undefined}
            settings={away}
            allowLoopback={!!process.env.TEST_MODE}
          >
            <OutboxBar />
          </ServiceWorker>
        </Suspense>
        {/* 70b: the installed app's one window and its tabs; here, above
          every route, since a refresh drops what a page holds (the epic
          70 doc's Router traps). Nothing in a browser tab. */}
        <Suspense fallback={null}>
          <AppShell session={session ? sessionKeyOf(session.user.id) : null} />
        </Suspense>
        {/* What anyone can do with a recipe from the app's menu on its link;
          before the owner's, which come after them there. */}
        <RecipeItemActions />
        {/* 70i: what an owner can do from the app's menu on a held link. */}
        {isOwner ? <OwnerItemActions /> : null}
        {/* 64c: saved recipes kept for offline reading — an owner's only. */}
        {isOwner ? <SavedOffline /> : null}
        {/* Saved recipes are the person's, on each of their devices. */}
        {session ? (
          <SavedEverywhere owner={sessionKeyOf(session.user.id)} />
        ) : null}
        {/* The plans taken along, brought up to date at home. */}
        {isOwner ? <TakenPlans /> : null}
      </OutboxProvider>
    </AppLayout>
  );
}
