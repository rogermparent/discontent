/**
 * The slice of the Navigation API the shell uses. TypeScript
 * 5.9's DOM library has `NavigationHistoryEntry` but not
 * `window.navigation`, its events or `traverseTo`, so they are declared
 * here and reached through `navigationApi()`.
 */

export type NavigationType = "push" | "replace" | "traverse" | "reload";

export interface ShellNavigation {
  readonly currentEntry: NavigationHistoryEntry | null;
  entries(): NavigationHistoryEntry[];
  updateCurrentEntry(options: { state: unknown }): void;
  traverseTo(key: string): {
    committed: Promise<unknown>;
    finished: Promise<unknown>;
  };
  addEventListener(
    type: "navigate",
    listener: (event: Event & { navigationType: NavigationType }) => void,
  ): void;
  addEventListener(
    type: "currententrychange",
    listener: (
      event: Event & { navigationType: NavigationType | null },
    ) => void,
  ): void;
  removeEventListener(
    type: "navigate",
    listener: (event: Event & { navigationType: NavigationType }) => void,
  ): void;
  removeEventListener(
    type: "currententrychange",
    listener: (
      event: Event & { navigationType: NavigationType | null },
    ) => void,
  ): void;
}

/** `window.navigation`, where the browser has it. */
export function navigationApi(): ShellNavigation | undefined {
  return (window as unknown as { navigation?: ShellNavigation }).navigation;
}
