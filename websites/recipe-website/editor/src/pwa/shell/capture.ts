/**
 * The app window's link capture (70b, D3), framework-free.
 *
 * In an installed Chromium app window a middle-, ctrl- or shift-click on an
 * in-app link opens a second app window (measured: `agent-epic-70.md`, 70a).
 * Next's `<Link>` ignores modified clicks on purpose, so the browser's
 * default runs. This handler sits in the capture phase on the window, ahead
 * of React's root listener, and turns those clicks into an "open" intent the
 * shell handles itself. In a normal browser tab it does nothing.
 */

export type OpenIntent = {
  /** Absolute URL, same origin, inside the app's scope. */
  url: string;
  /** Middle and ctrl/⌘ open behind; shift (or a `_blank` link) in front. */
  background: boolean;
  /** Which click it was. */
  how: "middle" | "ctrl" | "shift" | "blank";
  /** The link's own words, until the page has said its title. */
  text?: string;
};

export type CaptureOptions = {
  /** The app's origin (`location.origin`). */
  origin: string;
  /** The manifest's scope, a path prefix ("/"). */
  scope: string;
  /** Paths never captured: they are not pages (`/api/`, `/uploads/`). */
  skipPrefixes?: string[];
};

type ClickLike = Pick<
  MouseEvent,
  | "type"
  | "button"
  | "ctrlKey"
  | "metaKey"
  | "shiftKey"
  | "altKey"
  | "defaultPrevented"
>;

type AnchorLike = {
  href: string;
  target: string;
  hasAttribute(name: string): boolean;
};

/**
 * What a click on `anchor` means in the app window, or null to leave it to
 * the browser. Pure, for the unit test.
 */
export function classifyClick(
  event: ClickLike,
  anchor: AnchorLike | null,
  options: CaptureOptions,
): OpenIntent | null {
  if (!anchor || event.defaultPrevented) return null;
  /* Alt-click downloads in Chrome; a download link is not a page. */
  if (event.altKey || anchor.hasAttribute("download")) return null;
  if (anchor.hasAttribute("data-shell-skip")) return null;
  let url: URL;
  try {
    url = new URL(anchor.href);
  } catch {
    return null;
  }
  if (url.origin !== options.origin) return null;
  if (!url.pathname.startsWith(options.scope)) return null;
  if ((options.skipPrefixes ?? []).some((p) => url.pathname.startsWith(p))) {
    return null;
  }
  const target = anchor.target.toLowerCase();
  if (target && target !== "_self" && target !== "_blank") return null;

  if (event.type === "auxclick") {
    return event.button === 1
      ? { url: url.href, background: true, how: "middle" }
      : null;
  }
  if (event.type !== "click" || event.button !== 0) return null;
  /* Chrome: ctrl+shift opens a tab in front, shift alone a window. */
  if (event.shiftKey) return { url: url.href, background: false, how: "shift" };
  if (event.ctrlKey || event.metaKey) {
    return { url: url.href, background: true, how: "ctrl" };
  }
  if (target === "_blank") {
    return { url: url.href, background: false, how: "blank" };
  }
  return null;
}

/** The nearest `<a href>` on the event's path (shadow roots included). */
function anchorOf(event: Event): HTMLAnchorElement | null {
  for (const node of event.composedPath()) {
    if (node instanceof HTMLAnchorElement && node.hasAttribute("href")) {
      return node;
    }
  }
  return null;
}

/** What a link says: its label, else its words on one line, kept short. */
function linkText(anchor: HTMLAnchorElement): string {
  const said = anchor.getAttribute("aria-label") ?? anchor.textContent ?? "";
  return said.replace(/\s+/g, " ").trim().slice(0, 80);
}

/**
 * Listens on `target` in the capture phase, so the cancel lands before the
 * browser's default action and before React's root listener (which would
 * otherwise let `<Link>` see the click and, for a modified click, step
 * aside). Returns the teardown.
 */
export function installLinkCapture(
  target: Window,
  options: CaptureOptions & {
    /** Checked per click: the app window only, never a browser tab. */
    enabled: () => boolean;
    onOpen: (intent: OpenIntent) => void;
  },
): () => void {
  const handle = (event: MouseEvent) => {
    if (!options.enabled()) return;
    const anchor = anchorOf(event);
    const intent = classifyClick(event, anchor, options);
    if (!intent) return;
    event.preventDefault();
    event.stopPropagation();
    options.onOpen({ ...intent, text: anchor ? linkText(anchor) : "" });
  };
  /*
   * `mousedown` with the middle button is cancelled too: on Windows it
   * starts autoscroll, which would swallow the auxclick.
   */
  const middleDown = (event: MouseEvent) => {
    if (event.button !== 1 || !options.enabled()) return;
    if (
      classifyClick(
        { ...pick(event), type: "auxclick" },
        anchorOf(event),
        options,
      )
    ) {
      event.preventDefault();
    }
  };
  target.addEventListener("click", handle, true);
  target.addEventListener("auxclick", handle, true);
  target.addEventListener("mousedown", middleDown, true);
  return () => {
    target.removeEventListener("click", handle, true);
    target.removeEventListener("auxclick", handle, true);
    target.removeEventListener("mousedown", middleDown, true);
  };
}

function pick(event: MouseEvent): ClickLike {
  return {
    type: event.type,
    button: event.button,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    defaultPrevented: event.defaultPrevented,
  };
}

/** The app's own window's `display-mode`s. */
const APP_MODES = [
  "standalone",
  "minimal-ui",
  "window-controls-overlay",
  "tabbed",
];

/** Set on `<html>` in the app's own window: the tab strip has its room. */
export const APP_WINDOW = "data-app-window";

/**
 * Whether this page is in an installed app's own window. `--app=` windows
 * and installed windows both match `standalone` (measured, 70a); a browser
 * tab matches `browser`. `tabbed` is ChromeOS's tabbed app mode.
 */
export function isAppWindow(win: Window): boolean {
  return APP_MODES.some(
    (mode) => win.matchMedia(`(display-mode: ${mode})`).matches,
  );
}

/**
 * Runs before the page paints, so the strip's room (`globals.css`) is there
 * from the first frame and the page doesn't move as the shell starts.
 */
export function appWindowPrePaintScript(): string {
  return `try{if(${JSON.stringify(APP_MODES)}.some(function(m){return matchMedia("(display-mode: "+m+")").matches}))document.documentElement.setAttribute("${APP_WINDOW}","")}catch(e){}`;
}
