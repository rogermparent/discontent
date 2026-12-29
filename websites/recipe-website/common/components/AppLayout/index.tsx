import Link from "next/link";
import getMenuBySlug from "@discontent/menus-collection/controller/data/read";
import { MenuItem } from "@discontent/menus-collection/controller/types";
import { ComponentType, ReactNode } from "react";
import { Mail, Globe } from "lucide-react";
import {
  Instagram,
  Youtube,
  Twitter,
  Facebook,
  Github,
} from "@discontent/component-library/components/icons/brands";
import {
  serializeThemeCss,
  type ColorMode,
  type Theme,
} from "@discontent/component-library/theming";
// Promoted in portfolio-rebuild PR 01b so both sites get the same flash-free
// injection rather than each hand-rolling the script.
import { themePrePaintScript } from "@discontent/component-library/components/theming/prePaint";
import { AppProviders } from "./AppProviders";
import { stickyChromePrePaintScript } from "./stickyChrome";
import { wideRecipePrePaintScript } from "./wideRecipe";
import { phoneBarPrePaintScript } from "./phoneBarPrePaint";
import {
  getSiteConfig,
  type ContactLinks,
  type SiteFooterConfig,
} from "../../config/site";
import { HeaderNav, FooterNav, PhoneTabBar, type FooterColumn } from "./nav";
import { fontVariables } from "./fonts";
import { footerYear } from "./footerYear";
import { exportFooterItems, HOLIDAYS_HREF, siteNavFor } from "./siteNav";
import { recipePages } from "../../controller/data/readRecipePages";
import { tagTermReads } from "../../controller/data/readTagTerms";
import { holidayChildren } from "../../controller/holidaysPage";
import { tagLabelMap } from "../../controller/tagRefs";

// Reader-facing default footer menu. Owner/management links (New Recipe,
// Settings, Content Sync, Sign In/Out) no longer live here — they render in the
// editor-only "Manage" column via `footerNavItems`, so the export footer stays
// reader-only by construction. Since the usability pass (U2) it is the
// masthead's destinations under the same labels, plus Search: no "Home" (the
// wordmark links home) and no owner-only Shopping — which the export, whose
// lists are each reader's own, has for everyone (66d2), as its masthead does.
const defaultFooterItems: MenuItem[] = [
  ...siteNavFor(false).map(({ name, href }) => ({
    name,
    href,
  })),
  /* 67b: the export's Suggestions; nothing in the editor. */
  ...exportFooterItems(),
  { name: "Search", href: "/search" },
];

/**
 * How many recipes the masthead's search field offers to search, or
 * `undefined` when there is no recipe index to ask — a reader never creates
 * one (F30), and a masthead must not take the page down over a label.
 */
async function readRecipeCount(): Promise<number | undefined> {
  try {
    return (await recipePages.readMeta()).total;
  } catch {
    return undefined;
  }
}

interface SiteHeaderProps {
  extraNavItems?: ReactNode;
  /** 48c: the editor's live jobs chip (`HeaderNav`'s `liveStatus`). */
  liveStatus?: { desktop: ReactNode; phone: ReactNode };
  /** 65f: the editor's curator link (`HeaderNav`'s `ownerAction`). */
  ownerAction?: ReactNode;
  /** The signed-in owner also sees Shopping (U2). */
  isOwner?: boolean;
}

/*
 * The destinations themselves are `SITE_NAV` (U2): Recipes, Drinks, What can
 * I make?, Plans, Shopping (owner) and Saved. Groups (22f) and Bookmarks were
 * the masthead's two links before; every masthead change regenerates every
 * full-page visual baseline, because the masthead is on every page.
 */
async function SiteHeader({
  extraNavItems,
  liveStatus,
  ownerAction,
  isOwner = false,
}: SiteHeaderProps) {
  const [headerMenu, recipeCount, hasHolidays] = await Promise.all([
    getMenuBySlug<MenuItem>("header"),
    readRecipeCount(),
    readHasHolidays(),
  ]);
  const { title } = getSiteConfig();

  // `sticky-chrome`, never `sticky` — the class reads the reader's
  // sticky-header policy from theme.css, and a `sticky` utility beside it would
  // out-rank the components layer and silently pin this forever.
  return (
    <header
      data-masthead
      className="sticky-chrome top-0 z-40 h-[var(--masthead-height)] w-full border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80 print:hidden"
    >
      <div className="mx-auto flex h-full w-full max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 md:justify-start sm:px-4 lg:gap-5">
        {/* Wordmark stays the page's h1 (kept from the old centered masthead so
            every index page still owns an h1), now left-aligned and inline with
            a lightweight ember-square mark instead of a logo asset. */}
        {/* 65f review: below `md` the wordmark gives way (an ellipsis)
            before the phone's row of icons and live chips overflows — at
            360 px with a job running, the curator's icon made it too wide.
            The title's `py-1.5` keeps its descenders inside the clip. */}
        <h1 className="min-w-0 shrink text-lg leading-none md:shrink-0">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2 rounded-md font-display font-bold tracking-tight hover:text-primary"
          >
            <span
              aria-hidden
              className="size-5 shrink-0 rounded-[0.25rem] bg-primary shadow-xs"
            />
            <span className="truncate py-1.5">{title}</span>
          </Link>
        </h1>
        <HeaderNav
          menuItems={headerMenu?.items ?? []}
          extraNavItems={extraNavItems}
          liveStatus={liveStatus}
          ownerAction={ownerAction}
          isOwner={isOwner}
          recipeCount={recipeCount}
          hasHolidays={hasHolidays}
        />
      </div>
    </header>
  );
}

/**
 * Turn the owner-editable footer menu into titled columns. A top-level item
 * *with children* becomes a column (its name → the heading, children → links);
 * flat items collect under a default "Browse" column, which is emitted first so
 * the primary reader destinations lead. Reuses the menus collection's existing
 * nested `children` — columns are an owner customization for free, no new model.
 */
function buildFooterColumns(items: MenuItem[]): FooterColumn[] {
  const browse: MenuItem[] = [];
  const columns: FooterColumn[] = [];
  for (const item of items) {
    if (item.children && item.children.length > 0) {
      columns.push({ title: item.name, links: item.children });
    } else {
      browse.push(item);
    }
  }
  return browse.length
    ? [{ title: "Browse", links: browse }, ...columns]
    : columns;
}

/**
 * Known contact keys → their icon, label, and href builder. Email and Website
 * are lucide's; the brands are the component library's own (lucide 1.0
 * dropped its brand icons), drawn as lucide 0.563 drew them.
 */
const CONTACT_META: Record<
  keyof ContactLinks,
  {
    Icon: ComponentType<{ className?: string }>;
    label: string;
    href: (value: string) => string;
  }
> = {
  email: { Icon: Mail, label: "Email", href: (v) => `mailto:${v}` },
  website: { Icon: Globe, label: "Website", href: (v) => v },
  instagram: { Icon: Instagram, label: "Instagram", href: (v) => v },
  youtube: { Icon: Youtube, label: "YouTube", href: (v) => v },
  twitter: { Icon: Twitter, label: "Twitter / X", href: (v) => v },
  facebook: { Icon: Facebook, label: "Facebook", href: (v) => v },
  github: { Icon: Github, label: "GitHub", href: (v) => v },
};

const CONTACT_ORDER = Object.keys(CONTACT_META) as (keyof ContactLinks)[];

/** A small icon row of the owner's configured social/contact links. */
function FooterSocial({ contact }: { contact: ContactLinks }) {
  const entries = CONTACT_ORDER.filter((key) => contact[key]);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {entries.map((key) => {
        const { Icon, label, href } = CONTACT_META[key];
        return (
          <a
            key={key}
            href={href(contact[key] as string)}
            aria-label={label}
            title={label}
            className="inline-flex size-8 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-primary"
          >
            <Icon className="size-4" />
          </a>
        );
      })}
    </div>
  );
}

interface SiteFooterProps {
  /** Owner-only "Manage" column (editor app). Absent → reader-only footer. */
  ownerLinks?: ReactNode;
  /** Owner-configured footer note + contact links. */
  footer?: SiteFooterConfig;
}

/**
 * Whether the site has holidays (42e) — a `holidays` root with a child — so
 * the default footer links the almanac. A tree read the term pages already
 * cache; a site that has no tag index yet has no holidays, and a footer must
 * not take the page down over a link (F30: the read creates nothing).
 */
/** Slug refs: every term's label by slug, for the chips (`useTagLabel`). */
async function readTagLabelMap(): Promise<Record<string, string>> {
  try {
    return tagLabelMap(await tagTermReads.tree.read());
  } catch {
    return {};
  }
}

async function readHasHolidays(): Promise<boolean> {
  try {
    return holidayChildren(await tagTermReads.tree.read()).length > 0;
  } catch {
    return false;
  }
}

/**
 * The reader's default Browse column: `defaultFooterItems`, plus Holidays
 * after Drinks on a site that has them — so every fixture and site without
 * a `holidays` root keeps the footer it had.
 */
function withHolidays(items: MenuItem[], hasHolidays: boolean): MenuItem[] {
  if (!hasHolidays) return items;
  const at = items.findIndex((item) => item.href === "/drinks") + 1;
  return [
    ...items.slice(0, at),
    { name: "Holidays", href: HOLIDAYS_HREF },
    ...items.slice(at),
  ];
}

async function SiteFooter({ ownerLinks, footer }: SiteFooterProps) {
  const [footerMenu, hasHolidays] = await Promise.all([
    getMenuBySlug<MenuItem>("footer"),
    readHasHolidays(),
  ]);
  const footerItems =
    footerMenu?.items || withHolidays(defaultFooterItems, hasHolidays);
  const columns = buildFooterColumns(footerItems);
  const { title, description } = getSiteConfig();
  const year = footerYear();

  /* On a phone, room at the page's end for what sits above the tab bar. */
  return (
    <footer className="mt-auto w-full border-t border-border bg-card max-sm:mb-[var(--timer-tray,0px)] print:hidden">
      <div className="mx-auto w-full max-w-6xl px-3 py-10 sm:px-4">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {/* Brand block: ember mark + wordmark + clamped description + socials */}
          <div className="sm:col-span-2 lg:col-span-1">
            <Link
              href="/"
              className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight hover:text-primary"
            >
              <span
                aria-hidden
                className="size-5 shrink-0 rounded-[0.25rem] bg-primary shadow-xs"
              />
              {title}
            </Link>
            <p className="mt-3 line-clamp-3 max-w-xs text-sm text-muted-foreground">
              {description}
            </p>
            {footer?.contact && (
              <div className="mt-4">
                <FooterSocial contact={footer.contact} />
              </div>
            )}
          </div>

          <FooterNav columns={columns} />
          {ownerLinks}
        </div>

        {/* Colophon bar */}
        <div className="mt-10 flex flex-col gap-2 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {year} {title}
            {footer?.note ? <> · {footer.note}</> : null}
          </p>
          <p className="font-mono uppercase tracking-wider">
            Built on Content Engine
          </p>
        </div>
      </div>
    </footer>
  );
}

export interface AppLayoutProps {
  children: React.ReactNode;
  headerNavItems?: ReactNode;
  /**
   * Editor-only (48c): the live jobs chip in the masthead, a desktop and a
   * phone element (each nothing while idle). The export never passes it.
   */
  liveStatus?: { desktop: ReactNode; phone: ReactNode };
  /**
   * Editor-only (65f): a link kept in the masthead at every width, phone
   * included — the curator, for a signed-in owner with a model set up. The
   * export never passes it.
   */
  ownerAction?: ReactNode;
  /**
   * The installed app's Tabs button in the phone's bar (70e; the export's
   * too since 70f). It renders nothing in a browser tab.
   */
  phoneTabs?: ReactNode;
  /** How many things are left to buy, on the bottom bar's Shopping. */
  shoppingCount?: ReactNode;
  /** Owner-only "Manage" column for the footer (editor app only). */
  footerNavItems?: ReactNode;
  /** Owner-configured footer note + contact links (shared plumbing, PR 13). */
  footer?: SiteFooterConfig;
  /** Site-default theme (owner-persisted). SSR-injected flash-free. */
  theme?: Theme;
  /**
   * Whether the viewer is the site owner (signed-in editor). Drives the ⌘K
   * palette's owner "Go to" destinations. Serializable boolean → safe across the
   * server/client boundary. Export omits it → `false`, and owner destinations are
   * structurally impossible in the static build.
   */
  isOwner?: boolean;
  /** Editor-injected Sign In/Out palette item (absent in the reader export). */
  commandPaletteAuth?: ReactNode;
  /**
   * Editor-injected Ask (43q): registers the palette's Ask handler. Absent
   * in the reader export, which has no Ask at all.
   */
  commandPaletteAsk?: ReactNode;
  /**
   * The colour mode when the reader has not picked one; the theme's own when
   * absent, else system. 64d: the editor passes its dark default.
   */
  defaultMode?: ColorMode;
  /**
   * Editor-only (67r): the content stamp's URL, which keeps the browser's
   * search documents current. The export omits it.
   */
  contentVersionUrl?: string;
}

export async function AppLayout({
  children,
  headerNavItems,
  liveStatus,
  ownerAction,
  phoneTabs,
  shoppingCount,
  footerNavItems,
  footer,
  theme,
  defaultMode: forcedDefaultMode,
  isOwner = false,
  commandPaletteAuth,
  commandPaletteAsk,
  contentVersionUrl,
}: AppLayoutProps) {
  const defaultMode = forcedDefaultMode ?? theme?.defaultMode ?? "system";
  const tagLabels = await readTagLabelMap();
  return (
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      {/*
       * As wide as the screen and no wider: no `min-w-fit` and no `w-full`.
       * `min-w-fit` stretched the whole page to its widest content — the
       * full length of a sideways scroller included — so a phone opened
       * each page at its own width. `w-full` beat the margin an open dialog
       * puts in the scrollbar's place, so the page moved under it.
       */}
      <body className="bg-background flex flex-col flex-nowrap items-center">
        {/*
         * Site-default token overrides as the first child of <body> so they win
         * over styles/theme.css (same specificity, later in source order) for
         * both light and dark with no JS. Deterministic markup → no hydration
         * mismatch. The pre-paint script then layers any per-visitor override.
         */}
        {theme && (
          <style
            data-theme-default
            dangerouslySetInnerHTML={{ __html: serializeThemeCss(theme) }}
          />
        )}
        <script
          dangerouslySetInnerHTML={{
            __html: themePrePaintScript(defaultMode),
          }}
        />
        {/*
         * A second, separate script rather than one concatenated string, so the
         * two can be reviewed — and can fail — independently. This one exists
         * for scroll restoration, not flash: see stickyChrome.ts.
         */}
        <script
          dangerouslySetInnerHTML={{
            __html: stickyChromePrePaintScript(),
          }}
        />
        {/* 42c1: the recipe page's column count, before first paint — this
            one is flash avoidance (see wideRecipe.ts). */}
        <script
          dangerouslySetInnerHTML={{
            __html: wideRecipePrePaintScript(),
          }}
        />
        {/* The phone's bottom bar, where this device has picked its own. */}
        <script
          dangerouslySetInnerHTML={{
            __html: phoneBarPrePaintScript(),
          }}
        />
        <AppProviders
          tagLabels={tagLabels}
          defaultMode={defaultMode}
          isOwner={isOwner}
          commandPaletteAuth={commandPaletteAuth}
          commandPaletteAsk={commandPaletteAsk}
          contentVersionUrl={contentVersionUrl}
        >
          <SiteHeader
            extraNavItems={headerNavItems}
            liveStatus={liveStatus}
            ownerAction={ownerAction}
            isOwner={isOwner}
          />
          {children}
          <SiteFooter ownerLinks={footerNavItems} footer={footer} />
          <PhoneTabBar tabs={phoneTabs} shoppingCount={shoppingCount} />
        </AppProviders>
      </body>
    </html>
  );
}

export { SiteHeader, SiteFooter };
