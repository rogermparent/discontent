# The tabs in the title bar

> **Durable doc**: the installed app's tab strip as the window's title bar, on a
> computer, in both apps.

The installed app's window had a title bar with only its name in it, then the
masthead, then the tabs (70e in [agent-epic-70.md](agent-epic-70.md)). With the
title bar given to the app, the tabs are in it, as in a browser, and a page has
that much more room.

## Turning it on

It is the browser's to offer and the person's to take: a small arrow appears in
the app window's title bar, beside the window's buttons ("Hide title bar"). The
same arrow brings the title bar back. The app can't press it, and the browser
remembers the choice.

- Chrome or Edge on Windows, macOS, Linux and ChromeOS, installed app only. An
  installed copy learns of it when the browser next updates its manifest, a day
  or so after an update.
- **Not where the window has no title bar of Chrome's own**: with "Use system
  title bar and borders", or under a tiling window manager that draws its own or
  none. The tabs stay under the masthead there, as before.

## How it works

- Both manifests say `display_override: ["window-controls-overlay"]`, with
  `display: "standalone"` for everything else.
- `appWindowPrePaintScript` (`common/shell/capture.ts`) puts `data-title-bar` on
  `<html>` while `display-mode` is `window-controls-overlay`, from the first paint
  and as it changes.
- `AppShell/shell.css` does the rest. The strip is fixed at the top, within
  `titlebar-area-*` (where the browser's own buttons are not), at any width. It is
  what the window is dragged by (`app-region`), but for the tabs and buttons, and
  48 pixels at its end always are.
- **`--title-bar-height`** is its height, and unset everywhere else. The body
  starts under it, the masthead pins under it, and `--header-height` and
  `--sticky-chrome-offset` include it, the latter also where the masthead is set
  not to pin.

**Anything that covers the whole window starts at `--title-bar-height`**, or the
window's own buttons sit on it: the cook view, a side panel, the curator's One at
a time on a narrow window. A dialog's dimmed backdrop may cover the strip.

## Tests

`test/appShell.test.ts` (the attribute) and `app-tabs.spec.ts`, where a stand-in
says the title bar was given. No test has the browser's real one: its arrow, the
place of its buttons and dragging the window are checked by hand.
