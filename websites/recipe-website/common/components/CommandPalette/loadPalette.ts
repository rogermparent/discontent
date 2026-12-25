"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { PaletteDialogProps } from "./PaletteDialog";

/*
 * ⌘K's dialog is a file of its own, fetched when it is first wanted. The two
 * `import()`s below stay in one module: that is what makes the files
 * `PaletteFiles` names the very ones `loadPalette` fetches.
 */

export type PaletteComponent = ComponentType<PaletteDialogProps>;

/** Once loaded, kept for the tab: the next opening waits for nothing. */
let loaded: PaletteComponent | undefined;

export function loadedPalette(): PaletteComponent | undefined {
  return loaded;
}

export async function loadPalette(): Promise<PaletteComponent> {
  loaded ??= (await import("./PaletteDialog")).PaletteDialog;
  return loaded;
}

/**
 * Names the palette's files in the HTML of the page that draws this, and
 * shows nothing. Both apps' `/offline` do: their service workers keep every
 * file that page names from the moment they install, so ⌘K opens offline on
 * a device that never opened it.
 */
export const PaletteFiles = dynamic(() =>
  import("./PaletteDialog").then((module) => module.NoPalette),
);
