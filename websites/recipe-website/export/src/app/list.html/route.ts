import { sharedListPage } from "recipe-website-common/components/SharedList/page";
import { getSiteTheme } from "recipe-website-common/config/site";

export const dynamic = "force-static";

/**
 * A shopping list someone was sent, `/list` once a host with clean URLs serves
 * it (Cloudflare Pages, `serve`). A file of its own, outside the app and its
 * layout: `SharedList/page.ts` says why.
 */
export function GET() {
  return new Response(sharedListPage(getSiteTheme()), {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
