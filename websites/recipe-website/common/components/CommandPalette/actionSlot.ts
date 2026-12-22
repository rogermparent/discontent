"use client";

import {
  createContext,
  useContext,
  useEffect,
  type ComponentType,
} from "react";

/**
 * An action a mounted component adds to the palette's Actions (70b): the
 * editor's "Open in new window", there only while it runs as an installed
 * app. Registered rather than passed as a node, so the palette knows what it
 * is called and shows no empty group when it is absent.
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

type Register = (action: PaletteAction | undefined) => void;

export const PaletteActionRegistry = createContext<Register>(() => undefined);

/** Offer `action` while mounted; pass a stable object, or undefined for none. */
export function useRegisterPaletteAction(
  action: PaletteAction | undefined,
): void {
  const register = useContext(PaletteActionRegistry);
  useEffect(() => {
    if (!action) return;
    register(action);
    return () => register(undefined);
  }, [register, action]);
}
