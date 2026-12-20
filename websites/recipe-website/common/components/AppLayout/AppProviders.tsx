"use client";

import { ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { QueryClientProvider } from "recipe-website-common/context/QueryClientContext";
import { SearchProvider } from "../SearchForm/SearchContext";
import { BookmarksProvider } from "recipe-website-common/context/BookmarksContext";
import type { ColorMode } from "@discontent/component-library/theming";
import { ThemeVarsProvider } from "./ThemeVarsProvider";
import { CommandPalette } from "../CommandPalette";
import { StickyChromeSync } from "./useStickyChrome";
import { WideRecipeSync } from "./useWideRecipe";
import { OwnerProvider } from "./OwnerContext";
import { ContentFreshnessSync } from "./ContentFreshnessSync";
import { TagLabelsProvider } from "recipe-website-common/context/TagLabelsContext";

export function AppProviders({
  children,
  defaultMode = "system",
  isOwner = false,
  commandPaletteAuth,
  commandPaletteAsk,
  contentVersionUrl,
  tagLabels,
}: {
  children: ReactNode;
  /** Slug refs: every term's label by slug, for tag chips (`useTagLabel`). */
  tagLabels?: Readonly<Record<string, string>>;
  defaultMode?: ColorMode;
  /** Owner (signed-in editor) → the palette shows owner destinations. */
  isOwner?: boolean;
  /** Editor-injected Sign In/Out item for the palette (absent in export). */
  commandPaletteAuth?: ReactNode;
  /** Editor-injected Ask for the palette (43q; absent in export). */
  commandPaletteAsk?: ReactNode;
  /**
   * Where the editor serves its content stamp (67r); the export has none,
   * and its search documents follow its service worker instead.
   */
  contentVersionUrl?: string;
}) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme={defaultMode}
      enableSystem
      disableTransitionOnChange
    >
      <ThemeVarsProvider>
        {/* Mounted here, not beside the toggle — see StickyChromeSync's
            docstring for the Radix-unmount reason. */}
        <StickyChromeSync />
        <WideRecipeSync />
        <QueryClientProvider>
          <ContentFreshnessSync versionUrl={contentVersionUrl} />
          <OwnerProvider value={isOwner}>
            <TagLabelsProvider labels={tagLabels}>
              <SearchProvider>
                <BookmarksProvider>
                  {/* Wraps the app so the header's PaletteTrigger can open it via
                  context; the dialog itself renders after `children`. */}
                  <CommandPalette
                    isOwner={isOwner}
                    authAction={commandPaletteAuth}
                    askSlot={commandPaletteAsk}
                  >
                    {children}
                  </CommandPalette>
                </BookmarksProvider>
              </SearchProvider>
            </TagLabelsProvider>
          </OwnerProvider>
        </QueryClientProvider>
      </ThemeVarsProvider>
    </ThemeProvider>
  );
}
