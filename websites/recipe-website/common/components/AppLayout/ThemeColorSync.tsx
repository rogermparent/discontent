"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";
import { usePathname } from "next/navigation";

/**
 * 67b: the status bar (`theme-color`) follows the mode the page shows — the
 * reader's own Light or Dark pick, or the system's — not only the one the
 * site was built with. The viewport's meta tags are the server's; this sets
 * their colour after each mode change and each navigation.
 */
export function ThemeColorSync({
  light,
  dark,
}: {
  light: string;
  dark: string;
}) {
  const { resolvedTheme } = useTheme();
  const pathname = usePathname();
  useEffect(() => {
    if (resolvedTheme !== "light" && resolvedTheme !== "dark") return;
    const color = resolvedTheme === "light" ? light : dark;
    for (const meta of document.querySelectorAll<HTMLMetaElement>(
      'meta[name="theme-color"]',
    )) {
      meta.content = color;
      meta.removeAttribute("media");
    }
  }, [resolvedTheme, light, dark, pathname]);
  return null;
}
