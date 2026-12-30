/**
 * The tabs' keys (70e), framework-free: Alt+1 to Alt+8 a tab by its place,
 * Alt+9 the last one, Alt+W closes the one in front; Ctrl+Tab the next one
 * and Ctrl+Shift+Tab the one before, round and round. The browser keeps
 * Ctrl+T, Ctrl+W and Ctrl+1 for itself, even in an app's window (measured:
 * `agent-epic-70.md`, 70a's checklist), and Ctrl+Tab only in a browser tab,
 * where the app has no tabs of its own.
 */

export type TabKey = { tab: number } | { by: -1 | 1 } | "last" | "close";

type KeyLike = Pick<
  KeyboardEvent,
  | "key"
  | "code"
  | "altKey"
  | "ctrlKey"
  | "metaKey"
  | "shiftKey"
  | "repeat"
  | "getModifierState"
>;

/** What a key asks of the tabs, or null. `mac`: Option types letters there. */
export function tabKey(event: KeyLike, mac: boolean): TabKey | null {
  if (event.key === "Tab") {
    /* Control on a Mac too, as in its browsers. */
    return event.ctrlKey && !event.altKey && !event.metaKey
      ? { by: event.shiftKey ? -1 : 1 }
      : null;
  }
  if (
    mac ||
    !event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.repeat ||
    event.getModifierState("AltGraph")
  ) {
    return null;
  }
  if (event.key.toLowerCase() === "w") return "close";
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
  if (!digit) return null;
  return digit === "9" ? "last" : { tab: Number(digit) - 1 };
}
