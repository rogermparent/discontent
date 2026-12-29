"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ComponentType } from "react";
import {
  Store,
  Palette,
  ListTree,
  FileText,
  RefreshCw,
  Download,
  Wrench,
  ListChecks,
  UserRound,
  UsersRound,
  Weight,
  CalendarDays,
  Bell,
  PanelBottom,
  Smartphone,
} from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import type { EditorRole } from "recipe-website-common/config/role";
import { BUILD_STAMP } from "@/pwa/build";

interface NavItem {
  name: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  /**
   * Workstation-only (epic 28, D2): Export builds the static site, and Tools
   * holds the yt-dlp path, which the mirror image's `YTDLP_PATH` overrides,
   * and the local model, which only the workstation runs. A mirror leaves
   * both out. Jobs is an item of its own on every role (38b): a mirror's
   * imports run as jobs too.
   */
  workstationOnly?: boolean;
  /** 69n: shown only where push notifications are set up (VAPID keys). */
  pushOnly?: boolean;
  /** Other paths this area owns. */
  also?: string[];
}

/**
 * The settings areas, grouped as canvas B drew them (48d): the site, the
 * system, and you. Each area is its own page; the drawer auto-closes on
 * navigation (handled by `SidebarLayout`), so no `onNavigate` prop is
 * threaded through. Sync & upkeep took Maintenance's rebuilds in, and
 * Account & devices its Sign out everywhere (`/settings/maintenance`
 * redirects).
 */
const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Site",
    items: [
      { name: "Site details", href: "/settings", icon: Store },
      { name: "Appearance", href: "/settings/theme", icon: Palette },
      { name: "Navigation", href: "/menus", icon: ListTree },
      { name: "Pages", href: "/pages", icon: FileText },
      /* 51f: the gram bank. */
      { name: "Conversions", href: "/settings/conversions", icon: Weight },
    ],
  },
  {
    label: "System",
    items: [
      { name: "Sync & upkeep", href: "/git", icon: RefreshCw },
      { name: "Jobs", href: "/jobs", icon: ListChecks },
      {
        name: "Export",
        href: "/export",
        icon: Download,
        workstationOnly: true,
      },
      {
        name: "Tools",
        href: "/settings/tools",
        icon: Wrench,
        workstationOnly: true,
      },
      /* Who has an account, invites and password reset links. */
      { name: "People", href: "/settings/people", icon: UsersRound },
    ],
  },
  {
    label: "You",
    items: [
      {
        name: "Account & devices",
        href: "/settings/account",
        icon: UserRound,
      },
      /* 58e2: what a whole-day plan starts from. */
      { name: "My days", href: "/settings/my-days", icon: CalendarDays },
      /* Which pages the phone's bottom bar holds, on this device. */
      {
        name: "Bottom bar",
        href: "/settings/bottom-bar",
        icon: PanelBottom,
      },
      /* What the app keeps here for when the editor is out of reach. */
      {
        name: "On this device",
        href: "/settings/this-device",
        icon: Smartphone,
      },
      /* 69n: push notifications on this device. */
      {
        name: "Notifications",
        href: "/settings/notifications",
        icon: Bell,
        pushOnly: true,
      },
    ],
  },
];

/**
 * `/settings` must only be active on its exact path (otherwise it would also
 * light up on `/settings/theme`); every other area matches its path or any
 * nested route (e.g. `/menus/edit/...` keeps Navigation active).
 */
function isActive(
  pathname: string,
  href: string,
  also: string[] = [],
): boolean {
  if (href === "/settings") return pathname === "/settings";
  return [href, ...also].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}

const labelClass =
  "px-3 font-mono text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground";
const rowClass =
  "flex items-center gap-2.5 rounded-md border-l-2 border-transparent px-3 py-2 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-accent/60";

/**
 * The recipe editor's settings nav body, shared by the aside and the drawer.
 * `role` and `workstationName` come from the server layout, which reads the
 * environment; this is a client component and cannot.
 */
export function SettingsNav({
  role = "workstation",
  workstationName,
  push = false,
}: {
  role?: EditorRole;
  workstationName?: string;
  /** 69n: push notifications are set up on this editor. */
  push?: boolean;
}) {
  const pathname = usePathname();
  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        (role === "workstation" || !item.workstationOnly) &&
        (push || !item.pushOnly),
    ),
  }));
  return (
    <div className="flex h-full flex-col py-4">
      <p className={cn(labelClass, "mb-1")}>Settings</p>
      <p
        className="mb-4 px-3 text-xs text-muted-foreground"
        data-testid="editor-role"
        data-role={role}
      >
        {role === "mirror"
          ? `Mirror of ${workstationName ?? "the workstation"}`
          : "Workstation"}
      </p>
      {/* 69x (from PR #42, Db-R3): which build this is — what an installed
          app updated to. Hidden in screenshots (`support/screenshot.css`). */}
      <p
        className="-mt-3 mb-4 px-3 font-mono text-xs text-muted-foreground"
        data-testid="build-stamp"
      >
        Build {BUILD_STAMP}{" "}
        <Link
          href="/settings/whats-new"
          aria-current={pathname === "/settings/whats-new" ? "page" : undefined}
          className="inline-block py-1 font-sans font-medium text-sidebar-foreground underline underline-offset-2"
        >
          What’s new
        </Link>
      </p>
      <nav className="flex-1 space-y-6 px-2">
        {groups.map((group) => (
          <div key={group.label} className="space-y-1">
            <p className={labelClass}>{group.label}</p>
            <div className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item.href, item.also);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      rowClass,
                      active &&
                        "border-primary bg-sidebar-accent font-medium text-sidebar-accent-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    {item.name}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );
}
