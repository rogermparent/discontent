import type { ScreenKind } from "recipe-website-common/util/cookingShare";

/** What to call this screen on the cook's other ones. */
export function screenKind({
  userAgent,
  maxTouchPoints = 0,
}: Pick<Navigator, "userAgent"> & {
  maxTouchPoints?: number;
}): ScreenKind {
  /* An iPad says it is a Mac, and no Mac has a touch screen. */
  if (/iPad|Tablet/i.test(userAgent)) return "tablet";
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return "tablet";
  if (/Android/i.test(userAgent)) {
    return /Mobile/i.test(userAgent) ? "phone" : "tablet";
  }
  return /iPhone|iPod|Mobile/i.test(userAgent) ? "phone" : "computer";
}
