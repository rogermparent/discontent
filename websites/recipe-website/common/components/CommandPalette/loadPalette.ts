"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { PaletteDialogProps } from "./PaletteDialog";

/** The one `import()` of ⌘K's dialog: `dynamic` and `loadPalette` share it. */
let importPalette: () => Promise<typeof import("./PaletteDialog")>;

/**
 * Names the palette's files in the HTML of the page that draws this, and
 * shows nothing. Both apps' `/offline` do: their service workers keep every
 * file that page names from the moment they install, so ⌘K opens offline on
 * a device that never opened it.
 *
 * Written inside the call because Next names the files of an `import()` it
 * finds there, and bundles that one apart from the same `import()` anywhere
 * else: with a second one, `loadPalette` would fetch a file `/offline`
 * doesn't name.
 */
export const PaletteFiles = dynamic(
  (importPalette = () => import("./PaletteDialog")),
);

export type PaletteComponent = ComponentType<PaletteDialogProps>;

/** Once loaded, kept for the tab: the next opening waits for nothing. */
let loaded: PaletteComponent | undefined;

export function loadedPalette(): PaletteComponent | undefined {
  return loaded;
}

/** Fetch the dialog, the first time it is wanted. */
export async function loadPalette(): Promise<PaletteComponent> {
  loaded ??= (await importPalette()).default;
  return loaded;
}
