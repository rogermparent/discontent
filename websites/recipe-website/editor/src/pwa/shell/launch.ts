/**
 * Launches (70b, Da1), framework-free: the icon, a shortcut, a shared or a
 * captured link reaching a window that is already open, through
 * `launch_handler: focus-existing` and `window.launchQueue` (desktop
 * Chromium; Android loads the address instead, and other browsers do
 * neither).
 */

interface LaunchQueue {
  setConsumer(consumer: (params: { targetURL?: string }) => void): void;
}

/**
 * Chromium hands a new window the launch that opened it, and a reloaded one
 * the last launch again; both arrive as the page starts.
 */
const OWN_LAUNCH_MS = 10_000;

/**
 * Whether a launch is only this document's own: its first one, early, in a
 * window that has just opened, or the one this window was last given.
 */
export function isOwnLaunch(launch: {
  first: boolean;
  /** Since the document started loading. */
  sinceLoad: number;
  /** The window has just opened. */
  fresh: boolean;
  url: string;
  lastUrl: string | null;
}): boolean {
  if (!launch.first || launch.sinceLoad > OWN_LAUNCH_MS) return false;
  return launch.fresh || launch.url === launch.lastUrl;
}

/** Calls `onLaunch` for every launch this window gets. No teardown exists. */
export function onLaunches(win: Window, onLaunch: (url: string) => void): void {
  const queue = (win as unknown as { launchQueue?: LaunchQueue }).launchQueue;
  queue?.setConsumer((params) => {
    if (params.targetURL) onLaunch(params.targetURL);
  });
}
