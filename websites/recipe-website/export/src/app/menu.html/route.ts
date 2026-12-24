import { guestMenuPage } from "recipe-website-common/components/GuestMenu/page";
import { getSiteTheme } from "recipe-website-common/config/site";

export const dynamic = "force-static";

/**
 * The guests' drinks menu, `/menu` once a host with clean URLs serves it
 * (Cloudflare Pages, `serve`). A file of its own, outside the app and its
 * layout: `GuestMenu/page.ts` says why.
 */
export function GET() {
  return new Response(guestMenuPage(getSiteTheme()), {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
