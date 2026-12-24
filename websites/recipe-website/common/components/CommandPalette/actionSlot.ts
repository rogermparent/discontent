"use client";

import {
  createContext,
  useContext,
  useEffect,
  type ComponentType,
} from "react";

/**
 * An action a mounted component adds to the palette's Actions (70b): the
 * app shell's "Open in new window" and "Copy link to this page", there only
 * while it runs as an installed app. Registered rather than passed as a node,
 * so the palette knows what it is called and shows no empty group when it is
 * absent.
 */
export interface PaletteAction {
  /** cmdk's value, `action:…`. */
  value: string;
  name: string;
  keywords: string[];
  icon: ComponentType<{ className?: string }>;
  /** Runs in the pick's own event, so it may open a window. */
  run(): void;
}

type Register = (actions: readonly PaletteAction[]) => void;

export const PaletteActionRegistry = createContext<Register>(() => undefined);

const NONE: readonly PaletteAction[] = [];

/**
 * Offer `actions` while mounted; pass a stable array. One component's: the
 * app shell.
 */
export function useRegisterPaletteActions(
  actions: readonly PaletteAction[],
): void {
  const register = useContext(PaletteActionRegistry);
  useEffect(() => {
    if (actions.length === 0) return;
    register(actions);
    return () => register(NONE);
  }, [register, actions]);
}
